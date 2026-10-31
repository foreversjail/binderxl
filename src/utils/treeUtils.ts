import {
  AppLocale,
  BinderItem,
  BinderItemType,
  CounterMode,
  DocumentData,
} from '../types/scrivener';

/**
 * Generates an RFC 4122 v4 uppercase UUID matching Scrivener 3 conventions.
 */
export function generateScrivenerUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toUpperCase();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
    .replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    })
    .toUpperCase();
}

export function nowScrivenerTimestamp(): string {
  return new Date().toISOString();
}

export function isFolderType(type: BinderItemType): boolean {
  return (
    type === 'DraftFolder' ||
    type === 'ResearchFolder' ||
    type === 'TrashFolder' ||
    type === 'Folder'
  );
}

export function isSystemRootFolder(type: BinderItemType): boolean {
  return (
    type === 'DraftFolder' ||
    type === 'ResearchFolder' ||
    type === 'TrashFolder'
  );
}

export function findItemByUuid(
  items: BinderItem[],
  uuid: string | null
): BinderItem | null {
  if (!uuid) return null;
  for (const item of items) {
    if (item.uuid === uuid) return item;
    if (item.children.length > 0) {
      const found = findItemByUuid(item.children, uuid);
      if (found) return found;
    }
  }
  return null;
}

export function findParentOfItem(
  items: BinderItem[],
  targetUuid: string,
  parent: BinderItem | null = null
): BinderItem | null {
  for (const item of items) {
    if (item.uuid === targetUuid) {
      return parent;
    }
    if (item.children.length > 0) {
      const found = findParentOfItem(item.children, targetUuid, item);
      if (found) return found;
    }
  }
  return null;
}

export function getAncestorIds(
  items: BinderItem[],
  targetUuid: string,
  trail: string[] = []
): string[] | null {
  for (const item of items) {
    if (item.uuid === targetUuid) {
      return trail;
    }
    if (item.children.length > 0) {
      const res = getAncestorIds(item.children, targetUuid, [
        ...trail,
        item.uuid,
      ]);
      if (res) return res;
    }
  }
  return null;
}

export function isInsideTrash(items: BinderItem[], targetUuid: string): boolean {
  const trashFolder = items.find((i) => i.type === 'TrashFolder');
  if (!trashFolder) return false;
  if (trashFolder.uuid === targetUuid) return true;
  return findItemByUuid(trashFolder.children, targetUuid) !== null;
}

export function collectAllUuids(item: BinderItem): string[] {
  const result = [item.uuid];
  for (const child of item.children) {
    result.push(...collectAllUuids(child));
  }
  return result;
}

export function insertChildIntoTree(
  items: BinderItem[],
  parentUuid: string,
  newChild: BinderItem
): BinderItem[] {
  return items.map((item) => {
    if (item.uuid === parentUuid) {
      return {
        ...item,
        modified: nowScrivenerTimestamp(),
        children: [...item.children, newChild],
      };
    }
    if (item.children.length > 0) {
      return {
        ...item,
        children: insertChildIntoTree(item.children, parentUuid, newChild),
      };
    }
    return item;
  });
}

export function renameItemInTree(
  items: BinderItem[],
  targetUuid: string,
  newTitle: string
): BinderItem[] {
  return items.map((item) => {
    if (item.uuid === targetUuid) {
      return {
        ...item,
        title: newTitle,
        modified: nowScrivenerTimestamp(),
      };
    }
    if (item.children.length > 0) {
      return {
        ...item,
        children: renameItemInTree(item.children, targetUuid, newTitle),
      };
    }
    return item;
  });
}

export function touchItemModified(
  items: BinderItem[],
  targetUuid: string
): BinderItem[] {
  return items.map((item) => {
    if (item.uuid === targetUuid) {
      return {
        ...item,
        modified: nowScrivenerTimestamp(),
      };
    }
    if (item.children.length > 0) {
      return {
        ...item,
        children: touchItemModified(item.children, targetUuid),
      };
    }
    return item;
  });
}

export function moveItemInSiblings(
  items: BinderItem[],
  targetUuid: string,
  direction: 'up' | 'down'
): BinderItem[] {
  const index = items.findIndex((i) => i.uuid === targetUuid);
  if (index !== -1) {
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= items.length) {
      return items;
    }
    // Keep TrashFolder anchored at the bottom of root if moving down into TrashFolder
    if (
      items[swapIndex].type === 'TrashFolder' ||
      items[index].type === 'TrashFolder'
    ) {
      return items;
    }
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(swapIndex, 0, moved);
    return next;
  }

  return items.map((item) => {
    if (item.children.length > 0) {
      return {
        ...item,
        children: moveItemInSiblings(item.children, targetUuid, direction),
      };
    }
    return item;
  });
}

