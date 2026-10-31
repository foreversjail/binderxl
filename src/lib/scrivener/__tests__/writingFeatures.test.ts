import { beforeEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  computeSmartPunctuationEdit,
  createSmartPunctuationExtension,
  transformBurstSmartPunctuation,
} from '../../editor/smartPunctuation';
import { createParagraphFocusExtension } from '../../editor/paragraphFocusExtension';
import { formatCounter, getTextStats } from '../../../utils/treeUtils';
import { decodeRtfToPlainText, encodePlainTextToRtf } from '../rtfCodec';
import { useThemeStudioStore } from '../../../store/useThemeStudioStore';
import { useScrivStore } from '../../../store/useScrivStore';

describe('Step 4: Writing-Specific Editor Features', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useThemeStudioStore.setState({
      smartPunctuation: true,
      typewriterMode: false,
      paragraphFocus: false,
    });
  });

  describe('1. Smart Punctuation Engine & On/Off Toggle', () => {
    it('converts three consecutive periods (...) into ellipsis (…) U+2026', () => {
      const edit = computeSmartPunctuationEdit('그럴 리가..', 7, 7, '.');
      expect(edit).toEqual({
        from: 5,
        to: 7,
        insert: '\u2026',
      });
    });

    it('converts two consecutive hyphens (--) into horizontal bar (―) U+2015', () => {
      const edit = computeSmartPunctuationEdit('잠시만-', 4, 4, '-');
      expect(edit).toEqual({
        from: 3,
        to: 4,
        insert: '\u2015',
      });
    });

    it('converts double quotes (") contextually to “ (U+201C) or ” (U+201D)', () => {
      // Start of document
      expect(computeSmartPunctuationEdit('', 0, 0, '"')?.insert).toBe('\u201C');
      // Start of new line
      expect(computeSmartPunctuationEdit('첫 줄\n', 4, 4, '"')?.insert).toBe(
        '\u201C'
      );
      // After whitespace
      expect(computeSmartPunctuationEdit('그가 말했다. ', 8, 8, '"')?.insert).toBe(
        '\u201C'
      );
      // After character / punctuation -> closing quote
      expect(computeSmartPunctuationEdit('“안녕', 3, 3, '"')?.insert).toBe(
        '\u201D'
      );
      expect(computeSmartPunctuationEdit('“정말…', 4, 4, '"')?.insert).toBe(
        '\u201D'
      );
    });

    it("converts single quotes (') contextually to ‘ (U+2018) or ’ (U+2019)", () => {
      expect(computeSmartPunctuationEdit('', 0, 0, "'")?.insert).toBe('\u2018');
      expect(computeSmartPunctuationEdit('문단\n', 3, 3, "'")?.insert).toBe(
        '\u2018'
      );
      expect(computeSmartPunctuationEdit('속으로 ', 4, 4, "'")?.insert).toBe(
        '\u2018'
      );
      expect(computeSmartPunctuationEdit('‘설마', 3, 3, "'")?.insert).toBe(
        '\u2019'
      );
    });

    it('transforms mobile IME burst commits containing smart punctuation patterns', () => {
      const converted = transformBurstSmartPunctuation(
        '"잠깐만... 이건 -- \'진짜\'야?"'
      );
      expect(converted).toBe('“잠깐만… 이건 ― ‘진짜’야?”');
    });

    it('preserves all smart punctuation Unicode losslessly through Windows Korean RTF codec', () => {
      const sample = '“설마… 정말로 ― ‘그곳’으로 갔단 말이야?”';
      const rtf = encodePlainTextToRtf(sample);
      expect(decodeRtfToPlainText(rtf)).toBe(sample);
    });

    it('toggles Smart Punctuation, Typewriter Mode, and Paragraph Focus independently in store', () => {
      expect(useThemeStudioStore.getState().smartPunctuation).toBe(true);
      useThemeStudioStore.getState().toggleSmartPunctuation();
      expect(useThemeStudioStore.getState().smartPunctuation).toBe(false);

      useThemeStudioStore.getState().toggleTypewriterMode();
      expect(useThemeStudioStore.getState().typewriterMode).toBe(true);
      expect(useThemeStudioStore.getState().paragraphFocus).toBe(false);

      useThemeStudioStore.getState().toggleParagraphFocus();
      expect(useThemeStudioStore.getState().paragraphFocus).toBe(true);
      expect(useThemeStudioStore.getState().typewriterMode).toBe(true);

      // Verify disabled extension produces empty array
      expect(createSmartPunctuationExtension(false)).toEqual([]);
    });
  });

  describe('2. Minimal Real-Time Counter & 3 Display Options', () => {
    it('calculates chars (excluding line breaks), charsNoSpace (excluding all \\s), and words accurately', () => {
      const text = '첫 번째 문장입니다.\n두 번째   문장!';
      // Line 1: '첫 번째 문장입니다.' -> 11 chars (9 non-space + 2 spaces)
      // Line 2: '두 번째   문장!' -> 10 chars (6 non-space + 4 spaces)
      // Total excluding \n: 21 chars; excluding all \s: 15 chars; words: 6 ('첫','번째','문장입니다.','두','번째','문장!')
      const stats = getTextStats(text);
      expect(stats.chars).toBe(21);
      expect(stats.charsNoSpace).toBe(15);
      expect(stats.words).toBe(6);

      expect(formatCounter(text, 'chars')).toBe('21자 (공백 포함)');
      expect(formatCounter(text, 'charsNoSpace')).toBe('15자 (공백 미포함)');
      expect(formatCounter(text, 'words')).toBe('6단어');
    });

    it('returns 0 for empty or whitespace-only text', () => {
      expect(getTextStats('')).toEqual({ chars: 0, charsNoSpace: 0, words: 0 });
      expect(getTextStats('\n\r\n')).toEqual({
        chars: 0,
        charsNoSpace: 0,
        words: 0,
      });
    });
  });

  describe('3. Paragraph Focus CodeMirror 6 Extension', () => {
    it('applies .cm-active-paragraph only to the paragraph containing the active caret', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);

      const docText = '첫 번째 문단\n두 번째 문단\n세 번째 문단';
      const view = new EditorView({
        state: EditorState.create({
          doc: docText,
          selection: { anchor: 0 },
          extensions: [createParagraphFocusExtension(true)],
        }),
        parent: host,
      });

      let lines = host.querySelectorAll('.cm-line');
      expect(lines).toHaveLength(3);
      expect(lines[0].classList.contains('cm-active-paragraph')).toBe(true);
      expect(lines[1].classList.contains('cm-active-paragraph')).toBe(false);
      expect(lines[2].classList.contains('cm-active-paragraph')).toBe(false);

      // Move caret to second paragraph
      const secondLineStart = view.state.doc.line(2).from + 2;
      view.dispatch({ selection: { anchor: secondLineStart } });

      lines = host.querySelectorAll('.cm-line');
      expect(lines[0].classList.contains('cm-active-paragraph')).toBe(false);
      expect(lines[1].classList.contains('cm-active-paragraph')).toBe(true);
      expect(lines[2].classList.contains('cm-active-paragraph')).toBe(false);

      view.destroy();
      host.remove();
    });
  });

  describe('4. Quick Reference Floating Card Synopsis & Notes Sync', () => {
    it('updates synopsis.txt and notes.rtf in real time and keeps floating card open during typing', async () => {
      await useScrivStore.getState().resetToMockProject();
      const sheetId = useScrivStore.getState().selectedSheetId!;

      useScrivStore.getState().setInspectorOpen(true);
      useScrivStore.getState().setDistractionFree(true);
      // Floating card remains open as a reference while typing
      expect(useScrivStore.getState().isInspectorOpen).toBe(true);

      useScrivStore
        .getState()
        .updateSheetSynopsis(sheetId, '주인공이 새벽 정거장에 도착하는 장면');
      useScrivStore
        .getState()
        .updateSheetNotes(sheetId, '회중시계 복선 잊지 말 것 — 3장에서 회수');

      const state = useScrivStore.getState();
      expect(state.documents[sheetId].synopsis).toBe(
        '주인공이 새벽 정거장에 도착하는 장면'
      );
      expect(state.rawFiles[sheetId].synopsisTxt).toBe(
        '주인공이 새벽 정거장에 도착하는 장면'
      );
      expect(state.documents[sheetId].notes).toBe(
        '회중시계 복선 잊지 말 것 — 3장에서 회수'
      );
      expect(decodeRtfToPlainText(state.rawFiles[sheetId].notesRtf)).toBe(
        '회중시계 복선 잊지 말 것 — 3장에서 회수'
      );
    });
  });
});
