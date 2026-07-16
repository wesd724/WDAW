import { useEffect, useRef } from "react";

interface GlossaryEntry {
  readonly term: string;
  readonly alias?: string;
  readonly summary: string;
  readonly details: string;
  readonly example?: string;
}

interface GlossarySection {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly entries: readonly GlossaryEntry[];
}

const GLOSSARY_SECTIONS: readonly GlossarySection[] = [
  {
    id: "notes-and-levels",
    title: "노트와 음량",
    description: "개별 연주의 표현 값과 여러 노트에 공통 적용하는 레벨 값을 구분합니다.",
    entries: [
      {
        term: "MIDI 음정",
        alias: "Pitch",
        summary: "어떤 높이의 음을 연주할지 나타내는 0–127 번호입니다.",
        details: "WDAW 피아노 롤은 실제 88건반 범위인 MIDI 21(A0)–108(C8)을 사용합니다. 한 칸 이동하면 반음, 12칸 이동하면 한 옥타브가 바뀝니다. 음정은 소리의 높이이며 세기나 볼륨 값이 아닙니다.",
        example: "MIDI 60은 C4, 61은 C♯4, 69는 기준 주파수 440Hz의 A4입니다.",
      },
      {
        term: "Velocity",
        summary: "개별 노트를 얼마나 세게 연주했는지 나타내는 MIDI 값입니다.",
        details: "범위는 1–127입니다. 단순한 볼륨 손잡이가 아니라 연주 표현 값이므로 절차적 악기에서는 최종 크기와 함께 해머 충격, 활 마찰, 호흡 잡음과 필터 밝기에도 반영됩니다. 드럼 시퀀서의 새 스텝 Velocity는 앞으로 입력할 각 히트에 저장됩니다.",
        example: "같은 C4라도 Velocity 35는 약하고 어두운 연주, 115는 크고 밝은 연주가 됩니다.",
      },
      {
        term: "음정 게인",
        alias: "Pitch Gain",
        summary: "현재 패턴에서 같은 음정의 모든 노트에 적용하는 0–100% 레벨입니다.",
        details: "개별 노트의 Velocity를 고치지 않고 악기가 계산한 보이스의 최종 에너지만 조절합니다. 따라서 게인을 낮춰도 각 노트 사이의 Velocity 차이와 그에 따른 음색 밝기는 유지됩니다. 프로젝트 전체가 아니라 현재 패턴에만 저장됩니다.",
        example: "C4 게인을 50%로 설정하면 현재 패턴의 모든 C4가 절반 크기가 되지만 C4마다 저장된 강약은 남습니다.",
      },
      {
        term: "드럼 채널 볼륨",
        summary: "현재 드럼 패턴에서 같은 드럼 음색의 모든 히트에 적용하는 레벨입니다.",
        details: "킥, 스네어, 하이햇처럼 채널별로 저장하며 개별 스텝 Velocity와 별개입니다. 전체 킥을 줄일 때는 채널 볼륨을, 특정 킥 하나만 약하게 만들 때는 그 스텝의 Velocity를 사용합니다.",
      },
      {
        term: "패턴 볼륨",
        alias: "Pattern Volume",
        summary: "현재 패턴의 모든 선율 노트 또는 드럼 히트를 한 번에 조절하는 최종 레벨입니다.",
        details: "노트 Velocity, 음정 게인과 드럼 채널별 볼륨은 바꾸지 않고 패턴 출력 채널에 적용합니다. 원음과 Reverb Send로 들어가는 신호가 함께 낮아지므로 패턴의 내부 강약과 잔향 비율이 유지됩니다.",
        example: "드럼 패턴 볼륨을 60%로 낮추면 킥·스네어·하이햇의 채널별 비율은 그대로 유지된 채 패턴 전체가 작아집니다.",
      },
      {
        term: "폴리포니",
        alias: "Polyphony",
        summary: "동시에 발음하는 노트 또는 보이스의 수입니다.",
        details: "한 노트도 음색에 따라 여러 oscillator와 잡음 소스를 사용합니다. 참조 렌더러는 아직 고정 상한이 없고, Physical AudioWorklet은 패턴 엔진마다 48보이스를 사용해 초과 시 가장 오래된 보이스를 교체합니다. 프로젝트 전체 한계는 패턴 수와 장치 성능에도 좌우됩니다.",
      },
    ],
  },
  {
    id: "synthesis-engine",
    title: "합성과 물리 모델",
    description: "샘플 파일 없이 소리를 계산하는 두 렌더러와 실시간 DSP 용어를 설명합니다.",
    entries: [
      {
        term: "참조 음색",
        alias: "Reference",
        summary: "현재 기본값으로 보존하는 안정 합성 경로입니다.",
        details: "피아노는 비조화 배음·자연 감쇠·해머 잡음 기반 가산 합성을, 다른 악기는 Web Audio의 배음·모달·잡음 보이스를 사용합니다. Physical 모델과 비교할 기준이며 새 모델이 실제로 더 좋다고 확인되기 전에는 자동으로 바뀌지 않습니다.",
      },
      {
        term: "Physical modeling",
        summary: "악기의 가진원, 진동체와 경계 반응을 수식으로 순환시켜 소리를 만드는 합성입니다.",
        details: "WDAW의 실험 경로는 현·관의 지연선, 활 마찰, 리드 압력, 공기 제트와 공명 피드백을 sample 단위로 계산합니다. 복잡하다는 이유만으로 실제 악기와 같아지는 것은 아니며 조율, 안정성, CPU와 청감 검증이 모두 필요합니다.",
      },
      {
        term: "Digital waveguide",
        summary: "파동을 양방향 진행파와 경계 반사로 표현하는 효율적인 물리 합성 방법입니다.",
        details: "현이나 관을 따라 이동한 파동을 지연선으로 보관하고 브리지, 너트, 리드나 열린 끝에서 변형해 다시 보냅니다. 이상적인 1차원 파동 방정식을 효율적으로 계산하지만 임의 형상의 2차원 판이나 모든 악기 부품을 자동으로 해결하는 범용 해석기는 아닙니다.",
      },
      {
        term: "AudioWorklet",
        summary: "브라우저의 오디오 렌더 스레드에서 사용자 DSP를 실행하는 기능입니다.",
        details: "WDAW Physical 엔진은 UI와 분리된 Worklet에서 48보이스를 계산합니다. 렌더 콜백에서는 DOM, React, 파일 접근이나 Promise를 사용하지 않고 미리 할당한 이벤트 큐와 지연 메모리만 사용합니다.",
      },
    ],
  },
  {
    id: "envelope-and-pedal",
    title: "ADSR와 서스테인",
    description: "노트가 시작되고 유지되다가 끝나는 시간별 세기 변화를 설명합니다.",
    entries: [
      {
        term: "Attack",
        summary: "note-on부터 최대 세기까지 올라가는 시간입니다.",
        details: "짧으면 피아노나 드럼처럼 바로 소리가 나고, 길면 패드처럼 천천히 부풀어 오릅니다. 단위는 초이며 값이 커져도 노트의 시작 위치 자체는 바뀌지 않습니다.",
      },
      {
        term: "Decay",
        summary: "Attack의 최대 세기에서 Sustain 레벨까지 내려가는 시간입니다.",
        details: "타격 직후의 강한 부분이 얼마나 오래 남는지를 조절합니다. 타격·발현 악기는 이 외에도 높은 부분음이 먼저 사라지는 악기 고유의 자연 감쇠를 계산합니다.",
      },
      {
        term: "Sustain",
        summary: "건반을 누르는 동안 유지할 세기입니다.",
        details: "ADSR의 Sustain은 시간이 아니라 0–100% 레벨입니다. 서스테인 페달과 이름은 같지만 역할이 다릅니다. Sustain 40%는 Decay 뒤에 최대 세기의 40%를 유지한다는 뜻입니다.",
      },
      {
        term: "ADSR Release",
        summary: "note-off 이후 소리가 사라지는 시간입니다.",
        details: "값이 짧으면 건반을 놓자마자 끊기고 길면 잔향처럼 천천히 사라집니다. CC64 페달이 켜진 노트는 note-off에서 바로 Release하지 않고 페달 OFF 시점부터 Release를 시작합니다.",
      },
      {
        term: "서스테인 페달",
        alias: "MIDI CC64",
        summary: "note-off된 음을 페달 OFF까지 유지하는 시간축 자동화입니다.",
        details: "피아노 롤 아래 CC64 레인에 ON/OFF를 기록합니다. MIDI 값 64–127은 ON, 0–63은 OFF입니다. WDAW에는 별도의 전역 미리듣기 페달이 없으므로 패턴 재생에서는 이 자동화가 유일한 기준입니다.",
        example: "1마디 1박에서 ON, 2마디 1박에서 OFF를 넣으면 그 사이에 놓은 노트가 건반을 뗀 뒤에도 이어집니다.",
      },
    ],
  },
  {
    id: "space-and-mastering",
    title: "공간계와 마스터 효과",
    description: "패턴의 원음, 공용 잔향과 최종 출력 보호가 연결되는 방식을 설명합니다.",
    entries: [
      {
        term: "Dry 신호",
        summary: "Reverb 같은 공간 효과를 통과하지 않은 원래 악기 신호입니다.",
        details: "WDAW의 Reverb Send를 올려도 dry 신호는 계속 마스터로 전달됩니다. 따라서 Send는 원음을 잔향으로 교체하는 wet/dry 노브와 다릅니다.",
      },
      {
        term: "Reverb",
        summary: "공간에서 되돌아오는 반사를 근사해 거리감과 공간감을 만드는 잔향입니다.",
        details: "WDAW는 녹음된 impulse response 대신 실행 중 계산한 잡음과 감쇠 곡선으로 공용 Reverb를 생성합니다. 여러 패턴이 하나의 Reverb return을 공유하므로 같은 공간 안에 있는 느낌을 만들 수 있습니다.",
      },
      {
        term: "Send",
        summary: "각 패턴의 신호를 공용 Reverb로 보내는 양입니다.",
        details: "0%면 원음만 들리고 값을 높이면 잔향에 입력되는 양이 늘어납니다. 서로 다른 패턴이 같은 Reverb를 사용해도 Send 값은 패턴마다 독립적으로 저장됩니다.",
      },
      {
        term: "Return",
        summary: "공용 Reverb에서 나온 잔향을 마스터에 다시 섞는 전체 레벨입니다.",
        details: "개별 패턴의 Send를 모두 유지한 채 전체 잔향 크기를 한 번에 조절합니다. Return을 0%로 만들면 Send가 남아 있어도 잔향 출력은 들리지 않습니다.",
      },
      {
        term: "Reverb Decay",
        summary: "잔향이 사라지는 데 걸리는 시간입니다.",
        details: "짧으면 작은 방처럼 빠르게 정리되고 길면 큰 홀처럼 오래 이어집니다. 지나치게 길면 다음 노트와 겹쳐 곡이 흐려질 수 있습니다.",
      },
      {
        term: "Pre-delay",
        summary: "원음이 난 뒤 첫 잔향이 시작되기 전의 지연 시간입니다.",
        details: "값을 조금 늘리면 원음의 어택과 잔향이 분리되어 보컬이나 타격음이 더 또렷하게 들릴 수 있습니다. 현재 단위는 ms입니다.",
      },
      {
        term: "Damping",
        summary: "Reverb 꼬리에서 높은 주파수가 얼마나 남는지 정하는 기준 주파수입니다.",
        details: "값이 낮으면 잔향이 빠르게 어두워지고 값이 높으면 밝고 금속적인 고역이 오래 남습니다. 실제 공간에서 공기와 표면이 고역을 흡수하는 현상을 근사합니다.",
      },
      {
        term: "Limiter",
        summary: "최종 출력의 순간적인 피크를 제한하는 마스터 안전 장치입니다.",
        details: "여러 악기와 Reverb가 합쳐져 출력이 지나치게 커질 때 피크를 눌러 왜곡과 클리핑 위험을 줄입니다. 음량을 무조건 크게 만드는 효과가 아니며 과도하게 작동하면 펀치와 다이내믹이 줄어듭니다.",
      },
      {
        term: "Threshold",
        summary: "Limiter가 강하게 제한하기 시작하는 기준 레벨입니다.",
        details: "더 낮게 설정할수록 더 많은 신호가 제한됩니다. dB 값은 0dBFS에 가까울수록 디지털 최대치에 가깝습니다.",
      },
      {
        term: "Ceiling",
        summary: "마스터 출력이 넘지 않도록 목표로 삼는 최종 상한입니다.",
        details: "보통 0dBFS보다 조금 낮게 둬 재생·변환 과정의 여유를 확보합니다. Threshold는 언제 얼마나 누를지, Ceiling은 최종 상한을 어디에 둘지 정합니다.",
      },
      {
        term: "Limiter Release",
        summary: "피크를 누른 뒤 제한을 원래 상태로 되돌리는 시간입니다.",
        details: "너무 짧으면 저음에서 떨림이나 거친 변화가 생길 수 있고 너무 길면 다음 소리까지 계속 눌릴 수 있습니다. ADSR Release와 달리 노트가 아니라 마스터의 gain reduction에 적용됩니다.",
      },
    ],
  },
  {
    id: "time-and-arrangement",
    title: "시간과 편곡",
    description: "음악 시간 격자와 플레이리스트 조립 구조를 설명합니다.",
    entries: [
      {
        term: "BPM",
        alias: "Beats Per Minute",
        summary: "1분 동안 진행되는 박의 수입니다.",
        details: "120 BPM은 1분에 120박, 즉 한 박이 0.5초라는 뜻입니다. BPM을 바꾸면 tick에 저장된 노트와 클립 위치는 유지되고 실제 재생 시간이 달라집니다.",
      },
      {
        term: "박",
        alias: "Beat",
        summary: "리듬을 세는 기본 맥박 단위입니다.",
        details: "현재 기본 4/4박자에서 4분음표 하나가 한 박입니다. 화면의 1.1, 1.2, 1.3, 1.4는 첫 번째 마디의 네 박을 뜻합니다.",
      },
      {
        term: "마디",
        alias: "Bar / Measure",
        summary: "박을 일정 개수로 묶은 음악 시간 단위입니다.",
        details: "현재 기본 4/4박자에서는 한 마디가 4박입니다. 마디 수를 늘리면 패턴이나 플레이리스트에서 편집할 수 있는 전체 시간이 늘어납니다.",
      },
      {
        term: "스냅",
        alias: "Snap / Grid",
        summary: "노트와 클립을 맞추는 시간 격자의 간격입니다.",
        details: "1/8 스냅은 온음표를 여덟 칸으로 나눈 8분음표 간격이며 4/4 한 마디에는 8칸이 생깁니다. 1/16은 더 세밀하고 1/4은 더 큰 단위로 이동합니다. 플레이리스트와 피아노 롤은 서로 다른 스냅 값을 보관하므로 클립 배치 간격을 바꿔도 노트 입력 간격은 바뀌지 않습니다.",
      },
      {
        term: "플레이리스트",
        summary: "곡 전체를 시간 순서로 조립하는 가장 큰 편곡 공간입니다.",
        details: "여러 트랙에 패턴 클립을 배치해 곡의 구조를 만듭니다. WDAW의 트랙은 특정 악기에 고정되지 않으므로 서로 다른 악기의 패턴을 같은 트랙에 놓을 수 있습니다.",
      },
      {
        term: "트랙",
        summary: "플레이리스트에서 클립을 놓는 가로 배치 공간입니다.",
        details: "현재는 FL Studio식 자유 트랙이므로 트랙 자체가 피아노나 드럼을 결정하지 않습니다. 소리와 연주는 패턴이 결정하고 트랙은 위치와 음소거 같은 편곡 역할을 담당합니다.",
      },
      {
        term: "패턴",
        summary: "노트·드럼 히트와 악기 설정을 담은 재사용 가능한 연주 조각입니다.",
        details: "합성 렌더러, ADSR, 패턴 볼륨, Reverb Send, 음정/드럼 채널 게인과 CC64도 패턴에 속합니다. 같은 패턴을 여러 클립으로 배치하면 연주 내용과 음색 설정을 공유합니다.",
      },
      {
        term: "패턴 클립",
        summary: "패턴을 플레이리스트의 특정 트랙과 시간에 배치한 인스턴스입니다.",
        details: "클립을 이동하거나 재생 길이를 줄여도 원본 패턴의 노트는 삭제되지 않습니다. 같은 패턴을 여러 위치에서 재사용할 수 있으며 원본을 수정하면 그 패턴을 참조하는 클립에 반영됩니다.",
      },
    ],
  },
];

