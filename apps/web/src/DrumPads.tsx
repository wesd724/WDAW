import type { DrumSound } from "@wdaw/audio-engine";

const drumPads: readonly { readonly sound: DrumSound; readonly label: string; readonly detail: string }[] = [
  { sound: "kick", label: "킥", detail: "pitch sweep" },
  { sound: "snare", label: "스네어", detail: "noise + body" },
  { sound: "closed-hat", label: "하이햇", detail: "filtered noise" },
  { sound: "tom", label: "탐", detail: "sine sweep" },
  { sound: "clap", label: "박수", detail: "noise bursts" },
  { sound: "cymbal", label: "심벌", detail: "inharmonic" },
];

interface DrumPadsProps {
  onTrigger: (sound: DrumSound, label: string) => void;
}

export function DrumPads({ onTrigger }: DrumPadsProps) {
  return (
    <>
      <h2 className="section-title">절차적 드럼</h2>
      <div className="drum-pad-grid">
        {drumPads.map((pad) => (
          <button key={pad.sound} className={`drum-pad drum-${pad.sound}`} onClick={() => onTrigger(pad.sound, pad.label)}>
            <strong>{pad.label}</strong>
            <small>{pad.detail}</small>
          </button>
        ))}
      </div>
    </>
  );
}
