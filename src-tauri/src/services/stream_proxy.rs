//! RTMP -> HTTP-FLV 代理服务（纯 Rust，零外部依赖）。
//!
//! 在 127.0.0.1 上启动一个仅本机可达的 HTTP 服务。`/stream/proxy?url=<rtmp>`
//! 用 `rtmp_rs::RtmpPuller` 作为客户端拉取 RTMP 流，把收到的原始 audio/video
//! FLV tag 直接按 FLV 文件格式流式回传给前端 flv.js。客户端断开或流结束时
//! 通道自动关闭，puller 任务随之结束。

use std::io;
use std::sync::OnceLock;
use std::time::Duration;

use axum::extract::Query;
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use rtmp_rs::client::{ClientConfig, ClientEvent, RtmpPuller};
use serde::Deserialize;
use tokio::net::TcpListener;
use tokio_stream::wrappers::ReceiverStream;
use tower_http::cors::CorsLayer;

/// 启动后不可变的状态句柄，供 Tauri 命令层查询。
pub struct StreamProxyHandle {
    base_url: String,
}

impl StreamProxyHandle {
    pub fn status(&self) -> StreamProxyStatus {
        StreamProxyStatus {
            // 代理服务成功绑定即可用；RTMP 拉流能力内置，无需外部依赖。
            available: !self.base_url.is_empty(),
            base_url: self.base_url.clone(),
        }
    }
}

#[derive(serde::Serialize)]
pub struct StreamProxyStatus {
    pub available: bool,
    pub base_url: String,
}

/// 启动代理服务，返回状态句柄。
pub async fn start() -> StreamProxyHandle {
    let listener = match TcpListener::bind("127.0.0.1:0").await {
        Ok(l) => l,
        Err(e) => {
            log::error!("stream proxy: bind 127.0.0.1:0 failed: {e}");
            return StreamProxyHandle {
                base_url: String::new(),
            };
        }
    };
    let addr = listener
        .local_addr()
        .expect("stream proxy: local_addr after bind");
    let base_url = format!("http://{addr}");

    let app = Router::new()
        .route("/stream/proxy", get(proxy_handler))
        .route("/http", get(http_proxy_handler))
        .layer(CorsLayer::very_permissive())
        .with_state(());

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            log::error!("stream proxy server exited with error: {e}");
        }
    });

    log::info!("stream proxy listening on {base_url}");
    StreamProxyHandle { base_url }
}

#[derive(Deserialize)]
struct ProxyParams {
    url: String,
}

/// 共享 reqwest 客户端（供 /http 通用代理使用）。
static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
fn http_client() -> &'static reqwest::Client {
    HTTP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

/// 通用 HTTP 代理：`/http?url=<encoded>`。后端用 reqwest 抓 upstream，原样回传。
/// 供 hls.js 自定义 loader 使用，绕过 webview 跨域 CORS / Range 头限制。
async fn http_proxy_handler(
    Query(params): Query<ProxyParams>,
    req_headers: axum::http::HeaderMap,
) -> Response {
    let url = params.url;
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return (StatusCode::BAD_REQUEST, "invalid http url").into_response();
    }

    let mut req = http_client().get(&url);
    // 转发 Range 头（hls.js 分片可能用字节范围请求）。
    if let Some(range) = req_headers.get("range") {
        req = req.header("range", range);
    }

    let resp = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            log::warn!("http proxy: upstream fetch failed for {url}: {e}");
            return (
                StatusCode::BAD_GATEWAY,
                format!("upstream error: {e}"),
            )
                .into_response();
        }
    };

    let status = resp.status();
    let up_headers = resp.headers().clone();
    let body = axum::body::Body::from_stream(resp.bytes_stream());

    let mut out = Response::new(body);
    *out.status_mut() =
        StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::OK);
    let h = out.headers_mut();
    // 透传对前端有用的头。
    for name in [
        "content-type",
        "content-length",
        "content-range",
        "accept-ranges",
        "cache-control",
    ] {
        if let Some(v) = up_headers.get(name) {
            if let Ok(n) = HeaderName::from_bytes(name.as_bytes()) {
                h.insert(n, v.clone());
            }
        }
    }
    out
}

