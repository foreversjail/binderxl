import { BinderItem, DocumentData } from '../types/scrivener';
import {
  decodeRtf,
  decodeRtfToPlainText,
  encodePlainTextToRtf,
  parseScrivx,
} from '../lib/scrivener';

export interface RawScrivenerDocFiles {
  contentRtf: string;
  synopsisTxt: string;
  notesRtf: string;
}

export const EMPTY_PROJECT_NAME = '열린 프로젝트 없음';

/**
 * Clean empty Scrivener 3 (.scrivx) XML template containing ONLY the three
 * standard system root folders (Draft, Research, Trash) with zero dummy items.
 */
export const EMPTY_SCRIVX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Identifier="00000000-0000-4000-8000-000000000000" Version="2.0" Creator="SCRWIN-3.1.5.1" Device="BinderXL" Modified="2026-11-01 00:00:00 +0900" ModID="00000000-0000-4000-8000-000000000001">
    <Binder>
        <BinderItem UUID="A1000000-0000-4000-8000-000000000001" Type="DraftFolder" Created="2026-11-01 00:00:00 +0900" Modified="2026-11-01 00:00:00 +0900">
            <Title>원고 (Draft)</Title>
            <MetaData>
                <IncludeInCompile>Yes</IncludeInCompile>
            </MetaData>
        </BinderItem>
        <BinderItem UUID="A2000000-0000-4000-8000-000000000002" Type="ResearchFolder" Created="2026-11-01 00:00:00 +0900" Modified="2026-11-01 00:00:00 +0900">
            <Title>자료 (Research)</Title>
            <MetaData>
                <IncludeInCompile>No</IncludeInCompile>
            </MetaData>
        </BinderItem>
        <BinderItem UUID="A3000000-0000-4000-8000-000000000003" Type="TrashFolder" Created="2026-11-01 00:00:00 +0900" Modified="2026-11-01 00:00:00 +0900">
            <Title>휴지통 (Trash)</Title>
            <MetaData>
                <IncludeInCompile>No</IncludeInCompile>
            </MetaData>
        </BinderItem>
    </Binder>
