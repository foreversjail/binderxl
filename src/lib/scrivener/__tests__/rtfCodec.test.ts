import { describe, expect, it } from 'vitest';
import {
  decodeRtf,
  decodeRtfToPlainText,
  encodePlainTextToRtf,
} from '../rtfCodec';

describe('Windows Korean RTF <-> Plain Text Codec', () => {
  it('decodes unsigned RTF Unicode escapes (\\uNNNN?) and strips nested header groups', () => {
    const sampleRtf =
      '{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0' +
      '{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}{\\f1\\fswiss Arial;}}' +
      '{\\colortbl ;\\red0\\green0\\blue0;}' +
      '{\\stylesheet{\\s0 Normal;}}' +
      '{\\info{\\author \\u54861?\\u44600?\\u46041?}}' +
      '{\\*\\generator Scrivener for Windows 3.1.5;}' +
      '\\pard\\f0\\fs24 \\u54620?\\u44544? \\u53581?\\u49828?\\u53944?\\par ' +
      '\\u46160? \\u48264?\\u51704? \\u51460?\\tab \\u53485?}';

    expect(decodeRtfToPlainText(sampleRtf)).toBe('한글 텍스트\n두 번째 줄\t탭');
  });

  it('decodes negative signed 16-bit RTF Unicode escapes (\\u-NNNN?) and \\uc2 hex fallbacks', () => {
    // '가' = 44032 -> signed 16-bit: -21504, CP949 fallback: \'b0\'a1
    // '한' = 54620 -> signed 16-bit: -10916, '?' fallback under \uc1
    // '글' = 44544 -> signed 16-bit: -20992
    const signedRtf =
      '{\\rtf1\\ansi\\ansicpg949\\deff0{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}' +
      '\\uc2\\u-21504\\\'b0\\\'a1' +
      '\\uc1\\u-10916?\\u-20992?!}';

    expect(decodeRtfToPlainText(signedRtf)).toBe('가한글!');
  });

  it('decodes Windows CP949 / EUC-KR contiguous hex byte sequences (\\\'xx\\\'yy) via TextDecoder("euc-kr")', () => {
    // EUC-KR / CP949 bytes:
    // '한글' -> c7 d1 b1 db
    // '문장' -> b9 ae c0 e5
    // '안녕하세요!' -> be c8 b3 e7 c7 cf bc bc bf e4 + '!'
    const cp949Rtf =
      '{\\rtf1\\ansi\\ansicpg949{\\fonttbl{\\f0\\fnil\\fcharset129 \\\'b8\\\'b6\\\'c0\\\'ba \\\'b0\\\'ed\\\'b5\\\'f1;}}' +
      '\\f0\\fs24 \\\'c7\\\'d1\\\'b1\\\'db \\\'b9\\\'ae\\\'c0\\\'e5\\line \\\'be\\\'c8\\\'b3\\\'e7\\\'c7\\\'cf\\\'bc\\\'bc\\\'bf\\\'e4!}';

    expect(decodeRtfToPlainText(cp949Rtf)).toBe('한글 문장\n안녕하세요!');
  });

  it('restores escaped special characters (\\\\, \\{, \\}) and smart punctuation', () => {
    // Note: the first space after \rdblquote and \emdash terminates the RTF control word;
    // the second space is literal text space.
    const specialRtf =
      '{\\rtf1\\ansi\\uc1\\f0\\fs24 \\{중괄호: \\u51473?\\u44292?\\u54840?\\} \\\\ 백슬래시 \\ldblquote인용\\rdblquote  \\emdash  끝}';

    expect(decodeRtfToPlainText(specialRtf)).toBe(
      '{중괄호: 중괄호} \\ 백슬래시 “인용” — 끝'
    );
  });

  it('encodes Plain Text into Scrivener 3 Windows RTF format with \\uNNNN? and \\par', () => {
    const plain = '안녕 {세계}\\\n두 번째 줄';
    const rtf = encodePlainTextToRtf(plain);

    expect(rtf).toContain(
      '{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}\\f0\\fs24 '
    );
    expect(rtf).toContain('\\u50504?\\u45397? \\{\\u49464?\\u44228?\\}\\\\');
    expect(rtf).toContain('\\par ');
    expect(decodeRtfToPlainText(rtf)).toBe(plain);
  });

  it('maintains 100% lossless round-trip across literary Korean prose, smart quotes, blank lines, and emojis', () => {
    const complexText = [
      '“오늘도 서점 문을 열었군요.” — 하진이 조용히 물었다.',
      '',
      '경로 예시: C:\\Scrivener\\MyNovel.scriv\\Files\\Data\\{UUID}\\content.rtf',
      '\t들여쓰기된 문장과 공백 유지  테스트',
      '별빛 기호: ★ … 『우주 끝의 서점』 🌌',
    ].join('\n');

    const encoded = encodePlainTextToRtf(complexText);
    const decoded = decodeRtfToPlainText(encoded);

    expect(decoded).toBe(complexText);
  });

  it('strips Scrivener 3 internal style & formatting markers (<$Scr_Ps::0>, <!$Scr_Ps::0>, <$Scr_Cs::1>, etc.) while preserving user compile placeholders (<$n>)', () => {
    const scrivenerStyledRtf =
      '{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0' +
      '{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}{\\f1\\fnil\\fcharset0 Sitka Text;}}' +
      '\\pard\\plain \\f0\\fs24 <$Scr_Ps::0>\\u51228?<$n>\\u51109?. \\u48324?\\u48731?\\u51060? \\u45236?\\u47532?\\u45716? \\u48164?<!$Scr_Ps::0>\\par ' +
      '{\\f1 <$Scr_Ps::1>}\\u44536?\\u45376?\\u45716? <$Scr_Cs::2>\\u51312?\\u50857?\\u55176?<!$Scr_Cs::2> \\u52293?\\u51109?\\u51012? \\u45336?\\u44220?\\u45796?.{\\f1 <!$Scr_Ps::1>}\\par ' +
      '<$ScrKeepWithNext><$Scr_H::1>\\u47560?\\u51648?\\u47561? \\u47928?\\u51109?<!$Scr_H::1>}';

    expect(decodeRtfToPlainText(scrivenerStyledRtf)).toBe(
      ['제<$n>장. 별빛이 내리는 밤', '그녀는 조용히 책장을 넘겼다.', '마지막 문장'].join(
        '\n'
      )
    );

    // Plain-text fallback path also strips leaked Scrivener style markers
    expect(
      decodeRtfToPlainText('<$Scr_Ps::0>본문 내용입니다.<!$Scr_Ps::0>')
    ).toBe('본문 내용입니다.');
  });

  it('strips Scrivener 3 linked image and brace markers ({$SCRImageLink[...]=...}) without leaving ghost lines or touching normal braces', () => {
    const rtfWithProjectImage =
      '{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0' +
      '{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}' +
      '\\pard\\plain \\f0\\fs24 <$Scr_Ps::0>\\u52395? \\u47928?\\u45800?<!$Scr_Ps::0>\\par ' +
      '<$Scr_Ps::0>\\{$SCRImageLink[w:480;h:853]=$PROJECT://83DB6764-325B-4D93-8B60-EC6F14B0D656.png\\}<!$Scr_Ps::0>\\par ' +
      '\\par ' +
      '<$Scr_Ps::0>\\u46160? \\u48264?\\u51704? \\u47928?\\u45800? \\{UUID\\} \\u50976?\\u51648?<!$Scr_Ps::0>}';

    expect(decodeRtfToPlainText(rtfWithProjectImage)).toBe(
      '첫 문단\n\n두 번째 문단 {UUID} 유지'
    );

    // Inline image marker inside a text line removes only the marker
    expect(
      decodeRtfToPlainText(
        '삽화 {$SCRImageLink[w:480;h:853]=$PROJECT://83DB6764-325B-4D93-8B60-EC6F14B0D656.png} 뒤 텍스트'
      )
    ).toBe('삽화  뒤 텍스트');
  });

  it('decodes inline \\b ~ \\b0, \\i ~ \\i0, and \\ul ~ \\ulnone (plus \\ul0, \\plain, and brace-scoped groups)', () => {
    const rtf =
      '{\\rtf1\\ansi\\ansicpg949\\uc1\\deff0' +
      '{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}' +
      '\\pard\\f0\\fs24 일반 \\b 굵게\\b0  \\i 이탤릭\\i0  \\ul 밑줄\\ulnone !\\par ' +
      '{\\b 그룹굵게 {\\i 중첩기울임} 다시굵게} \\ul\\ulc1 색상밑줄\\ul0  \\b\\i\\ul 모두적용\\plain 초기화}';

    const decoded = decodeRtf(rtf);
    expect(decoded.text).toBe(
      '일반 굵게 이탤릭 밑줄!\n그룹굵게 중첩기울임 다시굵게 색상밑줄 모두적용초기화'
    );

    const sliceByFmt = (pred: (s: (typeof decoded.formats)[number]) => boolean) =>
      decoded.formats.filter(pred).map((s) => decoded.text.slice(s.from, s.to));

    expect(sliceByFmt((s) => Boolean(s.bold && !s.italic && !s.underline))).toEqual([
      '굵게',
      '그룹굵게 ',
      ' 다시굵게',
    ]);
    expect(sliceByFmt((s) => Boolean(s.bold && s.italic && !s.underline))).toEqual([
      '중첩기울임',
    ]);
    expect(sliceByFmt((s) => Boolean(!s.bold && s.italic && !s.underline))).toEqual([
      '이탤릭',
    ]);
    expect(sliceByFmt((s) => Boolean(!s.bold && !s.italic && s.underline))).toEqual([
      '밑줄',
      '색상밑줄',
    ]);
    expect(sliceByFmt((s) => Boolean(s.bold && s.italic && s.underline))).toEqual([
      '모두적용',
    ]);
  });

  it('preserves exact inline format offsets across CP949 hex bytes and Scrivener <$Scr_...> tag stripping', () => {
    // '한글' in CP949: c7 d1 b1 db, '강조' in CP949: b0 a1(가 -> let's use b0-ad c1-b6: 강조 = b0 ad c1 b6)
    const rtf =
      '{\\rtf1\\ansi\\ansicpg949\\uc1{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}' +
      '\\pard\\f0\\fs24 <$Scr_Ps::0>앞문장 \\b \\\'c7\\\'d1\\\'b1\\\'db\\b0  <$Scr_Cs::1>\\ul 밑줄단어\\ulnone <!$Scr_Cs::1> 끝<!$Scr_Ps::0>}';

    const decoded = decodeRtf(rtf);
    expect(decoded.text).toBe('앞문장 한글 밑줄단어 끝');
    expect(decoded.formats).toEqual([
      { from: 4, to: 6, bold: true },
      { from: 7, to: 11, underline: true },
    ]);
    expect(decoded.text.slice(4, 6)).toBe('한글');
    expect(decoded.text.slice(7, 11)).toBe('밑줄단어');
  });

  it('encodes InlineFormatSpan[] to Scrivener RTF (\\b~\\b0, \\i~\\i0, \\ul~\\ulnone) with 100% lossless round-trip', () => {
    const text = '첫째 줄 굵은글씨와 기울임 그리고 밑줄교차 테스트\n둘째 줄 🌟 이모지 뒤 굵은밑줄 문장';
    const boldStart = text.indexOf('굵은글씨');
    const boldEnd = boldStart + '굵은글씨'.length;
    const italicStart = text.indexOf('기울임');
    const italicEnd = italicStart + '기울임'.length;
    const crossStart = text.indexOf('밑줄교차');
    const crossEnd = crossStart + '밑줄교차'.length;
    const emojiBoldUlStart = text.indexOf('굵은밑줄');
    const emojiBoldUlEnd = emojiBoldUlStart + '굵은밑줄'.length;

    const formats = [
      { from: boldStart, to: boldEnd, bold: true },
      { from: italicStart, to: italicEnd, italic: true },
      { from: crossStart, to: crossStart + 2, bold: true, underline: true },
      { from: crossStart + 1, to: crossEnd, italic: true, underline: true },
      { from: emojiBoldUlStart, to: emojiBoldUlEnd, bold: true, underline: true },
    ];

    const encodedRtf = encodePlainTextToRtf(text, formats);
    expect(encodedRtf).toContain('\\b ');
    expect(encodedRtf).toContain('\\b0 ');
    expect(encodedRtf).toContain('\\i ');
    expect(encodedRtf).toContain('\\i0 ');
    expect(encodedRtf).toContain('\\ul ');
    expect(encodedRtf).toContain('\\ulnone ');

    const roundTripped = decodeRtf(encodedRtf);
    expect(roundTripped.text).toBe(text);
    expect(roundTripped.formats).toEqual([
      { from: boldStart, to: boldEnd, bold: true },
      { from: italicStart, to: italicEnd, italic: true },
      { from: crossStart, to: crossStart + 1, bold: true, underline: true },
      {
        from: crossStart + 1,
        to: crossStart + 2,
        bold: true,
        italic: true,
        underline: true,
      },
      { from: crossStart + 2, to: crossEnd, italic: true, underline: true },
      { from: emojiBoldUlStart, to: emojiBoldUlEnd, bold: true, underline: true },
    ]);
  });
});
