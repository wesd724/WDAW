# 프로젝트 포맷

## 원칙

- 프로젝트 문서는 버전이 있고, 직렬화 가능하며, 결정론적이고, 실행 중인 객체와 독립적이어야 합니다.
- 대용량 바이너리 에셋은 별도로 저장하고 안정적인 콘텐츠 ID로 참조합니다.
- 미래 버전의 알 수 없는 필드 때문에 데이터가 파괴적으로 다시 작성되지 않아야 합니다.
- 모든 스키마 변경에는 이전 버전을 위한 순방향 마이그레이션이 포함되어야 합니다.

## 현재 논리 모델

```text
Project
  schemaVersion = 2
  id, name
  sampleRate, ppq
  tempoMap[]
  instruments[]
  patterns[]
    instrumentId
    lengthTick
    notes[]
    controlChanges[]
  playlist
    lengthTick
    tracks[]
      id, name, color, muted
    clips[]
      PatternClip
```

ID는 안정적인 불투명 문자열입니다. 음악적 위치와 길이는 정수 tick으로 저장합니다. 오디오 원본 구간은 정수 sample frame을 사용합니다. 사용자가 보는 마디, 박자 및 시간 문자열은 원본 데이터에서 계산한 값입니다.

초기 `NoteEvent`는 `id`, `startTick`, `durationTick`, MIDI 음정 번호인 `pitch`, 1–127 범위의 `velocity`를 가집니다. 화면에 표시하는 C4 같은 음이름과 실제 주파수는 MIDI 음정 번호에서 계산하며 프로젝트 문서에 중복 저장하지 않습니다.

드럼 패턴도 `NoteEvent`를 사용합니다. `instrumentId`가 `instrument-procedural-drums`인 패턴에서는 `pitch`를 드럼 음색 번호로 해석하며 현재 대응은 킥 36, 스네어 38, 클랩 39, 닫힌 하이햇 42, 탐 45, 심벌 49입니다. 스텝 위치는 tick으로 저장하므로 편집기 표시 단위와 독립적이고, 별도 필드를 추가하지 않아 현재 스키마 버전은 v2를 유지합니다.

MIDI 자동화는 `ControlChangeEvent`로 저장합니다. 초기 필드는 `id`, `startTick`, `controller`, `value`이며 서스테인은 controller 64와 value 0 또는 127을 사용합니다. 이벤트는 개별 노트가 아니라 `PatternDocument`의 시간축 데이터입니다.

`PlaylistTrack`은 악기나 클립 형식을 소유하지 않습니다. `PatternClip`이 `trackId`와 `patternId`를 함께 참조하므로 서로 다른 악기의 패턴을 같은 트랙에 배치할 수 있습니다. 이후 `AudioClip`을 추가해도 이 원칙을 유지합니다.

## 로컬 저장 구성

- IndexedDB: 현재 버전의 프로젝트 문서. 변경 후 450ms 디바운스로 자동 저장
- OPFS: 가져온 오디오, 녹음 오디오, peak 캐시 및 임시 렌더 파일
- 내보낸 프로젝트 묶음: manifest와 참조 에셋을 포함한 이식 가능한 압축 형식

현재는 프로젝트 스냅샷 전체를 저장하고 시작할 때 `local-project`를 자동으로 불러옵니다. 명령 기록과 세대별 복구는 실행 취소/다시 실행 및 손상 복구 단계에서 추가합니다.

스키마 v2는 IndexedDB 영구 저장을 도입한 최초 버전입니다. 스키마 v1은 메모리 전용 초기 모델이어서 변환할 영구 데이터가 없으며, 이후 영구 스키마를 변경할 때부터 명시적인 순방향 마이그레이션을 함께 제공합니다.

IndexedDB를 열거나 저장하지 못해도 현재 편집 상태는 메모리에서 계속 사용할 수 있고 화면에 `저장 오류`를 표시합니다. 이 상태에서 새로고침하면 변경 내용을 잃을 수 있으므로 저장소 용량 안내와 복구·내보내기는 후속 저장 단계에서 보강합니다.

## 원격 저장으로 확장

원격 백업은 변경 불가능한 에셋을 콘텐츠 ID로 전송하고, 버전이 있는 프로젝트 스냅샷은 별도로 전송합니다. 업로드는 중단 후 재개할 수 있어야 합니다. 동기화 토큰이나 version vector는 구체적인 동기화 기능을 구현할 때 추가하며 핵심 편집 모델에 미리 넣지 않습니다.
