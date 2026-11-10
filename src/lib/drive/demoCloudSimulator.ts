import {
  INITIAL_MOCK_RAW_FILES,
  INITIAL_MOCK_SCRIVX_XML,
  MOCK_PROJECT_NAME,
} from '../../data/mockScrivenerProject';
import { encodePlainTextToRtf } from '../scrivener';
import { DRIVE_FOLDER_MIME } from './googleDriveApi';

interface VirtualDriveNode {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  createdTime: string;
  modifiedTime: string;
  content?: string;
  sharedWithMe?: boolean;
}

const DEMO_FS_STORAGE_KEY = 'binderxl-demo-gdrive-fs-v1';

const SECOND_PROJECT_SCRIVX = `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Template="No" Version="2.0" Creator="SCRWIN-3.1.5.1" Device="DESKTOP-WIN11">
    <Binder>
        <BinderItem UUID="D1000000-0000-4000-8000-000000000001" Type="DraftFolder" Created="2026-03-01 10:00:00 +0900" Modified="2026-03-05 14:20:00 +0900">
            <Title>원고 (Draft)</Title>
            <MetaData><IncludeInCompile>Yes</IncludeInCompile></MetaData>
            <Children>
                <BinderItem UUID="D1000000-0000-4000-8000-000000000101" Type="Text" Created="2026-03-01 10:05:00 +0900" Modified="2026-03-05 14:20:00 +0900">
                    <Title>서장. 얼어붙은 천문대</Title>
                    <MetaData><IncludeInCompile>Yes</IncludeInCompile></MetaData>
                </BinderItem>
                <BinderItem UUID="D1000000-0000-4000-8000-000000000102" Type="Text" Created="2026-03-02 11:00:00 +0900" Modified="2026-03-05 15:10:00 +0900">
                    <Title>1장. 궤도를 이탈한 편지</Title>
                    <MetaData><IncludeInCompile>Yes</IncludeInCompile></MetaData>
                </BinderItem>
            </Children>
        </BinderItem>
        <BinderItem UUID="D2000000-0000-4000-8000-000000000002" Type="ResearchFolder" Created="2026-03-01 10:00:00 +0900" Modified="2026-03-01 10:00:00 +0900">
            <Title>자료실 (Research)</Title>
            <MetaData><IncludeInCompile>No</IncludeInCompile></MetaData>
        </BinderItem>
        <BinderItem UUID="D3000000-0000-4000-8000-000000000003" Type="TrashFolder" Created="2026-03-01 10:00:00 +0900" Modified="2026-03-01 10:00:00 +0900">
            <Title>휴지통 (Trash)</Title>
            <MetaData><IncludeInCompile>No</IncludeInCompile></MetaData>
        </BinderItem>
    </Binder>
    <ProjectTargets Notify="No">
        <DraftTarget Type="Characters">100000</DraftTarget>
    </ProjectTargets>
</ScrivenerProject>`;

let demoNodes: Map<string, VirtualDriveNode> | null = null;
let monotonicClockMs = Date.parse('2026-10-31T10:00:00.000Z');

function nextTimestampIso(): string {
  const realNow = Date.now();
  monotonicClockMs = Math.max(realNow, monotonicClockMs + 1000);
  return new Date(monotonicClockMs).toISOString();
}

function nextNodeId(prefix = 'drv'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function persistDemoFs(nodes: Map<string, VirtualDriveNode>): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const arr = Array.from(nodes.values());
      window.localStorage.setItem(DEMO_FS_STORAGE_KEY, JSON.stringify(arr));
    }
  } catch {
    // ignore storage quota errors
  }
}

