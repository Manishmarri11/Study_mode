import { useEffect } from 'react';
import type { Settings } from '../lib/schema';

/** Applies theme preset, light/dark/system mode and text scale to the document root. */
export function useTheme(theme: Settings['theme'] | undefined): void {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme?.preset ?? 'calm';
    root.dataset.mode = theme?.mode ?? 'system';
    root.style.setProperty('--text-scale', String(theme?.textScale ?? 1));
  }, [theme?.preset, theme?.mode, theme?.textScale]);
}
