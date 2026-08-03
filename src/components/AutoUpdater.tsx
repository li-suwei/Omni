import { Download, X } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useUpdate } from '@/contexts/UpdateContext';

/**
 * 启动自动检查的右下角提示卡片（状态来自 UpdateContext，与「关于」页共享）。
 * 发现新版本时显示，可关闭、可下载安装，下载进度条就在卡片内。不弹模态框。
 */
export function AutoUpdater() {
  const { t } = useSettings();
  const { updateInfo, downloadPct, dismissed, downloadAndInstall, dismiss } = useUpdate();

  if (!updateInfo || dismissed) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[320px] rounded-xl border border-border bg-card shadow-2xl animate-in fade-in-0 slide-in-from-bottom-3 duration-300">
      {/* 头部 */}
      <div className="flex items-start justify-between gap-2 px-3.5 pt-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-primary">
          <Download className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">{t.settingsNewVersionAvailable.replace('{version}', updateInfo.version)}</span>
        </div>
        {downloadPct === null && (
          <button
            onClick={dismiss}
            aria-label={t.close}
            className="w-6 h-6 -mt-0.5 -mr-0.5 rounded-md text-muted-foreground/70 grid place-items-center transition-all hover:text-foreground hover:bg-accent flex-shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 更新说明 */}
      {updateInfo.body && (
        <div className="mt-2 mx-3.5 max-h-28 overflow-auto text-[11.5px] whitespace-pre-wrap font-mono text-muted-foreground rounded-lg bg-secondary/60 p-2.5 border border-border/60 [scrollbar-width:thin]">
          {updateInfo.body}
        </div>
      )}

      {/* 下载中：进度条；否则：下载按钮 */}
      {downloadPct !== null ? (
        <div className="px-3.5 pb-3.5 pt-3">
          <div className="flex items-center justify-between mb-1.5 text-[11px] text-muted-foreground">
            <span>{t.settingsDownloading.replace('{pct}', String(downloadPct))}</span>
            <span className="font-mono text-primary">{downloadPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden border border-border">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-150 ease-out"
              style={{ width: `${downloadPct}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="px-3.5 pb-3.5 pt-3">
          <button
            onClick={downloadAndInstall}
            className="w-full flex items-center justify-center gap-2 p-2 rounded-[10px] bg-primary text-primary-foreground text-[13px] font-semibold transition-all hover:bg-primary/90"
          >
            <Download className="w-[15px] h-[15px]" />
            {t.settingsDownloadInstall}
          </button>
        </div>
      )}
    </div>
  );
}