function seedDefaultDemoNodes(): Map<string, VirtualDriveNode> {
  const map = new Map<string, VirtualDriveNode>();
  const baseIso = '2026-10-30T09:00:00.000Z';

  const putNode = (node: VirtualDriveNode) => {
    map.set(node.id, node);
  };

  // Project 1: 우주 끝의 서점.scriv (MOCK_PROJECT_NAME)
  const p1RootId = 'demo-proj-voyage';
  const p1FilesId = 'demo-proj-voyage-files';
  const p1DataId = 'demo-proj-voyage-data';
  putNode({
    id: p1RootId,
    name: MOCK_PROJECT_NAME,
    mimeType: DRIVE_FOLDER_MIME,
    parents: ['root'],
    trashed: false,
    createdTime: baseIso,
    modifiedTime: baseIso,
  });
  putNode({
    id: 'demo-proj-voyage-scrivx',
    name: MOCK_PROJECT_NAME.replace(/\.scriv$/i, '.scrivx'),
    mimeType: 'application/xml',
    parents: [p1RootId],
    trashed: false,
    createdTime: baseIso,
    modifiedTime: baseIso,
    content: INITIAL_MOCK_SCRIVX_XML,
  });
  putNode({
    id: p1FilesId,
    name: 'Files',
    mimeType: DRIVE_FOLDER_MIME,
    parents: [p1RootId],
    trashed: false,
    createdTime: baseIso,
    modifiedTime: baseIso,
  });
  putNode({
    id: p1DataId,
    name: 'Data',
    mimeType: DRIVE_FOLDER_MIME,
    parents: [p1FilesId],
    trashed: false,
    createdTime: baseIso,
    modifiedTime: baseIso,
  });

  for (const [uuid, files] of Object.entries(INITIAL_MOCK_RAW_FILES)) {
    const uuidFolderId = `demo-voyage-uuid-${uuid}`;
    putNode({
      id: uuidFolderId,
      name: uuid,
      mimeType: DRIVE_FOLDER_MIME,
      parents: [p1DataId],
      trashed: false,
      createdTime: baseIso,
      modifiedTime: baseIso,
    });
    if (files.contentRtf) {
      putNode({
        id: `${uuidFolderId}-content`,
        name: 'content.rtf',
        mimeType: 'application/rtf',
        parents: [uuidFolderId],
        trashed: false,
        createdTime: baseIso,
        modifiedTime: baseIso,
        content: files.contentRtf,
      });
    }
    if (files.synopsisTxt) {
      putNode({
        id: `${uuidFolderId}-synopsis`,
        name: 'synopsis.txt',
        mimeType: 'text/plain',
        parents: [uuidFolderId],
        trashed: false,
        createdTime: baseIso,
        modifiedTime: baseIso,
        content: files.synopsisTxt,
      });
    }
    if (files.notesRtf) {
      putNode({
        id: `${uuidFolderId}-notes`,
        name: 'notes.rtf',
        mimeType: 'application/rtf',
        parents: [uuidFolderId],
        trashed: false,
        createdTime: baseIso,
        modifiedTime: baseIso,
        content: files.notesRtf,
      });
    }
  }

  // Project 2: 별빛 연대기.scriv
  const p2RootId = 'demo-proj-starlight';
  const p2FilesId = 'demo-proj-starlight-files';
  const p2DataId = 'demo-proj-starlight-data';
  const p2Iso = '2026-10-28T15:30:00.000Z';
  putNode({
    id: p2RootId,
    name: '별빛 연대기.scriv',
    mimeType: DRIVE_FOLDER_MIME,
    parents: ['root'],
    trashed: false,
    createdTime: p2Iso,
    modifiedTime: p2Iso,
  });
  putNode({
    id: 'demo-proj-starlight-scrivx',
    name: '별빛 연대기.scrivx',
    mimeType: 'application/xml',
    parents: [p2RootId],
    trashed: false,
    createdTime: p2Iso,
    modifiedTime: p2Iso,
    content: SECOND_PROJECT_SCRIVX,
  });
  putNode({
    id: p2FilesId,
    name: 'Files',
    mimeType: DRIVE_FOLDER_MIME,
    parents: [p2RootId],
    trashed: false,
    createdTime: p2Iso,
    modifiedTime: p2Iso,
  });
  putNode({
    id: p2DataId,
    name: 'Data',
    mimeType: DRIVE_FOLDER_MIME,
    parents: [p2FilesId],
    trashed: false,
    createdTime: p2Iso,
    modifiedTime: p2Iso,
  });

  const starDocs: Record<string, { content: string; synopsis: string; notes: string }> =
    {
      'D1000000-0000-4000-8000-000000000101': {
        content:
          '해발 삼천 미터의 능선 위에서 돔 지붕이 천천히 열렸다.\n오래된 반사경 위로 성운의 첫 빛이 내려앉았다.',
        synopsis: '주인공이 폐쇄된 고산 천문대를 다시 가동하는 도입부.',
        notes: '천문대 관측 일지 연도: 1998년 겨울.',
      },
      'D1000000-0000-4000-8000-000000000102': {
        content:
          '수신인이 지워진 전파 신호가 자정마다 반복되었다.\n“여기는 제7관측소, 아직 응답을 기다리고 있다.”',
        synopsis: '정체불명의 교신 기록 해독 장면.',
        notes: '모스 부호 리듬 묘사 보강 예정.',
      },
    };

  for (const [uuid, doc] of Object.entries(starDocs)) {
    const uId = `demo-star-uuid-${uuid}`;
    putNode({
      id: uId,
      name: uuid,
      mimeType: DRIVE_FOLDER_MIME,
      parents: [p2DataId],
      trashed: false,
      createdTime: p2Iso,
      modifiedTime: p2Iso,
    });
    putNode({
      id: `${uId}-content`,
      name: 'content.rtf',
      mimeType: 'application/rtf',
      parents: [uId],
      trashed: false,
      createdTime: p2Iso,
      modifiedTime: p2Iso,
      content: encodePlainTextToRtf(doc.content),
    });
    putNode({
      id: `${uId}-synopsis`,
      name: 'synopsis.txt',
      mimeType: 'text/plain',
      parents: [uId],
      trashed: false,
      createdTime: p2Iso,
      modifiedTime: p2Iso,
      content: doc.synopsis,
    });
    putNode({
      id: `${uId}-notes`,
      name: 'notes.rtf',
      mimeType: 'application/rtf',
      parents: [uId],
      trashed: false,
      createdTime: p2Iso,
      modifiedTime: p2Iso,
      content: encodePlainTextToRtf(doc.notes),
    });
  }

  return map;
}

