import { useCallback, useRef } from 'react';
import type React from 'react';

interface LongPressOptions {
  delay?: number;
  moveThreshold?: number;
}

/**
 * Provides touch/pointer long-press detection (~480ms) while preserving normal
 * tap/click and vertical scrolling behavior on mobile devices.
 */
export function useLongPress(
  onLongPress: (e: React.TouchEvent | React.MouseEvent) => void,
  options: LongPressOptions = {}
) {
  const { delay = 480, moveThreshold = 10 } = options;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startCoordRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef(false);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return;
      triggeredRef.current = false;
      const touch = e.touches[0];
      startCoordRef.current = { x: touch.clientX, y: touch.clientY };

      clear();
      timerRef.current = setTimeout(() => {
        triggeredRef.current = true;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(12);
        }
        onLongPress(e);
      }, delay);
    },
    [clear, delay, onLongPress]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!startCoordRef.current || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = Math.abs(touch.clientX - startCoordRef.current.x);
      const dy = Math.abs(touch.clientY - startCoordRef.current.y);
      if (dx > moveThreshold || dy > moveThreshold) {
        clear();
      }
    },
    [clear, moveThreshold]
  );

  const onTouchEnd = useCallback(() => {
    clear();
  }, [clear]);

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggeredRef.current = true;
      onLongPress(e);
    },
    [onLongPress]
  );

  const consumeLongPressFlag = useCallback(() => {
    if (triggeredRef.current) {
      triggeredRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
      onContextMenu,
    },
    consumeLongPressFlag,
  };
}
