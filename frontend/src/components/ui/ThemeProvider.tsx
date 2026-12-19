'use client';

import { useEffect, useState } from 'react';
import { getSiteSettings, parseThemeColors, themeCssVariables } from '@/services/api';
import type { ThemeColors } from '@/services/api';
import { useSiteSettingsPreview } from '@/contexts/SiteSettingsPreviewContext';

export default function ThemeProvider({ children, initialColors }: { children: React.ReactNode; initialColors?: ThemeColors | null }) {
  const [colors, setColors] = useState<ThemeColors | null>(initialColors || null);
  const preview = useSiteSettingsPreview();

  useEffect(() => {
    // Fetch latest colors client-side for freshness
    getSiteSettings().then((settings) => {
      const savedColors = parseThemeColors(settings.themeColors);
      if (savedColors) setColors(savedColors);
    }).catch(() => {});
  }, []);

  const activeColors = preview?.themeColors ?? colors;

  useEffect(() => {
    if (!activeColors) return;
    const root = document.documentElement;
    for (const [name, value] of Object.entries(themeCssVariables(activeColors))) {
      root.style.setProperty(name, value);
    }
  }, [activeColors]);

  return <>{children}</>;
}