</ScrivenerProject>`;

export const EMPTY_BINDER: BinderItem[] = parseScrivx(EMPTY_SCRIVX_XML);

export const MOCK_PROJECT_NAME = '우주 끝의 서점.scriv';

/**
 * Authentic Windows Scrivener 3 (.scrivx) XML sample including internal
 * <CompileSettings>, <ProjectTargets>, <Collections>, <LabelSettings>, and <StatusSettings>
 * to verify non-destructive XML parsing and serialization in automated tests.
 */
export const INITIAL_MOCK_SCRIVX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Identifier="9E7F2A10-4D3C-4E12-9B01-88F21A900001" Version="2.0" Creator="SCRWIN-3.1.5.1" Device="Windows-PC" Modified="2026-11-01 02:00:00 +0900" ModID="C4D8E112-9901-4A7B-8122-55412099A1B2">
    <Binder>
        <BinderItem UUID="A1000000-0000-4000-8000-000000000001" Type="DraftFolder" Created="2026-10-15 09:00:00 +0900" Modified="2026-11-01 02:00:00 +0900">
            <Title>원고 (Draft)</Title>
            <MetaData>
                <IncludeInCompile>Yes</IncludeInCompile>
            </MetaData>
            <Children>
                <BinderItem UUID="B1000000-0000-4000-8000-000000000101" Type="Text" Created="2026-10-15 09:10:00 +0900" Modified="2026-10-30 18:20:00 +0900">
                    <Title>프롤로그: 마지막 종이책의 냄새</Title>
                    <MetaData>
                        <IncludeInCompile>Yes</IncludeInCompile>
                    </MetaData>
                    <TextSettings>
                        <TextSelection>0,0</TextSelection>
                    </TextSettings>
                </BinderItem>
                <BinderItem UUID="F1000000-0000-4000-8000-000000000200" Type="Folder" Created="2026-10-16 10:00:00 +0900" Modified="2026-10-31 21:15:00 +0900">
                    <Title>제1부. 별빛이 내리는 서가</Title>
                    <MetaData>
                        <IncludeInCompile>Yes</IncludeInCompile>
                    </MetaData>
                    <Children>
                        <BinderItem UUID="B1000000-0000-4000-8000-000000000201" Type="Text" Created="2026-10-16 10:05:00 +0900" Modified="2026-10-31 20:10:00 +0900">
                            <Title>1장. 궤도 정거장 7번 출구</Title>
                            <MetaData>
                                <IncludeInCompile>Yes</IncludeInCompile>
                            </MetaData>
                        </BinderItem>
                        <BinderItem UUID="B1000000-0000-4000-8000-000000000202" Type="Text" Created="2026-10-18 14:30:00 +0900" Modified="2026-10-31 21:15:00 +0900">
                            <Title>2장. 활자를 수선하는 저녁</Title>
                            <MetaData>
                                <IncludeInCompile>Yes</IncludeInCompile>
                            </MetaData>
                        </BinderItem>
                        <BinderItem UUID="B1000000-0000-4000-8000-000000000203" Type="Text" Created="2026-10-20 19:00:00 +0900" Modified="2026-10-29 11:45:00 +0900">
                            <Title>3장. 수신인 없는 엽서</Title>
                            <MetaData>
                                <IncludeInCompile>Yes</IncludeInCompile>
                            </MetaData>
                        </BinderItem>
                    </Children>
                </BinderItem>
                <BinderItem UUID="F1000000-0000-4000-8000-000000000300" Type="Folder" Created="2026-10-22 08:00:00 +0900" Modified="2026-10-31 23:00:00 +0900">
                    <Title>제2부. 잊힌 문장들의 방주</Title>
                    <MetaData>
                        <IncludeInCompile>Yes</IncludeInCompile>
                    </MetaData>
                    <Children>
                        <BinderItem UUID="B1000000-0000-4000-8000-000000000301" Type="Text" Created="2026-10-22 08:30:00 +0900" Modified="2026-10-31 23:00:00 +0900">
                            <Title>4장. 무중력 열람실의 손님</Title>
                            <MetaData>
                                <IncludeInCompile>Yes</IncludeInCompile>
                            </MetaData>
                        </BinderItem>
                    </Children>
                </BinderItem>
            </Children>
        </BinderItem>
        <BinderItem UUID="A2000000-0000-4000-8000-000000000002" Type="ResearchFolder" Created="2026-10-15 09:00:00 +0900" Modified="2026-10-28 16:00:00 +0900">
            <Title>자료 (Research)</Title>
            <MetaData>
                <IncludeInCompile>No</IncludeInCompile>
            </MetaData>
            <Children>
                <BinderItem UUID="F2000000-0000-4000-8000-000000000400" Type="Folder" Created="2026-10-15 11:00:00 +0900" Modified="2026-10-27 15:00:00 +0900">
                    <Title>등장인물 노트</Title>
                    <Children>
                        <BinderItem UUID="B2000000-0000-4000-8000-000000000401" Type="Text" Created="2026-10-15 11:10:00 +0900" Modified="2026-10-27 15:00:00 +0900">
                            <Title>이서윤 — 궤도 서점지기</Title>
                        </BinderItem>
                        <BinderItem UUID="B2000000-0000-4000-8000-000000000402" Type="Text" Created="2026-10-15 11:25:00 +0900" Modified="2026-10-26 10:15:00 +0900">
                            <Title>하진 — 폐선 회수 항해사</Title>
                        </BinderItem>
                    </Children>
                </BinderItem>
                <BinderItem UUID="B2000000-0000-4000-8000-000000000403" Type="Text" Created="2026-10-17 13:00:00 +0900" Modified="2026-10-28 16:00:00 +0900">
                    <Title>세계관 연표 및 정거장 구조</Title>
                </BinderItem>
            </Children>
        </BinderItem>
        <BinderItem UUID="A3000000-0000-4000-8000-000000000003" Type="TrashFolder" Created="2026-10-15 09:00:00 +0900" Modified="2026-10-25 12:00:00 +0900">
            <Title>휴지통 (Trash)</Title>
            <MetaData>
                <IncludeInCompile>No</IncludeInCompile>
            </MetaData>
            <Children>
                <BinderItem UUID="B3000000-0000-4000-8000-000000000901" Type="Text" Created="2026-10-15 09:30:00 +0900" Modified="2026-10-25 12:00:00 +0900">
                    <Title>초고 폐기본 — 도입부 스케치</Title>
                </BinderItem>
            </Children>
        </BinderItem>
    </Binder>
    <Collections>
        <Collection Type="Binder" ID="E9120A11-1122-4B33-8899-AABBCCDDEEFF" Color="0.84 0.88 0.94">
            <Title>바인더</Title>
        </Collection>
    </Collections>
    <LabelSettings>
        <Title>라벨</Title>
        <DefaultLabelID>-1</DefaultLabelID>
        <Labels>
            <Label ID="-1">없음</Label>
            <Label ID="1" Color="0.95 0.65 0.40">초고</Label>
        </Labels>
    </LabelSettings>
    <StatusSettings>
        <Title>상태</Title>
        <DefaultStatusID>-1</DefaultStatusID>
        <StatusItems>
            <Status ID="-1">없음</Status>
            <Status ID="1">집필 중</Status>
            <Status ID="2">퇴고 완료</Status>
        </StatusItems>
    </StatusSettings>
    <ProjectTargets Notify="No">
        <DraftTarget Type="Characters" CountIncludedOnly="Yes">100000</DraftTarget>
        <SessionTarget Type="Characters" ResetType="Midnight">2000</SessionTarget>
    </ProjectTargets>
    <CompileSettings>
        <Format>Print</Format>
    </CompileSettings>
</ScrivenerProject>`;

