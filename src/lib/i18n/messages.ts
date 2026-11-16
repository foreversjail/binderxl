import { AppLocale, BinderItemType } from '../../types/scrivener';

export interface AppMessages {
  common: {
    untitled: string;
    untitledSheet: string;
    newFolder: string;
    close: string;
    cancel: string;
    confirm: string;
    save: string;
    add: string;
    create: string;
    select: string;
    open: string;
    opened: string;
    logout: string;
    refresh: string;
    formatCharCount: (count: number) => string;
  };
  itemAction: {
    textSheet: string;
    folder: string;
    rename: string;
    moveUp: string;
    moveDown: string;
    moveToFolder: string;
    restoreToDraft: string;
    restoreToFolder: string;
    openInSplitView: string;
    deletePermanent: string;
    moveToTrash: string;
    enterNamePlaceholder: string;
    moveModalTitle: string;
    moveModalSubtitle: (title: string) => string;
    moveToBinderRoot: string;
    currentFolderBadge: string;
    noValidFolders: string;
  };
  library: {
    noProjectOpen: string;
    emptySystemFolderTitle: (type: BinderItemType, fallback: string) => string;
    collapseSubfolders: string;
    expandSubfolders: string;
    folderMenu: string;
    switchProjectTitle: string;
    localMode: string;
    driveConnected: string;
    driveDisconnectedOpen: string;
    dropboxConnected: string;
    dropboxDisconnectedOpen: string;
    workingOffline: (dirtyCount: number) => string;
    localScrivBadge: string;
    cloudBadge: string;
    googleDriveBadge: string;
    dropboxBadge: string;
    binderTreeAria: string;
    projectStorage: string;
    cloudProjectSection: string;
    driveScrivListFallback: string;
    dropboxScrivListFallback: string;
    continueWithGoogle: string;
    continueWithDropbox: string;
    googleLoginFailed: string;
    dropboxLoginFailed: string;
    localProjectSection: string;
    openLocalScrivButton: string;
    openLocalFailed: string;
    recentLocalProjects: string;
    reopenRecentFailed: string;
    binderLibrary: string;
    newRootFolder: string;
    openSettingsAria: string;
    renameFolderTitle: string;
    addNewRootFolderTitle: string;
    folderNamePlaceholder: string;
  };
  sheets: {
    containsSubitems: (count: number) => string;
    emptyFolder: string;
    sheetCountPrefix: (count: number) => string;
    folderSummary: (sheetCount: number, totalChars: number) => string;
    emptyBodyPreview: string;
    moreMenuAria: (title: string) => string;
    currentFolderActionsAria: string;
    openLibraryAria: string;
    documentListTitle: string;
    emptyTrashButton: string;
    addMenuAria: string;
    addMenuTitle: string;
    newTextMenuItem: string;
    newFolderMenuItem: string;
    renameCurrentFolderMenuItem: string;
    moveCurrentFolderMenuItem: string;
    trashCurrentFolderMenuItem: string;
    newTextButton: string;
    newFolderButton: string;
    cannotAddTextInTrash: string;
    addNewTextTitle: string;
    cannotAddFolderInTrash: string;
    addNewFolderTitle: string;
    trashIsEmpty: string;
    noDocumentsInFolder: string;
    emptyFolderGuide: string;
    renameItemTitle: string;
    addSubfolderTitle: string;
    folderNamePlaceholder: string;
    searchTriggerPlaceholder: string;
    searchProjectAria: string;
    searchProjectTitle: string;
    searchProjectPlaceholder: string;
    includeTrashLabel: string;
    searchResultCount: (count: number) => string;
    noSearchResults: string;
    searchFieldTitle: string;
    searchFieldContent: string;
    searchFieldSynopsis: string;
    searchFieldNotes: string;
    inTrashBadge: string;
    matchCountBadge: (count: number) => string;
  };
  editor: {
    prosePlaceholder: string;
    counterOptions: {
      chars: string;
      charsNoSpace: string;
      words: string;
    };
    sidebarToggleAria: string;
    sidebarToggleTitle: string;
    findReplaceAria: string;
    findReplaceTitle: string;
    splitViewToggleAria: string;
    splitViewToggleTitle: string;
    splitDirectionVertical: string;
    splitDirectionHorizontal: string;
    splitSelectSheetAria: string;
    closeSplitPaneAria: string;
    quickFocusAria: string;
    quickFocusTitle: string;
    distractionFreeAria: string;
    distractionFreeTitle: string;
    synopsisNotesAria: string;
    synopsisNotesTitle: string;
    syncStatusAria: string;
    openSettingsAria: string;
    openSettingsTitle: string;
    quickPopoverTitle: string;
    allSettingsButton: string;
    typewriterTitle: string;
    typewriterDesc: string;
    paragraphFocusTitle: string;
    paragraphFocusDesc: string;
    smartPunctTitle: string;
    smartPunctDesc: string;
    counterDisplayHeading: string;
    noSheetSelectedTitle: string;
    noProjectOpenTitle: string;
    noSheetSelectedDesc: string;
    noProjectOpenDesc: string;
    openScrivProjectButton: string;
    createNewTextSheetButton: string;
    counterBadgeTitle: string;
    readingTime: (minutes: number) => string;
    footerSyncShort: {
      savedAuto: string;
      savedManual: string;
      saving: string;
      pending: (dirty: number) => string;
      offline: (dirty: number) => string;
      conflict: string;
      error: string;
    };
    bubbleMenu: {
      toolbarAria: string;
      boldAria: string;
      boldTitle: string;
      italicAria: string;
      italicTitle: string;
      underlineAria: string;
      underlineTitle: string;
    };
    findBar: {
      findPlaceholder: string;
      replacePlaceholder: string;
      matchCount: (current: number, total: number) => string;
      noMatches: string;
      caseSensitiveTitle: string;
      prevMatchTitle: string;
      nextMatchTitle: string;
      toggleReplaceTitle: string;
      replaceButton: string;
      replaceAllButton: string;
      closeFindTitle: string;
    };
    syncStatus: {
      localSaving: string;
      localPendingAuto: (dirty: number, sec: number) => string;
      localPendingManual: (dirty: number) => string;
      localSavedAuto: (sec: number) => string;
      localSavedManual: string;
      conflictDetected: string;
      noCloudProject: string;
      offlineDirty: (dirty: number) => string;
      offlineClean: string;
      syncingDrive: string;
      syncingDropbox: string;
      drivePendingAuto: (dirty: number, sec: number) => string;
      drivePendingManual: (dirty: number) => string;
      syncErrorRetry: string;
      driveSyncedAuto: (sec: number) => string;
      driveSyncedManual: string;
    };
  };
  quickRef: {
    cardAria: string;
    subtitle: string;
    splitTitle: string;
    splitLabel: string;
    synopsisOnlyTitle: string;
    synopsisLabel: string;
    notesOnlyTitle: string;
    notesLabel: string;
    closeCardAria: string;
    synopsisHeader: string;
    synopsisPlaceholder: string;
    notesHeader: string;
    notesPlaceholder: string;
  };
  settings: {
    dialogAria: string;
    title: string;
    subtitle: string;
    closeAria: string;
    categoryTablistAria: string;
    tabs: {
      theme: string;
      writing: string;
      sync: string;
    };
    language: {
      sectionTitle: string;
      selectAria: string;
      description: (resolvedLabel: string) => string;
      options: {
        ko: string;
        koDesc: string;
        en: string;
        enDesc: string;
      };
    };
    colorPickerAria: (label: string) => string;
    hexInputAria: (label: string) => string;
    theme: {
      presetHeading: string;
      overwritePresetButton: string;
      presetOverwrittenNotice: string;
      presetSelectAria: string;
      customUnsavedOption: string;
      builtInGroupLabel: string;
      lightPresetName: string;
      darkPresetName: string;
      customGroupLabel: string;
      customPresetMeta: (name: string, fontSize: number, lineHeight: number) => string;
      newPresetPlaceholder: string;
      newPresetAria: string;
      saveAsNewPresetButton: string;
      deleteCurrentPresetButton: string;
      defaultCustomPresetName: (index: number) => string;
      presetSavedNotice: (name: string) => string;
      presetDeletedNotice: (name: string) => string;
      selectedPresetFallback: string;
      customColorsHeading: string;
      bgColorLabel: string;
      textColorLabel: string;
      accentColorLabel: string;
      fontHeading: string;
      builtInFontNames: Record<string, string>;
      importedCustomFonts: string;
      deleteCustomFontAria: (name: string) => string;
      importCustomFontButton: string;
      fontLoadedNotice: (name: string) => string;
      fontLoadFailed: string;
      typographyHeading: string;
      fontSizeLabel: string;
      lineHeightLabel: string;
      paragraphSpacingLabel: string;
      textIndentLabel: string;
      paddingXLabel: string;
      livePreviewLabel: string;
      previewLine1: string;
      previewLine2Prefix: string;
      previewLine2Highlight: string;
      previewLine2Suffix: string;
    };
    autoSave: {
      sectionTitle: string;
      toggleTitle: string;
      enabledDesc: (sec: number) => string;
      disabledDesc: string;
      intervalTitle: string;
      intervalRangeHint: (def: number, min: number, max: number) => string;
      intervalInputAria: string;
      intervalUnitSuffix: string;
      presetDefault: (sec: number) => string;
      presetSec: (sec: number) => string;
    };
    writing: {
      smartInputHeading: string;
      smartPunctTitle: string;
      smartPunctDesc: string;
      immersiveHeading: string;
      typewriterTitle: string;
      typewriterDesc: string;
      paragraphFocusTitle: string;
      paragraphFocusDesc: string;
      counterHeading: string;
      counterRadiogroupAria: string;
      counterRadios: {
        charsTitle: string;
        charsDesc: string;
        charsNoSpaceTitle: string;
        charsNoSpaceDesc: string;
        wordsTitle: string;
        wordsDesc: string;
      };
    };
    sync: {
      googleConnectedFallback: string;
      noGoogleConnected: string;
      oauthStatusConnected: (dirty: number) => string;
      oauthStatusLocalMode: string;
      oauthStatusDisconnected: string;
      waitingBrowserAuth: string;
      continueWithGoogle: string;
      browserAuthStartedNotice: string;
      oauthOpenFailed: string;
      loggedOutNotice: string;
      dropboxConnectedFallback: string;
      noDropboxConnected: string;
      dropboxStatusConnected: (dirty: number) => string;
      dropboxStatusDisconnected: string;
      continueWithDropbox: string;
      dropboxBrowserAuthStartedNotice: string;
      dropboxOauthOpenFailed: string;
      dropboxLoggedOutNotice: string;
      openExplorerSwitchButton: string;
      localSectionTitle: string;
      localOpenedPath: (path: string) => string;
      localSectionDesc: string;
      openLocalFolderButton: string;
      syncCacheHeading: string;
      syncNowButton: string;
      clearOfflineCacheButton: string;
      localSavedImmediateNotice: string;
      conflictModalOpenedNotice: string;
      offlineForcedSaveNotice: string;
      syncCompletedNotice: string;
      cacheClearedNotice: string;
      devToolsToggle: string;
      switchOfflineButton: string;
      restoreOnlineButton: string;
      closeRawInspector: string;
      openRawInspector: string;
      noSelectedTextSheet: string;
    };
  };
  explorer: {
    internalStoragePrefix: string;
    myDrive: string;
    sharedWithMe: string;
    dropboxRoot: string;
    connectGoogleFirstError: string;
    connectDropboxFirstError: string;
    loadFoldersFailedError: string;
    loadDropboxFoldersFailedError: string;
    createFolderFailedError: string;
    createDropboxFolderFailedError: string;
    missingBuildAuthKeyNotice: string;
    missingDropboxAppKeyNotice: string;
    enterClientIdError: string;
    enterDropboxAppKeyError: string;
    openOAuthFailedError: string;
    openDropboxOAuthFailedError: string;
    openCloudProjectFailedError: string;
    openLocalFolderFailedError: string;
    reopenRecentLocalFailedError: string;
    blockedGoogleDriveInLocalError: string;
    blockedExternalCloudInLocalError: string;
    dialogAria: string;
    headerTitle: string;
    headerSubtitle: string;
    closeAria: string;
    connectGoogleCardTitle: string;
    connectGoogleCardDesc: string;
    connectDropboxCardTitle: string;
    connectDropboxCardDesc: string;
    cloudActiveBadge: string;
    dropboxActiveBadge: string;
    googleAccountConnected: string;
    googleAccountDisconnected: string;
    dropboxAccountConnected: string;
    dropboxAccountDisconnected: string;
    pkceActiveHint: string;
    systemBrowserLoginHint: string;
    waitingBrowserAuth: string;
    continueWithGoogle: string;
    continueWithDropbox: string;
    closeDriveFolderPicker: string;
    openDriveFolderPicker: string;
    closeDropboxFolderPicker: string;
    openDropboxFolderPicker: string;
    closeAuthKeyInput: string;
    openAuthKeyInput: string;
    closeDropboxAppKeyInput: string;
    openDropboxAppKeyInput: string;
    authKeySetupGuidePrefix: string;
    authKeySetupGuideStrong: string;
    authKeySetupGuideSuffix: string;
    dropboxAppKeyGuide: string;
    dropboxAppKeyPlaceholder: string;
    dropboxAppKeyAria: string;
    clientIdPlaceholder: string;
    clientIdAria: string;
    clientSecretPlaceholder: string;
    clientSecretAria: string;
    saveAndOpenLoginButton: string;
    cancelOAuthPendingButton: string;
    stepUpAria: string;
    stepUpLabel: string;
    newFolderPlaceholder: string;
    newCloudFolderAria: string;
    creatingFolder: string;
    loadingFolders: string;
    emptyRootFoldersHint: string;
    emptySubfoldersHint: string;
    selectCurrentFolderButton: (name: string) => string;
    cloudScrivListHeading: string;
    connectToViewScrivHint: string;
    noAutoScrivFoundHint: string;
    dropboxScrivListHeading: string;
    connectDropboxToViewScrivHint: string;
    noAutoDropboxScrivFoundHint: string;
    localCardTitle: string;
    localCardDesc: string;
    localActiveBadge: string;
    localPickerGuidePrefix: string;
    localPickerGuideMiddle: string;
    localPickerGuideStrong: string;
    localPickerGuideSuffix: string;
    openingFolderPicker: string;
    openLocalScrivButton: string;
    recentLocalHeading: string;
    oneTapReopenHint: string;
    emptyRecentLocalHint: string;
    removeFromRecentAria: (name: string) => string;
    activeLocalAdapterLabel: string;
    activeDriveAdapterLabel: string;
    activeDropboxAdapterLabel: string;
    localPathLabel: (path: string) => string;
    mappedUuidCountLabel: (count: number) => string;
    latestAutoBackupLabel: (name: string) => string;
  };
  conflict: {
    title: string;
    subtitle: string;
    targetItem: (title: string) => string;
    baseServerTime: string;
    latestCloudTime: string;
    myLocalTime: string;
    explanation: string;
    explanationDropbox: string;
    splitSaveTitle: string;
    splitSaveDesc: string;
    overwriteMobileTitle: string;
    overwriteMobileDesc: string;
    loadCloudTitle: string;
    loadCloudDesc: string;
  };
}

