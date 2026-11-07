import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export type DropRelativePosition = 'before' | 'after';

export interface ActiveDragState {
  draggedUuid: string;
  parentKey: string;
  overUuid: string | null;
  position: DropRelativePosition;
  clientX: number;
  clientY: number;
  label: string;
}

export interface UsePressDragReorderOptions {
  onReorder: (
    draggedUuid: string,
    targetUuid: string,
    position: DropRelativePosition
  ) => void;
  /**
   * Optional stationary long-press callback (e.g. Pane 1 inline folder rename).
   * If the user continues holding and starts dragging during the same press,
   * `onCancelLongPressHold` is invoked and the gesture seamlessly transitions to drag.
   */
  onLongPressHold?: (uuid: string) => void;
  onCancelLongPressHold?: () => void;
  touchDragHoldMs?: number;
  longPressRenameMs?: number;
  scrollCancelThresholdPx?: number;
  dragStartThresholdPx?: number;
}

interface ItemDragConfig {
  uuid: string;
  parentKey: string;
  label: string;
  disabled?: boolean;
}

type SessionPhase = 'pressing' | 'armed' | 'rename-triggered' | 'dragging';

interface PressSession {
  pointerKind: 'touch' | 'mouse';
  uuid: string;
  parentKey: string;
  label: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  phase: SessionPhase;
  overUuid: string | null;
  position: DropRelativePosition;
  dragArmTimer: ReturnType<typeof setTimeout> | null;
  renameTimer: ReturnType<typeof setTimeout> | null;
}

function isInteractiveChild(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest('button, input, textarea, select, a, [data-no-drag="true"]')
  );
}

function resolveDropTarget(
  container: HTMLElement | null,
  parentKey: string,
  draggedUuid: string,
  clientX: number,
  clientY: number
): { overUuid: string | null; position: DropRelativePosition } {
  const root: ParentNode = container ?? document;
  const allNodes = Array.from(
    root.querySelectorAll<HTMLElement>('[data-drag-uuid]')
  );
  const unlockedSiblings = allNodes.filter(
    (el) =>
      el.getAttribute('data-drag-parent') === parentKey &&
      el.getAttribute('data-drag-locked') !== 'true'
  );

  const draggedIdx = unlockedSiblings.findIndex(
    (el) => el.getAttribute('data-drag-uuid') === draggedUuid
  );
  if (draggedIdx === -1 || unlockedSiblings.length <= 1) {
    return { overUuid: null, position: 'before' };
  }

  const measured = unlockedSiblings.map((el) => ({
    uuid: el.getAttribute('data-drag-uuid') ?? '',
    rect: el.getBoundingClientRect(),
  }));

  const hasLayoutRects = measured.some((m) => m.rect.height > 0);
  if (!hasLayoutRects) {
    const elAtPoint =
      typeof document.elementFromPoint === 'function'
        ? document
            .elementFromPoint(clientX, clientY)
            ?.closest<HTMLElement>('[data-drag-uuid]')
        : null;
    if (elAtPoint) {
      const hitUuid = elAtPoint.getAttribute('data-drag-uuid');
      const overIdx = measured.findIndex((m) => m.uuid === hitUuid);
      if (overIdx !== -1 && overIdx !== draggedIdx) {
        return {
          overUuid: measured[overIdx].uuid,
          position: overIdx > draggedIdx ? 'after' : 'before',
        };
      }
    }
    return { overUuid: null, position: 'before' };
  }

  const first = measured[0];
  const last = measured[measured.length - 1];

  if (clientY < first.rect.top) {
    return draggedIdx > 0
      ? { overUuid: first.uuid, position: 'before' }
      : { overUuid: null, position: 'before' };
  }

  if (clientY > last.rect.bottom) {
    return draggedIdx < measured.length - 1
      ? { overUuid: last.uuid, position: 'after' }
      : { overUuid: null, position: 'after' };
  }

  let overIdx = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < measured.length; i += 1) {
    const { top, bottom } = measured[i].rect;
    const dist =
      clientY < top ? top - clientY : clientY > bottom ? clientY - bottom : 0;
    if (dist < bestDistance) {
      bestDistance = dist;
      overIdx = i;
    }
  }

  if (overIdx === draggedIdx) {
    return { overUuid: null, position: 'before' };
  }

  if (overIdx === draggedIdx + 1) {
    const threshold =
      measured[overIdx].rect.top + measured[overIdx].rect.height * 0.2;
    return clientY >= threshold
      ? { overUuid: measured[overIdx].uuid, position: 'after' }
      : { overUuid: null, position: 'after' };
  }

  if (overIdx === draggedIdx - 1) {
    const threshold =
      measured[overIdx].rect.bottom - measured[overIdx].rect.height * 0.2;
    return clientY <= threshold
      ? { overUuid: measured[overIdx].uuid, position: 'before' }
      : { overUuid: null, position: 'before' };
  }

  const midY =
    measured[overIdx].rect.top + measured[overIdx].rect.height / 2;
  return {
    overUuid: measured[overIdx].uuid,
    position: clientY < midY ? 'before' : 'after',
  };
}

