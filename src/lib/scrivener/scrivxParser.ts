import { BinderItem, BinderItemType } from '../../types/scrivener';
import { generateScrivenerUuid } from '../../utils/treeUtils';

const VALID_BINDER_TYPES = new Set<BinderItemType>([
  'DraftFolder',
  'ResearchFolder',
  'TrashFolder',
  'Folder',
  'Text',
]);

/**
 * Maximum allowed `.scrivx` XML payload size (15 MB) to guard against XML memory exhaustion.
 */
export const MAX_SCRIVX_XML_BYTES = 15 * 1024 * 1024;

/**
 * Strict allowlist pattern for Scrivener BinderItem UUIDs / IDs:
 * Must begin with an ASCII alphanumeric character and contain only `[A-Za-z0-9_-]` (max 64 chars).
 * Blocks `.`, `..`, `/`, `\`, `:`, `%`, null bytes, and all path traversal payloads.
 */
const SAFE_SCRIVENER_UUID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isValidScrivenerUuid(uuid: string): boolean {
  if (typeof uuid !== 'string') return false;
  return SAFE_SCRIVENER_UUID_REGEX.test(uuid.trim());
}

export function assertSafeScrivenerUuid(uuid: string): string {
  const trimmed = typeof uuid === 'string' ? uuid.trim() : '';
  if (!SAFE_SCRIVENER_UUID_REGEX.test(trimmed)) {
    throw new Error(
      `보안상 허용되지 않는 Scrivener 문서 식별자(UUID) 형식입니다: "${String(uuid).slice(0, 64)}"`
    );
  }
  return trimmed.toUpperCase();
}

export interface ScrivenerDocumentPaths {
  scrivxPath: string;
  dataDir: string;
  contentRtfPath: string;
  synopsisTxtPath: string;
  notesRtfPath: string;
}

/**
 * Computes canonical Scrivener 3 internal paths relative to the .scriv root folder.
 */
export function getScrivenerPaths(
  projectFolderName: string,
  uuid?: string
): ScrivenerDocumentPaths {
  const cleanRoot = projectFolderName.replace(/[\\/]+$/, '');
  const rawBase =
    cleanRoot.replace(/\.scriv$/i, '').split(/[\\/]/).pop() || 'Project';
  const safeBase =
    rawBase === '.' || rawBase === '..' ? 'Project' : rawBase;
  const normalizedUuid = uuid ? assertSafeScrivenerUuid(uuid) : '';
  const dataDir = normalizedUuid ? `Files/Data/${normalizedUuid}` : 'Files/Data';

  return {
    scrivxPath: `${safeBase}.scrivx`,
    dataDir,
    contentRtfPath: normalizedUuid ? `${dataDir}/content.rtf` : '',
    synopsisTxtPath: normalizedUuid ? `${dataDir}/synopsis.txt` : '',
    notesRtfPath: normalizedUuid ? `${dataDir}/notes.rtf` : '',
  };
}

/**
 * Formats a Date in Windows Scrivener 3 timestamp style: "YYYY-MM-DD HH:MM:SS +0900"
 */
