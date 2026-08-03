import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { toast } from 'sonner';
import { check as checkUpdate } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { useSettings } from './SettingsContext';

type UpdateInfo = NonNullable<Awaited<ReturnType<typeof checkUpdate>>>;

interface UpdateContextType {
  updateInfo: UpdateInfo | null;
  downloadPct: number | null;
  checking: boolean;
  /** 用户已忽略本次新版本提示（仅影响 AutoUpdater 的右下角卡片） */
  dismissed: boolean;
  /** 检查更新。silent=true 时不弹「已是最新/失败」toast（用于自动检查） */
  check: (silent?: boolean) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
  dismiss: () => void;
}

const UpdateContext = createContext<UpdateContextType | undefined>(undefined);

/**
 * 集中管理更新状态：自动检查、手动检查、下载安装进度。
 * AutoUpdater（右下角卡片）与 SettingsPanel（关于页徽章 + 内联卡片）共享同一份状态。
 */
export function UpdateProvider({ children }: { children: ReactNode }) {
  const { settings, t, loaded } = useSettings();
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const checkedRef = useRef(false);
  const downloadedBytesRef = useRef(0);
  const totalBytesRef = useRef(0);

  // 启动时按开关静默自动检查一次
  useEffect(() => {
    if (!loaded || !settings.autoCheckUpdate || checkedRef.current) return;
    checkedRef.current = true;
    checkUpdate()
      .then((u) => { if (u) setUpdateInfo(u); })
      .catch(() => { /* 静默失败 */ });
  }, [loaded, settings.autoCheckUpdate]);

  const check = useCallback(async (silent = false) => {
    if (checking) return;
    setChecking(true);
    try {
      const u = await checkUpdate();
      if (u) {
        setUpdateInfo(u);
        setDismissed(false);
      } else if (!silent) {
        toast.success(t.settingsUpToDate);
      }
    } catch {
      if (!silent) toast.error(t.settingsCheckUpdateFail);
    } finally {
      setChecking(false);
    }
  }, [checking, t]);

  const downloadAndInstall = useCallback(async () => {
    if (!updateInfo) return;
    setDownloadPct(0);
    downloadedBytesRef.current = 0;
    totalBytesRef.current = 0;
    try {
      await updateInfo.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          downloadedBytesRef.current = 0;
          totalBytesRef.current = event.data.contentLength || 0;
        } else if (event.event === 'Progress') {
          downloadedBytesRef.current += event.data.chunkLength;
          const total = totalBytesRef.current;
          if (total > 0) {
            const pct = Math.min(100, Math.floor((downloadedBytesRef.current / total) * 100));
            setDownloadPct((prev) => (prev === null || pct !== prev ? pct : prev));
          }
        } else if (event.event === 'Finished') {
          setDownloadPct(100);
        }
      });
      toast.info(t.settingsRestarting);
      await relaunch();
    } catch {
      toast.error(t.settingsCheckUpdateFail);
      setDownloadPct(null);
    }
  }, [updateInfo, t]);

  const dismiss = useCallback(() => setDismissed(true), []);

  return (
    <UpdateContext.Provider value={{ updateInfo, downloadPct, checking, dismissed, check, downloadAndInstall, dismiss }}>
      {children}
    </UpdateContext.Provider>
  );
}

export function useUpdate() {
  const ctx = useContext(UpdateContext);
  if (!ctx) throw new Error('useUpdate must be used within UpdateProvider');
  return ctx;
}
