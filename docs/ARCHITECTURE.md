# 아키텍처

## 목표

WDAW는 클립과 노트가 많은 프로젝트에서도 반응성을 유지하고, 결정론적인 편집 결과를 만들며, 재시작 후 로컬 작업을 복구해야 합니다. 또한 편집기를 다시 작성하지 않고 서버 기능을 도입할 수 있어야 합니다.

## 런타임 분리

```text
React 애플리케이션 셸
        |
        | 명령 / 저빈도 스냅샷
        v
도메인 모델 및 명령 기록 <----> 프로젝트 저장소 포트
        |                              |
        | 엔진 요청                    +-- IndexedDB 메타데이터
        v                              +-- OPFS 에셋 및 캐시
오디오 엔진 컨트롤러
        |
        +-- Web Audio 그래프
        +-- AudioWorklet 프로세서
        +-- Worker 기반 디코딩 및 분석

Canvas 편집기 <---- 뷰포트 스냅샷 ---- 도메인/엔진 읽기 모델
```

도메인 모델이 기준 데이터입니다. Canvas 표시 객체, React 컴포넌트 상태 및 Web Audio 노드는 필요할 때 다시 생성할 수 있는 투영 데이터입니다.

## 오디오 엔진 모듈

`packages/audio-engine/src/index.ts`는 공개 API를 모아 내보내기만 하는 진입 파일입니다. 실제 구현은 책임별로 분리합니다.

```text
audio-engine/src/
  index.ts        공개 export
  time.ts         tick, 초, BPM 및 트랜스포트 계약
  synth-presets.ts 19개 선율 음색의 절차적 합성 매개변수
  scheduled-voice.ts 예약된 보이스의 소스·노드·정리 계약
  modeled-voice.ts 절차적 보이스 옵션, 시간 계산, ADSR, 몸통 필터와 잡음 공유 유틸리티
  acoustic-reference-data.ts 실악기에서 측정한 배음 비율과 피아노 감쇠 계수
  acoustic-spectrum.ts 음정·세기 보간, 배음 정규화, 필터 응답 보상
  grand-piano.ts 최대 16부분음·다중 현·해머·울림판 기반 가산 피아노
  modeled-instruments.ts 악기군 디스패치와 첼레스타·벨 금속 모드
  keyboard-instruments.ts FM 일렉트릭 피아노, 드로바 오르간과 감산 신스 베이스
  plucked-instruments.ts Karplus–Strong 하프시코드·현·어쿠스틱 베이스
  orchestral-instruments.ts 부분음별 시간 변화를 가진 활 현과 관악 보이스
  physical-model-contract.ts Physical 프리셋 대응, 메시지와 엔진 모드 계약
  physical-model.ts AudioWorklet 모듈 로딩과 메인 스레드 스케줄 어댑터
  physical-model.worklet.ts 고정 보이스 풀, waveguide와 비선형 실시간 DSP
  soft-keys.ts    선율 보이스 선택, 스케줄링과 서스테인 감쇠
  master-bus.ts   패턴 채널, 공용 리버브 return과 마스터 리미터
  drum-types.ts   47개 절차적 타악기 식별자와 재생 이벤트 계약
  cymbal-profiles.ts 심벌 대역별 측정값과 합성 모드
  drum-synth.ts   절차적 드럼 공식과 Web Audio 그래프
```

웹 UI도 `App.tsx`가 화면과 자동 저장을 조립합니다. `SidebarBrowser.tsx`는 악기와 패턴 탭을 제공하고 `MusicGlossary.tsx`는 상단 네비게이션에서 여는 상세 용어 도움말 대화상자를 담당합니다. `InstrumentBrowser.tsx`와 `instrument-catalog.ts`는 계층형 악기 선택, 악기 정의 및 합성 프리셋 대응을 담당합니다. `PlaylistEditor.tsx`와 `PatternBrowser.tsx`는 자유 편곡 및 패턴 목록을, `playlist-editing.ts`는 여러 클립의 선택 병합과 경계 제한 계산을 담당합니다. `PianoRollCanvas.tsx`와 `SustainLane.tsx`는 노트 및 CC64 편집을 담당합니다. `timeline-zoom.ts`는 세 편집기의 눈금 휠 확대율, 포인터 시간 고정과 장치별 배율 복원을 공통 처리하며, passive가 아닌 눈금 전용 wheel 리스너로 기본 세로 스크롤과 분리합니다. `PatternSoundControls.tsx`는 패턴 전체 볼륨, ADSR, 합성 렌더러 선택과 리버브 Send를, `MasterEffectsInspector.tsx`는 프로젝트 공용 리버브와 리미터를 편집합니다. `DrumSequencer.tsx`는 드럼 스텝·채널 볼륨 편집과 음색 미리듣기를 담당하고 `drum-voices.ts`는 MIDI 음정과 절차적 음색의 대응을 소유합니다. `playback-material.ts`는 패턴을 악기별 선율 이벤트와 드럼 이벤트로 펼치고 패턴 전체 볼륨, 음정·채널 게인 및 `synthesisEngine`을 반영하며 `editor-store.ts`는 저장 전 임시 패턴을 포함한 현재 편집 상태와 프로젝트 문서 변환을 담당합니다. `playback-cursor.ts`는 공용 오디오 시계를 tick 위치로 투영하고 `PlaybackPlayhead.tsx`는 React 재렌더 없이 플레이리스트·피아노 롤·CC64·드럼 위치선의 DOM transform을 갱신합니다. 오디오 공식은 React 컴포넌트에 작성하지 않습니다.

