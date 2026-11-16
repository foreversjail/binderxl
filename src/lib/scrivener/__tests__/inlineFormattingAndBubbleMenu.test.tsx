import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { redo, undo } from '@codemirror/commands';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorPane } from '../../../components/EditorPane';
import {
  hydrateBundleFromScrivenerFiles,
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
} from '../../../data/mockScrivenerProject';
import { useScrivStore } from '../../../store/useScrivStore';
import { decodeRtf, encodePlainTextToRtf } from '../rtfCodec';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const TARGET_SHEET_ID = 'B1000000-0000-4000-8000-000000000101';

function seedFormattedProject() {
  const sampleText = '조용한 서점에서 굵은문장과 기울임단어 그리고 밑줄표현을 읽었다.';
  const boldFrom = sampleText.indexOf('굵은문장');
  const boldTo = boldFrom + '굵은문장'.length;
  const italicFrom = sampleText.indexOf('기울임단어');
  const italicTo = italicFrom + '기울임단어'.length;
  const ulFrom = sampleText.indexOf('밑줄표현');
  const ulTo = ulFrom + '밑줄표현'.length;

  const formattedRtf = encodePlainTextToRtf(sampleText, [
    { from: boldFrom, to: boldTo, bold: true },
    { from: italicFrom, to: italicTo, italic: true },
    { from: ulFrom, to: ulTo, underline: true },
  ]);

  const rawFiles = {
    ...INITIAL_MOCK_RAW_FILES,
    [TARGET_SHEET_ID]: {
      contentRtf: formattedRtf,
      synopsisTxt: '서식 보존 검증 시트',
      notesRtf: '',
    },
  };

  const hydrated = hydrateBundleFromScrivenerFiles(
    INITIAL_MOCK_SCRIVX_XML,
    rawFiles
  );

  useScrivStore.setState({
    projectName: '우주 끝의 서점.scriv',
    rawScrivxXml: INITIAL_MOCK_SCRIVX_XML,
    rawFiles,
    binder: hydrated.binder,
    documents: hydrated.documents,
    selectedFolderId: hydrated.binder[0].uuid,
    selectedSheetId: TARGET_SHEET_ID,
    expandedFolderIds: [hydrated.binder[0].uuid],
    isSplitView: false,
    isDistractionFree: false,
    settings: {
      ...useScrivStore.getState().settings,
      language: 'ko',
    },
  });

  return { sampleText };
}

