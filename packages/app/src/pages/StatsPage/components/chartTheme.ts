import { useEffect, useState } from 'react';

function readCssVar(styles: CSSStyleDeclaration | null, name: string, fallback: string) {
  if (!styles) {
    return fallback;
  }

  const value = styles.getPropertyValue(name).trim();
  return value || fallback;
}

export function readChartTheme() {
  const styles = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;

  return {
    tooltipBg: readCssVar(styles, '--app-surface-elevated', 'rgba(15, 23, 42, 0.88)'),
    tooltipText: readCssVar(styles, '--app-text-strong', '#f1f5f9'),
    legendText: readCssVar(styles, '--app-text-muted', '#64748b'),
    axisText: readCssVar(styles, '--app-text-body', '#334155'),
    axisMuted: readCssVar(styles, '--app-text-faint', '#94a3b8'),
    axisLine: readCssVar(styles, '--app-border-strong', '#e2e8f0'),
    splitLine: readCssVar(styles, '--app-border-color', '#f1f5f9'),
    shadowColor: 'rgba(0,0,0,0.2)',
    radarSplitAreaStart: readCssVar(styles, '--app-surface-soft', 'rgba(241,245,249,0.6)'),
    radarSplitAreaEnd: readCssVar(styles, '--app-surface', 'rgba(255,255,255,0.6)'),
    strongText: readCssVar(styles, '--app-text-strong', '#111827'),
  };
}

export type ChartTheme = ReturnType<typeof readChartTheme>;

export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState<ChartTheme>(() => readChartTheme());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const updateTheme = () => {
      setTheme(readChartTheme());
    };

    updateTheme();
    media.addEventListener('change', updateTheme);
    return () => {
      media.removeEventListener('change', updateTheme);
    };
  }, []);

  return theme;
}
