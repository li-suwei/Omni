import { useState, useRef, useEffect, useCallback } from 'react';
import { Play, Pause, Volume2, VolumeX, Maximize, RefreshCw, Monitor, AlertCircle, Check, Copy, X } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { storage } from '@/lib/storage';
import type Hls from 'hls.js';
import type FlvJs from 'flv.js';

// flv.js / hls.js 在 Vite 预打包后默认导出形状不稳定（default 可能为 undefined），
// 统一解析出带 isSupported 的运行时对象：扫描 default / 命名空间自身 / namespace 各值。
async function loadFlvJs(): Promise<any> {
  const mod: any = await import('flv.js');
  const candidates = [
    mod?.default, mod, mod?.default?.default, mod?.flvjs, mod?.default?.flvjs,
    ...(mod ? Object.values(mod) : []),
    ...(mod?.default ? Object.values(mod.default) : []),
  ];
  return candidates.find((c: any) => c && typeof c.isSupported === 'function' && typeof c.createPlayer === 'function');
}
async function loadHlsJs(): Promise<any> {
  const mod: any = await import('hls.js');
  const candidates = [
    mod?.default, mod, mod?.default?.default, mod?.Hls, mod?.default?.Hls,
    ...(mod ? Object.values(mod) : []),
    ...(mod?.default ? Object.values(mod.default) : []),
  ];
  return candidates.find((c: any) => c && typeof c.isSupported === 'function' && c.Events);
}

type StreamType = 'hls' | 'flv' | 'rtmp' | 'mp4' | 'unknown';

/**
 * hls.js 自定义 loader：所有请求经后端 `/http` 代理（同源 127.0.0.1），
 * 绕过 webview 跨域 CORS / Range 头限制。后端用 reqwest 抓 upstream。
 */
class HlsProxyLoader {
  static baseUrl = '';
  context: any = null;
  stats: any;
  private aborted = false;
  private controller: AbortController | null = null;
  private timeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor(_hls?: any) {
    this.stats = {
      aborted: false,
      loaded: 0,
      retry: 0,
      total: 0,
      chunkCount: 0,
      bwEstimate: 0,
      loading: { start: 0, first: 0, end: 0 },
      parsing: { start: 0, end: 0 },
      buffering: { start: 0, first: 0, end: 0 },
    };
  }

  abort() {
    this.stats.aborted = true;
    this.aborted = true;
    this.controller?.abort();
    if (this.timeoutId) clearTimeout(this.timeoutId);
  }

  destroy() {
    this.abort();
    this.context = null;
  }

  load(context: any, config: any, callbacks: any) {
    const stats = this.stats;
    stats.loading.start = performance.now();
    this.context = context;
    this.aborted = false;

    const proxyUrl = `${HlsProxyLoader.baseUrl}/http?url=${encodeURIComponent(context.url)}`;
    const headers: Record<string, string> = { ...(context.headers || {}) };
    // hls.js 的 rangeEnd 是排他上界（offset+length），HTTP Range 结束下标需 -1。
    if (context.rangeEnd) {
      headers['Range'] = `bytes=${context.rangeStart}-${context.rangeEnd - 1}`;
    }

    this.controller = new AbortController();
    const timeout =
      config?.loadPolicy?.maxLoadTimeMs || config?.timeout || 20000;
    this.timeoutId = setTimeout(() => {
      this.abort();
      callbacks.onTimeout(stats, context, null);
    }, timeout);

    fetch(proxyUrl, { headers, signal: this.controller.signal })
      .then(async resp => {
        stats.loading.first = Math.max(performance.now(), stats.loading.start);
        if (!resp.ok) {
          throw { code: resp.status, message: `HTTP ${resp.status}` };
        }
        const cl = resp.headers.get('content-length');
        if (cl) stats.total = parseInt(cl, 10) || 0;

        let data: any;
        if (context.responseType === 'arraybuffer') data = await resp.arrayBuffer();
        else if (context.responseType === 'json') data = await resp.json();
        else data = await resp.text();

        if (this.aborted) return;
        if (this.timeoutId) clearTimeout(this.timeoutId);
        stats.loading.end = Math.max(performance.now(), stats.loading.first);
        const len =
          context.responseType === 'arraybuffer' ? data.byteLength : data.length;
        if (len) stats.loaded = stats.total = len;
        callbacks.onSuccess(
          { url: context.url, data, code: resp.status },
          stats,
          context,
          resp,
        );
      })
      .catch(err => {
        if (this.timeoutId) clearTimeout(this.timeoutId);
        if (this.aborted) return;
        const code = (err && err.code) || 0;
        const text = (err && err.message) || 'network error';
        callbacks.onError({ code, text }, context, null, stats);
      });
  }
}

