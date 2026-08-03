import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Square, X, Copy } from 'lucide-react';

// 应用图标 A：四宫格（对角实心 + 对角描边），Omni = 多工具合一
function AppIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <rect x="2" y="2" width="9" height="9" rx="2.2" fill="currentColor" stroke="none" />
      <rect x="13" y="2" width="9" height="9" rx="2.2" stroke="currentColor" strokeWidth="2" />
      <rect x="2" y="13" width="9" height="9" rx="2.2" stroke="currentColor" strokeWidth="2" />
      <rect x="13" y="13" width="9" height="9" rx="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

// 自绘标题栏：替代原生 decorations，用 bg-background 跟随主题（含深海）。
// data-tauri-drag-region 让整条可拖动；按钮不带该属性，点击不会触发拖动。
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    win.isMaximized().then(setMaximized).catch(() => {});
    win.onResized(() => { win.isMaximized().then(setMaximized).catch(() => {}); }).then(u => { unlisten = u; }).catch(() => {});
    return () => { unlisten?.(); };
  }, []);

  const minimize = () => { getCurrentWindow().minimize().catch(() => {}); };
  const toggleMax = () => { getCurrentWindow().toggleMaximize().catch(() => {}); };
  const close = () => { getCurrentWindow().close().catch(() => {}); };

  return (
    <div data-tauri-drag-region className="flex items-center justify-between h-9 px-3 bg-background select-none shrink-0 z-50">
      <div data-tauri-drag-region className="flex items-center gap-2 text-sm font-medium text-foreground">
        <AppIcon className="w-4 h-4 text-teal-500" />
        <span>Omni</span>
      </div>
      <div className="flex items-center -mr-3">
        <button onClick={minimize} className="w-11 h-9 flex items-center justify-center hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer" aria-label="最小化">
          <Minus className="w-4 h-4" />
        </button>
        <button onClick={toggleMax} className="w-11 h-9 flex items-center justify-center hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer" aria-label="最大化/还原">
          {maximized ? <Copy className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
        </button>
        <button onClick={close} className="w-11 h-9 flex items-center justify-center hover:bg-red-500 hover:text-white text-muted-foreground transition-colors cursor-pointer" aria-label="关闭">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