async fn proxy_handler(Query(params): Query<ProxyParams>) -> Response {
    let url = params.url;
    let lower = url.to_lowercase();
    if !lower.starts_with("rtmp://") && !lower.starts_with("rtmps://") {
        return (StatusCode::BAD_REQUEST, "invalid rtmp url").into_response();
    }

    // 通道把 FLV 字节流桥接成 axum 响应体。
    // 客户端断开 → ReceiverStream drop → rx drop → tx.send 失败 → 任务自然结束。
    let (tx, rx) = tokio::sync::mpsc::channel::<io::Result<Bytes>>(64);

    tokio::spawn(async move {
        let config = ClientConfig::new(url);
        let (puller, mut events) = RtmpPuller::new(config);

        // puller.start() 驱动整个连接/握手/拉流；失败时通过通道告知前端。
        let tx_puller = tx.clone();
        tokio::spawn(async move {
            if let Err(e) = puller.start().await {
                let err = io::Error::new(io::ErrorKind::Other, format!("rtmp pull failed: {e}"));
                let _ = tx_puller.send(Err(err)).await;
            }
        });

        let mut header_sent = false;
        while let Some(event) = events.recv().await {
            // 首个媒体 tag 之前先发 FLV 文件头。
            if !header_sent
                && matches!(event, ClientEvent::VideoTag(_) | ClientEvent::AudioTag(_))
            {
                let _ = tx.send(Ok(Bytes::from_static(&FLV_HEADER))).await;
                header_sent = true;
            }

            match event {
                ClientEvent::VideoTag(tag) => {
                    let chunk = flv_tag_bytes(FLV_TAG_VIDEO, tag.timestamp, &tag.data);
                    if tx.send(Ok(Bytes::from(chunk))).await.is_err() {
                        break; // 客户端已断开
                    }
                }
                ClientEvent::AudioTag(tag) => {
                    let chunk = flv_tag_bytes(FLV_TAG_AUDIO, tag.timestamp, &tag.data);
                    if tx.send(Ok(Bytes::from(chunk))).await.is_err() {
                        break;
                    }
                }
                ClientEvent::Error(e) => {
                    let err = io::Error::new(io::ErrorKind::Other, e);
                    let _ = tx.send(Err(err)).await;
                    break;
                }
                ClientEvent::StreamEnd | ClientEvent::Disconnected => break,
                _ => {} // Connected / Metadata / VideoFrame / AudioFrame 不需要
            }
        }
    });

    let body = axum::body::Body::from_stream(ReceiverStream::new(rx));
    let mut resp = Response::new(body);
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("video/x-flv"));
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    resp
}

// ---- FLV 封装（与 FLV 文件格式一致，flv.js 可直接消费）----

/// FLV 文件头：`"FLV"` + 版本 1 + type flags 0x00 + 头长度 9 + PrevTagSize0 = 0。
/// 共 13 字节。
///
/// type flags 故意写 0x00（不声称音视频）：flv.js 会根据实际到达的 tag 自动
/// 翻转 hasAudio/hasVideo（demuxer 在首帧时 `false && !overrided → true`）。
/// 若写 0x05（声称音视频都有），纯视频流会让 flv.js 一直等音频初始 metadata，
/// `_isInitialMetadataDispatched()` 永远 false，视频帧永不派发 → 黑屏。
const FLV_HEADER: [u8; 13] = [
    0x46, 0x4C, 0x56, // "FLV"
    0x01, // version
    0x00, // type flags: 0 — 让 flv.js 按实际 tag 自动判定音/视频
    0x00, 0x00, 0x00, 0x09, // header size (9) BE
    0x00, 0x00, 0x00, 0x00, // PreviousTagSize0
];

const FLV_TAG_AUDIO: u8 = 8;
const FLV_TAG_VIDEO: u8 = 9;

/// 编码一个 FLV tag（11 字节头 + data + 4 字节 PreviousTagSize）。
fn flv_tag_bytes(tag_type: u8, timestamp: u32, data: &[u8]) -> Vec<u8> {
    let data_size = data.len() as u32;
    let prev_tag_size = 11 + data_size;

    let mut out = Vec::with_capacity(11 + data.len() + 4);
    out.push(tag_type);
    // data size: 3 字节大端
    out.push(((data_size >> 16) & 0xFF) as u8);
    out.push(((data_size >> 8) & 0xFF) as u8);
    out.push((data_size & 0xFF) as u8);
    // timestamp: 低 24 位大端 + 高 8 位扩展
    out.push(((timestamp >> 16) & 0xFF) as u8);
    out.push(((timestamp >> 8) & 0xFF) as u8);
    out.push((timestamp & 0xFF) as u8);
    out.push(((timestamp >> 24) & 0xFF) as u8);
    // stream id: 3 字节 0
    out.extend_from_slice(&[0, 0, 0]);
    // tag data
    out.extend_from_slice(data);
    // previous tag size: 4 字节大端
    out.extend_from_slice(&prev_tag_size.to_be_bytes());
    out
}
