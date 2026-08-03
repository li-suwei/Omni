import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { save, open as openDialog } from '@tauri-apps/plugin-dialog';
import { writeTextFile, readTextFile } from '@tauri-apps/plugin-fs';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getVersion } from '@tauri-apps/api/app';
import {
  X, Globe, Palette, Database, Info, Type, Download, Upload,
  RefreshCw, MessageSquare, FileText, Settings as SettingsIcon,
} from 'lucide-react';
import { useSettings, detectLanguage } from '@/contexts/SettingsContext';
import { useUpdate } from '@/contexts/UpdateContext';
import type { Language, Theme, FontSize } from '@/lib/i18n';
import { storage } from '@/lib/storage';
import type { AppBackup } from '@/lib/storage';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import iconUrl from '../../src-tauri/icons/icon.png';

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
}

type Tab = 'general' | 'appearance' | 'data' | 'about';

const languages: { value: Language; label: string; flag: string }[] = [
  { value: 'zh-CN', label: '简体中文', flag: '🇨🇳' },
  { value: 'zh-TW', label: '繁體中文', flag: '🇹🇼' },
  { value: 'en-US', label: 'English', flag: '🇺🇸' },
  { value: 'ja-JP', label: '日本語', flag: '🇯🇵' },
];

interface ThemeOption {
  value: Theme;
  nameKey: keyof ThemeLabels;
  metaKey: keyof ThemeLabels;
  swatch: React.ReactNode;
}

interface ThemeLabels {
  lightName: string; lightMeta: string;
  darkName: string; darkMeta: string;
  midnightName: string; midnightMeta: string;
  autoName: string; autoMeta: string;
}

const fontSizes: { value: FontSize; label: string }[] = [
  { value: 'small', label: '小' },
  { value: 'medium', label: '中' },
  { value: 'large', label: '大' },
];

const APP_VERSION = '1.0.0';

