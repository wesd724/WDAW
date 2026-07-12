export interface ClipView {
  readonly id: string;
  readonly startBeat: number;
  readonly durationBeats: number;
  readonly label: string;
}
export interface TrackView {
  readonly id: string;
  readonly color: string;
  readonly clips: readonly ClipView[];
}

export interface ArrangementView {
  readonly durationBeats: number;
  readonly playheadBeat: number;
  readonly tracks: readonly TrackView[];
}

export function drawArrangement(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  view: ArrangementView,
): void {
  const rulerHeight = 32;
  const trackHeight = 88;
  const pixelsPerBeat = Math.max(24, width / view.durationBeats);

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#0f1218";
  context.fillRect(0, 0, width, height);
  context.font = "10px system-ui";
  context.textBaseline = "middle";

  for (let beat = 0; beat <= view.durationBeats; beat += 1) {
    const x = Math.round(beat * pixelsPerBeat) + 0.5;
    context.strokeStyle = beat % 4 === 0 ? "#343946" : "#20242d";
    context.beginPath();
    context.moveTo(x, beat % 4 === 0 ? 0 : rulerHeight);
    context.lineTo(x, height);
    context.stroke();
    if (beat % 4 === 0) {
      context.fillStyle = "#737b8e";
      context.fillText(String(beat / 4 + 1), x + 5, rulerHeight / 2);
    }
  }

  view.tracks.forEach((track, trackIndex) => {
    const y = rulerHeight + trackIndex * trackHeight;
    context.strokeStyle = "#292d38";
    context.beginPath();
    context.moveTo(0, y + trackHeight + 0.5);
    context.lineTo(width, y + trackHeight + 0.5);
    context.stroke();

    for (const clip of track.clips) {
      const x = clip.startBeat * pixelsPerBeat + 2;
      const clipWidth = Math.max(6, clip.durationBeats * pixelsPerBeat - 4);
      context.globalAlpha = 0.24;
      context.fillStyle = track.color;
      context.fillRect(x, y + 8, clipWidth, trackHeight - 16);
      context.globalAlpha = 1;
      context.strokeStyle = track.color;
      context.strokeRect(x + 0.5, y + 8.5, clipWidth - 1, trackHeight - 17);
      context.fillStyle = track.color;
      context.fillText(clip.label, x + 8, y + 20);

      context.globalAlpha = 0.45;
      context.beginPath();
      for (let px = 4; px < clipWidth - 4; px += 5) {
        const amplitude = 7 + Math.abs(Math.sin((px + clip.startBeat * 13) * 0.17)) * 14;
        context.moveTo(x + px, y + trackHeight / 2 - amplitude);
        context.lineTo(x + px, y + trackHeight / 2 + amplitude);
      }
      context.stroke();
      context.globalAlpha = 1;
    }
  });

  const playheadX = view.playheadBeat * pixelsPerBeat + 0.5;
  context.strokeStyle = "#f9e2af";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(playheadX, 0);
  context.lineTo(playheadX, height);
  context.stroke();
  context.fillStyle = "#f9e2af";
  context.beginPath();
  context.moveTo(playheadX - 5, 0);
  context.lineTo(playheadX + 5, 0);
  context.lineTo(playheadX, 7);
  context.closePath();
  context.fill();
}
