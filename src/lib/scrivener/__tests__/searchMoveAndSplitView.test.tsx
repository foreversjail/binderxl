import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorPane } from '../../../components/EditorPane';
import { SheetListPane } from '../../../components/SheetListPane';
import {
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
} from '../../../data/mockScrivenerProject';
import { findTextMatches } from '../../editor/searchHighlightExtension';
import { decodeRtfToPlainText } from '../rtfCodec';
import { moveBinderItemToFolderInScrivx, parseScrivx } from '../scrivxParser';
import { useScrivStore } from '../../../store/useScrivStore';
import { searchProjectDocuments } from '../../../utils/projectSearch';
import { findItemByUuid, isInsideTrash } from '../../../utils/treeUtils';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function seedFullSampleProject() {
  const binder = parseScrivx(INITIAL_MOCK_SCRIVX_XML);
  const draft = binder[0];
  const documents: Record<
    string,
    {
      uuid: string;
      content: string;
      synopsis: string;
      notes: string;
    }
  > = {};

  for (const [uuid, raw] of Object.entries(INITIAL_MOCK_RAW_FILES)) {
    documents[uuid] = {
      uuid,
      content: raw.contentRtf ? decodeRtfToPlainText(raw.contentRtf) : '',
      synopsis: raw.synopsisTxt ?? '',
      notes: raw.notesRtf ? decodeRtfToPlainText(raw.notesRtf) : '',
    };
  }

  const chapterFolders = draft.children.filter((c) => c.type === 'Folder');
  const firstChapter = chapterFolders[0];
  const firstSheet = firstChapter?.children[0] ?? null;

  useScrivStore.setState({
    projectName: '우주 끝의 서점.scriv',
    rawScrivxXml: INITIAL_MOCK_SCRIVX_XML,
    rawFiles: { ...INITIAL_MOCK_RAW_FILES },
    binder,
    documents,
    selectedFolderId: firstChapter.uuid,
    selectedSheetId: firstSheet?.uuid ?? null,
    expandedFolderIds: [draft.uuid, firstChapter.uuid],
    isProjectSearchOpen: false,
    projectSearchQuery: '',
    isSplitView: false,
    splitDirection: 'vertical',
    secondarySheetId: null,
    activeSplitPane: 'primary',
    isDistractionFree: false,
    settings: {
      ...useScrivStore.getState().settings,
      language: 'ko',
    },
  });
}