Physical DSP 파일은 Vite의 worker URL 번들 경계를 이용해 독립 JavaScript 모듈로 만들어지고 `audioWorklet.addModule()`로 렌더 스레드에 로드됩니다. 메인 스레드는 절대 sample frame으로 바꾼 note-on, release와 ADSR 값만 고정 큐에 전달합니다. Worklet은 시작할 때 48보이스, 이벤트 슬롯, 지연선과 공명 상태를 모두 할당하며 `process()`에서는 DOM, React, Promise, 로그와 파일 API를 사용하지 않습니다. 기준 Web Audio 그래프와 Physical 노드는 같은 패턴 채널·리버브 Send·마스터 버스 뒤에 연결되므로 저장 형식과 믹서 경계를 바꾸지 않고 비교할 수 있습니다.

## 자유 플레이리스트 모델

플레이리스트의 트랙은 악기나 오디오 입력에 묶인 채널이 아니라 시간축의 가로 공간입니다. 패턴이 자신이 재생할 악기와 연주 데이터를 소유하고, 패턴 클립은 트랙과 시작 위치에서 그 패턴을 참조합니다. 따라서 같은 트랙에 서로 다른 악기의 패턴이나 향후 오디오 클립을 나란히 배치할 수 있습니다.

```text
ProjectDocument
  instruments[]
  patterns[] ──────── 악기 참조 + 노트/CC 데이터
  playlist
    tracks[] ─────── 자유 용도의 가로 레인
    clips[] ──────── trackId + patternId + 시작/길이
```

선율 악기와 드럼은 같은 `PatternDocument`를 사용합니다. `instrumentId`가 편집기와 재생 엔진을 결정하며, 드럼 패턴의 `NoteEvent.pitch`는 `drum-voices.ts`에서 General MIDI 35–81의 절차적 음색으로 변환합니다. 선택적인 `drumVoicePitches`는 패턴 편집기에 표시할 채널과 순서를 저장합니다. `pitchGains`와 `drumVoiceGains`는 패턴 안에서 음정 또는 드럼 채널별 볼륨 배율을 소유하고, `outputGain`은 내부 밸런스를 유지하는 패턴 전체 출력, `synthEnvelope`, `synthesisEngine`과 `reverbSend`는 나머지 악기 인스턴스 설정을 소유합니다. 같은 패턴을 여러 클립으로 배치하면 이 음색 설정을 공유하지만 서로 다른 패턴은 같은 프리셋을 사용해도 독립적인 설정을 가집니다.

## UI

React는 애플리케이션 외형과 접근 가능한 컨트롤을 렌더링합니다. Canvas는 데이터가 밀집된 편집기를 렌더링합니다. Canvas 렌더러는 뷰포트와 캐시 계층을 유지할 수 있지만 프로젝트 데이터의 두 번째 기준 저장소가 되어서는 안 됩니다.

첫 구현은 Canvas 2D를 사용합니다. 대표적인 대형 프로젝트를 측정했을 때 Canvas 2D가 프레임 시간 목표를 만족하지 못하는 경우에만 WebGL 또는 PixiJS 같은 렌더러를 검토합니다.

