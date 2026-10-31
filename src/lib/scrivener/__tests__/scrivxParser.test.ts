import { describe, expect, it } from 'vitest';
import {
  addBinderItemInScrivx,
  deleteBinderItemInScrivx,
  emptyTrashInScrivx,
  getScrivenerPaths,
  moveBinderItemInScrivx,
  parseScrivx,
  renameBinderItemInScrivx,
} from '../scrivxParser';
import { INITIAL_MOCK_SCRIVX_XML } from '../../../data/mockScrivenerProject';

const UUID_V4_UPPER_REGEX =
  /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;

describe('Scrivener 3 (.scrivx) XML Parser and Non-Destructive Builder', () => {
  it('computes canonical Scrivener 3 internal file paths', () => {
    const paths = getScrivenerPaths(
      'MyNovel.scriv',
      'b1000000-0000-4000-8000-000000000101'
    );
    expect(paths.scrivxPath).toBe('MyNovel.scrivx');
    expect(paths.contentRtfPath).toBe(
      'Files/Data/B1000000-0000-4000-8000-000000000101/content.rtf'
    );
    expect(paths.synopsisTxtPath).toBe(
      'Files/Data/B1000000-0000-4000-8000-000000000101/synopsis.txt'
    );
    expect(paths.notesRtfPath).toBe(
      'Files/Data/B1000000-0000-4000-8000-000000000101/notes.rtf'
    );
  });

  it('recursively parses BinderItem attributes, Titles, and nested Children', () => {
    const binder = parseScrivx(INITIAL_MOCK_SCRIVX_XML);

    expect(binder).toHaveLength(3);
    expect(binder[0].type).toBe('DraftFolder');
    expect(binder[0].title).toBe('원고 (Draft)');
    expect(binder[0].children).toHaveLength(3);
    expect(binder[0].children[1].type).toBe('Folder');
    expect(binder[0].children[1].title).toBe('제1부. 별빛이 내리는 서가');
    expect(binder[0].children[1].children).toHaveLength(3);

    expect(binder[1].type).toBe('ResearchFolder');
    expect(binder[2].type).toBe('TrashFolder');
  });

  it('inserts new Folder/Text items with uppercase RFC 4122 UUID v4 while preserving Scrivener metadata tags', () => {
    const draftUuid = 'A1000000-0000-4000-8000-000000000001';
    const { xmlContent, createdItem } = addBinderItemInScrivx(
      INITIAL_MOCK_SCRIVX_XML,
      {
        parentUuid: draftUuid,
        type: 'Text',
        title: '에필로그: 새벽의 책갈피',
      }
    );

    expect(createdItem.uuid).toMatch(UUID_V4_UPPER_REGEX);

    const parsed = parseScrivx(xmlContent);
    const draftChildren = parsed[0].children;
    expect(draftChildren[draftChildren.length - 1].title).toBe(
      '에필로그: 새벽의 책갈피'
    );

    // Verify non-Binder Scrivener XML tags and attributes remain completely intact
    expect(xmlContent).toContain('Creator="SCRWIN-3.1.5.1"');
    expect(xmlContent).toContain('<CompileSettings>');
    expect(xmlContent).toContain('<ProjectTargets Notify="No">');
    expect(xmlContent).toContain('<Collections>');
    expect(xmlContent).toContain('<LabelSettings>');
    expect(xmlContent).toContain('<StatusSettings>');
    expect(xmlContent).toContain('<TextSelection>0,0</TextSelection>');
  });

  it('renames a BinderItem <Title> and updates Modified timestamp', () => {
    const targetUuid = 'B1000000-0000-4000-8000-000000000101';
    const newModified = '2026-11-01 03:30:00 +0900';
    const updatedXml = renameBinderItemInScrivx(
      INITIAL_MOCK_SCRIVX_XML,
      targetUuid,
      '프롤로그 (개정판)',
      newModified
    );

    const parsed = parseScrivx(updatedXml);
    const renamed = parsed[0].children[0];
    expect(renamed.title).toBe('프롤로그 (개정판)');
    expect(renamed.modified).toBe(newModified);
    // Preserve internal TextSettings of that exact BinderItem
    expect(updatedXml).toContain('<TextSelection>0,0</TextSelection>');
  });

  it('moves normal deleted items into TrashFolder <Children>, and permanently removes items deleted inside TrashFolder', () => {
    const chapter1Uuid = 'B1000000-0000-4000-8000-000000000201';

    // 1st delete outside Trash -> moves into TrashFolder
    const firstDelete = deleteBinderItemInScrivx(
      INITIAL_MOCK_SCRIVX_XML,
      chapter1Uuid
    );
    expect(firstDelete.movedToTrash).toBe(true);
    expect(firstDelete.permanentlyRemovedUuids).toHaveLength(0);

    const afterMoveTree = parseScrivx(firstDelete.xmlContent);
    const part1Children = afterMoveTree[0].children[1].children;
    expect(part1Children.some((c) => c.uuid === chapter1Uuid)).toBe(false);

    const trashFolder = afterMoveTree.find((r) => r.type === 'TrashFolder')!;
    expect(trashFolder.children.some((c) => c.uuid === chapter1Uuid)).toBe(true);

    // 2nd delete inside Trash -> permanently removes from XML
    const secondDelete = deleteBinderItemInScrivx(
      firstDelete.xmlContent,
      chapter1Uuid
    );
    expect(secondDelete.movedToTrash).toBe(false);
    expect(secondDelete.permanentlyRemovedUuids).toEqual([chapter1Uuid]);

    const afterPermanentTree = parseScrivx(secondDelete.xmlContent);
    const trashAfter = afterPermanentTree.find(
      (r) => r.type === 'TrashFolder'
    )!;
    expect(trashAfter.children.some((c) => c.uuid === chapter1Uuid)).toBe(false);
  });

  it('reorders sibling BinderItems and empties Trash cleanly', () => {
    const ch2Uuid = 'B1000000-0000-4000-8000-000000000202';
    const movedXml = moveBinderItemInScrivx(
      INITIAL_MOCK_SCRIVX_XML,
      ch2Uuid,
      'up'
    );
    const parsedMoved = parseScrivx(movedXml);
    expect(parsedMoved[0].children[1].children[0].uuid).toBe(ch2Uuid);

    const emptied = emptyTrashInScrivx(movedXml);
    expect(emptied.permanentlyRemovedUuids).toContain(
      'B3000000-0000-4000-8000-000000000901'
    );
    const parsedEmptied = parseScrivx(emptied.xmlContent);
    const trash = parsedEmptied.find((r) => r.type === 'TrashFolder')!;
    expect(trash.children).toHaveLength(0);
  });
});