function setNativeInputValue(input: HTMLInputElement, nextValue: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  )?.set;
  setter?.call(input, nextValue);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Project Search, In-Document Find/Replace, Move/Restore & Tablet/Desktop Split View', () => {
  const originalInnerWidth = window.innerWidth;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    seedFullSampleProject();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1024,
    });
    window.matchMedia = (query: string) =>
      ({
        matches: query.includes('min-width: 768px')
          ? window.innerWidth >= 768
          : window.innerWidth < 768,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    window.matchMedia = originalMatchMedia;
  });

  it('1. moves sheets/folders across folders and restores deleted items from Trash while preserving .scrivx integrity', () => {
    const state0 = useScrivStore.getState();
    const draft = state0.binder[0];
    const research = state0.binder[1];
    const trash = state0.binder[2];
    const chapterFolders = draft.children.filter((c) => c.type === 'Folder');
    const ch1 = chapterFolders[0];
    const ch2 = chapterFolders[1];
    const targetSheet = ch1.children[0];

    // Guard: cannot move a folder into its own descendant or move into TrashFolder
    expect(
      moveBinderItemToFolderInScrivx(
        INITIAL_MOCK_SCRIVX_XML,
        draft.uuid,
        ch1.uuid
      )
    ).toBe(INITIAL_MOCK_SCRIVX_XML);
    expect(
      state0.moveBinderItemToFolder(targetSheet.uuid, trash.uuid)
    ).toBe(false);

    // Move targetSheet from Chapter 1 -> Chapter 2
    const moved = useScrivStore
      .getState()
      .moveBinderItemToFolder(targetSheet.uuid, ch2.uuid);
    expect(moved).toBe(true);

    const afterMove = useScrivStore.getState();
    expect(
      findItemByUuid(afterMove.binder, ch1.uuid)?.children.some(
        (c) => c.uuid === targetSheet.uuid
      )
    ).toBe(false);
    expect(
      findItemByUuid(afterMove.binder, ch2.uuid)?.children.some(
        (c) => c.uuid === targetSheet.uuid
      )
    ).toBe(true);
    expect(afterMove.syncItems.__scrivx__?.dirty).toBe(true);
    expect(afterMove.syncItems.__scrivx__?.requiresBackup).toBe(true);

    // Delete Chapter 2 into Trash, then restore it back to Research
    useScrivStore.getState().deleteBinderItem(ch2.uuid);
    expect(isInsideTrash(useScrivStore.getState().binder, ch2.uuid)).toBe(true);
    expect(
      isInsideTrash(useScrivStore.getState().binder, targetSheet.uuid)
    ).toBe(true);

    const restored = useScrivStore
      .getState()
      .restoreBinderItemFromTrash(ch2.uuid, research.uuid);
    expect(restored).toBe(true);

    const afterRestore = useScrivStore.getState();
    expect(isInsideTrash(afterRestore.binder, ch2.uuid)).toBe(false);
    expect(
      findItemByUuid(afterRestore.binder, research.uuid)?.children.some(
        (c) => c.uuid === ch2.uuid
      )
    ).toBe(true);

    // Move subfolder ch2 to Binder root (placed above TrashFolder)
    expect(
      useScrivStore.getState().moveBinderItemToFolder(ch2.uuid, null)
    ).toBe(true);
    const rootOrder = useScrivStore.getState().binder.map((i) => i.uuid);
    expect(rootOrder.indexOf(ch2.uuid)).toBeGreaterThan(-1);
    expect(rootOrder.indexOf(ch2.uuid)).toBeLessThan(
      rootOrder.indexOf(trash.uuid)
    );
  });

  it('2. searches across title, content, synopsis, and notes in Project-Wide Integrated Search', async () => {
    const st = useScrivStore.getState();
    const sheetId = st.selectedSheetId!;
    st.updateSheetContent(sheetId, '은하수 정거장의 오래된 시계탑이 울렸다.');
    st.updateSheetSynopsis(sheetId, '주인공이 크로노스 열쇠를 발견하는 장면');
    st.updateSheetNotes(sheetId, '복선 키워드: 아르카디아 항로');

    const latest = useScrivStore.getState();
    const bySynopsis = searchProjectDocuments({
      binder: latest.binder,
      documents: latest.documents,
      query: '크로노스',
    });
    expect(bySynopsis.length).toBe(1);
    expect(bySynopsis[0].uuid).toBe(sheetId);
    expect(bySynopsis[0].matchedFields).toContain('synopsis');

    const byNotes = searchProjectDocuments({
      binder: latest.binder,
      documents: latest.documents,
      query: '아르카디아',
    });
    expect(byNotes.length).toBe(1);
    expect(byNotes[0].matchedFields).toContain('notes');

    // Trash filtering check
    const trashFirstItem = latest.binder[2].children[0];
    if (trashFirstItem) {
      useScrivStore
        .getState()
        .updateSheetContent(trashFirstItem.uuid, '휴지통전용비밀단어');
      expect(
        searchProjectDocuments({
          binder: useScrivStore.getState().binder,
          documents: useScrivStore.getState().documents,
          query: '휴지통전용비밀단어',
          includeTrash: false,
        })
      ).toHaveLength(0);
      expect(
        searchProjectDocuments({
          binder: useScrivStore.getState().binder,
          documents: useScrivStore.getState().documents,
          query: '휴지통전용비밀단어',
          includeTrash: true,
        })
      ).toHaveLength(1);
    }

    // UI verification inside SheetListPane
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<SheetListPane />);
    });

    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="toggle-project-search-btn"]'
    );
    expect(toggleBtn).not.toBeNull();

    await act(async () => {
      toggleBtn!.click();
    });

    const searchInput = container.querySelector<HTMLInputElement>(
      '[data-testid="project-search-input"]'
    );
    expect(searchInput).not.toBeNull();

    await act(async () => {
      setNativeInputValue(searchInput!, '아르카디아');
    });

    const resultRow = container.querySelector<HTMLButtonElement>(
      `[data-testid="project-search-hit-${sheetId}"]`
    );
    expect(resultRow).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('3. performs in-document Find, single Replace, and Replace All via EditorPane Find & Replace bar', async () => {
    const sheetId = useScrivStore.getState().selectedSheetId!;
    useScrivStore
      .getState()
      .updateSheetContent(
        sheetId,
        '별빛 서점의 등불이 켜졌다. 오래된 서점의 문을 열자 서점 주인이 인사했다.'
      );

    expect(
      findTextMatches(
        useScrivStore.getState().documents[sheetId].content,
        '서점',
        false
      )
    ).toHaveLength(3);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<EditorPane />);
    });

    // Open Find & Replace via Ctrl+H
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'h',
          ctrlKey: true,
          bubbles: true,
        })
      );
    });

    const findInput = container.querySelector<HTMLInputElement>(
      '[data-testid="editor-find-input"]'
    );
    const replaceInput = container.querySelector<HTMLInputElement>(
      '[data-testid="editor-replace-input"]'
    );
    expect(findInput).not.toBeNull();
    expect(replaceInput).not.toBeNull();

    await act(async () => {
      setNativeInputValue(findInput!, '서점');
      setNativeInputValue(replaceInput!, '도서관');
    });

    const matchCountEl = container.querySelector(
      '[data-testid="editor-find-match-count"]'
    );
    expect(matchCountEl?.textContent).toBe('1 / 3');

    // Single Replace -> replaces first '서점', leaving 2 matches
    const replaceSingleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="editor-replace-single-btn"]'
    );
    await act(async () => {
      replaceSingleBtn!.click();
    });

    expect(useScrivStore.getState().documents[sheetId].content).toBe(
      '별빛 도서관의 등불이 켜졌다. 오래된 서점의 문을 열자 서점 주인이 인사했다.'
    );
    expect(matchCountEl?.textContent).toBe('1 / 2');

    // Replace All -> replaces remaining 2 occurrences
    const replaceAllBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="editor-replace-all-btn"]'
    );
    await act(async () => {
      replaceAllBtn!.click();
    });

    const updatedContent = useScrivStore.getState().documents[sheetId].content;
    expect(updatedContent).toBe(
      '별빛 도서관의 등불이 켜졌다. 오래된 도서관의 문을 열자 도서관 주인이 인사했다.'
    );
    expect(
      decodeRtfToPlainText(
        useScrivStore.getState().rawFiles[sheetId].contentRtf!
      )
    ).toBe(updatedContent);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('4. renders dual Split View on tablet/desktop (>= 768px), switches orientation, and hides Split View on phone (< 768px)', async () => {
    const draft = useScrivStore.getState().binder[0];
    const ch1 = draft.children.filter((c) => c.type === 'Folder')[0];
    const sheetA = ch1.children[0];
    const sheetB = ch1.children[1];
    expect(sheetA).toBeDefined();
    expect(sheetB).toBeDefined();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<EditorPane />);
    });

    // Initially single editor mode
    expect(
      container
        .querySelector('[data-testid="editor-split-container"]')
        ?.getAttribute('data-split-direction')
    ).toBe('single');
    expect(
      container.querySelector('[data-testid="editor-canvas-secondary"]')
    ).toBeNull();

    // Open sheetB in Split View (like clicking '스플릿 뷰에서 열기' on tablet)
    await act(async () => {
      useScrivStore.getState().openInSplitView(sheetB.uuid);
    });

    expect(
      container
        .querySelector('[data-testid="editor-split-container"]')
        ?.getAttribute('data-split-direction')
    ).toBe('vertical');
    expect(
      container.querySelector('[data-testid="editor-canvas-primary"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="editor-canvas-secondary"]')
    ).not.toBeNull();

    const primarySelect = container.querySelector<HTMLSelectElement>(
      '[data-testid="split-sheet-select-primary"]'
    );
    const secondarySelect = container.querySelector<HTMLSelectElement>(
      '[data-testid="split-sheet-select-secondary"]'
    );
    expect(primarySelect?.value).toBe(sheetA.uuid);
    expect(secondarySelect?.value).toBe(sheetB.uuid);

    // Toggle orientation from vertical (side-by-side) -> horizontal (top-bottom)
    const dirBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="split-direction-toggle-btn"]'
    );
    expect(dirBtn).not.toBeNull();
    await act(async () => {
      dirBtn!.click();
    });

    expect(
      container
        .querySelector('[data-testid="editor-split-container"]')
        ?.getAttribute('data-split-direction')
    ).toBe('horizontal');

    // On mobile phone (< 768px), Split View automatically collapses to single pane
    await act(async () => {
      root.unmount();
    });

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });

    const mobileRoot = createRoot(container);
    await act(async () => {
      mobileRoot.render(<EditorPane />);
    });

    expect(
      container
        .querySelector('[data-testid="editor-split-container"]')
        ?.getAttribute('data-split-direction')
    ).toBe('single');
    expect(
      container.querySelector('[data-testid="split-view-toggle-btn"]')
    ).toBeNull();

    await act(async () => {
      mobileRoot.unmount();
    });
    container.remove();
  });
});
