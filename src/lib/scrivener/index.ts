export {
  areInlineFormatSpansEqual,
  decodeRtf,
  decodeRtfToPlainText,
  encodePlainTextToRtf,
  isFormatActiveInRange,
  normalizeInlineFormatSpans,
  stripScrivenerInlineTags,
  toggleFormatInRange,
} from './rtfCodec';
export type {
  DecodedRtfDocument,
  InlineFormatMark,
  InlineFormatSpan,
} from './rtfCodec';

export {
  MAX_SCRIVX_XML_BYTES,
  isValidScrivenerUuid,
  assertSafeScrivenerUuid,
  getScrivenerPaths,
  formatScrivenerTimestamp,
  parseScrivx,
  addBinderItemInScrivx,
  renameBinderItemInScrivx,
  touchBinderItemModifiedInScrivx,
  moveBinderItemInScrivx,
  reorderBinderItemInScrivx,
  moveBinderItemToFolderInScrivx,
  deleteBinderItemInScrivx,
  emptyTrashInScrivx,
} from './scrivxParser';
export type { ScrivenerDocumentPaths } from './scrivxParser';
