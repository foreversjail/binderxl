import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryPane } from '../../../components/LibraryPane';
import { SheetListPane } from '../../../components/SheetListPane';
import {
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
} from '../../../data/mockScrivenerProject';
import { useScrivStore } from '../../../store/useScrivStore';
import { parseScrivx, reorderBinderItemInScrivx } from '../scrivxParser';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function seedSampleProjectInStore() {
  const binder = parseScrivx(INITIAL_MOCK_SCRIVX_XML);
  const draft = binder[0];
  useScrivStore.setState({
    projectName: '우주 끝의 서점.scriv',
    rawScrivxXml: INITIAL_MOCK_SCRIVX_XML,
    rawFiles: { ...INITIAL_MOCK_RAW_FILES },
    binder,
    selectedFolderId: draft.uuid,
    expandedFolderIds: [draft.uuid],
  });
}

function mockVerticalRects(elements: HTMLElement[], rowHeight = 44) {
  elements.forEach((el, index) => {
    const top = index * rowHeight;
    el.getBoundingClientRect = () =>
      ({
        x: 0,
        y: top,
        top,
        bottom: top + rowHeight,
        left: 0,
        right: 240,
        width: 240,
        height: rowHeight,
        toJSON: () => ({}),
      }) as DOMRect;
  });
}