describe('Inline RTF Formatting (Bold/Italic/Underline) & Selection-Only Bubble Menu', () => {
  const originalInnerWidth = window.innerWidth;
  const originalMatchMedia = window.matchMedia;
  const originalGetClientRects = Range.prototype.getClientRects;
  const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect;

  beforeEach(() => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () =>
        ({
          length: 0,
          item: () => null,
          [Symbol.iterator]: function* () {},
        }) as unknown as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () =>
        ({
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1200,
    });
    window.matchMedia = (query: string) =>
      ({
        matches: query.includes('min-width: 768px'),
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
    Range.prototype.getClientRects = originalGetClientRects;
    Range.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    window.matchMedia = originalMatchMedia;
  });

  it('1. hydrates RTF \\b~\\b0, \\i~\\i0, \\ul~\\ulnone into clean plain text + CodeMirror inline decorations', async () => {
    const { sampleText } = seedFormattedProject();
    const doc = useScrivStore.getState().documents[TARGET_SHEET_ID];

    // Plain text stays completely free of RTF control words
    expect(doc.content).toBe(sampleText);
    expect(doc.contentFormats).toHaveLength(3);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<EditorPane />);
    });

    const boldEl = container.querySelector('.cm-inline-bold');
    const italicEl = container.querySelector('.cm-inline-italic');
    const underlineEl = container.querySelector('.cm-inline-underline');

    expect(boldEl?.textContent).toBe('굵은문장');
    expect(italicEl?.textContent).toBe('기울임단어');
    expect(underlineEl?.textContent).toBe('밑줄표현');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('2. shows the ( B | I | U ) Bubble Menu ONLY when a non-empty text range is selected after drag release', async () => {
    seedFormattedProject();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<EditorPane />);
    });

    const bubbleMenu = container.querySelector<HTMLElement>(
      '[data-testid="editor-bubble-menu"]'
    );
    expect(bubbleMenu).not.toBeNull();

    // Strictly contains ONLY the 3 formatting buttons: B, I, U
    const buttons = bubbleMenu!.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    expect(Array.from(buttons).map((b) => b.textContent?.trim())).toEqual([
      'B',
      'I',
      'U',
    ]);

    // Hidden initially when no range is selected
    expect(bubbleMenu!.getAttribute('data-visible')).toBe('false');

    const cmDom = container.querySelector<HTMLElement>('.cm-editor');
    expect(cmDom).not.toBeNull();
    const view = EditorView.findFromDOM(cmDom!);
    expect(view).not.toBeNull();

    // Focus with collapsed caret -> still hidden
    await act(async () => {
      view!.focus();
      view!.dispatch({ selection: EditorSelection.cursor(3) });
    });
    expect(bubbleMenu!.getAttribute('data-visible')).toBe('false');

    // Simulate mouse drag start: mousedown -> drag selection -> still hidden until mouseup
    const cmContent = container.querySelector<HTMLElement>('.cm-content')!;
    await act(async () => {
      cmContent.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      view!.dispatch({ selection: EditorSelection.range(0, 3) });
    });
    expect(bubbleMenu!.getAttribute('data-visible')).toBe('false');

    // Release mouse drag -> Bubble Menu smoothly appears (data-visible="true")
    await act(async () => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(bubbleMenu!.getAttribute('data-visible')).toBe('true');

    // Collapsing selection back to a single caret immediately hides the Bubble Menu
    await act(async () => {
      view!.dispatch({ selection: EditorSelection.cursor(2) });
    });
    expect(bubbleMenu!.getAttribute('data-visible')).toBe('false');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('3. toggles Bold, Italic, and Underline from the Bubble Menu, persists RTF control words, and supports Undo/Redo', async () => {
    const { sampleText } = seedFormattedProject();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<EditorPane />);
    });

    const cmDom = container.querySelector<HTMLElement>('.cm-editor')!;
    const view = EditorView.findFromDOM(cmDom)!;
    const bubbleMenu = container.querySelector<HTMLElement>(
      '[data-testid="editor-bubble-menu"]'
    )!;
    const boldBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="bubble-btn-bold"]'
    )!;
    const italicBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="bubble-btn-italic"]'
    )!;
    const underlineBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="bubble-btn-underline"]'
    )!;

    // Select unformatted word '서점에서' (indices 4..8)
    const targetWord = '서점에서';
    const wordFrom = sampleText.indexOf(targetWord);
    const wordTo = wordFrom + targetWord.length;

    await act(async () => {
      view.focus();
      view.dispatch({ selection: EditorSelection.range(wordFrom, wordTo) });
    });

    expect(bubbleMenu.getAttribute('data-visible')).toBe('true');
    expect(boldBtn.getAttribute('aria-pressed')).toBe('false');
    expect(italicBtn.getAttribute('aria-pressed')).toBe('false');
    expect(underlineBtn.getAttribute('aria-pressed')).toBe('false');

    // Click B, I, and U on the selected range
    await act(async () => {
      boldBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      boldBtn.click();
    });
    expect(boldBtn.getAttribute('aria-pressed')).toBe('true');
    expect(view.state.selection.main.from).toBe(wordFrom);
    expect(view.state.selection.main.to).toBe(wordTo);

    await act(async () => {
      italicBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      italicBtn.click();
      underlineBtn.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true })
      );
      underlineBtn.click();
    });

    expect(italicBtn.getAttribute('aria-pressed')).toBe('true');
    expect(underlineBtn.getAttribute('aria-pressed')).toBe('true');

    // Verify rendered DOM span has all three classes
    const combinedEl = container.querySelector(
      '.cm-inline-bold.cm-inline-italic.cm-inline-underline'
    );
    expect(combinedEl?.textContent).toBe('서점에서');

    // Verify Zustand store persisted \b~\b0, \i~\i0, \ul~\ulnone into rawFiles[TARGET_SHEET_ID].contentRtf
    const savedRtf =
      useScrivStore.getState().rawFiles[TARGET_SHEET_ID].contentRtf;
    const decodedSaved = decodeRtf(savedRtf);
    expect(decodedSaved.text).toBe(sampleText);
    expect(decodedSaved.formats).toContainEqual({
      from: wordFrom,
      to: wordTo,
      bold: true,
      italic: true,
      underline: true,
    });

    // Clicking B again toggles Bold OFF while keeping Italic & Underline ON
    await act(async () => {
      boldBtn.click();
    });
    expect(boldBtn.getAttribute('aria-pressed')).toBe('false');
    expect(italicBtn.getAttribute('aria-pressed')).toBe('true');
    expect(underlineBtn.getAttribute('aria-pressed')).toBe('true');

    // Undo restores Bold ON; Redo removes Bold again
    await act(async () => {
      undo(view);
    });
    expect(boldBtn.getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      redo(view);
    });
    expect(boldBtn.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
