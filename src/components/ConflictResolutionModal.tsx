import React, { useState } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  GitFork,
  UploadCloud,
} from 'lucide-react';
import { useScrivStore } from '../store/useScrivStore';
import { ConflictResolutionStrategy } from '../types/scrivener';

function formatReadableTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * Step 5 Section 3.A: Smart Conflict Guard Modal ([동기화 충돌 감지])
 * Blocks destructive overwrites when Google Drive's `modifiedTime` is newer than
 * the cached `serverModifiedTime`, presenting 3 resolution choices.
 */
export const ConflictResolutionModal: React.FC = () => {
  const activeConflict = useScrivStore((s) => s.activeConflict);
  const resolveSyncConflict = useScrivStore((s) => s.resolveSyncConflict);
  const [resolving, setResolving] =
    useState<ConflictResolutionStrategy | null>(null);

  if (!activeConflict) return null;

  const handleResolve = async (strategy: ConflictResolutionStrategy) => {
    if (resolving) return;
    setResolving(strategy);
    try {
      await resolveSyncConflict(strategy);
    } finally {
      setResolving(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[var(--divider)] bg-[var(--surface-editor)] shadow-2xl sm:rounded-2xl">
        {/* Alert Header */}
        <div className="border-b border-[var(--divider)] bg-amber-500/[0.08] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="conflict-modal-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                동기화 충돌 감지 (Sync Guard)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                원고 유실 방지를 위해 자동 업로드를 일시 중지했습니다.
              </p>
            </div>
          </div>
        </div>

        {/* Conflict Details */}
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <div className="rounded-xl border border-[var(--divider)] bg-[var(--surface-library)] p-3.5 text-xs">
            <p className="font-semibold text-[var(--text-primary)]">
              대상 항목: {activeConflict.itemTitle}
            </p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
              {activeConflict.fileName}
            </p>

            <div className="mt-3 space-y-1.5 border-t border-[var(--divider)] pt-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  불러올 때 서버 시간
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {formatReadableTime(activeConflict.expectedServerModifiedTime)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  클라우드 최신 수정 (PC)
                </span>
                <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                  {formatReadableTime(activeConflict.remoteServerModifiedTime)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  내 로컬 수정 시간
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {formatReadableTime(activeConflict.localModifiedTime)}
                </span>
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            앱에서 문서를 불러온 이후 Google Drive의 파일이 다른 기기(예: Windows
            PC용 Scrivener)에서 수정되었습니다. 처리 방식을 선택해 주세요.
          </p>

          {/* 3 Resolution Choices */}
          <div className="space-y-2.5">
            {/* Option 1: Recommended Split Save */}
            <button
              type="button"
              disabled={resolving !== null}
              onClick={() => void handleResolve('split-save')}
              className="flex min-h-[60px] w-full items-start gap-3 rounded-xl border-2 border-[var(--accent)] bg-[var(--selection-bg)] p-3.5 text-left transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              <GitFork className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-[var(--accent)]">
                  안전하게 새 파일로 분리 저장 (권장)
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  바인더의 동일 위치에 &ldquo;원래제목 (모바일 사본_날짜)&rdquo; 새
                  문서(새 UUID)를 생성하여 PC 원고와 모바일 원고를 둘 다 100%
                  보존합니다.
                </span>
              </span>
            </button>

            {/* Option 2: Overwrite with Mobile Version */}
            <button
              type="button"
              disabled={resolving !== null}
              onClick={() => void handleResolve('overwrite-mobile')}
              className="flex min-h-[54px] w-full items-start gap-3 rounded-xl border border-[var(--divider)] bg-black/[0.02] p-3.5 text-left transition-colors hover:bg-black/[0.05] disabled:opacity-50 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
            >
              <UploadCloud className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  내 모바일 버전으로 덮어쓰기
                </span>
                <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                  클라우드 버전을 무시하고 현재 작성한 내용으로 강제 업로드합니다.
                </span>
              </span>
            </button>

            {/* Option 3: Load Cloud Version */}
            <button
              type="button"
              disabled={resolving !== null}
              onClick={() => void handleResolve('load-cloud')}
              className="flex min-h-[54px] w-full items-start gap-3 rounded-xl border border-[var(--divider)] bg-black/[0.02] p-3.5 text-left transition-colors hover:bg-black/[0.05] disabled:opacity-50 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
            >
              <CloudDownload className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  클라우드 버전 불러오기
                </span>
                <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                  현재 수정을 취소하고 PC에서 수정된 최신 내용을 불러옵니다.
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