function detachItemFromTree(
  items: BinderItem[],
  targetUuid: string
): { tree: BinderItem[]; removed: BinderItem | null } {
  let removed: BinderItem | null = null;
  const nextTree: BinderItem[] = [];

  for (const item of items) {
    if (item.uuid === targetUuid) {
      removed = item;
      continue;
    }
    if (item.children.length > 0) {
      const childResult = detachItemFromTree(item.children, targetUuid);
      if (childResult.removed) {
        removed = childResult.removed;
        nextTree.push({
          ...item,
          modified: nowScrivenerTimestamp(),
          children: childResult.tree,
        });
        continue;
      }
    }
    nextTree.push(item);
  }

  return { tree: nextTree, removed };
}

/**
 * Deletes an item following Scrivener 3 rules:
 * - System root folders (Draft, Research, Trash) cannot be deleted.
 * - Items outside Trash are moved into TrashFolder's children.
 * - Items already inside Trash are permanently removed and their UUIDs returned for cleanup.
 */
export function deleteItemFromBinder(
  items: BinderItem[],
  targetUuid: string
): { tree: BinderItem[]; permanentlyRemovedUuids: string[] } {
  const target = findItemByUuid(items, targetUuid);
  if (!target || isSystemRootFolder(target.type)) {
    return { tree: items, permanentlyRemovedUuids: [] };
  }

  const alreadyInTrash = isInsideTrash(items, targetUuid);
  const { tree: treeWithoutItem, removed } = detachItemFromTree(
    items,
    targetUuid
  );

  if (!removed) {
    return { tree: items, permanentlyRemovedUuids: [] };
  }

  const trashFolder = treeWithoutItem.find((i) => i.type === 'TrashFolder');
  if (!alreadyInTrash && trashFolder) {
    const movedItem: BinderItem = {
      ...removed,
      modified: nowScrivenerTimestamp(),
    };
    const updatedTree = treeWithoutItem.map((root) =>
      root.type === 'TrashFolder'
        ? {
            ...root,
            modified: nowScrivenerTimestamp(),
            children: [movedItem, ...root.children],
          }
        : root
    );
    return { tree: updatedTree, permanentlyRemovedUuids: [] };
  }

  return {
    tree: treeWithoutItem,
    permanentlyRemovedUuids: collectAllUuids(removed),
  };
}

export function getPreviewText(content: string): string {
  const normalized = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 2)
    .join(' ');
  return normalized;
}

/**
 * Computes real-time text statistics per Step 4 specification (direction/4.md Section 2):
 * 1. chars (글자수 공백 포함): 줄바꿈(\r, \n)을 제외한 전체 문자 길이
 * 2. charsNoSpace (글자수 공백 미포함): 모든 공백(\s)을 제외한 순수 문자 길이
 * 3. words (단어수): 공백 및 줄바꿈 기준으로 분리된 어절(단어)의 개수
 */
export function getTextStats(content: string) {
  const chars = content.replace(/[\r\n]+/g, '').length;
  const charsNoSpace = content.replace(/\s+/g, '').length;
  const trimmed = content.trim();
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  return { chars, charsNoSpace, words };
}

export function formatCounter(
  content: string,
  mode: CounterMode,
  locale: AppLocale = 'ko'
): string {
  const stats = getTextStats(content);
  if (locale === 'en') {
    if (mode === 'charsNoSpace') {
      return `${stats.charsNoSpace.toLocaleString('en-US')} chars (no spaces)`;
    }
    if (mode === 'words') {
      return `${stats.words.toLocaleString('en-US')} ${stats.words === 1 ? 'word' : 'words'}`;
    }
    return `${stats.chars.toLocaleString('en-US')} chars (with spaces)`;
  }
  if (mode === 'charsNoSpace') {
    return `${stats.charsNoSpace.toLocaleString('ko-KR')}자 (공백 미포함)`;
  }
  if (mode === 'words') {
    return `${stats.words.toLocaleString('ko-KR')}단어`;
  }
  return `${stats.chars.toLocaleString('ko-KR')}자 (공백 포함)`;
}

export function getFolderAggregateStats(
  folder: BinderItem,
  documents: Record<string, DocumentData>
): { sheetCount: number; folderCount: number; totalChars: number } {
  let sheetCount = 0;
  let folderCount = 0;
  let totalChars = 0;

  for (const child of folder.children) {
    if (child.type === 'Text') {
      sheetCount += 1;
      totalChars += getTextStats(documents[child.uuid]?.content ?? '').chars;
    } else {
      folderCount += 1;
      const sub = getFolderAggregateStats(child, documents);
      sheetCount += sub.sheetCount;
      folderCount += sub.folderCount;
      totalChars += sub.totalChars;
    }
  }

  return { sheetCount, folderCount, totalChars };
}

export function findFirstTextSheet(folder: BinderItem): BinderItem | null {
  for (const child of folder.children) {
    if (child.type === 'Text') return child;
    const nested = findFirstTextSheet(child);
    if (nested) return nested;
  }
  return null;
}