interface MusicGlossaryDialogProps {
  readonly onClose: () => void;
}

export function MusicGlossaryDialog({ onClose }: MusicGlossaryDialogProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="glossary-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="music-glossary-dialog" role="dialog" aria-modal="true" aria-labelledby="music-glossary-title">
        <header>
          <div>
            <span>WDAW 도움말</span>
            <h1 id="music-glossary-title">음악 용어와 편집 값</h1>
            <p>값의 정의뿐 아니라 WDAW에서 실제로 적용되는 위치와 서로 헷갈리기 쉬운 차이를 설명합니다.</p>
          </div>
          <button ref={closeButtonRef} onClick={onClose} aria-label="음악 용어 닫기">닫기 ×</button>
        </header>

        <nav aria-label="음악 용어 분류">
          {GLOSSARY_SECTIONS.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}
        </nav>

        <div className="music-glossary-content">
          <aside>
            <strong>핵심 구분</strong>
            <p><b>Velocity</b>는 노트 하나의 연주 세기와 음색을 결정합니다.</p>
            <p><b>음정 게인</b>은 계산된 소리의 크기만 같은 음정 전체에 적용합니다.</p>
            <p><b>패턴 볼륨</b>은 내부 강약과 채널 비율을 유지한 채 패턴 전체 출력을 조절합니다.</p>
            <p><b>ADSR Sustain</b>은 유지 레벨이고 <b>CC64</b>는 페달의 시간축 상태입니다.</p>
            <p><b>Send</b>는 패턴별 입력량, <b>Return</b>은 공용 잔향의 전체 출력량입니다.</p>
          </aside>

          {GLOSSARY_SECTIONS.map((section) => (
            <section id={section.id} key={section.id}>
              <header>
                <h2>{section.title}</h2>
                <p>{section.description}</p>
              </header>
              <dl>
                {section.entries.map((entry) => (
                  <div key={entry.term}>
                    <dt>{entry.term}{entry.alias && <small>{entry.alias}</small>}</dt>
                    <dd>
                      <strong>{entry.summary}</strong>
                      <p>{entry.details}</p>
                      {entry.example && <p className="glossary-example"><b>예:</b> {entry.example}</p>}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