describe('Pane 1 & Pane 2 folder/sheet interactions (inline rename, drag reorder, action menu)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    seedSampleProjectInStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reorders siblings via reorderBinderItemInScrivx while keeping TrashFolder pinned at the bottom', () => {
    const initialBinder = parseScrivx(INITIAL_MOCK_SCRIVX_XML);
    const draftId = initialBinder[0].uuid;
    const researchId = initialBinder[1].uuid;
    const trashId = initialBinder[2].uuid;

    // Move Draft after Research -> [Research, Draft, Trash]
    const xml1 = reorderBinderItemInScrivx(
      INITIAL_MOCK_SCRIVX_XML,
      draftId,
      researchId,
      'after'
    );
    expect(parseScrivx(xml1).map((i) => i.uuid)).toEqual([
      researchId,
      draftId,
      trashId,
    ]);

    // Attempting to place Research 'after' TrashFolder clamps it 'before' TrashFolder
    const xml2 = reorderBinderItemInScrivx(xml1, researchId, trashId, 'after');
    expect(parseScrivx(xml2).map((i) => i.uuid)).toEqual([
      draftId,
      researchId,
      trashId,
    ]);
  });

  it('Pane 1 removes right-side three-dots menu button and activates inline rename input on long-press', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<LibraryPane />);
    });

    // 1. No three-dots folder menu button exists on any folder in Pane 1
    expect(
      container.querySelector('button[aria-label="폴더 메뉴"]')
    ).toBeNull();

    const draftSubfolders = useScrivStore.getState().binder[0].children.filter(
      (c) => c.type === 'Folder'
    );
    expect(draftSubfolders.length).toBeGreaterThanOrEqual(2);
    const firstSubfolder = draftSubfolders[0];

    const folderRow = container.querySelector<HTMLElement>(
      `[data-drag-uuid="${firstSubfolder.uuid}"]`
    );
    expect(folderRow).not.toBeNull();

    // 2. Long-press (>= 480ms) activates inline <input> right inside the folder row
    await act(async () => {
      folderRow!.dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          cancelable: true,
          touches: [
            { clientX: 40, clientY: 60 } as unknown as Touch,
          ],
        })
      );
      vi.advanceTimersByTime(520);
    });

    await act(async () => {
      window.dispatchEvent(new TouchEvent('touchend', { bubbles: true }));
    });

    const renameInput = container.querySelector<HTMLInputElement>(
      `[data-testid="folder-rename-input-${firstSubfolder.uuid}"]`
    );
    expect(renameInput).not.toBeNull();
    expect(renameInput?.value).toBe(firstSubfolder.title);

    // Type new name and press Enter to commit
    await act(async () => {
      const nativeValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      nativeValueSetter?.call(renameInput, '제1부. 새로 지은 폴더명');
      renameInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      renameInput!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
    });

    expect(
      container.querySelector(
        `[data-testid="folder-rename-input-${firstSubfolder.uuid}"]`
      )
    ).toBeNull();

    const updatedSubfolder = useScrivStore
      .getState()
      .binder[0].children.find((c) => c.uuid === firstSubfolder.uuid);
    expect(updatedSubfolder?.title).toBe('제1부. 새로 지은 폴더명');
    expect(useScrivStore.getState().rawScrivxXml).toContain(
      '제1부. 새로 지은 폴더명'
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('Pane 1 reorders folders when pressed-and-held then dragged by touch', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<LibraryPane />);
    });

    const draft = useScrivStore.getState().binder[0];
    const subFoldersBefore = draft.children.filter((c) => c.type === 'Folder');
    expect(subFoldersBefore.length).toBeGreaterThanOrEqual(2);
    const [subA, subB] = subFoldersBefore;

    const siblingRows = Array.from(
      container.querySelectorAll<HTMLElement>(
        `[data-drag-parent="${draft.uuid}"]`
      )
    );
    mockVerticalRects(siblingRows, 44);

    // Press & hold subA for 260ms, then drag down onto subB (y = 78 -> bottom half of subB [44..88])
    await act(async () => {
      siblingRows[0].dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          cancelable: true,
          touches: [{ clientX: 50, clientY: 20 } as unknown as Touch],
        })
      );
      vi.advanceTimersByTime(260);
    });

    await act(async () => {
      window.dispatchEvent(
        new TouchEvent('touchmove', {
          bubbles: true,
          cancelable: true,
          touches: [{ clientX: 50, clientY: 78 } as unknown as Touch],
        })
      );
    });

    expect(
      container.querySelector('[data-testid="folder-drop-indicator-after"]')
    ).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new TouchEvent('touchend', { bubbles: true }));
    });

    const subFoldersAfter = useScrivStore
      .getState()
      .binder[0].children.filter((c) => c.type === 'Folder');
    expect(subFoldersAfter[0].uuid).toBe(subB.uuid);
    expect(subFoldersAfter[1].uuid).toBe(subA.uuid);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('Pane 2 keeps Rename & Delete in three-dots menu, removes Move Up/Down buttons, and reorders items by dragging', async () => {
    const draft = useScrivStore.getState().binder[0];
    const firstSubfolder = draft.children.find((c) => c.type === 'Folder')!;
    useScrivStore.setState({ selectedFolderId: firstSubfolder.uuid });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<SheetListPane />);
    });

    const itemsBefore =
      useScrivStore
        .getState()
        .binder[0].children.find((c) => c.uuid === firstSubfolder.uuid)
        ?.children ?? [];
    expect(itemsBefore.length).toBeGreaterThanOrEqual(2);
    const [sheet1, sheet2] = itemsBefore;

    // 1. Click three-dots menu on sheet1 -> shows Rename & Delete, NO Move Up / Move Down
    const moreButtons = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label$="더보기 메뉴"]'
    );
    expect(moreButtons.length).toBe(itemsBefore.length);

    await act(async () => {
      moreButtons[0].click();
    });

    expect(container.textContent).toContain('이름 수정');
    expect(container.textContent).toContain('삭제 (휴지통으로 이동)');
    expect(container.textContent).not.toContain('위로 이동');
    expect(container.textContent).not.toContain('아래로 이동');

    // Close action sheet
    const closeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="닫기"]'
    );
    await act(async () => {
      closeBtn?.click();
    });

    // 2. Drag sheet1 below sheet2 to reorder
    const rowEls = Array.from(
      container.querySelectorAll<HTMLElement>(
        `[data-drag-parent="${firstSubfolder.uuid}"]`
      )
    );
    mockVerticalRects(rowEls, 72);

    await act(async () => {
      rowEls[0].dispatchEvent(
        new MouseEvent('mousedown', {
          button: 0,
          clientX: 80,
          clientY: 24,
          bubbles: true,
        })
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('mousemove', {
          clientX: 80,
          clientY: 120,
          bubbles: true,
        })
      );
    });

    expect(
      container.querySelector('[data-testid="sheet-drop-indicator-after"]')
    ).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    const itemsAfter =
      useScrivStore
        .getState()
        .binder[0].children.find((c) => c.uuid === firstSubfolder.uuid)
        ?.children ?? [];
    expect(itemsAfter[0].uuid).toBe(sheet2.uuid);
    expect(itemsAfter[1].uuid).toBe(sheet1.uuid);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('Pane 2 renders a single [+] button that opens a dropdown menu for New Text or New Folder', async () => {
    const draft = useScrivStore.getState().binder[0];
    const firstSubfolder = draft.children.find((c) => c.type === 'Folder')!;
    useScrivStore.setState({ selectedFolderId: firstSubfolder.uuid });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<SheetListPane />);
    });

    const initialCount =
      useScrivStore
        .getState()
        .binder[0].children.find((c) => c.uuid === firstSubfolder.uuid)
        ?.children.length ?? 0;

    // Dropdown menu is closed initially
    expect(
      container.querySelector('[data-testid="sheet-list-add-menu"]')
    ).toBeNull();

    const plusBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="sheet-list-add-menu-btn"]'
    );
    expect(plusBtn).not.toBeNull();

    // Open [+] dropdown context menu -> shows [새 텍스트] and [새 폴더]
    await act(async () => {
      plusBtn!.click();
    });

    expect(
      container.querySelector('button[aria-label="현재 폴더 관리 메뉴"]')
    ).toBeNull();

    const menu = container.querySelector('[data-testid="sheet-list-add-menu"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('새 텍스트');
    expect(menu?.textContent).toContain('새 폴더');
    expect(menu?.textContent).toContain('폴더 이름 수정');
    expect(menu?.textContent).toContain('다른 폴더로 이동');
    expect(menu?.textContent).toContain('휴지통으로 이동');

    // Click [새 텍스트] -> creates a new sheet and closes dropdown
    const addTextItem = container.querySelector<HTMLButtonElement>(
      '[data-testid="sheet-list-add-text-item"]'
    );
    await act(async () => {
      addTextItem!.click();
    });

    expect(
      container.querySelector('[data-testid="sheet-list-add-menu"]')
    ).toBeNull();
    const countAfterSheet =
      useScrivStore
        .getState()
        .binder[0].children.find((c) => c.uuid === firstSubfolder.uuid)
        ?.children.length ?? 0;
    expect(countAfterSheet).toBe(initialCount + 1);

    // Reopen [+] menu and click [새 폴더] -> opens New Subfolder modal
    await act(async () => {
      plusBtn!.click();
    });
    const addFolderItem = container.querySelector<HTMLButtonElement>(
      '[data-testid="sheet-list-add-folder-item"]'
    );
    await act(async () => {
      addFolderItem!.click();
    });

    expect(
      container.querySelector('[data-testid="sheet-list-add-menu"]')
    ).toBeNull();
    expect(container.textContent).toContain('새 하위 폴더 추가');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
