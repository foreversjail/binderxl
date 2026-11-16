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
import { normalizeBinderTitle } from '../utils/treeUtils';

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
 * Smart Conflict Guard Modal ([동기화 충돌 감지])
 * Blocks destructive overwrites when remote cloud `modifiedTime` is newer than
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
  const normalizedTargetTitle = normalizeBinderTitle(
    activeConflict.itemTitle,
    undefined,
    locale
  );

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
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        style={{
          paddingBottom: 'var(--safe-area-bottom)',
        }}
        className="flex max-h-[calc(var(--app-height,100dvh)-1rem)] w-full max-w-md flex-col overflow-hidden rounded-t-xl border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--text-primary)] shadow-2xl sm:max-h-[92vh] sm:rounded-xl sm:!pb-0"
      >
        {/* Alert Header */}
        <div className="border-b border-[var(--divider)] bg-[var(--surface-sheets)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--divider)] bg-[var(--surface-editor)] text-[var(--accent)]">
              <AlertTriangle className="h-4 w-4" strokeWidth={1.6} />
            </span>
            <div>
              <h2
                id="conflict-modal-title"
                className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]"
              >
                {t.conflict.title}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t.conflict.subtitle}
              </p>
            </div>
          </div>
        </div>

        {/* Conflict Details */}
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div className="rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-3.5 text-xs">
            <p className="font-semibold text-[var(--text-primary)]">
              {t.conflict.targetItem(normalizedTargetTitle)}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
              {activeConflict.fileName}
            </p>

            <div className="mt-3 space-y-1.5 border-t border-[var(--divider)] pt-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t.conflict.baseServerTime}
                </span>
                <span className="text-[var(--text-secondary)]">
                  {formatReadableTime(
                    activeConflict.expectedServerModifiedTime,
                    locale
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--accent)]">
                  {t.conflict.latestCloudTime}
                </span>
                <span className="font-semibold text-[var(--accent)]">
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
                <span className="text-[var(--text-secondary)]">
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
          <div className="space-y-2">
            {/* Option 1: Recommended Split Save */}
            <button
              type="button"
              disabled={resolving !== null}
              onClick={() => void handleResolve('split-save')}
              className="flex min-h-[58px] w-full items-start gap-3 rounded-lg border border-[var(--accent)] bg-[var(--selection-bg)] p-3.5 text-left transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              <GitFork
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]"
                strokeWidth={1.6}
              />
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
              className="flex min-h-[52px] w-full items-start gap-3 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-3.5 text-left transition-colors hover:bg-[var(--binder-hover)] disabled:opacity-50"
            >
              <UploadCloud
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                strokeWidth={1.6}
              />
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
              className="flex min-h-[52px] w-full items-start gap-3 rounded-lg border border-[var(--divider)] bg-[var(--surface-sheets)] p-3.5 text-left transition-colors hover:bg-[var(--binder-hover)] disabled:opacity-50"
            >
              <CloudDownload
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                strokeWidth={1.6}
              />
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
