

import { useSettings } from '@/contexts/SettingsContext';
import type { Translation } from '@/lib/i18n';

/**
 * 全局翻译 Hook
 * 所有需要多语言的组件都通过这个 Hook 获取翻译文案，
 * 这样语言切换时所有组件都会自动重新渲染。
 *
 * 使用方式：
 *   const { t } = useTranslation();
 *   console.log(t.dashboard.title);
 */
export function useTranslation(): { t: Translation } {
  const { t } = useSettings();
  return { t };
}