function autoScrollContainerNearEdges(
  container: HTMLElement | null,
  clientY: number
) {
  if (!container) return;
  const rect = container.getBoundingClientRect();
  if (rect.height <= 0) return;
  const edgeZone = 44;
  if (clientY < rect.top + edgeZone) {
    container.scrollTop -= 8;
  } else if (clientY > rect.bottom - edgeZone) {
    container.scrollTop += 8;
  }
}

export function usePressDragReorder({
  onReorder,
  onLongPressHold,
  onCancelLongPressHold,
  touchDragHoldMs = 220,
  longPressRenameMs = 480,
  scrollCancelThresholdPx = 10,
  dragStartThresholdPx = 6,
}: UsePressDragReorderOptions) {
  const containerRef = useRef<HTMLElement | null>(null);
  const sessionRef = useRef<PressSession | null>(null);
  const lastTouchTimeRef = useRef(0);
  const suppressClickUntilRef = useRef(0);

  const onReorderRef = useRef(onReorder);
  const onLongPressHoldRef = useRef(onLongPressHold);
  const onCancelLongPressHoldRef = useRef(onCancelLongPressHold);

  onReorderRef.current = onReorder;
  onLongPressHoldRef.current = onLongPressHold;
  onCancelLongPressHoldRef.current = onCancelLongPressHold;

  const [armedUuid, setArmedUuid] = useState<string | null>(null);
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);

  const clearSessionTimers = useCallback((session: PressSession | null) => {
    if (!session) return;
    if (session.dragArmTimer) {
      clearTimeout(session.dragArmTimer);
      session.dragArmTimer = null;
    }
    if (session.renameTimer) {
      clearTimeout(session.renameTimer);
      session.renameTimer = null;
    }
  }, []);

  const resetBodyDragStyles = useCallback(() => {
    if (typeof document !== 'undefined') {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    }
  }, []);

  const cleanupSession = useCallback(() => {
    clearSessionTimers(sessionRef.current);
    sessionRef.current = null;
    setArmedUuid(null);
    setDragState(null);
    resetBodyDragStyles();
  }, [clearSessionTimers, resetBodyDragStyles]);

  const enterDraggingPhase = useCallback(
    (session: PressSession, clientX: number, clientY: number) => {
      if (session.renameTimer) {
        clearTimeout(session.renameTimer);
        session.renameTimer = null;
      }
      if (session.dragArmTimer) {
        clearTimeout(session.dragArmTimer);
        session.dragArmTimer = null;
      }
      if (session.phase === 'rename-triggered') {
        onCancelLongPressHoldRef.current?.();
      }
      session.phase = 'dragging';
      setArmedUuid(null);
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
      }

      const target = resolveDropTarget(
        containerRef.current,
        session.parentKey,
        session.uuid,
        clientX,
        clientY
      );
      session.overUuid = target.overUuid;
      session.position = target.position;

      setDragState({
        draggedUuid: session.uuid,
        parentKey: session.parentKey,
        overUuid: target.overUuid,
        position: target.position,
        clientX,
        clientY,
        label: session.label,
      });
    },
    []
  );

  const handleMovePoint = useCallback(
    (clientX: number, clientY: number, rawEvent: TouchEvent | MouseEvent) => {
      const session = sessionRef.current;
      if (!session) return;

      session.lastX = clientX;
      session.lastY = clientY;
      const dx = clientX - session.startX;
      const dy = clientY - session.startY;
      const dist = Math.hypot(dx, dy);

      if (session.pointerKind === 'touch') {
        if (session.phase === 'pressing') {
          if (dist > scrollCancelThresholdPx) {
            // Let native scroll proceed without interference
            cleanupSession();
          }
          return;
        }

        if (session.phase === 'armed' || session.phase === 'rename-triggered') {
          if (rawEvent.cancelable) {
            rawEvent.preventDefault();
          }
          const moveThreshold =
            session.phase === 'rename-triggered'
              ? Math.max(dragStartThresholdPx, 8)
              : dragStartThresholdPx;
          if (dist >= moveThreshold) {
            enterDraggingPhase(session, clientX, clientY);
          }
          return;
        }
      } else {
        // Mouse pointer: immediate drag once pointer moves past dragStartThresholdPx
        if (
          session.phase === 'pressing' ||
          session.phase === 'armed' ||
          session.phase === 'rename-triggered'
        ) {
          const moveThreshold =
            session.phase === 'rename-triggered'
              ? Math.max(dragStartThresholdPx, 8)
              : dragStartThresholdPx;
          if (dist >= moveThreshold) {
            enterDraggingPhase(session, clientX, clientY);
          }
          return;
        }
      }

      if (session.phase === 'dragging') {
        if (rawEvent.cancelable) {
          rawEvent.preventDefault();
        }
        autoScrollContainerNearEdges(containerRef.current, clientY);
        const target = resolveDropTarget(
          containerRef.current,
          session.parentKey,
          session.uuid,
          clientX,
          clientY
        );
        session.overUuid = target.overUuid;
        session.position = target.position;
        setDragState({
          draggedUuid: session.uuid,
          parentKey: session.parentKey,
          overUuid: target.overUuid,
          position: target.position,
          clientX,
          clientY,
          label: session.label,
        });
      }
    },
    [
      cleanupSession,
      dragStartThresholdPx,
      enterDraggingPhase,
      scrollCancelThresholdPx,
    ]
  );

  const finishSession = useCallback(
    (cancelled: boolean) => {
      const session = sessionRef.current;
      if (!session) return;

      const { phase, uuid, overUuid, position } = session;
      clearSessionTimers(session);
      sessionRef.current = null;
      setArmedUuid(null);
      setDragState(null);
      resetBodyDragStyles();

      if (!cancelled && phase === 'dragging') {
        suppressClickUntilRef.current = Date.now() + 450;
        if (overUuid && overUuid !== uuid) {
          onReorderRef.current(uuid, overUuid, position);
        }
      } else if (!cancelled && phase === 'rename-triggered') {
        suppressClickUntilRef.current = Date.now() + 450;
        // Re-focus & select inside touchend/mouseup gesture so mobile soft keyboard opens
        if (typeof document !== 'undefined') {
          const activeInput = document.querySelector<HTMLInputElement>(
            '[data-inline-rename-input="true"]'
          );
          if (activeInput) {
            activeInput.focus();
            activeInput.select();
          }
        }
      }
    },
    [clearSessionTimers, resetBodyDragStyles]
  );

  useEffect(() => {
    const onTouchMove = (e: TouchEvent) => {
      if (!sessionRef.current || sessionRef.current.pointerKind !== 'touch') {
        return;
      }
      if (e.touches.length !== 1) {
        finishSession(true);
        return;
      }
      const touch = e.touches[0];
      handleMovePoint(touch.clientX, touch.clientY, e);
    };

    const onTouchEnd = () => {
      if (!sessionRef.current || sessionRef.current.pointerKind !== 'touch') {
        return;
      }
      lastTouchTimeRef.current = Date.now();
      finishSession(false);
    };

    const onTouchCancel = () => {
      if (!sessionRef.current || sessionRef.current.pointerKind !== 'touch') {
        return;
      }
      lastTouchTimeRef.current = Date.now();
      finishSession(true);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!sessionRef.current || sessionRef.current.pointerKind !== 'mouse') {
        return;
      }
      handleMovePoint(e.clientX, e.clientY, e);
    };

    const onMouseUp = () => {
      if (!sessionRef.current || sessionRef.current.pointerKind !== 'mouse') {
        return;
      }
      finishSession(false);
    };

    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchCancel);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      resetBodyDragStyles();
    };
  }, [finishSession, handleMovePoint, resetBodyDragStyles]);

  const startSession = useCallback(
    (
      pointerKind: 'touch' | 'mouse',
      config: ItemDragConfig,
      clientX: number,
      clientY: number
    ) => {
      cleanupSession();

      const session: PressSession = {
        pointerKind,
        uuid: config.uuid,
        parentKey: config.parentKey,
        label: config.label,
        startX: clientX,
        startY: clientY,
        lastX: clientX,
        lastY: clientY,
        phase: pointerKind === 'mouse' ? 'armed' : 'pressing',
        overUuid: null,
        position: 'before',
        dragArmTimer: null,
        renameTimer: null,
      };

      if (pointerKind === 'touch') {
        session.dragArmTimer = setTimeout(() => {
          if (sessionRef.current !== session || session.phase !== 'pressing') {
            return;
          }
          session.phase = 'armed';
          setArmedUuid(config.uuid);
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(10);
          }
        }, touchDragHoldMs);
      }

      if (onLongPressHoldRef.current) {
        session.renameTimer = setTimeout(() => {
          if (
            sessionRef.current !== session ||
            (session.phase !== 'pressing' && session.phase !== 'armed')
          ) {
            return;
          }
          session.phase = 'rename-triggered';
          setArmedUuid(null);
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(12);
          }
          onLongPressHoldRef.current?.(config.uuid);
        }, longPressRenameMs);
      }

      sessionRef.current = session;
    },
    [cleanupSession, longPressRenameMs, touchDragHoldMs]
  );

  const getItemDragProps = useCallback(
    (config: ItemDragConfig) => {
      const { uuid, parentKey, disabled = false } = config;

      return {
        'data-drag-uuid': uuid,
        'data-drag-parent': parentKey,
        'data-drag-locked': disabled ? 'true' : undefined,
        onTouchStart: (e: React.TouchEvent) => {
          if (disabled || e.touches.length !== 1 || isInteractiveChild(e.target)) {
            return;
          }
          lastTouchTimeRef.current = Date.now();
          const touch = e.touches[0];
          startSession('touch', config, touch.clientX, touch.clientY);
        },
        onMouseDown: (e: React.MouseEvent) => {
          if (
            disabled ||
            e.button !== 0 ||
            isInteractiveChild(e.target) ||
            Date.now() - lastTouchTimeRef.current < 600
          ) {
            return;
          }
          startSession('mouse', config, e.clientX, e.clientY);
        },
        onContextMenu: (e: React.MouseEvent) => {
          if (disabled || isInteractiveChild(e.target)) return;
          // Prevent unwanted browser/OS context menu during touch hold / drag
          e.preventDefault();
        },
      };
    },
    [startSession]
  );

  const consumeInteractionClick = useCallback(() => {
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return true;
    }
    return false;
  }, []);

  return {
    containerRef,
    armedUuid,
    dragState,
    getItemDragProps,
    consumeInteractionClick,
  };
}
