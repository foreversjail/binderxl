import { BinderItem, BinderItemType, DocumentData } from '../types/scrivener';
import { isSystemRootFolder, normalizeBinderTitle } from './treeUtils';

export type SearchMatchField = 'title' | 'content' | 'synopsis' | 'notes';

export interface SearchSnippet {
  field: SearchMatchField;
  prefix: string;
  match: string;
  suffix: string;
}

export interface ProjectSearchResult {
  uuid: string;
  itemType: BinderItemType;
  title: string;
  parentFolderUuid: string | null;
  folderTrail: string[];
  inTrash: boolean;
  matchedFields: SearchMatchField[];
  totalMatches: number;
  snippet: SearchSnippet;
}

function countOccurrencesCaseInsensitive(text: string, needleLower: string): {
  count: number;
  firstIndex: number;
} {
  if (!text || !needleLower) return { count: 0, firstIndex: -1 };
  const hayLower = text.toLowerCase();
  let count = 0;
  let firstIndex = -1;
  let pos = 0;

  while (pos <= hayLower.length - needleLower.length) {
    const found = hayLower.indexOf(needleLower, pos);
    if (found === -1) break;
    if (firstIndex === -1) {
      firstIndex = found;
    }
    count += 1;
    pos = found + Math.max(1, needleLower.length);
  }

  return { count, firstIndex };
}

function extractContextSnippet(
  rawText: string,
  firstIndex: number,
  matchLen: number,
  field: SearchMatchField
): SearchSnippet {
  const normalized = rawText.replace(/\s+/g, ' ');
  // Re-locate in normalized single-line text for clean display
  const rawMatchSlice = rawText.slice(firstIndex, firstIndex + matchLen);
  const needleNormalized = rawMatchSlice.replace(/\s+/g, ' ');
  const normLower = normalized.toLowerCase();
  const normIdx =
    needleNormalized.length > 0
      ? normLower.indexOf(needleNormalized.toLowerCase())
      : -1;

  if (normIdx === -1) {
    const start = Math.max(0, firstIndex - 28);
    const end = Math.min(rawText.length, firstIndex + matchLen + 42);
    return {
      field,
      prefix: (start > 0 ? '…' : '') + rawText.slice(start, firstIndex),
      match: rawText.slice(firstIndex, firstIndex + matchLen),
      suffix:
        rawText.slice(firstIndex + matchLen, end) +
        (end < rawText.length ? '…' : ''),
    };
  }

  const start = Math.max(0, normIdx - 30);
  const matchEnd = normIdx + needleNormalized.length;
  const end = Math.min(normalized.length, matchEnd + 46);

  return {
    field,
    prefix: (start > 0 ? '…' : '') + normalized.slice(start, normIdx),
    match: normalized.slice(normIdx, matchEnd),
    suffix:
      normalized.slice(matchEnd, end) + (end < normalized.length ? '…' : ''),
  };
}

/**
 * Searches across the entire project (`title`, `content`, `synopsis`, `notes`)
 * in Binder hierarchy order.
 */
export function searchProjectDocuments(params: {
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
  query: string;
  includeTrash?: boolean;
}): ProjectSearchResult[] {
  const trimmedQuery = params.query.trim();
  if (!trimmedQuery) return [];

  const needleLower = trimmedQuery.toLowerCase();
  const needleLen = trimmedQuery.length;
  const results: ProjectSearchResult[] = [];

  const walk = (
    nodes: BinderItem[],
    trailTitles: string[],
    parentFolderUuid: string | null,
    insideTrash: boolean
  ) => {
    for (const item of nodes) {
      const itemInTrash = insideTrash || item.type === 'TrashFolder';
      if (itemInTrash && !params.includeTrash) {
        continue;
      }

      const displayTitle = normalizeBinderTitle(item.title, item.type);

      // Skip matching system root containers themselves as standalone search hits, just walk their children
      if (!isSystemRootFolder(item.type)) {
        const doc = params.documents[item.uuid];
        const fieldSources: Array<{ field: SearchMatchField; text: string }> =
          item.type === 'Text'
            ? [
                { field: 'title', text: displayTitle },
                { field: 'content', text: doc?.content ?? '' },
                { field: 'synopsis', text: doc?.synopsis ?? '' },
                { field: 'notes', text: doc?.notes ?? '' },
              ]
            : [{ field: 'title', text: displayTitle }];

        const matchedFields: SearchMatchField[] = [];
        let totalMatches = 0;
        let primarySnippetSource: {
          field: SearchMatchField;
          text: string;
          firstIndex: number;
        } | null = null;

        for (const src of fieldSources) {
          const { count, firstIndex } = countOccurrencesCaseInsensitive(
            src.text,
            needleLower
          );
          if (count > 0) {
            matchedFields.push(src.field);
            totalMatches += count;
            // Prefer body/synopsis/notes snippet over title when body also matched, so preview adds context
            if (
              !primarySnippetSource ||
              (primarySnippetSource.field === 'title' && src.field !== 'title')
            ) {
              primarySnippetSource = {
                field: src.field,
                text: src.text,
                firstIndex,
              };
            }
          }
        }

        if (matchedFields.length > 0 && primarySnippetSource) {
          results.push({
            uuid: item.uuid,
            itemType: item.type,
            title: displayTitle,
            parentFolderUuid,
            folderTrail: trailTitles,
            inTrash: itemInTrash,
            matchedFields,
            totalMatches,
            snippet: extractContextSnippet(
              primarySnippetSource.text,
              primarySnippetSource.firstIndex,
              needleLen,
              primarySnippetSource.field
            ),
          });
        }
      }

      if (item.children.length > 0) {
        walk(
          item.children,
          [...trailTitles, displayTitle],
          item.uuid,
          itemInTrash
        );
      }
    }
  };

  walk(params.binder, [], null, false);
  return results;
}
