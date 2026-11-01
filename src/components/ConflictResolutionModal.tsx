import React, { useState } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  GitFork,
  UploadCloud,
} from 'lucide-react';
import { getIntlLocaleTag, useI18n } from '../lib/i18n';
import { useScrivStore } from '../store/useScrivStore';
import { AppLocale, ConflictResolutionStrategy } from '../types/scrivener';

function formatReadableTime(iso: string, locale: AppLocale): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString(getIntlLocaleTag(locale), {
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
  const { locale, t } = useI18n();
  const activeConflict = useScrivStore((s) => s.activeConflict);
  const storageKind = useScrivStore((s) => s.storageKind);
  const resolveSyncConflict = useScrivStore((s) => s.resolveSyncConflict);
  const [resolving, setResolving] =
    useState<ConflictResolutionStrategy | null>(null);

  if (!activeConflict) return null;

  const isDropboxConflict =
    activeConflict.provider === 'dropbox' || storageKind === 'dropbox';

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
      style={{
        paddingTop: 'max(0.75rem, var(--safe-area-top))',
        paddingLeft: 'var(--safe-area-left)',
        paddingRight: 'var(--safe-area-right)',
      }}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        style={{
          paddingBottom: 'var(--safe-area-bottom)',
        }}
        className="flex max-h-[calc(var(--app-height,100dvh)-1rem)] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[var(--divider)] bg-[var(--surface-editor)] shadow-2xl sm:max-h-[92vh] sm:rounded-2xl sm:!pb-0"
      >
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
                {t.conflict.title}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {t.conflict.subtitle}
              </p>
            </div>
          </div>
        </div>

        {/* Conflict Details */}
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <div className="rounded-xl border border-[var(--divider)] bg-[var(--surface-library)] p-3.5 text-xs">
            <p className="font-semibold text-[var(--text-primary)]">
              {t.conflict.targetItem(activeConflict.itemTitle)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
              {activeConflict.fileName}
            </p>

            <div className="mt-3 space-y-1.5 border-t border-[var(--divider)] pt-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t.conflict.baseServerTime}
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {formatReadableTime(
                    activeConflict.expectedServerModifiedTime,
                    locale
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  {t.conflict.latestCloudTime}
                </span>
                <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                  {formatReadableTime(
                    activeConflict.remoteServerModifiedTime,
                    locale
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t.conflict.myLocalTime}
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {formatReadableTime(
                    activeConflict.localModifiedTime,
                    locale
                  )}
                </span>
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {isDropboxConflict
              ? t.conflict.explanationDropbox
              : t.conflict.explanation}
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
                  {t.conflict.splitSaveTitle}
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {t.conflict.splitSaveDesc}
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
                  {t.conflict.overwriteMobileTitle}
                </span>
                <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                  {t.conflict.overwriteMobileDesc}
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
                  {t.conflict.loadCloudTitle}
                </span>
                <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                  {t.conflict.loadCloudDesc}
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
