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
  soft-keys.ts    배음 합성 건반과 서스테인 감쇠
  drum-synth.ts   절차적 드럼 공식과 Web Audio 그래프
```

웹 UI도 `App.tsx`가 화면과 자동 저장을 조립합니다. `PlaylistEditor.tsx`와 `PatternBrowser.tsx`는 자유 편곡 및 패턴 목록을, `PianoRollCanvas.tsx`와 `SustainLane.tsx`는 노트 및 CC64 편집을 담당합니다. `DrumSequencer.tsx`는 드럼 스텝 편집과 음색 미리듣기를 담당하고 `drum-voices.ts`는 MIDI 음정과 절차적 음색의 대응을 소유합니다. `playback-material.ts`는 건반과 드럼 패턴을 재생 이벤트로 펼치며 `editor-store.ts`는 현재 편집 상태와 프로젝트 문서 변환을 담당합니다. 오디오 공식은 React 컴포넌트에 작성하지 않습니다.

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

건반과 드럼은 같은 `PatternDocument`를 사용합니다. `instrumentId`가 편집기와 재생 엔진을 결정하며, 드럼 패턴의 `NoteEvent.pitch`는 `drum-voices.ts`에서 킥·스네어 등의 절차적 음색으로 변환합니다. 이 방식으로 저장·클립 배치·이름 변경 같은 공통 기능을 중복하지 않습니다.

## UI

React는 애플리케이션 외형과 접근 가능한 컨트롤을 렌더링합니다. Canvas는 데이터가 밀집된 편집기를 렌더링합니다. Canvas 렌더러는 뷰포트와 캐시 계층을 유지할 수 있지만 프로젝트 데이터의 두 번째 기준 저장소가 되어서는 안 됩니다.

첫 구현은 Canvas 2D를 사용합니다. 대표적인 대형 프로젝트를 측정했을 때 Canvas 2D가 프레임 시간 목표를 만족하지 못하는 경우에만 WebGL 또는 PixiJS 같은 렌더러를 검토합니다.

## 도메인 편집

영구적인 모든 편집은 명령으로 표현합니다. 명령은 입력을 검증하고 현재 프로젝트를 변환하며 실행 취소/다시 실행 및 저장에 필요한 정보를 만듭니다. 드래그 중에는 일시적 변경을 미리 보여줄 수 있지만, 드래그가 끝날 때 하나로 합쳐진 명령만 기록합니다.

음악적 위치와 오디오 샘플 위치를 구분합니다.

- 음악 이벤트는 명시적인 PPQ를 사용하는 정수 tick으로 저장합니다.
- 오디오 구간은 원본 샘플레이트 기준의 정수 sample frame 위치를 유지합니다.
- 타임라인 변환에는 템포 맵을 사용하며 중요한 위치를 부정확한 표시 문자열로 저장하지 않습니다.

## 저장 경계

애플리케이션은 구체적인 저장 기술 대신 포트에 의존합니다.

```ts
interface ProjectRepository {
  list(): Promise<readonly ProjectDocument[]>;
  load(projectId: string): Promise<ProjectDocument | undefined>;
  save(project: ProjectDocument): Promise<void>;
}

interface AssetStore {
  put(source: Blob): Promise<AssetDescriptor>;
  get(assetId: string): Promise<Blob>;
}
```

현재 프로젝트 문서는 IndexedDB 어댑터가 저장하며 편집 후 450ms 동안 변경이 없으면 자동 저장합니다. OPFS 에셋 어댑터는 오디오 가져오기를 구현할 때 추가합니다. 향후 원격 어댑터는 Fastify와 통신합니다. 동기화는 로컬 내구성을 대체하는 기능이 아니라 그 위에 추가되는 계층입니다.

## 향후 백엔드

첫 서버 배포는 운영이 단순하고 쓰기 동시성이 낮은 환경에 적합한 Fastify + SQLite를 사용합니다. SQLite 파일은 하나의 서버 프로세스에 연결된 로컬 저장장치에 두며 공유 네트워크 파일시스템에 두지 않습니다.

오디오 바이너리는 SQLite가 아닌 오브젝트 스토리지에 저장합니다. SQLite에는 사용자, 프로젝트, 버전, 에셋 설명 및 공유 메타데이터를 저장합니다. 동시 쓰기 또는 다중 애플리케이션 서버가 제약이 되면 프로젝트 문서나 도메인 명령을 변경하지 않고 저장소 구현을 PostgreSQL로 이전합니다.

실시간 공동 편집은 별도 단계입니다. 충돌 처리 규칙이나 CRDT가 필요하며 일반적인 클라우드 백업 기능과 동일하게 취급하지 않습니다.