export function SettingsPanel({ open, onClose }: SettingsPanelProps) {
  const { settings, updateSetting, t } = useSettings();
  const { updateInfo, downloadPct, checking, dismissed, check, downloadAndInstall, dismiss } = useUpdate();
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const [pendingBackup, setPendingBackup] = useState<AppBackup | null>(null);

  // 版本号
  const [appVersion, setAppVersion] = useState(APP_VERSION);

  // 防止背景滚动
  useEffect(() => {
    if (open) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  // 读取 Tauri 包版本用于"关于"页展示
  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => setAppVersion(APP_VERSION));
  }, []);

  // ESC 关闭
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    if (open) window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  // 将内容区高度锁定为「关于」页的自然高度：其它标签超出则内部滚动（滚动条隐藏）
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const measurerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = measurerRef.current;
      if (el) setContentHeight(el.scrollHeight);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const later = window.setTimeout(measure, 400); // 等图标加载后再测一次
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(later);
      window.removeEventListener('resize', measure);
    };
  }, [open, t]);

  if (!open) return null;

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: t.settingsNavGeneral, icon: <SettingsIcon className="w-[17px] h-[17px]" /> },
    { id: 'appearance', label: t.settingsNavAppearance, icon: <Palette className="w-[17px] h-[17px]" /> },
    { id: 'data', label: t.settingsNavData, icon: <Database className="w-[17px] h-[17px]" /> },
    { id: 'about', label: t.settingsNavAbout, icon: <Info className="w-[17px] h-[17px]" /> },
  ];

  const titles: Record<Tab, [string, string]> = {
    general: [t.settingsGeneral, t.settingsGeneralDesc],
    appearance: [t.settingsAppearance, t.settingsAppearanceDesc],
    data: [t.settingsData, t.settingsDataDesc],
    about: [t.settingsAbout, t.settingsAboutDesc],
  };

  const themeLabels: ThemeLabels = {
    lightName: t.themeLight, lightMeta: t.themeLightMeta,
    darkName: t.themeDark, darkMeta: t.themeDarkMeta,
    midnightName: t.themeMidnight, midnightMeta: t.themeMidnightMeta,
    autoName: t.themeAuto, autoMeta: t.themeAutoMeta,
  };

  const themes: ThemeOption[] = [
    {
      value: 'light',
      nameKey: 'lightName', metaKey: 'lightMeta',
      swatch: (
        <div className="h-11 rounded-md border border-border flex overflow-hidden" style={{ background: '#f6f7f9' }}>
          <i className="flex-1" style={{ background: '#fff', borderRight: '1px solid #e5e7eb' }} />
          <i className="flex-1" style={{ background: '#eef2f7' }} />
        </div>
      ),
    },
    {
      value: 'dark',
      nameKey: 'darkName', metaKey: 'darkMeta',
      swatch: (
        <div className="h-11 rounded-md border border-border flex overflow-hidden" style={{ background: '#0f141d' }}>
          <i className="flex-1" style={{ background: '#1a2230', borderRight: '1px solid #222b3b' }} />
          <i className="flex-1" style={{ background: '#141a25' }} />
        </div>
      ),
    },
    {
      value: 'midnight',
      nameKey: 'midnightName', metaKey: 'midnightMeta',
      swatch: (
        <div className="h-11 rounded-md border border-border flex overflow-hidden" style={{ background: '#0a0e16' }}>
          <i className="flex-1" style={{ background: '#0f141d', borderRight: '1px solid #222b3b' }} />
          <i className="flex-1" style={{ background: '#141a25' }} />
        </div>
      ),
    },
    {
      value: 'auto',
      nameKey: 'autoName', metaKey: 'autoMeta',
      swatch: (
        <div className="h-11 rounded-md border border-border" style={{ background: 'linear-gradient(90deg,#fff 50%,#0f141d 50%)' }} />
      ),
    },
  ];

  // 自动检测语言开关
  const handleAutoDetectToggle = (next: boolean) => {
    updateSetting('autoDetectLanguage', next);
    if (next) {
      const detected = detectLanguage();
      updateSetting('language', detected);
    }
  };

  // 导出全部数据（设置 + 连接 + 分组 + 历史 + 偏好）
  const handleExport = async () => {
    try {
      const path = await save({
        defaultPath: 'omni-backup.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!path) return;
      const backup = await storage.exportAll();
      await writeTextFile(path, JSON.stringify(backup, null, 2));
      toast.success(t.settingsExportSuccess);
    } catch {
      toast.error(t.settingsImportFail);
    }
  };

  // 导入：选文件 → 校验 → 弹确认框
  const handleImport = async () => {
    try {
      const path = await openDialog({
        multiple: false,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!path || typeof path !== 'string') return;
      const text = await readTextFile(path);
      const data = JSON.parse(text) as AppBackup;
      if (data.app !== 'omni-devtools' || data.schemaVersion !== 1 || !data.kv || !data.tables) {
        toast.error(t.settingsImportFail);
        return;
      }
      setPendingBackup(data);
    } catch {
      toast.error(t.settingsImportFail);
    }
  };

  // 确认覆盖并导入
  const confirmImport = async () => {
    if (!pendingBackup) return;
    try {
      await storage.importAll(pendingBackup);
      setPendingBackup(null);
      toast.success(t.settingsImportSuccess);
      // 重新加载以让各 Context 从 SQLite 重新拉取数据
      window.location.reload();
    } catch {
      toast.error(t.settingsImportFail);
    }
  };

  // 关于页预留功能
  // 用系统默认浏览器打开外链
  const openExternal = (url: string) => {
    openUrl(url).catch(() => toast.error(t.error));
  };

  const renderAbout = () => (
    <div className="animate-in fade-in-0 duration-200">
      <div className="text-center pt-2 pb-[18px]">
        <img src={iconUrl} alt="Omni" className="w-[60px] h-[60px] mx-auto mb-3.5 rounded-2xl object-cover shadow-[0_10px_30px_-8px_rgba(0,0,0,0.5)]" />
        <h3 className="text-lg font-bold text-foreground">{t.appName} DevTools</h3>
        <p className="text-[12.5px] text-muted-foreground mt-1">{t.settingsAboutTagline}</p>
      </div>
      <div className="bg-secondary border border-border rounded-xl px-1 py-1.5">
        <div className="flex justify-between items-center px-3.5 py-2.5 text-[13px]">
          <span className="text-muted-foreground">{t.version}</span>
          <div className="flex items-center gap-2">
            <span className="text-foreground font-mono">{appVersion}</span>
            {updateInfo ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                {t.settingsUpdateAvailable}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {t.settingsUpToDate}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 发现新版本：内联卡片，不再弹窗 */}
      {updateInfo && !dismissed && (
        <div className="mt-3 rounded-xl border border-primary/40 bg-primary/[0.06] p-3.5 animate-in fade-in-0 slide-in-from-bottom-1 duration-200">
          <div className="flex items-start justify-between gap-2">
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
          {updateInfo.body && (
            <div className="mt-2 max-h-32 overflow-auto text-[11.5px] whitespace-pre-wrap font-mono text-muted-foreground rounded-lg bg-secondary/60 p-2.5 border border-border/60 [scrollbar-width:thin]">
              {updateInfo.body}
            </div>
          )}
          {downloadPct !== null ? (
            <div className="mt-3">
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
            <button
              onClick={downloadAndInstall}
              className="mt-3 w-full flex items-center justify-center gap-2 p-2 rounded-[10px] bg-primary text-primary-foreground text-[13px] font-semibold transition-all hover:bg-primary/90"
            >
              <Download className="w-[15px] h-[15px]" />
              {t.settingsDownloadInstall}
            </button>
          )}
        </div>
      )}
      <div className="flex gap-2.5 mt-4">
        <button
          onClick={() => check()}
          disabled={checking}
          className="flex-1 flex items-center justify-center gap-2 p-2.5 rounded-[10px] bg-secondary border border-border text-foreground text-[13px] font-medium transition-all hover:border-primary/35 hover:text-primary disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-[15px] h-[15px] ${checking ? 'animate-spin' : ''}`} />
          {t.settingsCheckUpdate}
        </button>
        <button
          onClick={() => openExternal('https://github.com/li-suwei/omni/issues')}
          className="flex-1 flex items-center justify-center gap-2 p-2.5 rounded-[10px] bg-secondary border border-border text-foreground text-[13px] font-medium transition-all hover:border-primary/35 hover:text-primary"
        >
          <MessageSquare className="w-[15px] h-[15px]" />
          {t.settingsFeedback}
        </button>
        <button
          onClick={() => openExternal('https://github.com/li-suwei/omni/blob/master/README.md')}
          className="flex-1 flex items-center justify-center gap-2 p-2.5 rounded-[10px] bg-secondary border border-border text-foreground text-[13px] font-medium transition-all hover:border-primary/35 hover:text-primary"
        >
          <FileText className="w-[15px] h-[15px]" />
          {t.settingsDocs}
        </button>
      </div>
      <div className="text-center text-[11px] text-muted-foreground/60 mt-[18px]">{t.settingsCopyright}</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* 遮罩 */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in-0"
        onClick={onClose}
      />

      {/* 面板 */}
      <div
        className="relative grid grid-cols-[200px_1fr] w-full max-w-[720px] max-h-[88vh] bg-card rounded-[18px] shadow-2xl border border-border overflow-hidden animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 duration-200"
      >
        {/* 侧边导航 */}
        <aside className="flex flex-col gap-1 p-[18px_12px] bg-gradient-to-b from-white/[0.015] to-transparent">
          <div className="flex items-center gap-2.5 px-2.5 pt-1.5 pb-4">
            <img src={iconUrl} alt="Omni" className="w-[30px] h-[30px] rounded-[9px] object-cover shadow-[0_4px_14px_-4px_rgba(34,211,238,0.6)]" />
            <div>
              <div className="font-semibold text-sm tracking-[0.02em] text-foreground">{t.appName}</div>
              <div className="text-[11px] text-muted-foreground/60 mt-px">v{appVersion}</div>
            </div>
          </div>

          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-[11px] px-[11px] py-2 rounded-[10px] text-[13.5px] font-medium border transition-all ${
                activeTab === tab.id
                  ? 'text-primary bg-primary/10 border-primary/35'
                  : 'text-muted-foreground border-transparent hover:text-foreground hover:bg-accent'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </aside>

        {/* 主区域 */}
        <main className="flex flex-col min-h-0">
          <header data-tauri-drag-region className="flex items-center justify-between px-6 pt-[18px] pb-4 select-none">
            <div data-tauri-drag-region>
              <h2 className="text-base font-semibold tracking-[0.01em] text-foreground">{titles[activeTab][0]}</h2>
              <div className="text-xs text-muted-foreground mt-[3px]">{titles[activeTab][1]}</div>
            </div>
            <button
              onClick={onClose}
              aria-label={t.close}
              className="w-8 h-8 rounded-[9px] border border-transparent bg-transparent text-muted-foreground grid place-items-center transition-all hover:text-foreground hover:bg-accent hover:border-border"
            >
              <X className="w-[17px] h-[17px]" />
            </button>
          </header>

          <div
            className="relative px-6 pt-[22px] pb-[26px] overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            style={contentHeight ? { height: `${contentHeight}px` } : undefined}
          >
            {/* 隐藏测量层：用于锁定「关于」页的自然高度 */}
            <div
              ref={measurerRef}
              aria-hidden
              className="absolute left-0 right-0 top-0 px-6 pt-[22px] pb-[26px] invisible pointer-events-none"
            >
              {renderAbout()}
            </div>
            {/* 通用 */}
            {activeTab === 'general' && (
              <div className="space-y-[22px] animate-in fade-in-0 duration-200">
                <div>
                  <div className="flex items-center gap-2 mb-[7px] text-[13px] font-semibold text-foreground">
                    <Globe className="w-[15px] h-[15px] text-primary" />
                    {t.settingsLanguage}
                  </div>
                  <Select
                    value={settings.language}
                    onValueChange={(value) => updateSetting('language', value as Language)}
                  >
                    <SelectTrigger className="w-full h-10 bg-secondary border-border rounded-[10px] text-[13px] text-foreground transition-colors hover:border-primary/35 focus-visible:border-primary/40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent
                      position="popper"
                      side="bottom"
                      align="start"
                      className="rounded-[10px] border-border bg-popover shadow-lg w-(--radix-select-trigger-width)"
                    >
                      {languages.map((lang) => (
                        <SelectItem key={lang.value} value={lang.value} className="cursor-pointer rounded-md text-[13px]">
                          <span className="mr-2 text-[15px]">{lang.flag}</span>
                          {lang.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="mt-2 text-xs text-muted-foreground/70 leading-relaxed">{t.settingsLanguageDesc}</p>
                </div>

                <div>
                  <div className="flex items-center justify-between px-[14px] py-3 bg-secondary border border-border rounded-[11px]">
                    <div>
                      <div className="text-[13px] font-semibold text-foreground">{t.settingsAutoDetectLanguage}</div>
                      <div className="text-xs text-muted-foreground/70 mt-0.5">{t.settingsAutoDetectLanguageDesc}</div>
                    </div>
                    <button
                      role="switch"
                      aria-checked={settings.autoDetectLanguage}
                      onClick={() => handleAutoDetectToggle(!settings.autoDetectLanguage)}
                      className={`relative w-10 h-[22px] rounded-full border transition-all flex-shrink-0 ${
                        settings.autoDetectLanguage
                          ? 'bg-primary/10 border-primary/35'
                          : 'bg-accent border-border'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full transition-all ${
                          settings.autoDetectLanguage
                            ? 'left-5 bg-primary shadow-[0_0_8px_-1px_var(--primary)]'
                            : 'left-0.5 bg-muted-foreground'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between px-[14px] py-3 bg-secondary border border-border rounded-[11px]">
                    <div>
                      <div className="text-[13px] font-semibold text-foreground">{t.settingsAutoCheckUpdate}</div>
                      <div className="text-xs text-muted-foreground/70 mt-0.5">{t.settingsAutoCheckUpdateDesc}</div>
                    </div>
                    <button
                      role="switch"
                      aria-checked={settings.autoCheckUpdate}
                      onClick={() => updateSetting('autoCheckUpdate', !settings.autoCheckUpdate)}
                      className={`relative w-10 h-[22px] rounded-full border transition-all flex-shrink-0 ${
                        settings.autoCheckUpdate
                          ? 'bg-primary/10 border-primary/35'
                          : 'bg-accent border-border'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full transition-all ${
                          settings.autoCheckUpdate
                            ? 'left-5 bg-primary shadow-[0_0_8px_-1px_var(--primary)]'
                            : 'left-0.5 bg-muted-foreground'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 外观 */}
            {activeTab === 'appearance' && (
              <div className="space-y-[22px] animate-in fade-in-0 duration-200">
                <div>
                  <div className="flex items-center gap-2 mb-[7px] text-[13px] font-semibold text-foreground">
                    <Palette className="w-[15px] h-[15px] text-primary" />
                    {t.settingsTheme}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {themes.map((theme) => (
                      <button
                        key={theme.value}
                        onClick={() => updateSetting('theme', theme.value)}
                        className={`relative rounded-[11px] p-2.5 border bg-secondary transition-all hover:-translate-y-px ${
                          settings.theme === theme.value
                            ? 'border-primary bg-primary/10'
                            : 'border-border hover:border-primary/35'
                        }`}
                      >
                        {theme.swatch}
                        <div className="text-[12.5px] font-semibold mt-2 text-foreground">{themeLabels[theme.nameKey]}</div>
                        <div className="text-[11px] text-muted-foreground/70 mt-px">{themeLabels[theme.metaKey]}</div>
                        {settings.theme === theme.value && (
                          <span className="absolute top-2 right-2 w-4 h-4 rounded-full bg-primary shadow-[0_0_0_3px_var(--card),0_0_0_4px_var(--primary)]" />
                        )}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground/70 leading-relaxed">{t.settingsThemeDesc}</p>
                </div>

                <div>
                  <div className="flex items-center gap-2 mb-[7px] text-[13px] font-semibold text-foreground">
                    <Type className="w-[15px] h-[15px] text-primary" />
                    {t.settingsFontSize}
                  </div>
                  <div className="flex w-full bg-secondary border border-border rounded-[10px] p-[3px] gap-0.5">
                    {fontSizes.map((size) => (
                      <button
                        key={size.value}
                        onClick={() => updateSetting('fontSize', size.value)}
                        className={`flex-1 py-[7px] px-4 rounded-[7px] text-[13px] font-medium transition-all text-center ${
                          settings.fontSize === size.value
                            ? 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/35'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {size.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground/70 leading-relaxed">{t.settingsFontSizeDesc}</p>
                </div>
              </div>
            )}

            {/* 数据 */}
            {activeTab === 'data' && (
              <div className="space-y-[22px] animate-in fade-in-0 duration-200">
                <div>
                  <div className="flex items-center gap-2 mb-2 text-[13px] font-semibold text-foreground">
                    <Download className="w-[15px] h-[15px] text-primary" />
                    {t.settingsExportConfig}
                  </div>
                  <p className="text-xs text-muted-foreground/70 mb-2.5 leading-relaxed">{t.settingsExportConfigDesc}</p>
                  <button
                    onClick={handleExport}
                    className="flex items-center justify-center gap-2 w-full p-2.5 rounded-[10px] bg-primary/10 border border-primary/35 text-primary text-[13px] font-semibold transition-all hover:bg-primary/[0.18]"
                  >
                    <Download className="w-[15px] h-[15px]" />
                    {t.settingsExportFile}
                  </button>
                </div>

                <div>
                  <div className="flex items-center gap-2 mb-2 text-[13px] font-semibold text-foreground">
                    <Upload className="w-[15px] h-[15px] text-primary" />
                    {t.settingsImportConfig}
                  </div>
                  <p className="text-xs text-muted-foreground/70 mb-2.5 leading-relaxed">{t.settingsImportConfigDesc}</p>
                  <button
                    onClick={handleImport}
                    className="flex items-center justify-center gap-2 w-full p-2.5 rounded-[10px] bg-secondary border border-border text-foreground text-[13px] font-semibold transition-all hover:border-primary/35 hover:text-primary"
                  >
                    <Upload className="w-[15px] h-[15px]" />
                    {t.settingsImportFile}
                  </button>
                </div>
              </div>
            )}

            {/* 关于 */}
            {activeTab === 'about' && renderAbout()}
          </div>
        </main>
      </div>

      {/* 导入覆盖确认 */}
      <AlertDialog open={pendingBackup !== null} onOpenChange={(open: boolean) => { if (!open) setPendingBackup(null); }}>
        <AlertDialogContent data-tauri-drag-region>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.settingsImportConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.settingsImportConfirmDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmImport} className="bg-red-500 hover:bg-red-600 text-white">
              {t.settingsImportConfirmOk}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