재생 위치선은 프로젝트 기준 데이터가 아니라 오디오 엔진 시계의 일시적인 투영입니다. React 상태를 애니메이션 프레임마다 갱신하지 않고, Canvas 편집 내용도 다시 그리지 않으며, 위치선 요소만 합성 가능한 CSS transform으로 이동합니다. 재생 범위와 다른 편집기로 전환하면 범위가 일치하는 위치선만 표시하고 정지·완료 시 모두 숨깁니다. 반면 포인터 입력 빈도로만 바뀌는 노트 이동·복사 미리보기는 `timeline-renderer`의 일시적 뷰 데이터로 Canvas를 다시 그리며 프로젝트 문서에는 기록하지 않습니다.

`WorkspacePanelResizer.tsx`는 왼쪽 브라우저와 오른쪽 속성 패널의 포인터·키보드 너비 조절, 편집 영역의 최소 너비 보호 및 장치별 너비 복원을 담당합니다. 패널 너비와 편집기별 가로 확대율은 프로젝트 문서가 아니라 `localStorage`의 UI 환경설정에 저장하며 도메인 모델과 자동 저장 명령에는 참여하지 않습니다. 플레이리스트의 선택 클립 ID, 영역 선택 사각형과 이동·복사 미리보기도 React의 일시적 UI 상태이고, 포인터를 놓을 때만 `editor-store.ts`가 선택 묶음의 클립 문서를 한 번에 변경합니다. `PatternBrowser.tsx`의 패턴 선택은 플레이리스트에서는 배치 대상을 바꾸는 동작이고, 명시적인 `열기` 동작만 패턴 편집기로 전환합니다. `PlaylistEditor.tsx`의 상단 선택기도 같은 활성 패턴 상태를 사용합니다.

악기 카탈로그에서 연 빈 편집기는 `editor-store.ts`의 `draftPatternId`로 식별합니다. 편집 UI와 오디오 미리듣기는 일반 패턴과 같은 구조를 사용하지만 `editorStateToProject()`는 임시 패턴을 제외합니다. 첫 `NoteEvent`를 추가하는 편집 명령이 임시 ID를 해제하므로 그 뒤 노트 수가 0개로 돌아가도 패턴은 직렬화됩니다. 저장된 패턴이 없을 때도 편집기에는 임시 패턴 하나를 둘 수 있지만 도메인 `ProjectDocument.patterns`는 빈 배열이며, 사이드바는 이를 기준으로 패턴 탭을 비활성화합니다.

오른쪽 속성 패널의 열림 상태도 프로젝트 문서가 아닌 `localStorage`의 UI 환경설정이며 기본값은 접힘입니다. 닫혀 있으면 패널과 크기 조절 손잡이를 렌더링하지 않아 중앙 편집기가 남은 공간을 사용합니다. 각 편집기의 조작 설명은 공통 `EditorGuide.tsx` 컨트롤로 필요할 때 표시합니다.

`use-editor-shortcuts.ts`는 저장·재생과 현재 편집기의 실행 취소·다시 실행 단축키를 관리합니다. 텍스트·숫자 편집, 버튼의 기본 키 동작, IME 조합과 대화상자 안의 입력을 구분하며 슬라이더에 포커스가 있어도 패턴 편집을 되돌릴 수 있습니다.

## 도메인 편집

영구적인 모든 편집은 명령으로 표현합니다. 명령은 입력을 검증하고 현재 프로젝트를 변환하며 실행 취소/다시 실행 및 저장에 필요한 정보를 만듭니다. 드래그 중에는 일시적 변경을 미리 보여줄 수 있지만, 드래그가 끝날 때 하나로 합쳐진 명령만 기록합니다.

`apps/web` 편집 저장소는 패턴별 노트·Velocity·CC64·드럼 히트의 변경 전후 스냅샷을 하나의 편집 명령으로 기록합니다. 각 패턴은 최근 100개 명령을 메모리에 보관하며 노트 이동·복사·길이 조절, 선택 노트 Velocity 슬라이더 조작과 드럼 페인팅은 한 번의 조작으로 병합합니다. 패턴을 바꿔도 각 패턴의 기록은 유지하지만 새로고침이나 프로젝트 다시 불러오기에서는 기록을 초기화합니다. 패턴 음색 설정과 프로젝트 전체의 통합 편집 기록은 후속 작업입니다.

플레이리스트와 피아노 롤의 스냅은 서로 다른 UI 상태입니다. 플레이리스트 스냅은 클립 배치·이동·길이 조절에만, 피아노 롤 스냅은 노트와 CC64 입력·이동·길이 조절에만 적용합니다. 드럼 스텝 시퀀서는 현재 고정 1/16 격자를 사용합니다.

