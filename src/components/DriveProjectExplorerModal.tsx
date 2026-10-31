import React, { useState } from 'react';
import {
  Check,
  FolderOpen,
  FolderSearch,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  isRealGoogleClientIdConfigured,
  loadSavedGoogleClientId,
  loadSavedGoogleClientSecret,
  saveGoogleOAuthCredentials,
} from '../lib/drive';
import { useScrivStore } from '../store/useScrivStore';
import { GoogleDriveLogoIcon } from './LibraryPane';

/**
 * Step 7 Section 3 & Section 5: Commercial Two-Card Project Launcher & Switcher Modal
 * Presents two intuitive large cards on first launch or project switch:
 *  1) [Google Drive 연결하기] — One-click built-in PKCE + Deep Link / Loopback OAuth & cloud `.scriv` list
 *  2) [기기 내부의 .scriv 폴더 열기] — Direct local storage `.scriv` folder picker & recent local projects
 */
export const DriveProjectExplorerModal: React.FC = () => {
  const isOpen = useScrivStore((s) => s.isProjectExplorerOpen);
  const setOpen = useScrivStore((s) => s.setProjectExplorerOpen);
  const storageKind = useScrivStore((s) => s.storageKind);
  const localProjectRoot = useScrivStore((s) => s.localProjectRoot);
  const recentLocalProjects = useScrivStore((s) => s.recentLocalProjects);
  const isOAuthPending = useScrivStore((s) => s.isOAuthPending);

  const driveStatus = useScrivStore((s) => s.driveStatus);
  const driveMapping = useScrivStore((s) => s.driveMapping);
  const lastBackupScrivxName = useScrivStore((s) => s.lastBackupScrivxName);
  const availableDriveProjects = useScrivStore((s) => s.availableDriveProjects);
  const isLoadingDriveProjects = useScrivStore((s) => s.isLoadingDriveProjects);

  const startOneClickGoogleLogin = useScrivStore(
    (s) => s.startOneClickGoogleLogin
  );
  const setOAuthClientId = useScrivStore((s) => s.setOAuthClientId);
  const disconnectGoogleDrive = useScrivStore((s) => s.disconnectGoogleDrive);
  const refreshDriveProjectList = useScrivStore(
    (s) => s.refreshDriveProjectList
  );
  const openDriveProject = useScrivStore((s) => s.openDriveProject);
  const pickAndOpenLocalFolder = useScrivStore((s) => s.pickAndOpenLocalFolder);
  const openLocalFolderByPath = useScrivStore((s) => s.openLocalFolderByPath);
  const removeRecentLocalProjectItem = useScrivStore(
    (s) => s.removeRecentLocalProjectItem
  );

  const [actionError, setActionError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [isPickingLocal, setIsPickingLocal] = useState(false);
  const [showAuthKeySetup, setShowAuthKeySetup] = useState(false);
  const [authClientIdDraft, setAuthClientIdDraft] = useState('');
  const [authClientSecretDraft, setAuthClientSecretDraft] = useState('');

  if (!isOpen) return null;

  const openAuthKeySetupForm = () => {
    const currentId = isRealGoogleClientIdConfigured()
      ? loadSavedGoogleClientId()
      : '';
    setAuthClientIdDraft(currentId);
    setAuthClientSecretDraft(loadSavedGoogleClientSecret());
    setShowAuthKeySetup(true);
  };

  const handleOneClickGoogleSignIn = async () => {
    setActionError(null);
    if (!isRealGoogleClientIdConfigured()) {
      openAuthKeySetupForm();
      setActionError(
        'APK 빌드 시 인증 키(GitHub Secrets)가 포함되지 않았습니다. 아래에 Google Cloud 데스크톱 앱 클라이언트 ID와 보안 비밀번호를 한 번만 입력하면 기기에 저장되어 바로 로그인 창이 열립니다.'
      );
      return;
    }
    try {
      await startOneClickGoogleLogin();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Google OAuth 로그인 창을 열지 못했습니다.'
      );
    }
  };

  const handleSaveAuthKeysAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const trimmedId = authClientIdDraft.trim();
    const trimmedSecret = authClientSecretDraft.trim();
    if (!trimmedId) {
      setActionError('클라이언트 ID를 입력해 주세요.');
      return;
    }
    saveGoogleOAuthCredentials({
      clientId: trimmedId,
      clientSecret: trimmedSecret,
    });
    setOAuthClientId(trimmedId);
    setShowAuthKeySetup(false);
    try {
      await startOneClickGoogleLogin();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Google OAuth 로그인 창을 열지 못했습니다.'
      );
    }
  };

  const handleCancelOAuthPending = () => {
    setActionError(null);
    useScrivStore.setState({ isOAuthPending: false });
  };

  const handleSelectCloudProject = async (folder: {
    id: string;
    name: string;
  }) => {
    setActionError(null);
    setOpeningId(folder.id);
    try {
      await openDriveProject(folder);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : '클라우드 프로젝트 열기에 실패했습니다.'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handlePickLocalFolder = async () => {
    setActionError(null);
    setIsPickingLocal(true);
    try {
      await pickAndOpenLocalFolder();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : '기기 내부 .scriv 폴더를 열지 못했습니다.'
      );
    } finally {
      setIsPickingLocal(false);
    }
  };

  const handleReopenRecentLocal = async (path: string) => {
    setActionError(null);
    setOpeningId(path);
    try {
      await openLocalFolderByPath(path);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : '최근 로컬 프로젝트를 다시 열지 못했습니다.'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const mappedUuidCount = driveMapping
    ? Object.keys(driveMapping.dataFoldersByUuid).length
    : 0;
  const visibleError = actionError || driveStatus.errorMessage;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="프로젝트 열기 및 저장소 전환"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-[var(--surface-editor)] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--divider)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FolderSearch className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Scrivener 프로젝트 열기 · 저장소 선택
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Google Drive 클라우드 동기화 또는 내 기기 내부 .scriv 폴더 직접 열기
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="프로젝트 탐색기 닫기"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body: Two Intuitive Large Cards (Step 7 Section 5) */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {visibleError && (
            <div className="rounded-xl bg-rose-500/10 px-4 py-3 text-xs font-medium leading-relaxed text-rose-600 dark:text-rose-400">
              {visibleError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* ==============================================================
                CARD 1: [Google Drive 연결하기]
               ============================================================== */}
            <section
              data-testid="launcher-card-gdrive"
              className={`flex flex-col justify-between rounded-2xl border p-5 transition-all ${
                storageKind === 'gdrive' && (driveStatus.connected || driveMapping)
                  ? 'border-[var(--accent)]/60 bg-[var(--surface-library)] shadow-sm'
                  : 'border-[var(--divider)] bg-[var(--surface-library)]/70'
              }`}
            >
              <div className="space-y-4">
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-black/5 dark:bg-white/10">
                      <GoogleDriveLogoIcon className="h-6 w-6" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        Google Drive 연결하기
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                        원클릭 OAuth 로그인 및 클라우드 .scriv 목록 불러오기
                      </p>
                    </div>
                  </div>
                  {storageKind === 'gdrive' && driveStatus.connected && (
                    <span className="shrink-0 rounded-full bg-[var(--selection-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      클라우드 활성
                    </span>
                  )}
                </div>

                {/* One-Click PKCE Google Sign-In & Account Status */}
                <div className="space-y-2.5 rounded-xl border border-[var(--divider)] bg-[var(--surface-editor)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {driveStatus.connected
                          ? driveStatus.email ?? 'Google 계정 연결됨'
                          : 'Google 계정 미연결'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                        {driveStatus.connected
                          ? 'OAuth 2.0 PKCE + 자동 토큰 갱신(Silent Refresh) 활성'
                          : '시스템 기본 브라우저로 안전하게 로그인합니다'}
                      </p>
                    </div>

                    {driveStatus.connected && (
                      <button
                        type="button"
                        onClick={disconnectGoogleDrive}
                        className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-black/[0.05] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.09] dark:bg-white/[0.08]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>로그아웃</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isOAuthPending}
                    onClick={() => void handleOneClickGoogleSignIn()}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                      <GoogleDriveLogoIcon className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      {isOAuthPending
                        ? '브라우저 승인 대기 중...'
                        : 'Google 계정으로 계속하기'}
                    </span>
                  </button>

                  {!driveStatus.connected && !isOAuthPending && (
                    <button
                      type="button"
                      onClick={() => {
                        if (showAuthKeySetup) {
                          setShowAuthKeySetup(false);
                        } else {
                          openAuthKeySetupForm();
                        }
                      }}
                      className="flex min-h-[32px] w-full items-center justify-center gap-1 rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
                    >
                      <KeyRound className="h-3 w-3" />
                      <span>
                        {showAuthKeySetup
                          ? '인증 키 입력란 닫기'
                          : '인증 키 직접 입력 · 변경'}
                      </span>
                    </button>
                  )}

                  {showAuthKeySetup && (
                    <form
                      onSubmit={(e) => void handleSaveAuthKeysAndLogin(e)}
                      className="space-y-2 rounded-xl border border-[var(--divider)] bg-[var(--surface-library)] p-3"
                    >
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        Google Cloud Console에서 발급한 <strong>데스크톱 앱</strong> 유형의
                        클라이언트 ID와 보안 비밀번호를 입력하면 기기에 영구 저장됩니다.
                      </p>
                      <input
                        type="text"
                        value={authClientIdDraft}
                        onChange={(e) => setAuthClientIdDraft(e.target.value)}
                        placeholder="클라이언트 ID 붙여넣기 (예: 1234567890-abcdef...)"
                        aria-label="클라우드 클라이언트 ID"
                        className="select-text min-h-[40px] w-full rounded-lg bg-[var(--surface-editor)] px-3 font-mono text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                      />
                      <input
                        type="password"
                        value={authClientSecretDraft}
                        onChange={(e) => setAuthClientSecretDraft(e.target.value)}
                        placeholder="보안 비밀번호 (예: GOCSPX-...)"
                        aria-label="클라우드 클라이언트 보안 비밀번호"
                        className="select-text min-h-[40px] w-full rounded-lg bg-[var(--surface-editor)] px-3 font-mono text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--divider)] focus:ring-[var(--accent)]"
                      />
                      <div className="flex gap-2 pt-0.5">
                        <button
                          type="submit"
                          className="flex min-h-[40px] flex-1 items-center justify-center rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:opacity-90"
                        >
                          저장 후 로그인 창 열기
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAuthKeySetup(false)}
                          className="flex min-h-[40px] items-center justify-center rounded-lg bg-black/[0.05] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-black/[0.08] dark:bg-white/[0.08]"
                        >
                          취소
                        </button>
                      </div>
                    </form>
                  )}

                  {isOAuthPending && (
                    <button
                      type="button"
                      onClick={handleCancelOAuthPending}
                      className="flex min-h-[34px] w-full items-center justify-center rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.05]"
                    >
                      브라우저 창을 닫으셨나요? 승인 대기 취소
                    </button>
                  )}
                </div>

                {/* Cloud .scriv Folder List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      클라우드 .scriv 목록
                    </span>
                    <button
                      type="button"
                      disabled={!driveStatus.connected || isLoadingDriveProjects}
                      onClick={() => void refreshDriveProjectList()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs text-[var(--accent)] hover:bg-[var(--selection-bg)] disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          isLoadingDriveProjects ? 'animate-spin' : ''
                        }`}
                      />
                      <span>새로고침</span>
                    </button>
                  </div>

                  {!driveStatus.connected ? (
                    <p className="rounded-xl bg-black/[0.025] px-3.5 py-5 text-center text-xs text-[var(--text-muted)] dark:bg-white/[0.03]">
                      위 버튼을 눌러 Google 계정을 연결하면 내 드라이브의 .scriv
                      프로젝트가 표시됩니다.
                    </p>
                  ) : availableDriveProjects.length === 0 &&
                    !isLoadingDriveProjects ? (
                    <p className="rounded-xl bg-black/[0.025] px-3.5 py-5 text-center text-xs text-[var(--text-muted)] dark:bg-white/[0.03]">
                      검색된 클라우드 .scriv 프로젝트가 없습니다.
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                      {availableDriveProjects.map((proj) => {
                        const isCurrent =
                          storageKind === 'gdrive' &&
                          driveMapping?.projectFolderId === proj.id;
                        const isOpening = openingId === proj.id;

                        return (
                          <button
                            key={proj.id}
                            type="button"
                            disabled={openingId !== null}
                            onClick={() => void handleSelectCloudProject(proj)}
                            className={`flex min-h-[52px] w-full items-center justify-between rounded-xl border p-3 text-left transition-all ${
                              isCurrent
                                ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                                : 'border-[var(--divider)] bg-[var(--surface-editor)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                            }`}
                          >
                            <span className="min-w-0 flex-1 pr-2">
                              <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                                {proj.name}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-[var(--text-muted)]">
                                {new Date(proj.modifiedTime).toLocaleString(
                                  'ko-KR'
                                )}
                              </span>
                            </span>
                            {isOpening ? (
                              <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                            ) : isCurrent ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-white">
                                <Check className="h-3 w-3" />
                                열림
                              </span>
                            ) : (
                              <span className="shrink-0 text-xs font-semibold text-[var(--accent)]">
                                열기
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* ==============================================================
                CARD 2: [기기 내부의 .scriv 폴더 열기]
               ============================================================== */}
            <section
              data-testid="launcher-card-local"
              className={`flex flex-col justify-between rounded-2xl border p-5 transition-all ${
                storageKind === 'local'
                  ? 'border-[var(--accent)]/60 bg-[var(--surface-library)] shadow-sm'
                  : 'border-[var(--divider)] bg-[var(--surface-library)]/70'
              }`}
            >
              <div className="space-y-4">
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--selection-bg)] text-[var(--accent)] shadow-sm">
                      <Smartphone className="h-6 w-6" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        기기 내부의 .scriv 폴더 열기
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                        로그인 없이 오프라인 기기 저장소에서 즉시 작업 시작
                      </p>
                    </div>
                  </div>
                  {storageKind === 'local' && (
                    <span className="shrink-0 rounded-full bg-[var(--selection-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      로컬 활성
                    </span>
                  )}
                </div>

                {/* Direct Folder Picker Action */}
                <div className="space-y-2.5 rounded-xl border border-[var(--divider)] bg-[var(--surface-editor)] p-3.5">
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    스마트폰 내부 저장소(Download, Documents 등)나 PC 하드디스크의{' '}
                    <code className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[10px] dark:bg-white/10">
                      .scriv
                    </code>{' '}
                    폴더를 직접 선택하여 실시간으로 읽고 수정합니다.
                  </p>

                  <button
                    type="button"
                    disabled={isPickingLocal}
                    onClick={() => void handlePickLocalFolder()}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--selection-bg)] px-4 text-xs font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/30 transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <FolderOpen className="h-4 w-4 shrink-0" />
                    <span>
                      {isPickingLocal
                        ? '폴더 선택기 여는 중...'
                        : '+ 기기에서 .scriv 폴더 열기'}
                    </span>
                  </button>
                </div>

                {/* Recent Local Projects List (One-Tap Reopen) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      최근 열어본 로컬 프로젝트
                    </span>
                    {recentLocalProjects.length > 0 && (
                      <span className="text-[10px] text-[var(--text-muted)]">
                        원터치 다시 열기
                      </span>
                    )}
                  </div>

                  {recentLocalProjects.length === 0 ? (
                    <p className="rounded-xl bg-black/[0.025] px-3.5 py-5 text-center text-xs text-[var(--text-muted)] dark:bg-white/[0.03]">
                      한 번 열었던 기기 내 .scriv 폴더 경로가 여기에 자동 저장되어
                      다음 실행 시 원터치로 바로 열 수 있습니다.
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                      {recentLocalProjects.map((recent) => {
                        const isCurrent =
                          storageKind === 'local' &&
                          localProjectRoot === recent.path;
                        const isOpening = openingId === recent.path;

                        return (
                          <div
                            key={recent.path}
                            className={`flex min-h-[54px] items-center justify-between gap-1 rounded-xl border p-2.5 transition-all ${
                              isCurrent
                                ? 'border-[var(--accent)] bg-[var(--selection-bg)]'
                                : 'border-[var(--divider)] bg-[var(--surface-editor)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={openingId !== null}
                              onClick={() =>
                                void handleReopenRecentLocal(recent.path)
                              }
                              className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5 truncate text-xs font-semibold text-[var(--text-primary)]">
                                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                                  <span className="truncate">{recent.name}</span>
                                </span>
                                <span className="mt-0.5 block truncate font-mono text-[10px] text-[var(--text-muted)]">
                                  {recent.path}
                                </span>
                              </span>

                              {isOpening ? (
                                <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                              ) : isCurrent ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-white">
                                  <Check className="h-3 w-3" />
                                  열림
                                </span>
                              ) : (
                                <span className="shrink-0 px-1.5 text-xs font-semibold text-[var(--accent)]">
                                  열기
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              aria-label={`${recent.name} 최근 목록에서 제거`}
                              onClick={() =>
                                removeRecentLocalProjectItem(recent.path)
                              }
                              className="flex min-h-[44px] min-w-[38px] shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Active Storage Provider & Auto-Backup Status Banner */}
          {(driveMapping || (storageKind === 'local' && localProjectRoot)) && (
            <div className="rounded-xl border border-[var(--divider)] bg-black/[0.02] p-3.5 text-[11px] text-[var(--text-secondary)] dark:bg-white/[0.03]">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span>
                  {storageKind === 'local'
                    ? '활성 로컬 파일시스템 어댑터 (LocalFileSystemStorageProvider)'
                    : '활성 Google Drive 어댑터 (GoogleDriveStorageProvider & Sync Guard)'}
                </span>
              </div>
              <div className="space-y-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {storageKind === 'local' && localProjectRoot ? (
                  <p className="truncate">로컬 경로: {localProjectRoot}</p>
                ) : driveMapping ? (
                  <>
                    <p className="truncate">
                      .scrivx ID: {driveMapping.scrivxFileId} (
                      {driveMapping.scrivxFileName})
                    </p>
                    <p className="truncate">
                      Files/Data ID: {driveMapping.dataFolderId} (매핑된 UUID 폴더:{' '}
                      {mappedUuidCount}개)
                    </p>
                  </>
                ) : null}
                {lastBackupScrivxName && (
                  <p className="truncate text-emerald-600 dark:text-emerald-400">
                    최근 자동 백업: _backup_scrivx/{lastBackupScrivxName}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
