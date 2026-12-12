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
    id, name, kind, presetId?
  masterEffects?
    reverb
    limiter
  patterns[]
    instrumentId
    lengthTick
    drumVoicePitches?[]
    drumVoiceGains?{}
    pitchGains?{}
    synthEnvelope?
    synthesisEngine? = reference | physical
    outputGain?
    reverbSend?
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

`patterns`는 빈 배열일 수 있습니다. 악기 카탈로그에서 음색을 열기만 한 상태는 편집기 메모리의 임시 패턴이며 프로젝트 문서에 직렬화하지 않습니다. 첫 선율 노트 또는 첫 드럼 히트를 입력하는 편집 명령이 임시 상태를 해제하고 그때부터 `PatternDocument`를 저장합니다. 이후 실행 취소나 삭제로 노트 수가 다시 0개가 되어도 이미 확정된 패턴은 유지합니다. 마지막 패턴을 삭제하면 프로젝트는 다시 `patterns: []` 상태가 됩니다.

초기 `NoteEvent`는 `id`, `startTick`, `durationTick`, MIDI 음정 번호인 `pitch`, 1–127 범위의 `velocity`를 가집니다. 화면에 표시하는 C4 같은 음이름과 실제 주파수는 MIDI 음정 번호에서 계산하며 프로젝트 문서에 중복 저장하지 않습니다.

드럼 패턴도 `NoteEvent`를 사용합니다. `instrumentId`가 `instrument-procedural-drums`인 패턴에서는 `pitch`를 General MIDI 타악기 음정 35–81로 해석합니다. 스텝 위치는 tick으로 저장하므로 편집기 표시 단위와 독립적입니다. `InstrumentDefinition.kind`는 기존 `soft-keys`, 선율 합성기인 `procedural-synth`, 드럼인 `procedural-drums`를 구분하고 선택적인 `presetId`가 절차적 합성 매개변수 묶음을 식별합니다.

선택적인 `PatternDocument.drumVoicePitches`는 드럼 스텝 시퀀서에 표시할 채널의 MIDI 음정과 순서를 저장합니다. `drumVoiceGains`는 드럼 MIDI 음정 문자열을, `pitchGains`는 선율 MIDI 음정 문자열을 키로 사용하는 0–1 게인 배율 객체입니다. `pitchGains`는 프로젝트 전역이나 개별 노트 값이 아니라 해당 패턴 안에서 같은 MIDI 음정에 공통 적용됩니다. 개별 노트의 세기는 `NoteEvent.velocity`가 소유합니다.

선율 패턴의 `synthEnvelope`는 초 단위 Attack·Decay·Release와 0–1 Sustain 레벨을 저장합니다. 선택적인 `synthesisEngine`은 `reference` 또는 `physical`이며 같은 악기 프리셋을 어떤 합성 경로로 재생할지 패턴별로 정합니다. 엔진이 `physical`을 지원하지 않는 프리셋은 재생 시 안전하게 참조 경로를 사용하고 편집기에도 Physical 선택을 표시하지 않습니다. 선율과 드럼에 공통인 `outputGain`은 노트·채널별 강약을 바꾸지 않고 패턴 전체 출력에 적용하는 0–1 배율이며, `reverbSend`는 이 패턴 신호를 공용 리버브 return으로 보내는 0–1 양입니다. `ProjectDocument.masterEffects`는 공용 리버브의 활성 상태, Return, Decay, Pre-delay와 Damping, 그리고 마스터 리미터의 활성 상태, Threshold, Ceiling과 Release를 저장합니다.

이 필드가 없는 기존 v2 프로젝트는 기본 드럼 네 채널을 복원하고 모든 음정·채널 게인과 패턴 `outputGain`을 1로, 선율 ADSR를 해당 음색 프리셋 기본값으로, 합성 엔진을 `reference`로, 리버브 Send와 마스터 효과를 애플리케이션 기본값으로 해석합니다. `outputGain`은 선택적 필드이고 기존 문서의 의미를 바꾸지 않으므로 현재 스키마 버전은 v2를 유지합니다.

MIDI 자동화는 `ControlChangeEvent`로 저장합니다. 초기 필드는 `id`, `startTick`, `controller`, `value`이며 서스테인은 controller 64와 value 0 또는 127을 사용합니다. 이벤트는 개별 노트가 아니라 `PatternDocument`의 시간축 데이터입니다.

`PlaylistTrack`은 악기나 클립 형식을 소유하지 않습니다. `PatternClip`이 `trackId`와 `patternId`를 함께 참조하므로 서로 다른 악기의 패턴을 같은 트랙에 배치할 수 있습니다. 이후 `AudioClip`을 추가해도 이 원칙을 유지합니다.

`PatternClip.durationTick`은 원본 `PatternDocument.lengthTick`과 독립적인 플레이리스트 재생 길이입니다. 클립 오른쪽을 줄여도 패턴 이벤트는 삭제되지 않고 `durationTick` 이후의 이벤트만 해당 클립 재생에서 제외됩니다. 현재는 0 tick부터 재생하는 오른쪽 트림만 지원하며 길이는 원본 패턴을 넘지 않습니다.