`playlist-history.ts`는 트랙·클립·마디 수 편집의 변경 전후 상태를 보관합니다. 실행 취소·다시 실행은 트랙과 클립의 기존 식별자로 변경을 복원하며, 현재 프로젝트 내용의 변경으로 자동 저장 흐름에 들어갑니다. 패턴을 삭제하면 편곡 기록에 남은 해당 클립 참조도 제거합니다. 상단 버튼과 단축키는 현재 편집기에 맞춰 플레이리스트 또는 활성 패턴 기록을 사용합니다.

`PatternBrowser.tsx`의 삭제 대상 선택은 일시적인 UI 상태입니다. 확인 후 `editor-store.ts`의 `deletePatterns` 명령이 정식 패턴, 연결된 클립과 관련 기록을 한 번의 상태 변경으로 정리합니다. 현재 편집하던 패턴이 삭제되면 남은 패턴으로 전환하며 모두 삭제하면 빈 임시 패턴을 사용합니다.

음악적 위치와 오디오 샘플 위치를 구분합니다.

- 음악 이벤트는 명시적인 PPQ를 사용하는 정수 tick으로 저장합니다.
- 오디오 구간은 원본 샘플레이트 기준의 정수 sample frame 위치를 유지합니다.
- 타임라인 변환에는 템포 맵을 사용하며 중요한 위치를 부정확한 표시 문자열로 저장하지 않습니다.

## 저장 경계

애플리케이션은 구체적인 저장 기술 대신 포트에 의존합니다.

```ts
interface ProjectRepository {
  list(): Promise<readonly ProjectDocument[]>;
  load(projectId: string): Promise<unknown>;
  save(project: ProjectDocument): Promise<void>;
}

interface AssetStore {
  put(source: Blob): Promise<AssetDescriptor>;
  get(assetId: string): Promise<Blob | undefined>;
}
```

현재 프로젝트 문서는 IndexedDB 어댑터가 저장하며 편집 후 450ms 동안 변경이 없으면 자동 저장합니다. 저장소에서 읽은 값은 검증 전까지 `unknown`으로 다룹니다. 값이 없을 때만 새 프로젝트를 저장하며 지원하지 않는 버전이나 잘못된 문서는 원본을 유지하고 편집·자동 저장을 중단합니다. OPFS 에셋 어댑터는 오디오 가져오기를 구현할 때 추가합니다. 향후 원격 어댑터는 Fastify와 통신합니다. 동기화는 로컬 내구성을 대체하는 기능이 아니라 그 위에 추가되는 계층입니다.

저장 조율은 `use-project-persistence.ts`와 `project-autosave.ts`로 분리되어 있습니다. 전자는 문서 검증·초기 불러오기·저장소 연결과 브라우저 수명주기를, 후자는 저장 기술과 독립적으로 450ms 디바운스·문서 내용 비교·직렬 쓰기·오류 재시도를 담당합니다. 선택·재생 등 음악 데이터를 바꾸지 않는 저장소 알림은 직렬화 전에 걸러내며, 패턴 전환으로 객체 참조만 달라진 경우도 `updatedAt`을 제외한 내용 비교로 저장에서 제외합니다. 저장 완료 콜백은 해당 저장 세션에만 적용하고, 효과가 재시작되면 이전 저장 정리가 끝난 뒤 읽기를 시작합니다.

IndexedDB 어댑터는 생성자가 아니라 첫 저장소 요청에서 연결을 시작합니다. 연결 실패는 해당 요청의 Promise로 전달하고, 읽기 요청과 트랜잭션 완료 Promise를 함께 관찰하여 중단된 읽기에서 별도의 처리되지 않은 오류가 남지 않게 합니다.

## 향후 백엔드

첫 서버 배포는 운영이 단순하고 쓰기 동시성이 낮은 환경에 적합한 Fastify + SQLite를 사용합니다. SQLite 파일은 하나의 서버 프로세스에 연결된 로컬 저장장치에 두며 공유 네트워크 파일시스템에 두지 않습니다.

오디오 바이너리는 SQLite가 아닌 오브젝트 스토리지에 저장합니다. SQLite에는 사용자, 프로젝트, 버전, 에셋 설명 및 공유 메타데이터를 저장합니다. 동시 쓰기 또는 다중 애플리케이션 서버가 제약이 되면 프로젝트 문서나 도메인 명령을 변경하지 않고 저장소 구현을 PostgreSQL로 이전합니다.

실시간 공동 편집은 별도 단계입니다. 충돌 처리 규칙이나 CRDT가 필요하며 일반적인 클라우드 백업 기능과 동일하게 취급하지 않습니다.
