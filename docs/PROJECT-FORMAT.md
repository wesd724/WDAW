# 프로젝트 포맷

## 원칙

- 프로젝트 문서는 버전이 있고, 직렬화 가능하며, 결정론적이고, 실행 중인 객체와 독립적이어야 합니다.
- 대용량 바이너리 에셋은 별도로 저장하고 안정적인 콘텐츠 ID로 참조합니다.
- 미래 버전의 알 수 없는 필드 때문에 데이터가 파괴적으로 다시 작성되지 않아야 합니다.
- 모든 스키마 변경에는 이전 버전을 위한 순방향 마이그레이션이 포함되어야 합니다.

## 초기 논리 모델

```text
Project
  schemaVersion
  id, name
  sampleRate, ppq
  tempoMap, timeSignatures
  tracks[]
    AudioTrack | InstrumentTrack
    clips[]
      AudioClip | NoteClip
  assets{}
  mixer
```

ID는 안정적인 불투명 문자열입니다. 음악적 위치와 길이는 정수 tick으로 저장합니다. 오디오 원본 구간은 정수 sample frame을 사용합니다. 사용자가 보는 마디, 박자 및 시간 문자열은 원본 데이터에서 계산한 값입니다.

초기 `NoteEvent`는 `id`, `startTick`, `durationTick`, MIDI 음정 번호인 `pitch`, 1–127 범위의 `velocity`를 가집니다. 화면에 표시하는 C4 같은 음이름과 실제 주파수는 MIDI 음정 번호에서 계산하며 프로젝트 문서에 중복 저장하지 않습니다.

MIDI 자동화는 `ControlChangeEvent`로 저장합니다. 초기 필드는 `id`, `startTick`, `controller`, `value`이며 서스테인은 controller 64와 value 0 또는 127을 사용합니다. 이벤트는 개별 노트가 아니라 `NoteClip`의 시간축 데이터입니다.

## 로컬 저장 구성

- IndexedDB: 프로젝트 목록, 버전이 있는 문서, 명령 기록 및 에셋 설명
- OPFS: 가져온 오디오, 녹음 오디오, peak 캐시 및 임시 렌더 파일
- 내보낸 프로젝트 묶음: manifest와 참조 에셋을 포함한 이식 가능한 압축 형식

자동 저장은 먼저 영구 명령을 기록한 다음 주기적으로 프로젝트 스냅샷으로 압축합니다. 프로젝트를 열 때는 가장 최근의 유효한 스냅샷을 불러오고 이후 명령을 다시 적용합니다.

## 원격 저장으로 확장

원격 백업은 변경 불가능한 에셋을 콘텐츠 ID로 전송하고, 버전이 있는 프로젝트 스냅샷은 별도로 전송합니다. 업로드는 중단 후 재개할 수 있어야 합니다. 동기화 토큰이나 version vector는 구체적인 동기화 기능을 구현할 때 추가하며 핵심 편집 모델에 미리 넣지 않습니다.