function getDemoNodes(): Map<string, VirtualDriveNode> {
  if (demoNodes) return demoNodes;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(DEMO_FS_STORAGE_KEY);
      if (saved) {\n        const parsed = JSON.parse(saved) as VirtualDriveNode[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          demoNodes = new Map(parsed.map((n) => [n.id, n]));
          return demoNodes;
        }
      }
    }
  } catch {
    // ignore parse errors
  }

  demoNodes = seedDefaultDemoNodes();
  persistDemoFs(demoNodes);
  return demoNodes;
}

export function resetDemoDriveCloud(): void {
  demoNodes = seedDefaultDemoNodes();
  persistDemoFs(demoNodes);
}

/**
 * Simulates an external Windows PC Scrivener edit directly on the cloud file,
 * advancing its `modifiedTime` so Sync Guard detects a real conflict on next upload!
 */
export function simulateRemotePcEditOnDemoDrive(params: {
  fileId: string;
  newRawContent: string;
  modifiedTime?: string;
}): { fileId: string; modifiedTime: string } {
  const nodes = getDemoNodes();
  const existing = nodes.get(params.fileId);
  if (!existing) {
    throw new Error(`Cloud file not found: ${params.fileId}`);
  }

  const nextMod = params.modifiedTime ?? nextTimestampIso();
  const updated: VirtualDriveNode = {
    ...existing,
    content: params.newRawContent,
    modifiedTime: nextMod,
  };
  nodes.set(params.fileId, updated);
  persistDemoFs(nodes);

  return { fileId: params.fileId, modifiedTime: nextMod };
}

/**
 * Lists files inside a folder in the simulated cloud (useful for inspecting `_backup_scrivx` in UI & tests).
 */
export function listDemoFolderFiles(folderId: string): VirtualDriveNode[] {
  const nodes = getDemoNodes();
  return Array.from(nodes.values()).filter(
    (n) => !n.trashed && n.parents.includes(folderId)
  );
}