플레이리스트 다중 선택은 여러 `PatternClip.id`를 가리키는 일시적인 UI 상태이며 프로젝트 문서에 별도 필드를 추가하지 않습니다. 묶음 이동은 각 클립의 기존 `trackId`와 `startTick`을 같은 트랙·tick 차이만큼 바꾸고, 묶음 복사는 각 원본과 같은 `patternId`·`durationTick`을 가진 새 ID의 클립을 만듭니다. 피아노 롤·드럼·플레이리스트의 가로 확대율도 음악 데이터가 아니므로 `ProjectDocument`가 아니라 브라우저 `localStorage`의 편집기별 UI 환경설정에 저장합니다.

## 로컬 저장 구성

- IndexedDB: 현재 버전의 프로젝트 문서. 변경 후 450ms 디바운스로 자동 저장
- OPFS: 가져온 오디오, 녹음 오디오, peak 캐시 및 임시 렌더 파일
- localStorage: 프로젝트와 무관한 사이드바 너비, 오른쪽 패널 열림 상태와 편집기별 가로 배율을 UI 환경설정으로 저장
- 내보낸 프로젝트 묶음: manifest와 참조 에셋을 포함한 이식 가능한 압축 형식

현재는 프로젝트 스냅샷 전체를 `wdaw-local` IndexedDB 데이터베이스의 `projects` 객체 저장소에 저장하고 시작할 때 키가 `local-project`인 문서를 자동으로 불러옵니다. 화면의 `불러오기` 버튼도 운영체제 파일 선택 창이나 서버를 여는 기능이 아니라 현재 프로젝트 ID로 같은 IndexedDB 문서를 다시 읽어 마지막 저장 상태로 되돌리는 기능입니다. 여러 프로젝트 목록과 정상 프로젝트 파일 가져오기·내보내기는 아직 구현하지 않았습니다. 노트·Velocity·CC64·드럼 히트의 패턴별 실행 취소 기록은 메모리 전용이므로 프로젝트 문서에 직렬화하지 않으며 새로고침과 다시 불러오기에서 초기화합니다. 사이드바 너비는 `wdaw:workspace-panel-sizes` 한 항목에 마지막 값만 저장하며 프로젝트 스냅샷, 오디오 에셋 또는 실행 취소 기록을 추가하지 않습니다. 전체 프로젝트 명령 기록의 영속화와 세대별 복구는 손상 복구 단계에서 추가합니다.

스키마 v2는 IndexedDB 영구 저장을 도입한 최초 버전입니다. 스키마 v1은 메모리 전용 초기 모델이어서 변환할 영구 데이터가 없으며, 이후 영구 스키마를 변경할 때부터 명시적인 순방향 마이그레이션을 함께 제공합니다.

저장소의 `load()`는 검증 전 데이터를 `unknown`으로 반환합니다. 키가 없을 때만 빈 프로젝트를 처음 저장합니다. 값이 있는데 스키마 버전이 지원되지 않거나 문서 검증에 실패하면 기존 IndexedDB 값을 덮어쓰지 않고 편집과 자동 저장을 중단하며 복구 화면에서 원본 JSON을 내려받을 수 있습니다. 이 백업은 원본 보존용이며 현재 앱에서 다시 가져오는 기능은 아닙니다. 초기 IndexedDB 읽기나 빈 프로젝트 저장에 실패해도 확인되지 않은 데이터를 덮어쓰지 않도록 편집을 중단합니다. 정상적으로 불러온 뒤 자동 저장만 실패한 경우에는 현재 메모리 편집 상태를 유지하고 `저장 오류`를 표시합니다. 이 상태에서 새로고침하면 변경 내용을 잃을 수 있으므로 저장소 용량 안내와 세대별 복구는 후속 저장 단계에서 보강합니다.

실제 직렬화되는 내용이 달라질 때만 450ms 자동 저장을 예약합니다. `updatedAt`의 변화만으로는 저장하지 않으며, 노트·클립 선택, 편집기 탭, 재생 상태와 입력용 기본 Velocity는 자동 저장을 유발하지 않습니다. 저장 중 추가 편집이 생기면 기존 쓰기가 끝난 뒤 최신 스냅샷을 쓰고 그때 `저장됨`을 표시합니다. 실패한 최신 스냅샷은 메모리에 남겨 명시적인 `저장` 또는 이후 편집으로 재시도합니다.

탭이 숨겨지거나 페이지가 종료될 때는 예약된 쓰기를 즉시 시도합니다. 완료 전 새로고침·닫기에서는 브라우저의 이탈 확인을 요청하지만 브라우저가 강제 종료되거나 해당 확인을 제공하지 않는 환경까지 내구성을 보장하지는 않습니다. `불러오기`는 아직 시작하지 않은 자동 저장을 취소하고, 이미 진행 중인 쓰기가 끝난 뒤 마지막 저장 문서를 읽습니다. 문서 스키마는 v2를 유지합니다.

플레이리스트의 실행 취소 기록도 메모리에만 보관합니다. 실행 취소나 다시 실행으로 복원된 트랙·클립·마디 수는 일반 프로젝트 편집과 동일하게 자동 저장합니다.

## 원격 저장으로 확장

원격 백업은 변경 불가능한 에셋을 콘텐츠 ID로 전송하고, 버전이 있는 프로젝트 스냅샷은 별도로 전송합니다. 업로드는 중단 후 재개할 수 있어야 합니다. 동기화 토큰이나 version vector는 구체적인 동기화 기능을 구현할 때 추가하며 핵심 편집 모델에 미리 넣지 않습니다.
