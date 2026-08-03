//! 临时探针：用 RtmpPuller 连接一个 RTMP 源，打印事件，验证拉流管线。
//! 用法：cargo run --example rtmp_probe -- rtmp://host/app/stream

use std::time::Duration;
use rtmp_rs::client::{ClientConfig, ClientEvent, RtmpPuller};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let url = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "rtmp://live.hkstv.hk.lxdns.com/live/hks1".to_string());
    println!("probing {url}");

    let config = ClientConfig::new(&url);
    let (puller, mut events) = RtmpPuller::new(config);

    let puller_task = tokio::spawn(async move {
        if let Err(e) = puller.start().await {
            eprintln!("puller.start error: {e}");
        }
    });

    let mut video = 0u64;
    let mut audio = 0u64;
    let mut keyframes = 0u64;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
    loop {
        tokio::select! {
            ev = events.recv() => match ev {
                Some(ClientEvent::Connected) => println!("connected"),
                Some(ClientEvent::Metadata(m)) => {
                    println!("metadata keys: {:?}", m.keys().collect::<Vec<_>>());
                    for k in ["videocodecid", "audiocodecid", "width", "height", "framerate", "audiosamplerate"] {
                        if let Some(v) = m.get(k) { println!("  meta {k} = {v:?}"); }
                    }
                }
                Some(ClientEvent::VideoTag(t)) => {
                    video += 1;
                    let is_kf = t.data.first().map(|b| (b >> 4) & 0x0f == 1).unwrap_or(false);
                    if is_kf { keyframes += 1; }
                    if video == 1 {
                        let b0 = t.data.get(0).copied().unwrap_or(0);
                        let b1 = t.data.get(1).copied().unwrap_or(0);
                        let codec_id = b0 & 0x0f;
                        let frame_type = (b0 >> 4) & 0x0f;
                        println!(
                            "first video tag: ts={} len={} b0=0x{:02x} b1=0x{:02x} frame_type={} codec_id={} (7=AVC,12=HEVC) avc_pkt_type={} (0=seqhdr,1=nalu)",
                            t.timestamp, t.data.len(), b0, b1, frame_type, codec_id, b1
                        );
                    }
                }
                Some(ClientEvent::AudioTag(t)) => {
                    audio += 1;
                    if audio == 1 {
                        let b0 = t.data.get(0).copied().unwrap_or(0);
                        let b1 = t.data.get(1).copied().unwrap_or(0);
                        let sound_fmt = (b0 >> 4) & 0x0f;
                        println!(
                            "first audio tag: ts={} len={} b0=0x{:02x} b1=0x{:02x} sound_format={} (10=AAC) aac_pkt_type={} (0=seqhdr,1=raw)",
                            t.timestamp, t.data.len(), b0, b1, sound_fmt, b1
                        );
                    }
                }
                Some(ClientEvent::Error(e)) => { eprintln!("error: {e}"); break; }
                Some(ClientEvent::StreamEnd) => { println!("stream end"); break; }
                Some(ClientEvent::Disconnected) => { println!("disconnected"); break; }
                None => { println!("event channel closed"); break; }
                _ => {}
            },
            _ = tokio::time::sleep_until(deadline) => {
                println!("deadline reached");
                break;
            }
        }
    }

    println!("RESULT video_tags={video} audio_tags={audio} keyframes={keyframes}");
    puller_task.abort();
    Ok(())
}