const RAW_TEXT_SEEDS: Record<
  string,
  { content: string; synopsis: string; notes: string }
> = {
  'B1000000-0000-4000-8000-000000000101': {
    content: `정거장의 환기 장치가 자정을 알리는 낮은 진동을 멈추면, 서가 사이로 아주 오래된 나무 냄새가 스며 나왔다. 지구에서 마지막 인쇄소가 문을 닫은 지도 백 년이 넘었으니 이곳을 찾는 손님 대부분은 종이가 나무에서 태어났다는 사실을 전설처럼만 알고 있었다.
서윤은 얇은 면장갑을 끼고 표지가 해진 문고판의 책등을 쓸어내렸다. 손끝에 닿는 미세한 요철마다 누군가 밑줄을 긋고, 모서리를 접고, 창가에 엎드려 잠들었던 시간이 겹겹이 내려앉아 있었다.
"오늘도 문을 열었군요."
현관의 황동 종이 맑게 울렸다. 창밖으로는 푸른 성운의 잔광이 느리게 흘러가고 있었다.`,
    synopsis:
      '궤도 정거장 외곽의 작은 고서점. 자정이 가까워질 무렵 낯선 항해사가 서점 문을 열고 들어선다.',
    notes:
      '도입부 톤앤매너: 고요하고 담백한 문체 유지. 황동 종소리와 환기구 진동 대비 강조.',
  },
  'B1000000-0000-4000-8000-000000000201': {
    content: `7번 출구는 화물선 선원들도 좀처럼 발길을 두지 않는 후미진 구역이었다. 인공 중력 코어에서 멀리 떨어진 탓에 발걸음을 뗄 때마다 몸이 반 박자씩 가볍게 떠올랐다.
서윤은 매일 아침 커피 포트를 올려두고 반납 상자를 열어보는 일로 하루를 시작했다. 상자 안에는 지난주에 대여해 간 시집 한 권과 함께, 봉투에 든 작은 금속 캡슐이 놓여 있었다.
봉투 겉면에는 연필로 단 한 줄만 적혀 있었다.
'214쪽의 여백을 확인해 주세요.'`,
    synopsis: '반납 상자에서 발견된 시집과 정체불명의 금속 캡슐.',
    notes: '214쪽 여백의 연필 메모가 2부 항로 좌표의 단서가 됨.',
  },
  'B1000000-0000-4000-8000-000000000202': {
    content: `종이를 수선하는 작업대 위에는 얇은 화선지 테이프와 중성 풀, 그리고 뼈로 깎아 만든 폴더가 나란히 놓여 있었다. 찢어진 낱장을 이어 붙일 때는 숨소리조차 고르게 가다듬어야 했다.
하진은 난로 옆 낮은 스툴에 앉아 그 모습을 한참 동안 말없이 지켜보았다.
"디지털 아카이브에 스캔본이 남아 있을 텐데도 굳이 낱장을 다시 붙이는 이유가 있습니까?"
"빛으로 읽는 문장과 손끝으로 넘기는 문장은 기억되는 속도가 다르니까요."`,
    synopsis: '찢어진 시집을 복원하는 서윤과 하진의 첫 번째 긴 대화.',
    notes: '종이 복원 도구 묘사는 간결하게. 대사 호흡이 늘어지지 않도록 주의.',
  },
  'B1000000-0000-4000-8000-000000000203': {
    content: `책갈피처럼 끼워져 있던 엽서에는 우표 대신 낡은 항만청 직인이 찍혀 있었다. 이미 삼십 년 전에 해체된 목성 중계항의 번호였다.
서윤은 확대경 아래 엽서를 내려놓고 바랜 잉크 자국을 천천히 따라 읽었다. 보낸 이의 이름은 지워져 있었지만 마지막 문장만큼은 선명했다.`,
    synopsis: '시집 사이에서 나온 30년 전 목성 중계항 소인의 엽서.',
    notes: '목성 중계항 해체 연도: 2184년으로 통일할 것.',
  },
  'B1000000-0000-4000-8000-000000000301': {
    content: `정거장 외벽에 유성우 차폐막이 내려오자 열람실의 조명이 호박색 비상등으로 전환되었다. 창문 너머의 별빛이 가려진 대신 천장 아래 매달린 유리 등들이 잔잔히 흔들렸다.`,
    synopsis: '유성우 경보가 내려진 밤, 열람실에 고립된 두 사람.',
    notes: '비상등 색감(호박색) 묘사 후 캡슐 해독 장면 이어서 집필 예정.',
  },
  'B2000000-0000-4000-8000-000000000401': {
    content: `이름: 이서윤 (34세)
역할: 라그랑주 L4 정거장 7구역 고서점 '여백' 운영자 겸 고문서 복원가.
특징: 만년필보다 2B 목탄 연필을 선호하며, 손님이 찾지 않는 책일수록 가장 눈높이에 맞는 선반에 꽂아 둔다.`,
    synopsis: '주인공 이서윤 캐릭터 시트.',
    notes: '과거 지구 국립기록원 복원실 인턴 경력 언급.',
  },
  'B2000000-0000-4000-8000-000000000402': {
    content: `이름: 하진 (37세)
역할: 외곽 궤도의 퇴역 수송선에서 블랙박스와 유실물을 회수하는 단독 항해사.
특징: 오래된 기계식 회중시계를 수리하는 취미가 있다.`,
    synopsis: '주요 인물 하진 캐릭터 시트.',
    notes: '말수가 적으나 관찰력이 뛰어남.',
  },
  'B2000000-0000-4000-8000-000000000403': {
    content: `2112년 — 지구권 종이 인쇄물 신규 발행 중단 협약
2184년 — 목성 제3중계항 폐쇄 및 아카이브 수송선 실종
2214년 — 현재 시점. 라그랑주 궤도 정거장 7번 구역.`,
    synopsis: '주요 사건 연표 및 공간 배경.',
    notes: '연대기 오차 없도록 각 장 집필 시 대조.',
  },
  'B3000000-0000-4000-8000-000000000901': {
    content: `처음에는 폭풍우 치는 바닷가의 등대 서점으로 시작하려 했으나, 무중력 공간에서 종이의 물성이 더 선명하게 드러나 배경을 궤도 정거장으로 변경함.`,
    synopsis: '초기 구상 메모 (폐기).',
    notes: '',
  },
};

