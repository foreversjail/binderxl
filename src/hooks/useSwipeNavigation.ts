import { useCallback, useRef, useState } from 'react';
import type React from 'react';
import { MobilePane } from '../types/scrivener';

const PANE_ORDER: MobilePane[] = ['library', 'sheets', 'editor'];

interface SwipeNavigationArgs {
  activePane: MobilePane;
  onChangePane: (pane: MobilePane) => void;
  disabled?: boolean;
}

/**
 * Implements smooth horizontal swipe navigation across the 3 Ulysses panes
 * (Library <-> Sheet List <-> Editor) on mobile touchscreens.
 */
export function useSwipeNavigation({
  activePane,
  onChangePane,
  disabled = false,
}: SwipeNavigationArgs) {
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startRef = useRef<{
    x: number;
    y: number;
    time: number;
    axis: 'none' | 'x' | 'y';
  } | null>(null);

  const activeIndex = PANE_ORDER.indexOf(activePane);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (disabled || e.touches.length !== 1) return;
      const touch = e.touches[0];
      startRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        time: Date.now(),
        axis: 'none',
      };
    },
    [disabled]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (disabled || !startRef.current || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startRef.current.x;
      const dy = touch.clientY - startRef.current.y;

      if (startRef.current.axis === 'none') {
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.3) {
          startRef.current.axis = 'x';
          setIsDragging(true);
        } else {
          startRef.current.axis = 'y';
          return;
        }
      }

      if (startRef.current.axis !== 'x') return;

      // Apply subtle resistance at the leftmost and rightmost boundaries
      const atLeftBoundary = activeIndex === 0 && dx > 0;
      const atRightBoundary = activeIndex === PANE_ORDER.length - 1 && dx < 0;
      const dampedDx = atLeftBoundary || atRightBoundary ? dx * 0.22 : dx;

      setDragOffsetPx(dampedDx);
    },
    [activeIndex, disabled]
  );

  const finishGesture = useCallback(() => {
    if (!startRef.current) return;
    const elapsed = Math.max(1, Date.now() - startRef.current.time);
    const velocity = dragOffsetPx / elapsed; // px per ms
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 380;
    const distanceThreshold = Math.min(96, screenWidth * 0.24);

    if (startRef.current.axis === 'x') {
      if (
        (dragOffsetPx > distanceThreshold || velocity > 0.45) &&
        activeIndex > 0
      ) {
        onChangePane(PANE_ORDER[activeIndex - 1]);
      } else if (
        (dragOffsetPx < -distanceThreshold || velocity < -0.45) &&
        activeIndex < PANE_ORDER.length - 1
      ) {
        onChangePane(PANE_ORDER[activeIndex + 1]);
      }
    }

    startRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);
  }, [activeIndex, dragOffsetPx, onChangePane]);

  return {
    activeIndex,
    dragOffsetPx,
    isDragging,
    swipeHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: finishGesture,
      onTouchCancel: finishGesture,
    },
  };
}