interface StreamHistory {
  url: string;
  name: string;
  type: StreamType;
  lastUsed: number;
}

export function StreamPlayerTool() {
  const { settings } = useSettings();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const flvRef = useRef<FlvJs.Player | null>(null);

  const [streamUrl, setStreamUrl] = useState('');
  const [streamName, setStreamName] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamType, setStreamType] = useState<StreamType>('unknown');
  const [history, setHistory] = useState<StreamHistory[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  const text = getTexts(settings.language);

  // 从存储加载历史记录
  useEffect(() => {
    const load = async () => {
      const saved = await storage.getJSON<StreamHistory[]>('stream_history');
      if (saved) {
        setHistory(saved);
      }
    };
    load();
  }, []);

  // 保存历史记录
  const saveToHistory = useCallback((url: string, name: string, type: StreamType) => {
    const newItem: StreamHistory = { url, name, type, lastUsed: Date.now() };
    setHistory(prev => {
      const filtered = prev.filter(h => h.url !== url);
      const updated = [newItem, ...filtered].slice(0, 10);
      storage.setJSON('stream_history', updated).catch(() => {});
      return updated;
    });
  }, []);

  // 检测流类型
  const detectStreamType = (url: string): StreamType => {
    const lower = url.toLowerCase();
    if (lower.includes('.m3u8')) return 'hls';
    if (lower.includes('.flv')) return 'flv';
    if (lower.startsWith('rtmp://') || lower.startsWith('rtmps://')) return 'rtmp';
    // WebSocket 协议默认按 FLV 处理（最常见的 WS 直播流格式）
    if (lower.startsWith('ws://') || lower.startsWith('wss://')) return 'flv';
    if (lower.includes('.mp4') || lower.includes('.webm') || lower.includes('.ogg')) return 'mp4';
    return 'unknown';
  };

  // 播放流
  const playStream = useCallback(async () => {
    if (!streamUrl.trim()) {
      setError(text.errorUrlRequired);
      return;
    }

    setError(null);
    setIsLoading(true);
    const type = detectStreamType(streamUrl);
    setStreamType(type);

    const video = videoRef.current;
    if (!video) {
      // video 元素尚未挂载：必须重置 loading，否则会永久卡在“加载中”。
      setIsLoading(false);
      return;
    }

    // 清理之前的播放器
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (flvRef.current) {
      flvRef.current.destroy();
      flvRef.current = null;
    }

    try {
      if (type === 'rtmp') {
        // RTMP 通过后端纯 Rust 代理（rtmp-rs 拉流 → HTTP-FLV）播放
        const { invoke } = await import('@tauri-apps/api/core');
        const status = await invoke<{ available: boolean; base_url: string }>(
          'stream_proxy_status'
        );
        if (!status.available) {
          setError(text.errorProxyNotReady);
          setIsLoading(false);
          return;
        }
        const proxyUrl = `${status.base_url}/stream/proxy?url=${encodeURIComponent(streamUrl)}`;
        const flvjs = await loadFlvJs();
        if (flvjs && flvjs.isSupported()) {
          const player = flvjs.createPlayer({
            type: 'flv',
            url: proxyUrl,
            isLive: true,
          });
          flvRef.current = player;
          player.attachMediaElement(video);
          player.load();
          video.play().catch(() => {
            setIsPlaying(false);
          });
          player.on(flvjs.Events.ERROR, () => {
            setError(text.errorProxy + ': ' + text.errorCheckUrl);
            setIsLoading(false);
          });
          saveToHistory(streamUrl, streamName || streamUrl, type);
        } else {
          setError(text.errorFlvNotSupported);
          setIsLoading(false);
        }
        setIsLoading(false);
        return;
      }

      if (type === 'hls') {
        const Hls = await loadHlsJs();
        if (Hls && Hls.isSupported()) {
          // 通过后端 /http 代理拉流，绕过 webview 跨域限制。
          const { invoke } = await import('@tauri-apps/api/core');
          const status = await invoke<{ available: boolean; base_url: string }>(
            'stream_proxy_status'
          );
          HlsProxyLoader.baseUrl = status.base_url;
          // MSE 路径（WebView2/Chrome/Firefox 等），最可靠，优先使用。
          // enableWorker: false —— Tauri WebView2 里 hls.js 的 Web Worker 消息收发
          // 不稳定，会导致分片解复用挂起（有时长无画面）。inline 解复用更可靠。
          const hls = new Hls({
            lowLatencyMode: true,
            enableWorker: false,
            loader: HlsProxyLoader as any,
          });
          hlsRef.current = hls;
          hls.loadSource(streamUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            video.play().catch(() => {
              setIsPlaying(false);
            });
          });
          hls.on(Hls.Events.ERROR, (_event: any, data: any) => {
            if (data.fatal) {
              const resp = data.response;
              const code = resp && resp.code ? ` (HTTP ${resp.code})` : '';
              setError(`${text.errorPlayback}: ${data.type} / ${data.details}${code}`);
              setIsLoading(false);
            }
          });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          // 原生 HLS（iOS Safari 等无 MSE 的环境）。
          video.src = streamUrl;
          await video.play();
        } else {
          setError(text.errorHlsNotSupported);
          setIsLoading(false);
          return;
        }
      } else if (type === 'flv') {
        const flvjs = await loadFlvJs();
        if (flvjs && flvjs.isSupported()) {
          const player = flvjs.createPlayer({
            type: 'flv',
            url: streamUrl,
            isLive: true,
          });
          flvRef.current = player;
          player.attachMediaElement(video);
          player.load();
          video.play().catch(() => {
            setIsPlaying(false);
          });
        } else {
          setError(text.errorFlvNotSupported);
          setIsLoading(false);
          return;
        }
      } else {
        // 原生视频格式
        video.src = streamUrl;
        await video.play();
      }

      saveToHistory(streamUrl, streamName || streamUrl, type);
      setIsPlaying(true);
    } catch (err) {
      setError(text.errorPlayback + ': ' + (err as Error).message);
    } finally {
      setIsLoading(false);
    }
  }, [streamUrl, streamName, saveToHistory, text]);

  // 停止播放
  const stopStream = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (flvRef.current) {
      flvRef.current.destroy();
      flvRef.current = null;
    }
    setIsPlaying(false);
    setError(null);
  }, []);

  // 音量控制
  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    setIsMuted(val === 0);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      const newMuted = !isMuted;
      videoRef.current.muted = newMuted;
      setIsMuted(newMuted);
      if (!newMuted && volume === 0) {
        setVolume(0.5);
        videoRef.current.volume = 0.5;
      }
    }
  };

  // 全屏
  const toggleFullscreen = () => {
    const video = videoRef.current;
    if (!video) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      video.requestFullscreen();
    }
  };

  // 刷新
  const refreshStream = () => {
    stopStream();
    setTimeout(() => playStream(), 300);
  };

  // 从历史记录选择
  const selectFromHistory = (item: StreamHistory) => {
    setStreamUrl(item.url);
    setStreamName(item.name);
    setShowHistory(false);
  };

  // 清空历史
  const clearHistory = () => {
    setHistory([]);
    storage.remove('stream_history').catch(() => {});
  };

  // 删除单条历史
  const deleteHistoryItem = (url: string) => {
    setHistory(prev => {
      const updated = prev.filter(h => h.url !== url);
      storage.setJSON('stream_history', updated).catch(() => {});
      return updated;
    });
  };

  // 复制URL
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(streamUrl);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch {
      // ignore
    }
  };

  // 清理
  useEffect(() => {
    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
      }
      if (flvRef.current) {
        flvRef.current.destroy();
      }
    };
  }, []);

  const getStreamTypeLabel = (type: StreamType) => {
    switch (type) {
      case 'hls': return 'HLS';
      case 'flv': return 'FLV';
      case 'rtmp': return 'RTMP';
      case 'mp4': return 'MP4';
      default: return text.autoDetect;
    }
  };

  const getStreamTypeColor = (type: StreamType) => {
    switch (type) {
      case 'hls': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'flv': return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
      case 'rtmp': return 'bg-rose-500/20 text-rose-400 border-rose-500/30';
      case 'mp4': return 'bg-green-500/20 text-green-400 border-green-500/30';
      default: return 'bg-muted/60 text-muted-foreground border-border/50';
    }
  };

  return (
    <div className="h-full flex flex-col bg-background text-foreground">
      {/* 标题栏 */}
      <div className="px-5 py-2.5 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Monitor className="w-5 h-5 text-cyan-500" />
            {text.title}
          </h2>
        </div>
      </div>

      <div className="flex-1 flex flex-col p-4 gap-4 overflow-hidden">
        {/* 输入区域 */}
        <div className="bg-card rounded-xl border border-border p-5">
          <div className="space-y-4">
            {/* 流名称 */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5">
                {text.streamName} <span className="text-muted-foreground text-xs">({text.optional})</span>
              </label>
              <input
                type="text"
                value={streamName}
                onChange={e => setStreamName(e.target.value)}
                placeholder={text.streamNamePlaceholder}
                className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors"
              />
            </div>

            {/* 流地址 */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5 flex items-center justify-between">
                <span>{text.streamUrl} <span className="text-red-400">*</span></span>
                <button
                  onClick={() => setShowHistory(!showHistory)}
                  className="text-xs text-cyan-500 hover:text-cyan-400 transition-colors"
                >
                  {text.history} ({history.length})
                </button>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={streamUrl}
                  onChange={e => setStreamUrl(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && playStream()}
                  placeholder={text.streamUrlPlaceholder}
                  className="flex-1 px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors"
                />
                <button
                  onClick={copyUrl}
                  title={text.copy}
                  className="px-3 py-2 bg-secondary border border-border rounded-lg hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
                >
                  {copySuccess ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              {/* 流类型检测 */}
              {streamUrl && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{text.detectedType}:</span>
                  <span className={`text-xs px-2 py-0.5 rounded border ${getStreamTypeColor(detectStreamType(streamUrl))}`}>
                    {getStreamTypeLabel(detectStreamType(streamUrl))}
                  </span>
                </div>
              )}

              {/* 历史记录下拉 */}
              {showHistory && history.length > 0 && (
                <div className="mt-2 bg-secondary border border-border rounded-lg overflow-hidden">
                  {history.map((item, idx) => (
                    <div
                      key={idx}
                      className="px-3 py-2 hover:bg-accent transition-colors border-b border-border/50 last:border-0 flex items-center gap-2"
                    >
                      <button
                        onClick={() => selectFromHistory(item)}
                        className="flex-1 min-w-0 text-left text-sm flex items-center justify-between gap-2"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="truncate text-sm font-medium text-foreground">
                            {item.name || item.url}
                          </div>
                          {item.name && (
                            <div className="truncate font-mono text-xs text-muted-foreground mt-0.5">
                              {item.url}
                            </div>
                          )}
                        </div>
                        <span className={`text-xs px-1.5 py-0.5 rounded flex-shrink-0 ${getStreamTypeColor(item.type)}`}>
                          {getStreamTypeLabel(item.type)}
                        </span>
                      </button>
                      <button
                        onClick={() => deleteHistoryItem(item.url)}
                        title={text.deleteItem}
                        className="flex-shrink-0 p-1 text-muted-foreground hover:text-red-400 rounded transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="px-3 py-2 border-t border-border/50 flex justify-end">
                    <button
                      onClick={clearHistory}
                      className="text-xs text-red-400 hover:text-red-300 transition-colors"
                    >
                      {text.clearHistory}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 操作按钮 */}
            <div className="flex gap-3 pt-2">
              <button
                onClick={isPlaying ? stopStream : playStream}
                disabled={isLoading}
                className="flex-1 px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-cyan-950 font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <><Pause className="w-4 h-4" />{text.stop}</>
                ) : (
                  <><Play className="w-4 h-4" />{text.play}</>
                )}
              </button>
              <button
                onClick={refreshStream}
                disabled={!isPlaying || isLoading}
                title={text.refresh}
                className="px-4 py-2.5 bg-secondary border border-border hover:bg-accent text-foreground rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* 错误提示 */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-red-400 font-medium">{text.errorTitle}</p>
              <p className="text-red-300/80 text-sm mt-1">{error}</p>
            </div>
          </div>
        )}

        {/* 视频播放区 */}
        <div className="flex-1 min-h-[200px] bg-black rounded-xl border border-border overflow-hidden relative">
          <video
            ref={videoRef}
            className="w-full h-full object-contain"
            controls
            playsInline
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
          />

          {/* 播放前占位 */}
          {!isPlaying && !error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50">
              <Monitor className="w-16 h-16 text-cyan-500/30 mb-4" />
              <p className="text-muted-foreground text-center">
                {text.placeholder}
              </p>
              <p className="text-muted-foreground/60 text-sm text-center mt-1 max-w-md">
                {text.placeholderDesc}
              </p>
            </div>
          )}

          {/* 加载中 */}
          {isLoading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <div className="flex flex-col items-center gap-3">
                <RefreshCw className="w-8 h-8 text-cyan-500 animate-spin" />
                <p className="text-muted-foreground">{text.loading}</p>
              </div>
            </div>
          )}
        </div>

        {/* 播放信息 */}
        {isPlaying && (
          <div className="bg-card rounded-xl border border-border p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <span className={`text-xs px-2 py-1 rounded border ${getStreamTypeColor(streamType)}`}>
                  {getStreamTypeLabel(streamType)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {streamName || streamUrl}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {/* 音量 */}
                <button
                  onClick={toggleMute}
                  className="p-2 hover:bg-accent rounded-lg transition-colors"
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-muted-foreground" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-foreground" />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  className="w-24 accent-cyan-500"
                />
                <button
                  onClick={toggleFullscreen}
                  className="p-2 hover:bg-accent rounded-lg transition-colors"
                >
                  <Maximize className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}



function getTexts(lang: string) {
  const texts: Record<string, any> = {
    'zh-CN': {
      title: '流媒体播放器',
      subtitle: '支持 HLS / FLV / MP4 等多种流媒体格式',
      streamName: '流名称',
      optional: '可选',
      streamNamePlaceholder: '给这个流起个名字',
      streamUrl: '流地址',
      streamUrlPlaceholder: '输入流媒体地址，如 https://example.com/live/stream.m3u8',
      play: '开始播放',
      stop: '停止播放',
      refresh: '刷新',
      history: '历史记录',
      clearHistory: '清空历史',
      deleteItem: '删除',
      copy: '复制地址',
      detectedType: '检测到的格式',
      autoDetect: '自动检测',
      loading: '正在加载...',
      placeholder: '等待播放',
      placeholderDesc: '输入流地址后点击开始播放。支持 RTMP、HLS、FLV 等常见直播流格式。',
      errorTitle: '播放失败',
      errorUrlRequired: '请输入流地址',
      errorHlsNotSupported: '当前浏览器不支持 HLS 播放',
      errorFlvNotSupported: '当前浏览器不支持 FLV 播放',
      errorPlayback: '播放出错',
      errorProxy: '代理连接失败',
      errorCheckUrl: '请检查流地址是否正确且服务可达',
      errorProxyNotReady: 'RTMP 代理服务未就绪，无法播放 RTMP 流。请重启应用后再试。',
      supportedFormats: '支持的格式',
      formatNotice: '支持 RTMP / HLS / FLV / WS-FLV / MP4 等多种格式，RTMP 流通过服务端代理转封装播放。',
    },
    'en-US': {
      title: 'Stream Player',
      subtitle: 'Support RTMP / HLS / FLV / MP4 and more streaming formats',
      streamName: 'Stream Name',
      optional: 'Optional',
      streamNamePlaceholder: 'Name this stream',
      streamUrl: 'Stream URL',
      streamUrlPlaceholder: 'Enter stream URL, e.g. rtmp://example.com/live/stream',
      play: 'Play',
      stop: 'Stop',
      refresh: 'Refresh',
      history: 'History',
      clearHistory: 'Clear History',
      deleteItem: 'Delete',
      copy: 'Copy URL',
      detectedType: 'Detected Type',
      autoDetect: 'Auto Detect',
      loading: 'Loading...',
      placeholder: 'Ready to Play',
      placeholderDesc: 'Enter stream URL and click play. Supports RTMP, HLS, FLV and other common formats.',
      errorTitle: 'Playback Failed',
      errorUrlRequired: 'Please enter stream URL',
      errorHlsNotSupported: 'HLS playback is not supported in this browser',
      errorFlvNotSupported: 'FLV playback is not supported in this browser',
      errorPlayback: 'Playback error',
      errorProxy: 'Proxy connection failed',
      errorCheckUrl: 'Check that the stream URL is correct and reachable',
      errorProxyNotReady: 'RTMP proxy service is not ready. Please restart the app and try again.',
      supportedFormats: 'Supported Formats',
      formatNotice: 'Supports RTMP / HLS / FLV / WS-FLV / MP4 and more. RTMP streams are proxied on the server side.',
    },
  };
  return texts[lang] || texts['en-US'];
}