export function formatScrivenerTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());

  const tzOffsetMin = -date.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(tzOffsetMin);
  const tzHours = pad(Math.floor(absMin / 60));
  const tzMins = pad(absMin % 60);

  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss} ${sign}${tzHours}${tzMins}`;
}

function getDirectChildrenByTag(parent: Element, tagName: string): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.tagName === tagName) {
      result.push(child);
    }
  }
  return result;
}

function getDirectChildByTag(parent: Element, tagName: string): Element | null {
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.tagName === tagName) {
      return child;
    }
  }
  return null;
}

function parseXmlDocument(xmlContent: string): {
  doc: XMLDocument;
  xmlDecl: string;
} {
  if (xmlContent.length > MAX_SCRIVX_XML_BYTES) {
    throw new Error(
      `.scrivx 파일 크기가 허용 한도(${Math.round(MAX_SCRIVX_XML_BYTES / (1024 * 1024))}MB)를 초과했습니다.`
    );
  }
  if (/<!ENTITY\b/i.test(xmlContent)) {
    throw new Error('보안상 외부/내부 XML 엔티티(<!ENTITY>)가 포함된 .scrivx 파일은 허용되지 않습니다.');
  }

  const declMatch = xmlContent.match(/^\s*(<\?xml[^?]*\?>)/i);
  const xmlDecl = declMatch
    ? declMatch[1]
    : '<?xml version="1.0" encoding="UTF-8"?>';

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error(
      `Invalid .scrivx XML: ${parseError.textContent?.trim() || 'XML parse error'}`
    );
  }

  if (doc.documentElement.tagName !== 'ScrivenerProject') {
    throw new Error(
      `Invalid .scrivx root element: expected <ScrivenerProject>, got <${doc.documentElement.tagName}>`
    );
  }

  return { doc, xmlDecl };
}

function serializeXmlDocument(doc: XMLDocument, xmlDecl: string): string {
  const serializer = new XMLSerializer();
  let serialized = serializer.serializeToString(doc);
  // Remove duplicate xml declaration if XMLSerializer emitted one
  serialized = serialized.replace(/^\s*<\?xml[^?]*\?>\s*/i, '');
  return `${xmlDecl}\n${serialized}`;
}

function normalizeBinderType(rawType: string | null): BinderItemType {
  if (rawType && VALID_BINDER_TYPES.has(rawType as BinderItemType)) {
    return rawType as BinderItemType;
  }
  return 'Text';
}

function parseBinderItemElement(el: Element): BinderItem {
  const rawAttrUuid = el.getAttribute('UUID');
  const uuid =
    rawAttrUuid && rawAttrUuid.trim().length > 0
      ? assertSafeScrivenerUuid(rawAttrUuid)
      : generateScrivenerUuid();
  const type = normalizeBinderType(el.getAttribute('Type'));
  const created = el.getAttribute('Created') || formatScrivenerTimestamp();
  const modified = el.getAttribute('Modified') || created;

  const titleEl = getDirectChildByTag(el, 'Title');
  const title = titleEl?.textContent ?? '';

  const childrenEl = getDirectChildByTag(el, 'Children');
  const childElements = childrenEl
    ? getDirectChildrenByTag(childrenEl, 'BinderItem')
    : [];

  return {
    uuid,
    type,
    title,
    created,
    modified,
    children: childElements.map(parseBinderItemElement),
  };
}

function findBinderItemElementByUuid(
  root: Element,
  targetUuid: string
): Element | null {
  const upperTarget = assertSafeScrivenerUuid(targetUuid);
  const items = root.getElementsByTagName('BinderItem');
  for (let i = 0; i < items.length; i += 1) {
    const el = items[i];
    if ((el.getAttribute('UUID') || '').trim().toUpperCase() === upperTarget) {
      return el;
    }
  }
  return null;
}

function collectElementUuids(binderItemEl: Element): string[] {
  const uuids: string[] = [];
  const ownUuid = binderItemEl.getAttribute('UUID');
  if (ownUuid && ownUuid.trim()) {
    uuids.push(assertSafeScrivenerUuid(ownUuid));
  }

  const nested = binderItemEl.getElementsByTagName('BinderItem');
  for (let i = 0; i < nested.length; i += 1) {
    const id = nested[i].getAttribute('UUID');
    if (id && id.trim()) {
      uuids.push(assertSafeScrivenerUuid(id));
    }
  }
  return uuids;
}

function isElementInsideTrash(binderItemEl: Element): boolean {
  let cursor: Element | null = binderItemEl.parentElement;
  while (cursor) {
    if (
      cursor.tagName === 'BinderItem' &&
      cursor.getAttribute('Type') === 'TrashFolder'
    ) {
      return true;
    }
    cursor = cursor.parentElement;
  }
  return false;
}

function isElementSelfOrDescendant(
  candidateEl: Element,
  ancestorEl: Element
): boolean {
  let cursor: Element | null = candidateEl;
  while (cursor) {
    if (cursor === ancestorEl) {
      return true;
    }
    cursor = cursor.parentElement;
  }
  return false;
}

function createBinderItemElement(
  doc: XMLDocument,
  item: {
    uuid?: string;
    type: BinderItemType;
    title: string;
    created?: string;
    modified?: string;
    children?: BinderItem[];
  }
): Element {
  const now = formatScrivenerTimestamp();
  const uuid = item.uuid
    ? assertSafeScrivenerUuid(item.uuid)
    : generateScrivenerUuid();
  const created = item.created || now;
  const modified = item.modified || created;

  const el = doc.createElement('BinderItem');
  el.setAttribute('UUID', uuid);
  el.setAttribute('Type', item.type);
  el.setAttribute('Created', created);
  el.setAttribute('Modified', modified);

  const titleEl = doc.createElement('Title');
  titleEl.textContent = item.title;
  el.appendChild(titleEl);

  const metaEl = doc.createElement('MetaData');
  const includeEl = doc.createElement('IncludeInCompile');
  includeEl.textContent = 'Yes';
  metaEl.appendChild(includeEl);
  el.appendChild(metaEl);

  if (item.children && item.children.length > 0) {
    const childrenEl = doc.createElement('Children');
    for (const child of item.children) {
      childrenEl.appendChild(createBinderItemElement(doc, child));
    }
    el.appendChild(childrenEl);
  }

  return el;
}

/**
 * Parses a Scrivener 3 .scrivx XML string into a recursive BinderItem tree.
 */
export function parseScrivx(xmlContent: string): BinderItem[] {
  const { doc } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) {
    throw new Error('Invalid .scrivx XML: missing <Binder> element');
  }

  const rootItems = getDirectChildrenByTag(binderEl, 'BinderItem');
  return rootItems.map(parseBinderItemElement);
}

/**
 * Inserts a new folder or text BinderItem into the .scrivx XML while preserving all
 * Scrivener metadata tags (<CompileSettings>, <ProjectTargets>, <Collections>, etc.).
 * Supports `insertAfterUuid` to place a conflict-forked mobile copy immediately after
 * the original item in the exact same binder location.
 */
export function addBinderItemInScrivx(
  xmlContent: string,
  options: {
    parentUuid: string | null;
    type: 'Folder' | 'Text';
    title: string;
    uuid?: string;
    created?: string;
    modified?: string;
    insertBeforeTrash?: boolean;
    insertAfterUuid?: string;
  }
): { xmlContent: string; createdItem: BinderItem } {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) {
    throw new Error('Invalid .scrivx XML: missing <Binder> element');
  }

  const now = formatScrivenerTimestamp();
  const uuid = options.uuid
    ? assertSafeScrivenerUuid(options.uuid)
    : generateScrivenerUuid();
  const created = options.created || now;
  const modified = options.modified || created;

  const newItem: BinderItem = {
    uuid,
    type: options.type,
    title: options.title,
    created,
    modified,
    children: [],
  };

  const newEl = createBinderItemElement(doc, newItem);

  // If insertAfterUuid is provided and exists in the binder, insert right after that sibling
  if (options.insertAfterUuid) {
    const anchorEl = findBinderItemElementByUuid(
      binderEl,
      options.insertAfterUuid
    );
    if (anchorEl && anchorEl.parentElement) {
      const container = anchorEl.parentElement;
      container.insertBefore(newEl, anchorEl.nextSibling);
      if (
        container.tagName === 'Children' &&
        container.parentElement?.tagName === 'BinderItem'
      ) {
        container.parentElement.setAttribute('Modified', modified);
      }
      return {
        xmlContent: serializeXmlDocument(doc, xmlDecl),
        createdItem: newItem,
      };
    }
  }

  if (!options.parentUuid) {
    const rootBinderItems = getDirectChildrenByTag(binderEl, 'BinderItem');
    const trashEl =
      options.insertBeforeTrash !== false
        ? rootBinderItems.find((el) => el.getAttribute('Type') === 'TrashFolder')
        : undefined;

    if (trashEl) {
      binderEl.insertBefore(newEl, trashEl);
    } else {
      binderEl.appendChild(newEl);
    }
  } else {
    const parentEl = findBinderItemElementByUuid(binderEl, options.parentUuid);
    if (!parentEl) {
      throw new Error(
        `Parent BinderItem with UUID "${options.parentUuid}" not found in .scrivx`
      );
    }

    let childrenEl = getDirectChildByTag(parentEl, 'Children');
    if (!childrenEl) {
      childrenEl = doc.createElement('Children');
      parentEl.appendChild(childrenEl);
    }
    childrenEl.appendChild(newEl);
    parentEl.setAttribute('Modified', modified);
  }

  return {
    xmlContent: serializeXmlDocument(doc, xmlDecl),
    createdItem: newItem,
  };
}

/**
 * Updates a BinderItem's <Title> and Modified attribute in the .scrivx XML,
 * preserving all other XML elements and attributes untouched.
 */
export function renameBinderItemInScrivx(
  xmlContent: string,
  uuid: string,
  newTitle: string,
  modified: string = formatScrivenerTimestamp()
): string {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) return xmlContent;

  const targetEl = findBinderItemElementByUuid(binderEl, uuid);
  if (!targetEl) return xmlContent;

  let titleEl = getDirectChildByTag(targetEl, 'Title');
  if (!titleEl) {
    titleEl = doc.createElement('Title');
    targetEl.insertBefore(titleEl, targetEl.firstChild);
  }
  titleEl.textContent = newTitle;
  targetEl.setAttribute('Modified', modified);

  return serializeXmlDocument(doc, xmlDecl);
}

/**
 * Updates only the Modified timestamp of a BinderItem in .scrivx XML.
 */
export function touchBinderItemModifiedInScrivx(
  xmlContent: string,
  uuid: string,
  modified: string = formatScrivenerTimestamp()
): string {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) return xmlContent;

  const targetEl = findBinderItemElementByUuid(binderEl, uuid);
  if (!targetEl) return xmlContent;

  targetEl.setAttribute('Modified', modified);
  return serializeXmlDocument(doc, xmlDecl);
}

/**
 * Moves a BinderItem up or down among its sibling <BinderItem> elements.
 */
export function moveBinderItemInScrivx(
  xmlContent: string,
  uuid: string,
  direction: 'up' | 'down'
): string {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) return xmlContent;

  const targetEl = findBinderItemElementByUuid(binderEl, uuid);
  if (!targetEl || targetEl.getAttribute('Type') === 'TrashFolder') {
    return xmlContent;
  }

  const container = targetEl.parentElement;
  if (!container) return xmlContent;

  const siblings = getDirectChildrenByTag(container, 'BinderItem');
  const idx = siblings.indexOf(targetEl);
  if (idx === -1) return xmlContent;

  if (direction === 'up' && idx > 0) {
    const prevSibling = siblings[idx - 1];
    container.insertBefore(targetEl, prevSibling);
  } else if (direction === 'down' && idx < siblings.length - 1) {
    const nextSibling = siblings[idx + 1];
    if (nextSibling.getAttribute('Type') === 'TrashFolder') {
      return xmlContent;
    }
    const afterNext = siblings[idx + 2] ?? null;
    container.insertBefore(targetEl, afterNext);
  } else {
    return xmlContent;
  }

  return serializeXmlDocument(doc, xmlDecl);
}

/**
 * Reorders a BinderItem before or after a sibling BinderItem within the same parent container.
 * Keeps TrashFolder anchored at the bottom of the root <Binder>.
 */
export function reorderBinderItemInScrivx(
  xmlContent: string,
  draggedUuid: string,
  targetUuid: string,
  position: 'before' | 'after'
): string {
  if (
    !draggedUuid ||
    !targetUuid ||
    draggedUuid.toUpperCase() === targetUuid.toUpperCase()
  ) {
    return xmlContent;
  }

  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) return xmlContent;

  const draggedEl = findBinderItemElementByUuid(binderEl, draggedUuid);
  const targetEl = findBinderItemElementByUuid(binderEl, targetUuid);
  if (!draggedEl || !targetEl) return xmlContent;

  if (draggedEl.getAttribute('Type') === 'TrashFolder') {
    return xmlContent;
  }

  const container = draggedEl.parentElement;
  if (!container || targetEl.parentElement !== container) {
    return xmlContent;
  }

  const siblings = getDirectChildrenByTag(container, 'BinderItem');
  const draggedIdx = siblings.indexOf(draggedEl);
  const targetIdx = siblings.indexOf(targetEl);
  if (draggedIdx === -1 || targetIdx === -1) return xmlContent;

  const effectivePosition =
    targetEl.getAttribute('Type') === 'TrashFolder' ? 'before' : position;

  if (effectivePosition === 'before') {
    if (draggedIdx === targetIdx - 1) return xmlContent;
    container.insertBefore(draggedEl, targetEl);
  } else {
    if (draggedIdx === targetIdx + 1) return xmlContent;
    const afterTarget = siblings[targetIdx + 1] ?? null;
    container.insertBefore(draggedEl, afterTarget);
  }

  return serializeXmlDocument(doc, xmlDecl);
}

/**
 * Moves a BinderItem (sheet or subfolder, including items inside TrashFolder for restoration)
 * into a destination folder (`destinationFolderUuid`), or to the Binder root (`null`, Folder only).
 * Preserves the full XML subtree, cleans up empty <Children> containers, and guards against
 * moving system root folders, moving into Trash, or moving a folder into its own descendants.
 */
export function moveBinderItemToFolderInScrivx(
  xmlContent: string,
  uuid: string,
  destinationFolderUuid: string | null,
  modified: string = formatScrivenerTimestamp()
): string {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) return xmlContent;

  const targetEl = findBinderItemElementByUuid(binderEl, uuid);
  if (!targetEl) return xmlContent;

  const itemType = targetEl.getAttribute('Type');
  if (
    itemType === 'DraftFolder' ||
    itemType === 'ResearchFolder' ||
    itemType === 'TrashFolder'
  ) {
    return xmlContent;
  }

  const cleanupEmptyChildrenContainer = (container: Element | null) => {
    if (
      container &&
      container.tagName === 'Children' &&
      getDirectChildrenByTag(container, 'BinderItem').length === 0
    ) {
      const ownerItem = container.parentElement;
      container.parentElement?.removeChild(container);
      if (ownerItem && ownerItem.tagName === 'BinderItem') {
        ownerItem.setAttribute('Modified', modified);
      }
    } else if (
      container &&
      container.tagName === 'Children' &&
      container.parentElement?.tagName === 'BinderItem'
    ) {
      container.parentElement.setAttribute('Modified', modified);
    }
  };

  const oldParentContainer = targetEl.parentElement;

  if (destinationFolderUuid === null) {
    if (itemType !== 'Folder' || oldParentContainer === binderEl) {
      return xmlContent;
    }

    oldParentContainer?.removeChild(targetEl);
    cleanupEmptyChildrenContainer(oldParentContainer);
    targetEl.setAttribute('Modified', modified);

    const rootItems = getDirectChildrenByTag(binderEl, 'BinderItem');
    const trashEl = rootItems.find(
      (el) => el.getAttribute('Type') === 'TrashFolder'
    );
    if (trashEl) {
      binderEl.insertBefore(targetEl, trashEl);
    } else {
      binderEl.appendChild(targetEl);
    }

    return serializeXmlDocument(doc, xmlDecl);
  }

  const destEl = findBinderItemElementByUuid(binderEl, destinationFolderUuid);
  if (!destEl) return xmlContent;

  const destType = destEl.getAttribute('Type');
  if (
    destType !== 'DraftFolder' &&
    destType !== 'ResearchFolder' &&
    destType !== 'Folder'
  ) {
    return xmlContent;
  }

  if (isElementInsideTrash(destEl)) {
    return xmlContent;
  }

  if (isElementSelfOrDescendant(destEl, targetEl)) {
    return xmlContent;
  }

  if (
    oldParentContainer?.tagName === 'Children' &&
    oldParentContainer.parentElement === destEl
  ) {
    return xmlContent;
  }

  oldParentContainer?.removeChild(targetEl);
  cleanupEmptyChildrenContainer(oldParentContainer);

  targetEl.setAttribute('Modified', modified);
  let destChildrenEl = getDirectChildByTag(destEl, 'Children');
  if (!destChildrenEl) {
    destChildrenEl = doc.createElement('Children');
    destEl.appendChild(destChildrenEl);
  }
  destChildrenEl.appendChild(targetEl);
  destEl.setAttribute('Modified', modified);

  return serializeXmlDocument(doc, xmlDecl);
}

/**
 * Deletes a BinderItem in .scrivx XML according to Scrivener 3 Trash rules:
 * - System root folders (DraftFolder, ResearchFolder, TrashFolder) are protected.
 * - Items outside TrashFolder are moved into TrashFolder's <Children> (preserving their full XML subtree).
 * - Items already inside TrashFolder are permanently removed and their UUIDs returned.
 */
export function deleteBinderItemInScrivx(
  xmlContent: string,
  uuid: string,
  modified: string = formatScrivenerTimestamp()
): {
  xmlContent: string;
  movedToTrash: boolean;
  permanentlyRemovedUuids: string[];
} {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) {
    return { xmlContent, movedToTrash: false, permanentlyRemovedUuids: [] };
  }

  const targetEl = findBinderItemElementByUuid(binderEl, uuid);
  if (!targetEl) {
    return { xmlContent, movedToTrash: false, permanentlyRemovedUuids: [] };
  }

  const itemType = targetEl.getAttribute('Type');
  if (
    itemType === 'DraftFolder' ||
    itemType === 'ResearchFolder' ||
    itemType === 'TrashFolder'
  ) {
    return { xmlContent, movedToTrash: false, permanentlyRemovedUuids: [] };
  }

  const alreadyInTrash = isElementInsideTrash(targetEl);
  const oldParentContainer = targetEl.parentElement;

  const rootItems = getDirectChildrenByTag(binderEl, 'BinderItem');
  const trashFolderEl = rootItems.find(
    (el) => el.getAttribute('Type') === 'TrashFolder'
  );

  const cleanupEmptyChildrenContainer = (container: Element | null) => {
    if (
      container &&
      container.tagName === 'Children' &&
      getDirectChildrenByTag(container, 'BinderItem').length === 0
    ) {
      const ownerItem = container.parentElement;
      container.parentElement?.removeChild(container);
      if (ownerItem && ownerItem.tagName === 'BinderItem') {
        ownerItem.setAttribute('Modified', modified);
      }
    }
  };

  if (!alreadyInTrash && trashFolderEl) {
    oldParentContainer?.removeChild(targetEl);
    cleanupEmptyChildrenContainer(oldParentContainer);

    targetEl.setAttribute('Modified', modified);
    let trashChildrenEl = getDirectChildByTag(trashFolderEl, 'Children');
    if (!trashChildrenEl) {
      trashChildrenEl = doc.createElement('Children');
      trashFolderEl.appendChild(trashChildrenEl);
    }
    trashChildrenEl.insertBefore(targetEl, trashChildrenEl.firstChild);
    trashFolderEl.setAttribute('Modified', modified);

    return {
      xmlContent: serializeXmlDocument(doc, xmlDecl),
      movedToTrash: true,
      permanentlyRemovedUuids: [],
    };
  }

  const removedUuids = collectElementUuids(targetEl);
  oldParentContainer?.removeChild(targetEl);
  cleanupEmptyChildrenContainer(oldParentContainer);

  return {
    xmlContent: serializeXmlDocument(doc, xmlDecl),
    movedToTrash: false,
    permanentlyRemovedUuids: removedUuids,
  };
}

/**
 * Permanently removes all BinderItems inside TrashFolder's <Children>.
 */
export function emptyTrashInScrivx(
  xmlContent: string,
  modified: string = formatScrivenerTimestamp()
): {
  xmlContent: string;
  permanentlyRemovedUuids: string[];
} {
  const { doc, xmlDecl } = parseXmlDocument(xmlContent);
  const binderEl = getDirectChildByTag(doc.documentElement, 'Binder');
  if (!binderEl) {
    return { xmlContent, permanentlyRemovedUuids: [] };
  }

  const rootItems = getDirectChildrenByTag(binderEl, 'BinderItem');
  const trashFolderEl = rootItems.find(
    (el) => el.getAttribute('Type') === 'TrashFolder'
  );
  if (!trashFolderEl) {
    return { xmlContent, permanentlyRemovedUuids: [] };
  }

  const trashChildrenEl = getDirectChildByTag(trashFolderEl, 'Children');
  if (!trashChildrenEl) {
    return { xmlContent, permanentlyRemovedUuids: [] };
  }

  const trashItems = getDirectChildrenByTag(trashChildrenEl, 'BinderItem');
  const removedUuids = trashItems.flatMap(collectElementUuids);

  trashFolderEl.removeChild(trashChildrenEl);
  trashFolderEl.setAttribute('Modified', modified);

  return {
    xmlContent: serializeXmlDocument(doc, xmlDecl),
    permanentlyRemovedUuids: removedUuids,
  };
}
