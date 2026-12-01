const DEFAULT_VIEWPORT_CONTENT =
  'viewport-fit=cover, width=device-width, initial-scale=1.0, minimum-scale=1.0';

function getViewportMeta(): HTMLMetaElement | null {
  return document.querySelector('meta[name="viewport"]');
}

function applyAdaptiveViewport(designMinWidth: number) {
  const meta = getViewportMeta();
  if (!meta) {
    return;
  }

  // Always reset to device-width before measuring so clientWidth reflects unscaled CSS px.
  if (meta.getAttribute('content') !== DEFAULT_VIEWPORT_CONTENT) {
    meta.setAttribute('content', DEFAULT_VIEWPORT_CONTENT);
  }

  const baseWidth = document.documentElement.clientWidth || window.innerWidth;
  if (!baseWidth || baseWidth >= designMinWidth) {
    document.documentElement.style.setProperty('--app-viewport-scale', '1');
    return;
  }

  const scale = Math.max(0.75, Math.min(1, baseWidth / designMinWidth));
  const scaleText = scale.toFixed(4);
  meta.setAttribute(
    'content',
    `viewport-fit=cover, width=${designMinWidth}, initial-scale=${scaleText}, minimum-scale=${scaleText}, maximum-scale=${scaleText}, user-scalable=no`,
  );
  document.documentElement.style.setProperty('--app-viewport-scale', scaleText);
}

/**
 * 在窄屏手机（如 6.3 英寸 / 360dp 宽的 Android 设备）上按比例缩放整个视口，
 * 自动等比缩小字号与间距，避免单行文本换行导致的排版错乱。
 */
export function initAdaptiveViewport(designMinWidth = 400): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  applyAdaptiveViewport(designMinWidth);

  let timerId: number | null = null;
  const handleOrientationChange = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
    timerId = window.setTimeout(() => {
      timerId = null;
      applyAdaptiveViewport(designMinWidth);
    }, 120);
  };

  window.addEventListener('orientationchange', handleOrientationChange);
  return () => {
    window.removeEventListener('orientationchange', handleOrientationChange);
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
  };
}
