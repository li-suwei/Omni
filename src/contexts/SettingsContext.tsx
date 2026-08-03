

import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { Language, translations } from '@/lib/i18n';
import type { Translation } from '@/lib/i18n';
import { storage } from '@/lib/storage';

export type Theme = 'dark' | 'light' | 'auto' | 'midnight';
export type FontSize = 'small' | 'medium' | 'large';

export interface Settings {
  language: Language;
  theme: Theme;
  fontSize: FontSize;
  autoSave: boolean;
  pageSize: number;
  autoDetectLanguage: boolean;
  autoCheckUpdate: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  language: 'zh-CN',
  theme: 'dark',
  fontSize: 'medium',
  autoSave: true,
  pageSize: 500,
  autoDetectLanguage: true,
  autoCheckUpdate: true,
};

const STORAGE_KEY = 'toolbox_settings';

interface SettingsContextType {
  settings: Settings;
  t: Translation;
  loaded: boolean;
  updateSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export function detectLanguage(): Language {
  if (typeof window === 'undefined') return 'zh-CN';
  const lang = navigator.language;
  const supported: Language[] = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP'];
  if (supported.includes(lang as Language)) return lang as Language;
  const prefix = lang.split('-')[0];
  const prefixMap: Record<string, Language> = {
    zh: 'zh-CN',
    en: 'en-US',
    ja: 'ja-JP',
  };
  if (prefixMap[prefix]) return prefixMap[prefix];
  return 'en-US';
}

function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  // midnight 基于暗色渲染：保留 .dark 以复用所有 dark: 变体与 .dark 作用域样式，
  // 再叠加 .midnight 覆盖色板变量。
  let effective: 'dark' | 'light';
  if (theme === 'auto') {
    effective = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } else if (theme === 'midnight') {
    effective = 'dark';
  } else {
    effective = theme;
  }
  root.classList.toggle('dark', effective === 'dark');
  root.classList.toggle('light', effective === 'light');
  root.classList.toggle('midnight', theme === 'midnight');
  // 设置 data-theme 属性作为备用
  root.setAttribute('data-theme', theme);
}

function applyFontSize(size: FontSize) {
  if (typeof document === 'undefined') return;
  const sizeMap: Record<FontSize, string> = {
    small: '13px',
    medium: '15px',
    large: '17px',
  };
  document.documentElement.style.fontSize = sizeMap[size];
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [t, setT] = useState<Translation>(translations['zh-CN']);
  const [loaded, setLoaded] = useState(false);

  // 初始化：从存储读取
  useEffect(() => {
    const init = async () => {
      try {
        const saved = await storage.getJSON<Partial<Settings>>(STORAGE_KEY);
        if (saved) {
          const merged = { ...DEFAULT_SETTINGS, ...saved };
          setSettings(merged);
          setT(translations[merged.language]);
        } else {
          // 首次使用：根据开关决定是否自动检测系统语言
          const lang = DEFAULT_SETTINGS.autoDetectLanguage ? detectLanguage() : DEFAULT_SETTINGS.language;
          const initSettings = { ...DEFAULT_SETTINGS, language: lang };
          setSettings(initSettings);
          setT(translations[lang]);
        }
      } catch {
        // 忽略错误，使用默认值
      }
      setLoaded(true);
    };
    init();
  }, []);

  // 应用主题和字体大小
  useEffect(() => {
    if (!loaded) return;
    applyTheme(settings.theme);
    applyFontSize(settings.fontSize);
  }, [settings.theme, settings.fontSize, loaded]);

  // 监听系统主题变化（auto 模式）
  useEffect(() => {
    if (settings.theme !== 'auto') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('auto');
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [settings.theme]);

  const updateSetting = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings(prev => {
      const next = { ...prev, [key]: value };
      storage.setJSON(STORAGE_KEY, next).catch(() => {});
      return next;
    });
    if (key === 'language') {
      setT(translations[value as Language]);
    }
    // 主题和字体大小立即生效
    if (key === 'theme') {
      applyTheme(value as Theme);
    }
    if (key === 'fontSize') {
      applyFontSize(value as FontSize);
    }
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    setT(translations[DEFAULT_SETTINGS.language]);
    storage.remove(STORAGE_KEY).catch(() => {});
    // 立即应用默认设置
    applyTheme(DEFAULT_SETTINGS.theme);
    applyFontSize(DEFAULT_SETTINGS.fontSize);
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, t, loaded, updateSetting, resetSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used within SettingsProvider');
  }
  return context;
}