/**
 * Generates initial Files/Data/[UUID]/{content.rtf, synopsis.txt, notes.rtf} virtual files
 * encoded in Scrivener 3 Windows RTF format.
 */
export function createInitialMockRtfFiles(): Record<string, RawScrivenerDocFiles> {
  const files: Record<string, RawScrivenerDocFiles> = {};
  for (const [uuid, seed] of Object.entries(RAW_TEXT_SEEDS)) {
    files[uuid] = {
      contentRtf: encodePlainTextToRtf(seed.content),
      synopsisTxt: seed.synopsis,
      notesRtf: seed.notes ? encodePlainTextToRtf(seed.notes) : '',
    };
  }
  return files;
}

/**
 * Parses a Scrivener .scrivx XML string and decodes its RTF files into Step 1 UI models.
 */
export function hydrateBundleFromScrivenerFiles(
  scrivxXml: string,
  rawFiles: Record<string, RawScrivenerDocFiles>
): {
  binder: BinderItem[];
  documents: Record<string, DocumentData>;
} {
  const binder = parseScrivx(scrivxXml);
  const documents: Record<string, DocumentData> = {};

  for (const [uuid, entry] of Object.entries(rawFiles)) {
    const decodedContent = entry.contentRtf
      ? decodeRtf(entry.contentRtf)
      : { text: '', formats: [] };
    documents[uuid] = {
      uuid,
      content: decodedContent.text,
      contentFormats: decodedContent.formats,
      synopsis: entry.synopsisTxt,
      notes: entry.notesRtf ? decodeRtfToPlainText(entry.notesRtf) : '',
    };
  }

  return { binder, documents };
}

export const INITIAL_MOCK_RAW_FILES: Record<string, RawScrivenerDocFiles> =
  createInitialMockRtfFiles();

const initialHydrated = hydrateBundleFromScrivenerFiles(
  INITIAL_MOCK_SCRIVX_XML,
  INITIAL_MOCK_RAW_FILES
);

export const INITIAL_MOCK_BINDER: BinderItem[] = initialHydrated.binder;
export const INITIAL_MOCK_DOCUMENTS: Record<string, DocumentData> =
  initialHydrated.documents;
