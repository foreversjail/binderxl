import { beforeEach, describe, expect, it } from 'vitest';
import { useScrivStore } from '../../../store/useScrivStore';
import { decodeRtfToPlainText, parseScrivx } from '../index';

describe('Step 1 UI Store <-> Step 2 Scrivener Engine Integration', () => {
  beforeEach(async () => {
    await useScrivStore.getState().resetToMockProject();
  });

  it('hydrates Step 1 binder and plain-text documents from .scrivx XML and Korean RTF files', () => {
    const state = useScrivStore.getState();
    expect(state.binder[0].title).toBe('원고 (Draft)');

    const prologueDoc = state.documents['B1000000-0000-4000-8000-000000000101'];
    expect(prologueDoc.content).toContain('정거장의 환기 장치가 자정을 알리는');
    expect(prologueDoc.notes).toContain('도입부 톤앤매너');
  });

  it('updates raw .scrivx XML and encodes Korean RTF when adding, editing, and deleting sheets via store actions', () => {
    const store = useScrivStore.getState();
    const draftId = store.binder[0].uuid;

    const newSheetId = store.addTextSheet(draftId, '새로운 한글 챕터');
    expect(newSheetId).toBeTruthy();

    useScrivStore
      .getState()
      .updateSheetContent(
        newSheetId!,
        '첫 문장입니다.\n{특수문자}와 한글이 깨지지 않고 RTF로 인코딩됩니다.'
      );

    const updated = useScrivStore.getState();
    const decodedBack = decodeRtfToPlainText(
      updated.rawFiles[newSheetId!].contentRtf
    );
    expect(decodedBack).toBe(
      '첫 문장입니다.\n{특수문자}와 한글이 깨지지 않고 RTF로 인코딩됩니다.'
    );

    const parsedFromXml = parseScrivx(updated.rawScrivxXml);
    expect(
      parsedFromXml[0].children.some(
        (c) => c.uuid === newSheetId && c.title === '새로운 한글 챕터'
      )
    ).toBe(true);
    expect(updated.rawScrivxXml).toContain('<CompileSettings>');

    // Delete moves sheet to TrashFolder in .scrivx XML
    useScrivStore.getState().deleteBinderItem(newSheetId!);
    const afterTrashXml = parseScrivx(useScrivStore.getState().rawScrivxXml);
    const trash = afterTrashXml.find((r) => r.type === 'TrashFolder')!;
    expect(trash.children.some((c) => c.uuid === newSheetId)).toBe(true);
  });
});