function parseMultipartRelated(
  rawBody: string,
  contentTypeHeader: string
): {
  meta: { name: string; parents?: string[]; mimeType?: string };
  content: string;
} {
  const boundaryMatch = contentTypeHeader.match(/boundary=([^\s;]+)/i);
  const boundary = boundaryMatch ? boundaryMatch[1] : '';
  const parts = rawBody.split(`--${boundary}`);
  // parts[1] = JSON metadata, parts[2] = file body
  const metaPart = parts[1] ?? '';
  const mediaPart = parts[2] ?? '';

  const extractPartBody = (part: string) => {
    const splitIdx = part.indexOf('\r\n\r\n');
    if (splitIdx !== -1) {
      return part.slice(splitIdx + 4).replace(/\r\n$/, '');
    }
    const lfIdx = part.indexOf('\n\n');
    if (lfIdx !== -1) {
      return part.slice(lfIdx + 2).replace(/\n$/, '');
    }
    return '';
  };

  const metaJson = extractPartBody(metaPart);
  const content = extractPartBody(mediaPart);
  const meta = JSON.parse(metaJson) as {
    name: string;
    parents?: string[];
    mimeType?: string;
  };
  return { meta, content };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Faithful Google Drive REST API v3 `fetch` handler for Demo Cloud mode and automated integration tests.
 */
export const demoDriveFetch: typeof fetch = async (input, init) => {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const url = new URL(rawUrl);
  const method = (init?.method || 'GET').toUpperCase();
  const nodes = getDemoNodes();

  // 1. GET /drive/v3/about
  if (method === 'GET' && url.pathname.endsWith('/drive/v3/about')) {
    return jsonResponse({
      user: {
        emailAddress: 'writer.ulysses@gmail.com',
        displayName: 'Ulysses Scrivener Writer',
      },
    });
  }

  // 2. POST /upload/drive/v3/files (Multipart create)
  if (method === 'POST' && url.pathname.endsWith('/upload/drive/v3/files')) {
    const headers = new Headers(init?.headers ?? {});
    const contentType = headers.get('Content-Type') || '';
    const bodyStr = typeof init?.body === 'string' ? init.body : '';
    const { meta, content } = parseMultipartRelated(bodyStr, contentType);
    const now = nextTimestampIso();
    const created: VirtualDriveNode = {
      id: nextNodeId('file'),
      name: meta.name,
      mimeType: meta.mimeType || 'text/plain',
      parents: meta.parents ?? ['root'],
      trashed: false,
      createdTime: now,
      modifiedTime: now,
      content,
    };
    nodes.set(created.id, created);
    persistDemoFs(nodes);
    return jsonResponse(created);
  }

  // 3. PATCH /upload/drive/v3/files/{fileId} (Media update)
  const uploadPatchMatch = url.pathname.match(
    /\/upload\/drive\/v3\/files\/([^/]+)$/
  );
  if (method === 'PATCH' && uploadPatchMatch) {
    const fileId = decodeURIComponent(uploadPatchMatch[1]);
    const existing = nodes.get(fileId);
    if (!existing || existing.trashed) {
      return jsonResponse({ error: 'File not found' }, 404);
    }
    const bodyStr = typeof init?.body === 'string' ? init.body : '';
    const now = nextTimestampIso();
    const updated: VirtualDriveNode = {
      ...existing,
      content: bodyStr,
      modifiedTime: now,
    };
    nodes.set(fileId, updated);
    persistDemoFs(nodes);
    return jsonResponse(updated);
  }

  // 4. POST /drive/v3/files/{fileId}/copy
  const copyMatch = url.pathname.match(/\/drive\/v3\/files\/([^/]+)\/copy$/);
  if (method === 'POST' && copyMatch) {
    const sourceId = decodeURIComponent(copyMatch[1]);
    const source = nodes.get(sourceId);
    if (!source || source.trashed) {
      return jsonResponse({ error: 'Source file not found' }, 404);
    }
    const bodyJson = JSON.parse(
      typeof init?.body === 'string' ? init.body : '{}'
    ) as { name?: string; parents?: string[] };
    const now = nextTimestampIso();
    const copied: VirtualDriveNode = {
      id: nextNodeId('copy'),
      name: bodyJson.name || `Copy of ${source.name}`,
      mimeType: source.mimeType,
      parents: bodyJson.parents ?? source.parents,
      trashed: false,
      createdTime: now,
      modifiedTime: now,
      content: source.content,
    };
    nodes.set(copied.id, copied);
    persistDemoFs(nodes);
    return jsonResponse(copied);
  }

  // 5. GET / DELETE /drive/v3/files/{fileId}
  const singleFileMatch = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
  if (singleFileMatch) {
    const fileId = decodeURIComponent(singleFileMatch[1]);
    if (fileId === 'root' && method === 'GET') {
      return jsonResponse({
        id: 'root',
        name: '내 드라이브',
        mimeType: DRIVE_FOLDER_MIME,
        parents: [],
        modifiedTime: new Date().toISOString(),
      });
    }
    const node = nodes.get(fileId);
    if (!node || node.trashed) {
      return jsonResponse({ error: 'File not found' }, 404);
    }

    if (method === 'DELETE') {
      nodes.delete(fileId);
      persistDemoFs(nodes);
      return new Response(null, { status: 204 });
    }

    if (method === 'GET') {
      if (url.searchParams.get('alt') === 'media') {
        return new Response(node.content ?? '', {
          status: 200,
          headers: { 'Content-Type': `${node.mimeType}; charset=UTF-8` },
        });
      }
      return jsonResponse({
        id: node.id,
        name: node.name,
        mimeType: node.mimeType,
        parents: node.parents,
        modifiedTime: node.modifiedTime,
        createdTime: node.createdTime,
      });
    }
  }

  // 6. GET or POST /drive/v3/files
  if (url.pathname.endsWith('/drive/v3/files')) {
    if (method === 'POST') {
      const bodyJson = JSON.parse(
        typeof init?.body === 'string' ? init.body : '{}'
      ) as { name: string; mimeType: string; parents?: string[] };
      const now = nextTimestampIso();
      const folder: VirtualDriveNode = {
        id: nextNodeId('folder'),
        name: bodyJson.name,
        mimeType: bodyJson.mimeType,
        parents: bodyJson.parents ?? ['root'],
        trashed: false,
        createdTime: now,
        modifiedTime: now,
      };
      nodes.set(folder.id, folder);
      persistDemoFs(nodes);
      return jsonResponse(folder);
    }

    if (method === 'GET') {
      const q = url.searchParams.get('q') || '';
      let list = Array.from(nodes.values()).filter((n) => !n.trashed);

      if (/sharedWithMe\s*=\s*true/i.test(q)) {
        list = list.filter((n) => Boolean(n.sharedWithMe));
      }

      const parentMatch = q.match(/'([^']+)'\s+in\s+parents/i);
      if (parentMatch) {
        const parentId = parentMatch[1];
        list = list.filter((n) => n.parents.includes(parentId));
      }

      if (q.includes(`mimeType = '${DRIVE_FOLDER_MIME}'`)) {
        list = list.filter((n) => n.mimeType === DRIVE_FOLDER_MIME);
      } else if (q.includes(`mimeType != '${DRIVE_FOLDER_MIME}'`)) {
        list = list.filter((n) => n.mimeType !== DRIVE_FOLDER_MIME);
      }

      const nameContainsMatch = q.match(/name\s+contains\s+'([^']+)'/i);
      if (nameContainsMatch) {
        const needle = nameContainsMatch[1].toLowerCase();
        list = list.filter((n) => n.name.toLowerCase().includes(needle));
      }

      list.sort(
        (a, b) => Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime)
      );

      return jsonResponse({
        files: list.map((n) => ({
          id: n.id,
          name: n.name,
          mimeType: n.mimeType,
          parents: n.parents,
          modifiedTime: n.modifiedTime,
          createdTime: n.createdTime,
        })),
      });
    }
  }

  return jsonResponse({ error: `Unhandled demo endpoint: ${method} ${rawUrl}` }, 404);
};