export const MESSAGES: Record<AppLocale, AppMessages> = {
  ko: {
    common: {
      untitled: '제목 없음',
      untitledSheet: '제목 없는 시트',
      newFolder: '새 폴더',
      close: '닫기',
      cancel: '취소',
      confirm: '확인',
      save: '저장',
      add: '추가',
      create: '만들기',
      select: '선택',
      open: '열기',
      opened: '열림',
      logout: '로그아웃',
      refresh: '새로고침',
      formatCharCount: (count) => `${count.toLocaleString('ko-KR')}자`,
    },
    itemAction: {
      textSheet: '텍스트 시트',
      folder: '폴더',
      rename: '이름 수정',
      moveUp: '위로 이동',
      moveDown: '아래로 이동',
      moveToFolder: '다른 폴더로 이동...',
      restoreToDraft: '원고(Draft)로 복원',
      restoreToFolder: '폴더 선택하여 복원...',
      openInSplitView: '스플릿 뷰에서 열기',
      deletePermanent: '영구 삭제',
      moveToTrash: '삭제 (휴지통으로 이동)',
      enterNamePlaceholder: '이름을 입력하세요',
      moveModalTitle: '이동할 폴더 선택',
      moveModalSubtitle: (title) => `'${title}' 항목을 이동할 위치를 선택하세요.`,
      moveToBinderRoot: '바인더 최상위 (루트 폴더로 이동)',
      currentFolderBadge: '현재 위치',
      noValidFolders: '이동 가능한 대상 폴더가 없습니다.',
    },
    library: {
      noProjectOpen: '열린 프로젝트 없음',
      emptySystemFolderTitle: (_type, fallback) =>
        fallback.replace(/쓰레기통/g, '휴지통'),
      collapseSubfolders: '하위 폴더 접기',
      expandSubfolders: '하위 폴더 펼치기',
      folderMenu: '폴더 메뉴',
      switchProjectTitle:
        '프로젝트 전환 (Google Drive / Dropbox / 내 기기 로컬 폴더)',
      localMode: '내 기기 로컬 모드',
      driveConnected: 'Google Drive 연결됨',
      driveDisconnectedOpen: 'Google Drive 미연결 · 프로젝트 열기',
      dropboxConnected: 'Dropbox 연결됨',
      dropboxDisconnectedOpen: 'Dropbox 미연결 · 프로젝트 열기',
      workingOffline: (dirty) =>
        `오프라인 작업 중${dirty > 0 ? ` (대기 ${dirty}건)` : ''}`,
      localScrivBadge: '로컬 .scriv',
      cloudBadge: '클라우드',
      googleDriveBadge: 'Google Drive',
      dropboxBadge: 'Dropbox',
      binderTreeAria: '바인더 폴더 트리',
      projectStorage: '프로젝트 저장소',
      cloudProjectSection: '클라우드 프로젝트',
      driveScrivListFallback: 'Google Drive .scriv 목록',
      dropboxScrivListFallback: 'Dropbox .scriv 목록',
      continueWithGoogle: 'Google Drive',
      continueWithDropbox: 'Dropbox',
      googleLoginFailed: 'Google 로그인 실행 실패',
      dropboxLoginFailed: 'Dropbox 로그인 실행 실패',
      localProjectSection: '내 기기(로컬) 프로젝트',
      openLocalScrivButton: '+ 기기에서 .scriv 폴더 열기',
      openLocalFailed: '로컬 .scriv 폴더를 열지 못했습니다.',
      recentLocalProjects: '최근 열어본 로컬 프로젝트',
      reopenRecentFailed: '최근 로컬 프로젝트를 다시 열지 못했습니다.',
      binderLibrary: '바인더',
      newRootFolder: '새 최상위 폴더',
      openSettingsAria: '환경설정 열기',
      renameFolderTitle: '폴더 이름 수정',
      addNewRootFolderTitle: '새 최상위 폴더 추가',
      folderNamePlaceholder: '폴더 이름을 입력하세요',
    },
    sheets: {
      containsSubitems: (count) => `하위 항목 ${count}개 포함`,
      emptyFolder: '비어 있는 폴더',
      sheetCountPrefix: (count) => `시트 ${count}개 · `,
      folderSummary: (sheetCount, totalChars) =>
        `${sheetCount.toLocaleString('ko-KR')}개 시트 · ${totalChars.toLocaleString('ko-KR')}자`,
      emptyBodyPreview: '본문이 비어 있습니다.',
      moreMenuAria: (title) => `${title} 더보기 메뉴`,
      currentFolderActionsAria: '현재 폴더 관리 메뉴',
      openLibraryAria: '라이브러리 열기',
      documentListTitle: '문서 목록',
      emptyTrashButton: '비우기',
      addMenuAria: '새 항목 추가',
      addMenuTitle: '새 텍스트 또는 새 폴더 추가',
      newTextMenuItem: '새 텍스트',
      newFolderMenuItem: '새 폴더',
      renameCurrentFolderMenuItem: '폴더 이름 수정',
      moveCurrentFolderMenuItem: '다른 폴더로 이동',
      trashCurrentFolderMenuItem: '휴지통으로 이동',
      newTextButton: '+ 새 텍스트',
      newFolderButton: '+ 새 폴더',
      cannotAddTextInTrash: '휴지통 내부에서는 새 텍스트를 추가할 수 없습니다',
      addNewTextTitle: '새 텍스트 추가',
      cannotAddFolderInTrash: '휴지통 내부에서는 새 폴더를 추가할 수 없습니다',
      addNewFolderTitle: '새 폴더 추가',
      trashIsEmpty: '휴지통이 비어 있습니다',
      noDocumentsInFolder: '이 폴더에 문서가 없습니다',
      emptyFolderGuide:
        '상단 [+] 버튼을 눌러 새 텍스트 또는 새 폴더를 추가해 집필을 시작하세요.',
      renameItemTitle: '이름 수정',
      addSubfolderTitle: '새 하위 폴더 추가',
      folderNamePlaceholder: '폴더 이름을 입력하세요',
      searchTriggerPlaceholder: '시트 검색',
      searchProjectAria: '프로젝트 통합 검색',
      searchProjectTitle: '프로젝트 통합 검색 (Ctrl+Shift+F)',
      searchProjectPlaceholder: '제목 · 본문 · 시놉시스 · 노트 통합 검색...',
      includeTrashLabel: '휴지통 포함',
      searchResultCount: (count) => `검색 결과 ${count.toLocaleString('ko-KR')}건`,
      noSearchResults: '일치하는 문서가 없습니다',
      searchFieldTitle: '제목',
      searchFieldContent: '본문',
      searchFieldSynopsis: '시놉시스',
      searchFieldNotes: '노트',
      inTrashBadge: '휴지통',
      matchCountBadge: (count) => `${count}회 일치`,
    },
    editor: {
      prosePlaceholder: '여기에 문장을 적어 내려가세요...',
      counterOptions: {
        chars: '글자수 (공백 포함)',
        charsNoSpace: '글자수 (공백 미포함)',
        words: '단어수 (Word Count)',
      },
      sidebarToggleAria: '사이드바 전환',
      sidebarToggleTitle: '사이드바 토글',
      findReplaceAria: '본문 찾기 및 바꾸기',
      findReplaceTitle: '본문 찾기 및 바꾸기 (Ctrl+F)',
      splitViewToggleAria: '스플릿 뷰 전환',
      splitViewToggleTitle: '태블릿 · 데스크톱 스플릿 뷰 (두 문서 동시 보기)',
      splitDirectionVertical: '좌우 분할로 보기',
      splitDirectionHorizontal: '상하 분할로 보기',
      splitSelectSheetAria: '스플릿 뷰 표시 시트 선택',
      closeSplitPaneAria: '스플릿 뷰 닫기',
      quickFocusAria: '집필 집중 모드 빠른 토글',
      quickFocusTitle: '타자기 모드 · 문단 포커스 · 스마트 구두점 빠른 설정',
      distractionFreeAria: '집중 모드 전환',
      distractionFreeTitle: '집중 모드 (사이드바 숨기기)',
      synopsisNotesAria: '시놉시스 및 문서 노트',
      synopsisNotesTitle: '시놉시스 & 문서 노트 플로팅 카드',
      syncStatusAria: '동기화 상태',
      openSettingsAria: '환경설정 열기',
      openSettingsTitle: '통합 환경설정',
      quickPopoverTitle: '집필 집중 · 구두점 빠른 토글',
      allSettingsButton: '전체 설정',
      typewriterTitle: '타자기 모드',
      typewriterDesc: '커서 줄을 화면 수직 중앙에 고정',
      paragraphFocusTitle: '문단 포커스',
      paragraphFocusDesc: '현재 작성 중인 문단만 선명하게 강조',
      smartPunctTitle: '스마트 구두점',
      smartPunctDesc: '… · ― · “” · ‘’ 자동 변환',
      counterDisplayHeading: '카운터 표시 방식',
      noSheetSelectedTitle: '선택된 텍스트 시트가 없습니다',
      noProjectOpenTitle: '열린 프로젝트가 없습니다',
      noSheetSelectedDesc:
        '문서 목록에서 시트를 선택하거나 새 텍스트 시트를 만들어 집필을 시작하세요.',
      noProjectOpenDesc:
        'Google Drive, Dropbox 또는 기기 내부의 .scriv 프로젝트를 열어 원고를 불러오거나 새 시트를 생성하세요.',
      openScrivProjectButton: '프로젝트 열기',
      createNewTextSheetButton: '새 텍스트 시트 만들기',
      counterBadgeTitle:
        '클릭하여 글자수(공백 포함) / 글자수(공백 미포함) / 단어수 전환',
      readingTime: (minutes) => `약 ${minutes}분 읽기`,
      footerSyncShort: {
        savedAuto: '자동 저장됨',
        savedManual: '저장됨',
        saving: '저장 중…',
        pending: (dirty) => `변경 ${dirty}건 대기`,
        offline: (dirty) =>
          dirty > 0 ? `오프라인 · 대기 ${dirty}건` : '오프라인 보관됨',
        conflict: '동기화 충돌 감지',
        error: '동기화 오류',
      },
      bubbleMenu: {
        toolbarAria: '텍스트 서식 플로팅 메뉴',
        boldAria: '굵게',
        boldTitle: '굵게 (Ctrl+B)',
        italicAria: '이탤릭',
        italicTitle: '이탤릭 (Ctrl+I)',
        underlineAria: '밑줄',
        underlineTitle: '밑줄 (Ctrl+U)',
      },
      findBar: {
        findPlaceholder: '본문에서 찾기...',
        replacePlaceholder: '바꿀 내용 입력...',
        matchCount: (current, total) => `${current} / ${total}`,
        noMatches: '0건',
        caseSensitiveTitle: '대소문자 구분 (Aa)',
        prevMatchTitle: '이전 일치 항목 (Shift+Enter)',
        nextMatchTitle: '다음 일치 항목 (Enter)',
        toggleReplaceTitle: '바꾸기 입력란 열기/닫기',
        replaceButton: '바꾸기',
        replaceAllButton: '모두 바꾸기',
        closeFindTitle: '찾기 닫기 (Esc)',
      },
      syncStatus: {
        localSaving: '내 기기 로컬 폴더에 저장 중...',
        localPendingAuto: (dirty, sec) =>
          `변경사항 ${dirty}건 대기 중 · ${sec}초마다 자동 저장 (클릭하여 즉시 저장)`,
        localPendingManual: (dirty) =>
          `미저장 변경 ${dirty}건 · 자동저장 꺼짐 (클릭하여 즉시 저장)`,
        localSavedAuto: (sec) =>
          `내 기기 로컬 폴더 저장 완료 · ${sec}초 주기 자동저장 켜짐`,
        localSavedManual:
          '내 기기 로컬 폴더 저장 완료 · 자동저장 꺼짐 (수동 저장 모드)',
        conflictDetected:
          '동기화 충돌 감지됨 · 보호 모달에서 해결 방식을 선택하세요',
        noCloudProject:
          '열린 클라우드 프로젝트 없음 · 프로젝트를 열어 작업을 시작하세요',
        offlineDirty: (dirty) =>
          `오프라인 작업 중 · 변경 ${dirty}건 IndexedDB 대기열 보관됨`,
        offlineClean: '오프라인 작업 중 · IndexedDB 로컬 우선 모드',
        syncingDrive: '동기화 진행 중... (Google Drive 업로드)',
        syncingDropbox: '동기화 진행 중... (Dropbox 업로드)',
        drivePendingAuto: (dirty, sec) =>
          `변경사항 ${dirty}건 대기 중 · ${sec}초마다 자동 동기화 (클릭하여 즉시 저장)`,
        drivePendingManual: (dirty) =>
          `미동기화 변경 ${dirty}건 · 자동저장 꺼짐 (클릭하여 즉시 동기화)`,
        syncErrorRetry: '동기화 오류 발생 · 클릭하여 재시도',
        driveSyncedAuto: (sec) =>
          `온라인 동기화 완료 · ${sec}초 주기 자동 동기화 켜짐`,
        driveSyncedManual:
          '온라인 동기화 완료 · 자동저장 꺼짐 (수동 동기화 모드)',
      },
    },
    quickRef: {
      cardAria: '시놉시스 및 문서 노트 플로팅 카드',
      subtitle: '빠른 참조 카드 · 자동 동기화',
      splitTitle: '상하 분할 보기',
      splitLabel: '분할',
      synopsisOnlyTitle: '시놉시스만 보기',
      synopsisLabel: '시놉시스',
      notesOnlyTitle: '문서 노트만 보기',
      notesLabel: '노트',
      closeCardAria: '플로팅 카드 닫기',
      synopsisHeader: '시놉시스 (synopsis.txt)',
      synopsisPlaceholder:
        '이 문서의 핵심 줄거리나 장면 요약을 기록하세요...',
      notesHeader: '문서 노트 (notes.rtf)',
      notesPlaceholder:
        '인물 동선, 복선, 자료 조사 메모를 자유롭게 적어 두세요...',
    },
    settings: {
      dialogAria: '환경설정',
      title: '환경설정',
      subtitle: '테마 & 조판 · 에디터 & 집필 · 동기화 & 계정',
      closeAria: '설정 닫기',
      categoryTablistAria: '환경설정 카테고리',
      tabs: {
        theme: '테마 & 조판',
        writing: '에디터 & 집필',
        sync: '동기화 & 계정',
      },
      language: {
        sectionTitle: '언어 설정 (Language)',
        selectAria: '앱 표시 언어 선택',
        description: (resolvedLabel) =>
          `현재 표시 언어: ${resolvedLabel}`,
        options: {
          ko: '한국어 (Korean)',
          koDesc: '앱 인터페이스를 한국어로 표시합니다',
          en: 'English (영어)',
          enDesc: 'Display the app interface in English',
        },
      },
      colorPickerAria: (label) => `${label} 컬러 피커`,
      hexInputAria: (label) => `${label} HEX 입력`,
      theme: {
        presetHeading: '테마 프리셋',
        overwritePresetButton: '현재 프리셋 덮어쓰기',
        presetOverwrittenNotice: '현재 프리셋에 변경사항을 덮어썼습니다.',
        presetSelectAria: '프리셋 선택',
        customUnsavedOption: '사용자 조정 중 (미저장 상태)',
        builtInGroupLabel: '기본 테마',
        lightPresetName: '라이트 테마',
        darkPresetName: '다크 테마',
        customGroupLabel: '사용자 저장 프리셋',
        customPresetMeta: (name, fontSize, lineHeight) =>
          `${name} (${fontSize}px · 줄간격 ${lineHeight})`,
        newPresetPlaceholder: '새 프리셋 이름',
        newPresetAria: '새 프리셋 이름',
        saveAsNewPresetButton: '새 프리셋으로 저장',
        deleteCurrentPresetButton: '현재 프리셋 삭제',
        defaultCustomPresetName: (index) => `사용자 프리셋 ${index}`,
        presetSavedNotice: (name) => `'${name}' 프리셋으로 저장되었습니다.`,
        presetDeletedNotice: (name) => `'${name}'이(가) 삭제되었습니다.`,
        selectedPresetFallback: '선택된 프리셋',
        customColorsHeading: '색상 커스텀',
        bgColorLabel: '배경색',
        textColorLabel: '글자색',
        accentColorLabel: '강조색',
        fontHeading: '폰트 선택 (내장 7종 + 커스텀 폰트)',
        builtInFontNames: {
          pretendard: '프리텐다드 (Pretendard)',
          ridibatang: '리디바탕 (RIDIBatang)',
          'nanum-myeongjo': '나눔명조 (Nanum Myeongjo)',
          'noto-sans-kr': 'Noto Sans KR',
          'noto-serif-kr': 'Noto Serif KR',
          'source-han-sans-kr': '본고딕 (Source Han Sans KR)',
          'source-han-serif-kr': '본명조 (Source Han Serif KR)',
          inter: 'Inter',
          'open-sans': 'Open Sans',
          lora: 'Lora',
          merriweather: 'Merriweather',
          'libre-baskerville': 'Libre Baskerville',
          'eb-garamond': 'EB Garamond',
        },
        importedCustomFonts: '불러온 커스텀 폰트',
        deleteCustomFontAria: (name) => `${name} 커스텀 폰트 삭제`,
        importCustomFontButton: '+ 커스텀 폰트(.ttf, .otf) 불러오기',
        fontLoadedNotice: (name) =>
          `'${name}' 폰트가 불러와져 영구 저장되었습니다.`,
        fontLoadFailed: '폰트 로드에 실패했습니다.',
        typographyHeading: '조판 세부 조절',
        fontSizeLabel: '글자 크기',
        lineHeightLabel: '줄간격',
        paragraphSpacingLabel: '문단 간격',
        textIndentLabel: '문단 첫 줄 들여쓰기',
        paddingXLabel: '좌우 여백',
        livePreviewLabel: '실시간 조판 미니 프리뷰',
        previewLine1:
          '글자의 크기와 줄간격, 문단 여백이 에디터에 실시간으로 반영됩니다.',
        previewLine2Prefix: '편안한 조판과 ',
        previewLine2Highlight: '선명한 강조색',
        previewLine2Suffix: '으로 집필에 집중할 수 있습니다.',
      },
      autoSave: {
        sectionTitle: '자동 저장 · 자동 동기화',
        toggleTitle: '자동 저장 (자동 동기화)',
        enabledDesc: (sec) =>
          `켜짐 · ${sec}초마다 변경된 원고를 자동으로 저장/동기화합니다.`,
        disabledDesc:
          '꺼짐 · 자동 저장하지 않으며 상단 아이콘 또는 수동 저장 시에만 반영됩니다.',
        intervalTitle: '자동 저장 주기 (초 단위)',
        intervalRangeHint: (def, min, max) =>
          `기본값 ${def}초 · ${min}~${max}초 범위에서 자유롭게 설정`,
        intervalInputAria: '자동 저장 주기 (초)',
        intervalUnitSuffix: '초마다 저장',
        presetDefault: (sec) => `${sec}초 (기본)`,
        presetSec: (sec) => `${sec}초`,
      },
      writing: {
        smartInputHeading: '스마트 입력 보조',
        smartPunctTitle: '스마트 구두점 자동 변환',
        smartPunctDesc: '... -> …, -- -> ―, 따옴표 자동 변환',
        immersiveHeading: '몰입형 집필 모드',
        typewriterTitle: '타자기 스크롤 모드',
        typewriterDesc:
          '현재 타이핑 중인 줄을 뷰포트 수직 정중앙에 부드럽게 고정합니다.',
        paragraphFocusTitle: '문단 포커스 모드',
        paragraphFocusDesc:
          '작성 중인 현재 문단만 100% 선명하게 강조하고 나머지 문단은 흐리게 표시합니다.',
        counterHeading: '하단 카운터 표시 방식',
        counterRadiogroupAria: '하단 카운터 표시 방식 선택',
        counterRadios: {
          charsTitle: '글자수 공백 포함',
          charsDesc: '줄바꿈을 제외한 전체 문자 길이를 하단 카운터에 표시합니다.',
          charsNoSpaceTitle: '글자수 공백 미포함',
          charsNoSpaceDesc:
            '모든 공백(\\s)을 제외한 순수 원고 문자 수를 표시합니다.',
          wordsTitle: '단어수',
          wordsDesc:
            '공백 및 줄바꿈 기준으로 분리된 어절(단어) 개수를 표시합니다.',
        },
      },
      sync: {
        googleConnectedFallback: 'Google 계정 연결됨',
        noGoogleConnected: '연결된 Google 계정 없음',
        oauthStatusConnected: (dirty) =>
          `Google Drive OAuth 2.0 (PKCE) 연결됨 · 대기 중인 변경 ${dirty}건`,
        oauthStatusLocalMode: '현재 내 기기 로컬 .scriv 직접 저장 모드로 작업 중',
        oauthStatusDisconnected:
          'Google 계정을 연결하여 클라우드 .scriv 프로젝트를 불러오세요',
        waitingBrowserAuth: '브라우저 승인 대기 중...',
        continueWithGoogle: 'Google 계정으로 계속하기',
        browserAuthStartedNotice:
          '시스템 기본 브라우저에서 Google 계정 승인을 진행해 주세요.',
        oauthOpenFailed: 'Google OAuth 로그인 창을 열지 못했습니다.',
        loggedOutNotice: 'Google Drive 연결이 로그아웃되었습니다.',
        dropboxConnectedFallback: 'Dropbox 계정 연결됨',
        noDropboxConnected: '연결된 Dropbox 계정 없음',
        dropboxStatusConnected: (dirty) =>
          `Dropbox OAuth 2.0 (PKCE) 연결됨 · 대기 중인 변경 ${dirty}건`,
        dropboxStatusDisconnected:
          'Dropbox 계정을 연결하여 클라우드 .scriv 프로젝트를 불러오세요',
        continueWithDropbox: 'Dropbox 계정으로 계속하기',
        dropboxBrowserAuthStartedNotice:
          '시스템 기본 브라우저에서 Dropbox 계정 승인을 진행해 주세요.',
        dropboxOauthOpenFailed: 'Dropbox OAuth 로그인 창을 열지 못했습니다.',
        dropboxLoggedOutNotice: 'Dropbox 연결이 로그아웃되었습니다.',
        openExplorerSwitchButton: '프로젝트 열기 · 저장소 전환',
        localSectionTitle: '내 기기(로컬) .scriv 폴더 직접 연동',
        localOpenedPath: (path) => `열린 경로: ${path}`,
        localSectionDesc:
          '로그인 없이 기기 내부 저장소의 .scriv 폴더를 직접 열고 실시간 반영합니다.',
        openLocalFolderButton: '+ 기기에서 .scriv 폴더 열기',
        syncCacheHeading: '동기화 및 로컬 캐시 제어',
        syncNowButton: '지금 즉시 동기화',
        clearOfflineCacheButton: '오프라인 캐시 초기화',
        localSavedImmediateNotice:
          '내 기기 로컬 .scriv 폴더에 변경사항이 즉시 저장되었습니다.',
        conflictModalOpenedNotice:
          '동기화 충돌이 감지되어 보호 모달이 열렸습니다.',
        offlineForcedSaveNotice:
          '오프라인 상태이므로 변경사항을 로컬 IndexedDB에 즉시 강제 저장했습니다.',
        syncCompletedNotice: '지금 즉시 동기화가 완료되었습니다.',
        cacheClearedNotice:
          '로컬 IndexedDB 오프라인 캐시 및 대기열이 초기화되었습니다.',
        devToolsToggle: '네트워크 오프라인 전환 및 원문 검증 도구',
        switchOfflineButton: '오프라인 상태 전환',
        restoreOnlineButton: '온라인 복구 (대기열 전송)',
        closeRawInspector: '프로젝트 원문(.scrivx / RTF) 닫기',
        openRawInspector: '프로젝트 실시간 원문(.scrivx / RTF) 확인',
        noSelectedTextSheet: '(선택된 텍스트 시트가 없습니다)',
      },
    },
    explorer: {
      internalStoragePrefix: '내부 저장소',
      myDrive: '내 드라이브',
      sharedWithMe: '공유 문서함',
      dropboxRoot: '내 Dropbox',
      connectGoogleFirstError: '먼저 Google 계정에 연결해 주세요.',
      connectDropboxFirstError: '먼저 Dropbox 계정에 연결해 주세요.',
      loadFoldersFailedError: 'Google Drive 폴더 목록을 불러오지 못했습니다.',
      loadDropboxFoldersFailedError: 'Dropbox 폴더 목록을 불러오지 못했습니다.',
      createFolderFailedError: 'Google Drive에 새 폴더를 만들지 못했습니다.',
      createDropboxFolderFailedError: 'Dropbox에 새 폴더를 만들지 못했습니다.',
      missingBuildAuthKeyNotice:
        'APK 빌드 시 인증 키(GitHub Secrets)가 포함되지 않았습니다. 아래에 Google Cloud 데스크톱 앱 클라이언트 ID와 보안 비밀번호를 한 번만 입력하면 기기에 저장되어 바로 로그인 창이 열립니다.',
      missingDropboxAppKeyNotice:
        'VITE_DROPBOX_APP_KEY가 설정되지 않았습니다. 아래에 Dropbox App Console에서 발급받은 App Key를 한 번만 입력하면 기기에 저장되어 PKCE 로그인 창이 바로 열립니다.',
      enterClientIdError: '클라이언트 ID를 입력해 주세요.',
      enterDropboxAppKeyError: 'Dropbox App Key를 입력해 주세요.',
      openOAuthFailedError: 'Google OAuth 로그인 창을 열지 못했습니다.',
      openDropboxOAuthFailedError: 'Dropbox OAuth 로그인 창을 열지 못했습니다.',
      openCloudProjectFailedError: '클라우드 프로젝트 열기에 실패했습니다.',
      openLocalFolderFailedError: '기기 내부 .scriv 폴더를 열지 못했습니다.',
      reopenRecentLocalFailedError:
        '최근 로컬 프로젝트를 다시 열지 못했습니다.',
      blockedGoogleDriveInLocalError:
        'Google Drive 앱 경로는 로컬 저장소 열기에서 사용할 수 없습니다. 기기 내장 저장소(Documents, Download 등)의 폴더를 선택하거나, 앱 내 [Google Drive 클라우드] 메뉴로 열어 주세요.',
      blockedExternalCloudInLocalError:
        '외부 클라우드 및 가상 저장소 경로는 로컬 저장소 열기에서 지원되지 않습니다. 기기 내장 저장소(Documents, Download 등)에 있는 .scriv 폴더를 선택해 주세요.',
      dialogAria: '프로젝트 열기 및 저장소 전환',
      headerTitle: '프로젝트 열기 · 저장소 선택',
      headerSubtitle:
        'Google Drive · Dropbox 클라우드 연동 또는 내 기기 내부 폴더 직접 열기',
      closeAria: '프로젝트 탐색기 닫기',
      connectGoogleCardTitle: 'Google Drive 연결하기',
      connectGoogleCardDesc:
        '원클릭 OAuth 로그인 · 클라우드 폴더 직접 탐색 및 열기',
      connectDropboxCardTitle: 'Dropbox 연결하기',
      connectDropboxCardDesc:
        'OAuth 2.0 PKCE 직결 연동 · 클라우드 .scriv 실시간 동기화',
      cloudActiveBadge: '클라우드 활성',
      dropboxActiveBadge: 'Dropbox 활성',
      googleAccountConnected: 'Google 계정 연결됨',
      googleAccountDisconnected: 'Google 계정 미연결',
      dropboxAccountConnected: 'Dropbox 계정 연결됨',
      dropboxAccountDisconnected: 'Dropbox 계정 미연결',
      pkceActiveHint: 'OAuth 2.0 PKCE + 자동 토큰 갱신(Silent Refresh) 활성',
      systemBrowserLoginHint: '시스템 기본 브라우저로 안전하게 로그인합니다',
      waitingBrowserAuth: '브라우저 승인 대기 중...',
      continueWithGoogle: 'Google 계정으로 계속하기',
      continueWithDropbox: 'Dropbox 계정으로 계속하기',
      closeDriveFolderPicker: '드라이브 폴더 탐색기 닫기',
      openDriveFolderPicker: '+ 드라이브에서 폴더 직접 선택',
      closeDropboxFolderPicker: 'Dropbox 폴더 탐색기 닫기',
      openDropboxFolderPicker: '+ Dropbox에서 폴더 직접 선택',
      closeAuthKeyInput: '인증 키 입력란 닫기',
      openAuthKeyInput: '인증 키 직접 입력 · 변경',
      closeDropboxAppKeyInput: 'Dropbox App Key 입력란 닫기',
      openDropboxAppKeyInput: 'Dropbox App Key 직접 입력 · 변경',
      authKeySetupGuidePrefix: 'Google Cloud Console에서 발급한 ',
      authKeySetupGuideStrong: '데스크톱 앱',
      authKeySetupGuideSuffix:
        ' 유형의 클라이언트 ID와 보안 비밀번호를 입력하면 기기에 영구 저장됩니다.',
      dropboxAppKeyGuide:
        'Dropbox App Console에서 발급한 App Key를 입력하면 별도 백엔드 없이 OAuth 2.0 PKCE로 안전하게 연동됩니다.',
      dropboxAppKeyPlaceholder: 'Dropbox App Key 입력 (예: abcd1234efgh567)',
      dropboxAppKeyAria: 'Dropbox App Key',
      clientIdPlaceholder: '클라이언트 ID 붙여넣기 (예: 1234567890-abcdef...)',
      clientIdAria: '클라우드 클라이언트 ID',
      clientSecretPlaceholder: '보안 비밀번호 (예: GOCSPX-...)',
      clientSecretAria: '클라우드 클라이언트 보안 비밀번호',
      saveAndOpenLoginButton: '저장 후 로그인 창 열기',
      cancelOAuthPendingButton: '브라우저 창을 닫으셨나요? 승인 대기 취소',
      stepUpAria: '상위 폴더로 이동',
      stepUpLabel: '상위',
      newFolderPlaceholder: '새 폴더 이름 (예: 내 소설.scriv)',
      newCloudFolderAria: '새 클라우드 폴더 이름',
      creatingFolder: '생성 중...',
      loadingFolders: '폴더 목록을 불러오는 중...',
      emptyRootFoldersHint:
        '표시할 하위 폴더가 없습니다. 상단 [새 폴더]로 새 프로젝트 폴더를 만들 수 있습니다.',
      emptySubfoldersHint:
        '하위 폴더가 없습니다. 아래 [현재 폴더 선택하여 열기] 버튼을 누르면 이 폴더를 바로 엽니다.',
      selectCurrentFolderButton: (name) =>
        `현재 폴더 선택하여 열기 (${name})`,
      cloudScrivListHeading: '클라우드 .scriv 목록',
      connectToViewScrivHint:
        '위 버튼을 눌러 Google 계정을 연결하면 내 드라이브의 .scriv 프로젝트가 표시되며, 원하는 폴더를 직접 선택할 수도 있습니다.',
      noAutoScrivFoundHint:
        '자동 검색된 .scriv 프로젝트가 없습니다. 위의 [+ 드라이브에서 폴더 직접 선택]으로 원하는 폴더를 열어보세요.',
      dropboxScrivListHeading: 'Dropbox .scriv 목록',
      connectDropboxToViewScrivHint:
        '위 버튼을 눌러 Dropbox 계정을 연결하면 .scriv 프로젝트 목록이 표시되며, 원하는 폴더를 직접 탐색하여 열 수도 있습니다.',
      noAutoDropboxScrivFoundHint:
        '자동 검색된 .scriv 프로젝트가 없습니다. 위의 [+ Dropbox에서 폴더 직접 선택]으로 원하는 폴더를 열어보세요.',
      localCardTitle: '기기 내부의 .scriv 폴더 열기',
      localCardDesc: '로그인 없이 기기 폴더 선택 모드로 즉시 작업 시작',
      localActiveBadge: '로컬 활성',
      localPickerGuidePrefix:
        '모바일 내부 저장소(Download, Documents 등)나 PC의 ',
      localPickerGuideMiddle: ' 폴더(또는 새 빈 폴더)를 ',
      localPickerGuideStrong: '폴더 선택 모드',
      localPickerGuideSuffix: '로 직접 열어 실시간 저장합니다.',
      openingFolderPicker: '폴더 선택기 여는 중...',
      openLocalScrivButton: '+ 기기에서 .scriv 폴더 열기',
      recentLocalHeading: '최근 열어본 로컬 프로젝트',
      oneTapReopenHint: '원터치 다시 열기',
      emptyRecentLocalHint:
        '한 번 열었던 기기 내 .scriv 폴더 권한과 경로가 자동 저장되어 다음 실행 시 원터치로 바로 열 수 있습니다.',
      removeFromRecentAria: (name) => `${name} 최근 목록에서 제거`,
      activeLocalAdapterLabel:
        '활성 로컬 파일시스템 어댑터 (LocalFileSystemStorageProvider)',
      activeDriveAdapterLabel:
        '활성 Google Drive 어댑터 (GoogleDriveStorageProvider & Sync Guard)',
      activeDropboxAdapterLabel:
        '활성 Dropbox 어댑터 (DropboxStorageProvider & Sync Guard)',
      localPathLabel: (path) => `로컬 경로: ${path}`,
      mappedUuidCountLabel: (count) => `매핑된 UUID 폴더: ${count}개`,
      latestAutoBackupLabel: (name) => `최근 자동 백업: _backup_scrivx/${name}`,
    },
    conflict: {
      title: '동기화 충돌 감지 (Sync Guard)',
      subtitle: '원고 유실 방지를 위해 자동 업로드를 일시 중지했습니다.',
      targetItem: (title) => `대상 항목: ${title}`,
      baseServerTime: '불러올 때 서버 시간',
      latestCloudTime: '클라우드 최신 수정 (PC)',
      myLocalTime: '내 로컬 수정 시간',
      explanation:
        '앱에서 문서를 불러온 이후 Google Drive의 파일이 다른 기기(예: PC 데스크톱 환경)에서 수정되었습니다. 처리 방식을 선택해 주세요.',
      explanationDropbox:
        '앱에서 문서를 불러온 이후 Dropbox의 파일이 다른 기기(예: PC/Mac 데스크톱 환경)에서 수정되었습니다. 처리 방식을 선택해 주세요.',
      splitSaveTitle: '안전하게 새 파일로 분리 저장 (권장)',
      splitSaveDesc:
        '바인더의 동일 위치에 “원래제목 (모바일 사본_날짜)” 새 문서(새 UUID)를 생성하여 PC 원고와 모바일 원고를 둘 다 100% 보존합니다.',
      overwriteMobileTitle: '내 모바일 버전으로 덮어쓰기',
      overwriteMobileDesc:
        '클라우드 버전을 무시하고 현재 작성한 내용으로 강제 업로드합니다.',
      loadCloudTitle: '클라우드 버전 불러오기',
      loadCloudDesc:
        '현재 수정을 취소하고 PC에서 수정된 최신 내용을 불러옵니다.',
    },
  },

  en: {
    common: {
      untitled: 'Untitled',
      untitledSheet: 'Untitled Sheet',
      newFolder: 'New Folder',
      close: 'Close',
      cancel: 'Cancel',
      confirm: 'OK',
      save: 'Save',
      add: 'Add',
      create: 'Create',
      select: 'Select',
      open: 'Open',
      opened: 'Opened',
      logout: 'Sign Out',
      refresh: 'Refresh',
      formatCharCount: (count) =>
        `${count.toLocaleString('en-US')} ${count === 1 ? 'char' : 'chars'}`,
    },
    itemAction: {
      textSheet: 'Text Sheet',
      folder: 'Folder',
      rename: 'Rename',
      moveUp: 'Move Up',
      moveDown: 'Move Down',
      moveToFolder: 'Move to Folder...',
      restoreToDraft: 'Restore to Draft',
      restoreToFolder: 'Restore to Folder...',
      openInSplitView: 'Open in Split View',
      deletePermanent: 'Delete Permanently',
      moveToTrash: 'Move to Trash',
      enterNamePlaceholder: 'Enter a name',
      moveModalTitle: 'Select Destination Folder',
      moveModalSubtitle: (title) => `Choose where to move '${title}'.`,
      moveToBinderRoot: 'Binder Top Level (Move as Root Folder)',
      currentFolderBadge: 'Current',
      noValidFolders: 'No available destination folders.',
    },
    library: {
      noProjectOpen: 'No Project Open',
      emptySystemFolderTitle: (type, fallback) => {
        if (type === 'DraftFolder' && fallback === '원고 (Draft)') {
          return 'Draft';
        }
        if (type === 'ResearchFolder' && fallback === '자료 (Research)') {
          return 'Research';
        }
        const normalizedFallback = fallback.replace(/쓰레기통/g, '휴지통');
        if (
          type === 'TrashFolder' &&
          (normalizedFallback === '휴지통 (Trash)' || normalizedFallback === '휴지통')
        ) {
          return 'Trash';
        }
        return normalizedFallback;
      },
      collapseSubfolders: 'Collapse subfolders',
      expandSubfolders: 'Expand subfolders',
      folderMenu: 'Folder menu',
      switchProjectTitle:
        'Switch project (Google Drive / Dropbox / On-Device Local Folder)',
      localMode: 'On-Device Local Mode',
      driveConnected: 'Google Drive Connected',
      driveDisconnectedOpen: 'Google Drive Disconnected · Open Project',
      dropboxConnected: 'Dropbox Connected',
      dropboxDisconnectedOpen: 'Dropbox Disconnected · Open Project',
      workingOffline: (dirty) =>
        `Working Offline${dirty > 0 ? ` (${dirty} pending)` : ''}`,
      localScrivBadge: 'Local .scriv',
      cloudBadge: 'Cloud',
      googleDriveBadge: 'Google Drive',
      dropboxBadge: 'Dropbox',
      binderTreeAria: 'Binder folder tree',
      projectStorage: 'Project Storage',
      cloudProjectSection: 'Cloud Projects',
      driveScrivListFallback: 'Google Drive .scriv Projects',
      dropboxScrivListFallback: 'Dropbox .scriv Projects',
      continueWithGoogle: 'Google Drive',
      continueWithDropbox: 'Dropbox',
      googleLoginFailed: 'Failed to launch Google sign-in.',
      dropboxLoginFailed: 'Failed to launch Dropbox sign-in.',
      localProjectSection: 'On-Device (Local) Project',
      openLocalScrivButton: '+ Open .scriv Folder on Device',
      openLocalFailed: 'Failed to open local .scriv folder.',
      recentLocalProjects: 'Recent Local Projects',
      oneTapReopenHint: 'One-tap reopen',
      reopenRecentFailed: 'Failed to reopen recent local project.',
      binderLibrary: 'Binder',
      newRootFolder: 'New Root Folder',
      openSettingsAria: 'Open settings',
      renameFolderTitle: 'Rename Folder',
      addNewRootFolderTitle: 'New Root Folder',
      folderNamePlaceholder: 'Enter folder name',
    } as AppMessages['library'],
    sheets: {
      containsSubitems: (count) =>
        `Contains ${count} ${count === 1 ? 'item' : 'items'}`,
      emptyFolder: 'Empty folder',
      sheetCountPrefix: (count) =>
        `${count} ${count === 1 ? 'sheet' : 'sheets'} · `,
      folderSummary: (sheetCount, totalChars) =>
        `${sheetCount.toLocaleString('en-US')} ${sheetCount === 1 ? 'sheet' : 'sheets'} · ${totalChars.toLocaleString('en-US')} ${totalChars === 1 ? 'char' : 'chars'}`,
      emptyBodyPreview: 'Document is empty.',
      moreMenuAria: (title) => `More actions for ${title}`,
      currentFolderActionsAria: 'Current folder actions',
      openLibraryAria: 'Open library',
      documentListTitle: 'Documents',
      emptyTrashButton: 'Empty',
      addMenuAria: 'Add new item',
      addMenuTitle: 'Add new text or folder',
      newTextMenuItem: 'New Text',
      newFolderMenuItem: 'New Folder',
      renameCurrentFolderMenuItem: 'Rename Folder',
      moveCurrentFolderMenuItem: 'Move to Folder',
      trashCurrentFolderMenuItem: 'Move to Trash',
      newTextButton: '+ New Text',
      newFolderButton: '+ New Folder',
      cannotAddTextInTrash: 'Cannot create new text sheets inside Trash',
      addNewTextTitle: 'Add new text sheet',
      cannotAddFolderInTrash: 'Cannot create new folders inside Trash',
      addNewFolderTitle: 'Add new folder',
      trashIsEmpty: 'Trash is empty',
      noDocumentsInFolder: 'No documents in this folder',
      emptyFolderGuide:
        'Tap [+] above to add a new text sheet or folder and start writing.',
      renameItemTitle: 'Rename',
      addSubfolderTitle: 'New Subfolder',
      folderNamePlaceholder: 'Enter folder name',
      searchTriggerPlaceholder: 'Search sheets',
      searchProjectAria: 'Search across project',
      searchProjectTitle: 'Project-wide Search (Ctrl+Shift+F)',
      searchProjectPlaceholder: 'Search titles, body, synopsis, notes...',
      includeTrashLabel: 'Include Trash',
      searchResultCount: (count) =>
        `${count.toLocaleString('en-US')} ${count === 1 ? 'result' : 'results'}`,
      noSearchResults: 'No matching documents found',
      searchFieldTitle: 'Title',
      searchFieldContent: 'Body',
      searchFieldSynopsis: 'Synopsis',
      searchFieldNotes: 'Notes',
      inTrashBadge: 'Trash',
      matchCountBadge: (count) =>
        `${count} ${count === 1 ? 'match' : 'matches'}`,
    },
    editor: {
      prosePlaceholder: 'Start writing here...',
      counterOptions: {
        chars: 'Characters (with spaces)',
        charsNoSpace: 'Characters (no spaces)',
        words: 'Word Count',
      },
      sidebarToggleAria: 'Toggle sidebar',
      sidebarToggleTitle: 'Toggle sidebar',
      findReplaceAria: 'Find and replace in document',
      findReplaceTitle: 'Find & Replace in Document (Ctrl+F)',
      splitViewToggleAria: 'Toggle split view',
      splitViewToggleTitle: 'Split Editor View (Side-by-side / Stacked)',
      splitDirectionVertical: 'Side-by-Side Split',
      splitDirectionHorizontal: 'Top-and-Bottom Split',
      splitSelectSheetAria: 'Select sheet for split pane',
      closeSplitPaneAria: 'Close split view',
      quickFocusAria: 'Quick writing focus toggles',
      quickFocusTitle:
        'Quick toggles for Typewriter Mode, Paragraph Focus & Smart Punctuation',
      distractionFreeAria: 'Toggle focus mode',
      distractionFreeTitle: 'Focus Mode (Hide sidebars)',
      synopsisNotesAria: 'Synopsis and document notes',
      synopsisNotesTitle: 'Synopsis & Document Notes Floating Card',
      syncStatusAria: 'Sync status',
      openSettingsAria: 'Open settings',
      openSettingsTitle: 'Preferences',
      quickPopoverTitle: 'Focus & Punctuation',
      allSettingsButton: 'All Settings',
      typewriterTitle: 'Typewriter Mode',
      typewriterDesc: 'Keep active line centered vertically',
      paragraphFocusTitle: 'Paragraph Focus',
      paragraphFocusDesc: 'Highlight only the current paragraph',
      smartPunctTitle: 'Smart Punctuation',
      smartPunctDesc: 'Auto-convert … · ― · “” · ‘’',
      counterDisplayHeading: 'Counter Display',
      noSheetSelectedTitle: 'No Text Sheet Selected',
      noProjectOpenTitle: 'No Project Open',
      noSheetSelectedDesc:
        'Select a sheet from the document list or create a new text sheet to begin writing.',
      noProjectOpenDesc:
        'Open a .scriv project from Google Drive, Dropbox, or on-device storage, or create a new sheet.',
      openScrivProjectButton: 'Open Project',
      createNewTextSheetButton: 'Create New Text Sheet',
      counterBadgeTitle:
        'Click to cycle Characters (with spaces) / Characters (no spaces) / Word Count',
      readingTime: (minutes) => `~${minutes} min read`,
      footerSyncShort: {
        savedAuto: 'Auto-saved',
        savedManual: 'Saved',
        saving: 'Saving…',
        pending: (dirty) => `${dirty} pending`,
        offline: (dirty) =>
          dirty > 0 ? `Offline · ${dirty} queued` : 'Saved offline',
        conflict: 'Sync conflict',
        error: 'Sync error',
      },
      bubbleMenu: {
        toolbarAria: 'Inline text formatting menu',
        boldAria: 'Bold',
        boldTitle: 'Bold (Ctrl+B)',
        italicAria: 'Italic',
        italicTitle: 'Italic (Ctrl+I)',
        underlineAria: 'Underline',
        underlineTitle: 'Underline (Ctrl+U)',
      },
      findBar: {
        findPlaceholder: 'Find in sheet...',
        replacePlaceholder: 'Replace with...',
        matchCount: (current, total) => `${current} / ${total}`,
        noMatches: '0 matches',
        caseSensitiveTitle: 'Match Case (Aa)',
        prevMatchTitle: 'Previous Match (Shift+Enter)',
        nextMatchTitle: 'Next Match (Enter)',
        toggleReplaceTitle: 'Toggle Replace Row',
        replaceButton: 'Replace',
        replaceAllButton: 'Replace All',
        closeFindTitle: 'Close Find Bar (Esc)',
      },
      syncStatus: {
        localSaving: 'Saving to local folder...',
        localPendingAuto: (dirty, sec) =>
          `${dirty} pending change(s) · Auto-save every ${sec}s (tap to save now)`,
        localPendingManual: (dirty) =>
          `${dirty} unsaved change(s) · Auto-save OFF (tap to save now)`,
        localSavedAuto: (sec) =>
          `Saved to local folder · Auto-save ON (every ${sec}s)`,
        localSavedManual:
          'Saved to local folder · Auto-save OFF (manual save mode)',
        conflictDetected:
          'Sync conflict detected · Choose a resolution in Sync Guard',
        noCloudProject: 'No cloud project open · Open a project to start',
        offlineDirty: (dirty) =>
          `Working offline · ${dirty} change(s) queued in IndexedDB`,
        offlineClean: 'Working offline · Local-first IndexedDB mode',
        syncingDrive: 'Syncing with Google Drive...',
        syncingDropbox: 'Syncing with Dropbox...',
        drivePendingAuto: (dirty, sec) =>
          `${dirty} pending change(s) · Auto-sync every ${sec}s (tap to sync now)`,
        drivePendingManual: (dirty) =>
          `${dirty} unsynced change(s) · Auto-save OFF (tap to sync now)`,
        syncErrorRetry: 'Sync error occurred · Tap to retry',
        driveSyncedAuto: (sec) =>
          `Synced online · Auto-sync ON (every ${sec}s)`,
        driveSyncedManual:
          'Synced online · Auto-save OFF (manual sync mode)',
      },
    },
    quickRef: {
      cardAria: 'Synopsis and document notes floating card',
      subtitle: 'Quick Reference · Auto-Sync',
      splitTitle: 'Split view',
      splitLabel: 'Split',
      synopsisOnlyTitle: 'Synopsis only',
      synopsisLabel: 'Synopsis',
      notesOnlyTitle: 'Document notes only',
      notesLabel: 'Notes',
      closeCardAria: 'Close floating card',
      synopsisHeader: 'Synopsis (synopsis.txt)',
      synopsisPlaceholder:
        'Write a brief scene summary or outline for this sheet...',
      notesHeader: 'Document Notes (notes.rtf)',
      notesPlaceholder:
        'Jot down character arcs, foreshadowing, or research notes...',
    },
    settings: {
      dialogAria: 'Settings',
      title: 'Settings',
      subtitle: 'Theme & Typography · Editor & Writing · Sync & Account',
      closeAria: 'Close settings',
      categoryTablistAria: 'Settings categories',
      tabs: {
        theme: 'Theme & Type',
        writing: 'Editor & Writing',
        sync: 'Sync & Account',
      },
      language: {
        sectionTitle: 'Language (언어)',
        selectAria: 'Select app display language',
        description: (resolvedLabel) =>
          `Current display language: ${resolvedLabel}`,
        options: {
          ko: '한국어',
          koDesc: '앱 인터페이스를 한국어로 표시합니다',
          en: 'English',
          enDesc: 'Display the app interface in English',
        },
      },
      colorPickerAria: (label) => `${label} color picker`,
      hexInputAria: (label) => `${label} HEX input`,
      theme: {
        presetHeading: 'Theme Presets',
        overwritePresetButton: 'Overwrite Current Preset',
        presetOverwrittenNotice: 'Saved changes to current preset.',
        presetSelectAria: 'Select preset',
        customUnsavedOption: 'Custom (Unsaved adjustments)',
        builtInGroupLabel: 'Built-in Themes',
        lightPresetName: 'Light Theme',
        darkPresetName: 'Dark Theme',
        customGroupLabel: 'Saved Custom Presets',
        customPresetMeta: (name, fontSize, lineHeight) =>
          `${name} (${fontSize}px · Line ${lineHeight})`,
        newPresetPlaceholder: 'New preset name',
        newPresetAria: 'New preset name',
        saveAsNewPresetButton: 'Save as New Preset',
        deleteCurrentPresetButton: 'Delete Preset',
        defaultCustomPresetName: (index) => `Custom Preset ${index}`,
        presetSavedNotice: (name) => `Saved preset '${name}'.`,
        presetDeletedNotice: (name) => `Deleted '${name}'.`,
        selectedPresetFallback: 'selected preset',
        customColorsHeading: 'Custom Colors',
        bgColorLabel: 'Background',
        textColorLabel: 'Text Color',
        accentColorLabel: 'Accent Color',
        fontHeading: 'Font Family (7 Built-in + Custom Fonts)',
        builtInFontNames: {
          pretendard: 'Pretendard',
          ridibatang: 'RIDIBatang',
          'nanum-myeongjo': 'Nanum Myeongjo',
          'noto-sans-kr': 'Noto Sans KR',
          'noto-serif-kr': 'Noto Serif KR',
          'source-han-sans-kr': 'Source Han Sans KR',
          'source-han-serif-kr': 'Source Han Serif KR',
          inter: 'Inter',
          'open-sans': 'Open Sans',
          lora: 'Lora',
          merriweather: 'Merriweather',
          'libre-baskerville': 'Libre Baskerville',
          'eb-garamond': 'EB Garamond',
        },
        importedCustomFonts: 'Imported Custom Fonts',
        deleteCustomFontAria: (name) => `Delete custom font ${name}`,
        importCustomFontButton: '+ Import Custom Font (.ttf, .otf)',
        fontLoadedNotice: (name) =>
          `Font '${name}' imported and saved permanently.`,
        fontLoadFailed: 'Failed to load font file.',
        typographyHeading: 'Typography & Layout',
        fontSizeLabel: 'Font Size',
        lineHeightLabel: 'Line Height',
        paragraphSpacingLabel: 'Paragraph Spacing',
        textIndentLabel: 'First-Line Indent',
        paddingXLabel: 'Horizontal Margin',
        livePreviewLabel: 'Live Typography Preview',
        previewLine1:
          'Font size, line height, and paragraph spacing update in real time.',
        previewLine2Prefix: 'Focus on your manuscript with comfortable type and a ',
        previewLine2Highlight: 'crisp accent color',
        previewLine2Suffix: '.',
      },
      autoSave: {
        sectionTitle: 'Auto-Save · Auto-Sync',
        toggleTitle: 'Auto-Save (Auto-Sync)',
        enabledDesc: (sec) =>
          `ON · Automatically saves & syncs manuscript changes every ${sec}s.`,
        disabledDesc:
          'OFF · Automatic saving is paused; changes save only when triggered manually.',
        intervalTitle: 'Auto-Save Interval (seconds)',
        intervalRangeHint: (def, min, max) =>
          `Default ${def}s · Customize between ${min}s and ${max}s`,
        intervalInputAria: 'Auto-save interval (seconds)',
        intervalUnitSuffix: 'sec',
        presetDefault: (sec) => `${sec}s (Default)`,
        presetSec: (sec) => `${sec}s`,
      },
      writing: {
        smartInputHeading: 'Smart Input Assistance',
        smartPunctTitle: 'Smart Punctuation',
        smartPunctDesc: 'Auto-convert ... -> …, -- -> ―, and smart quotes',
        immersiveHeading: 'Immersive Focus Modes',
        typewriterTitle: 'Typewriter Scrolling',
        typewriterDesc:
          'Smoothly keeps the active typing line vertically centered on screen.',
        paragraphFocusTitle: 'Paragraph Focus Mode',
        paragraphFocusDesc:
          'Keeps the active paragraph at 100% clarity while dimming surrounding paragraphs.',
        counterHeading: 'Bottom Counter Display',
        counterRadiogroupAria: 'Select bottom counter display mode',
        counterRadios: {
          charsTitle: 'Characters (with spaces)',
          charsDesc:
            'Displays total character count excluding line breaks.',
          charsNoSpaceTitle: 'Characters (no spaces)',
          charsNoSpaceDesc:
            'Displays pure manuscript character count excluding all whitespace.',
          wordsTitle: 'Word Count',
          wordsDesc:
            'Displays word count separated by spaces and line breaks.',
        },
      },
      sync: {
        googleConnectedFallback: 'Google Account Connected',
        noGoogleConnected: 'No Google Account Connected',
        oauthStatusConnected: (dirty) =>
          `Google Drive OAuth 2.0 (PKCE) connected · ${dirty} pending change(s)`,
        oauthStatusLocalMode:
          'Currently working directly in on-device local .scriv mode',
        oauthStatusDisconnected:
          'Connect your Google account to open cloud .scriv projects',
        waitingBrowserAuth: 'Waiting for browser authorization...',
        continueWithGoogle: 'Continue with Google',
        browserAuthStartedNotice:
          'Please complete Google account authorization in your system browser.',
        oauthOpenFailed: 'Failed to open Google OAuth sign-in window.',
        loggedOutNotice: 'Signed out from Google Drive.',
        dropboxConnectedFallback: 'Dropbox Account Connected',
        noDropboxConnected: 'No Dropbox Account Connected',
        dropboxStatusConnected: (dirty) =>
          `Dropbox OAuth 2.0 (PKCE) connected · ${dirty} pending change(s)`,
        dropboxStatusDisconnected:
          'Connect your Dropbox account to open cloud .scriv projects',
        continueWithDropbox: 'Continue with Dropbox',
        dropboxBrowserAuthStartedNotice:
          'Please complete Dropbox account authorization in your system browser.',
        dropboxOauthOpenFailed: 'Failed to open Dropbox OAuth sign-in window.',
        dropboxLoggedOutNotice: 'Signed out from Dropbox.',
        openExplorerSwitchButton: 'Open Project · Switch Storage',
        localSectionTitle: 'On-Device Local .scriv Folder',
        localOpenedPath: (path) => `Open path: ${path}`,
        localSectionDesc:
          'Open and edit .scriv folders directly on your device without signing in.',
        openLocalFolderButton: '+ Open .scriv Folder on Device',
        syncCacheHeading: 'Sync & Offline Cache Controls',
        syncNowButton: 'Sync Now',
        clearOfflineCacheButton: 'Clear Offline Cache',
        localSavedImmediateNotice:
          'Changes saved immediately to local .scriv folder.',
        conflictModalOpenedNotice:
          'Sync conflict detected. Opened Sync Guard resolution dialog.',
        offlineForcedSaveNotice:
          'Offline: forced immediate snapshot save to local IndexedDB.',
        syncCompletedNotice: 'Immediate sync completed.',
        cacheClearedNotice:
          'Cleared local IndexedDB offline cache and sync queue.',
        devToolsToggle: 'Offline Simulation & Raw Project Inspector',
        switchOfflineButton: 'Simulate Offline Mode',
        restoreOnlineButton: 'Restore Online (Flush Queue)',
        closeRawInspector: 'Hide Raw Project Files (.scrivx / RTF)',
        openRawInspector: 'Inspect Live Project Files (.scrivx / RTF)',
        noSelectedTextSheet: '(No text sheet selected)',
      },
    },
    explorer: {
      internalStoragePrefix: 'Internal Storage',
      myDrive: 'My Drive',
      sharedWithMe: 'Shared with me',
      dropboxRoot: 'My Dropbox',
      connectGoogleFirstError: 'Please sign in with Google first.',
      connectDropboxFirstError: 'Please sign in with Dropbox first.',
      loadFoldersFailedError: 'Failed to load Google Drive folders.',
      loadDropboxFoldersFailedError: 'Failed to load Dropbox folders.',
      createFolderFailedError: 'Failed to create folder in Google Drive.',
      createDropboxFolderFailedError: 'Failed to create folder in Dropbox.',
      missingBuildAuthKeyNotice:
        'OAuth credentials were not bundled at build time. Enter your Google Cloud Desktop App Client ID and Secret once below to save them on this device and sign in.',
      missingDropboxAppKeyNotice:
        'VITE_DROPBOX_APP_KEY is not configured. Enter your Dropbox App Console App Key once below to save it on this device and sign in with PKCE.',
      enterClientIdError: 'Please enter a Client ID.',
      enterDropboxAppKeyError: 'Please enter a Dropbox App Key.',
      openOAuthFailedError: 'Failed to open Google OAuth sign-in window.',
      openDropboxOAuthFailedError: 'Failed to open Dropbox OAuth sign-in window.',
      openCloudProjectFailedError: 'Failed to open cloud project.',
      openLocalFolderFailedError: 'Failed to open local .scriv folder.',
      reopenRecentLocalFailedError: 'Failed to reopen recent local project.',
      blockedGoogleDriveInLocalError:
        'Google Drive app folders cannot be opened in Local Mode. Please select a folder on your device internal storage (e.g. Documents or Download), or use the [Google Drive Cloud] menu in the app.',
      blockedExternalCloudInLocalError:
        'External cloud or virtual storage locations are not supported in Local Mode. Please select a .scriv folder stored on your device internal storage (e.g. Documents or Download).',
      dialogAria: 'Open project and switch storage',
      headerTitle: 'Open Project · Select Storage',
      headerSubtitle:
        'Connect Google Drive or Dropbox cloud folders, or open a local folder on your device',
      closeAria: 'Close project explorer',
      connectGoogleCardTitle: 'Connect Google Drive',
      connectGoogleCardDesc:
        'One-click OAuth sign-in · Browse & open cloud folders directly',
      connectDropboxCardTitle: 'Connect Dropbox',
      connectDropboxCardDesc:
        'Direct OAuth 2.0 PKCE sync · Real-time cloud .scriv sync',
      cloudActiveBadge: 'Cloud Active',
      dropboxActiveBadge: 'Dropbox Active',
      googleAccountConnected: 'Google Account Connected',
      googleAccountDisconnected: 'Not Signed In',
      dropboxAccountConnected: 'Dropbox Account Connected',
      dropboxAccountDisconnected: 'Not Signed In',
      pkceActiveHint: 'OAuth 2.0 PKCE + Silent Token Refresh active',
      systemBrowserLoginHint: 'Signs in securely via your system browser',
      waitingBrowserAuth: 'Waiting for browser authorization...',
      continueWithGoogle: 'Continue with Google',
      continueWithDropbox: 'Continue with Dropbox',
      closeDriveFolderPicker: 'Close Drive Folder Browser',
      openDriveFolderPicker: '+ Browse & Select Folder in Drive',
      closeDropboxFolderPicker: 'Close Dropbox Folder Browser',
      openDropboxFolderPicker: '+ Browse & Select Folder in Dropbox',
      closeAuthKeyInput: 'Hide OAuth Credentials Form',
      openAuthKeyInput: 'Enter / Change OAuth Credentials',
      closeDropboxAppKeyInput: 'Hide Dropbox App Key Form',
      openDropboxAppKeyInput: 'Enter / Change Dropbox App Key',
      authKeySetupGuidePrefix: 'Enter your Google Cloud Console ',
      authKeySetupGuideStrong: 'Desktop App',
      authKeySetupGuideSuffix:
        ' Client ID and Client Secret to save them on this device.',
      dropboxAppKeyGuide:
        'Enter your Dropbox App Console App Key to connect directly via OAuth 2.0 PKCE without a backend server.',
      dropboxAppKeyPlaceholder: 'Enter Dropbox App Key (e.g. abcd1234efgh567)',
      dropboxAppKeyAria: 'Dropbox App Key',
      clientIdPlaceholder: 'Paste Client ID (e.g. 1234567890-abcdef...)',
      clientIdAria: 'Cloud Client ID',
      clientSecretPlaceholder: 'Client Secret (e.g. GOCSPX-...)',
      clientSecretAria: 'Cloud Client Secret',
      saveAndOpenLoginButton: 'Save & Sign In',
      cancelOAuthPendingButton: 'Closed the browser? Cancel waiting',
      stepUpAria: 'Go to parent folder',
      stepUpLabel: 'Up',
      newFolderPlaceholder: 'New folder name (e.g. My Novel.scriv)',
      newCloudFolderAria: 'New cloud folder name',
      creatingFolder: 'Creating...',
      loadingFolders: 'Loading folders...',
      emptyRootFoldersHint:
        'No subfolders found. Use [New Folder] above to create a project folder.',
      emptySubfoldersHint:
        'No subfolders inside. Tap [Select & Open Current Folder] below to open this folder.',
      selectCurrentFolderButton: (name) =>
        `Select & Open Current Folder (${name})`,
      cloudScrivListHeading: 'Cloud .scriv Projects',
      connectToViewScrivHint:
        'Sign in with Google above to list .scriv projects in your Drive or browse any folder directly.',
      noAutoScrivFoundHint:
        'No .scriv folders auto-detected. Use [+ Browse & Select Folder in Drive] above to choose any folder.',
      dropboxScrivListHeading: 'Dropbox .scriv Projects',
      connectDropboxToViewScrivHint:
        'Sign in with Dropbox above to list .scriv projects or browse any folder directly.',
      noAutoDropboxScrivFoundHint:
        'No .scriv folders auto-detected. Use [+ Browse & Select Folder in Dropbox] above to choose any folder.',
      localCardTitle: 'Open Local .scriv Folder on Device',
      localCardDesc:
        'Start writing immediately using native folder selection without signing in',
      localActiveBadge: 'Local Active',
      localPickerGuidePrefix: 'Open a ',
      localPickerGuideMiddle:
        ' folder (or empty folder) on your mobile storage or PC in ',
      localPickerGuideStrong: 'folder selection mode',
      localPickerGuideSuffix: ' for direct saving.',
      openingFolderPicker: 'Opening folder picker...',
      openLocalScrivButton: '+ Open .scriv Folder on Device',
      recentLocalHeading: 'Recent Local Projects',
      oneTapReopenHint: 'One-tap reopen',
      emptyRecentLocalHint:
        'Previously opened .scriv folder paths and permissions are remembered for instant one-tap reopening.',
      removeFromRecentAria: (name) => `Remove ${name} from recent list`,
      activeLocalAdapterLabel:
        'Active Local Filesystem Adapter (LocalFileSystemStorageProvider)',
      activeDriveAdapterLabel:
        'Active Google Drive Adapter (GoogleDriveStorageProvider & Sync Guard)',
      activeDropboxAdapterLabel:
        'Active Dropbox Adapter (DropboxStorageProvider & Sync Guard)',
      localPathLabel: (path) => `Local path: ${path}`,
      mappedUuidCountLabel: (count) => `Mapped UUID folders: ${count}`,
      latestAutoBackupLabel: (name) =>
        `Latest auto-backup: _backup_scrivx/${name}`,
    },
    conflict: {
      title: 'Sync Conflict Detected (Sync Guard)',
      subtitle: 'Automatic upload paused to prevent manuscript data loss.',
      targetItem: (title) => `Target Item: ${title}`,
      baseServerTime: 'Base Server Timestamp',
      latestCloudTime: 'Latest Cloud Edit (PC)',
      myLocalTime: 'My Local Edit Timestamp',
      explanation:
        'This file on Google Drive was modified on another device (e.g. PC desktop) after you opened it. Choose how to resolve this conflict.',
      explanationDropbox:
        'This file on Dropbox was modified on another device (e.g. PC/Mac desktop) after you opened it. Choose how to resolve this conflict.',
      splitSaveTitle: 'Save Safely as Separate Copy (Recommended)',
      splitSaveDesc:
        'Creates a new sheet “Title (Mobile Copy_Date)” with a new UUID in the same Binder folder so both PC and mobile versions are 100% preserved.',
      overwriteMobileTitle: 'Overwrite Cloud with Mobile Version',
      overwriteMobileDesc:
        'Replaces the cloud file with your current local edits.',
      loadCloudTitle: 'Load Cloud Version',
      loadCloudDesc:
        'Discards current local edits and loads the latest version from Google Drive.',
    },
  },
};
