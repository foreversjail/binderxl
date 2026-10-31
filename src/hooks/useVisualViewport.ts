import { useEffect, useState } from 'react';

interface ViewportMetrics {
  height: number;
  offsetTop: number;
  isKeyboardOpen: boolean;
}

/**
 * Synchronizes CSS custom properties (--app-height, --vv-offset-top) with the
 * browser/WebView VisualViewport API so Android virtual keyboards resize the
 * editor cleanly without breaking fixed headers or pushing content off-screen.
 */
export function useVisualViewport(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => ({
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
    offsetTop: 0,
    isKeyboardOpen: false,
  }));

  useEffect(() => {
    const updateViewport = () => {
      const vv = window.visualViewport;
      const layoutHeight = window.innerHeight;
      const visibleHeight = vv ? Math.round(vv.height) : layoutHeight;
      const offsetTop = vv ? Math.round(vv.offsetTop) : 0;
      const isKeyboardOpen = layoutHeight - visibleHeight > 120;

      document.documentElement.style.setProperty(
        '--app-height',
        `${visibleHeight}px`
      );
      document.documentElement.style.setProperty(
        '--vv-offset-top',
        `${offsetTop}px`
      );

      setMetrics((prev) => {
        if (
          prev.height === visibleHeight &&
          prev.offsetTop === offsetTop &&
          prev.isKeyboardOpen === isKeyboardOpen
        ) {
          return prev;
        }
        return { height: visibleHeight, offsetTop, isKeyboardOpen };
      });
    };

    updateViewport();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', updateViewport);
      vv.addEventListener('scroll', updateViewport);
    }
    window.addEventListener('resize', updateViewport);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', updateViewport);
        vv.removeEventListener('scroll', updateViewport);
      }
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  return metrics;
}
