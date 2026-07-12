export interface PianoRollNoteView {
  readonly id: string;
  readonly startTick: number;
  readonly durationTick: number;
  readonly pitch: number;
  readonly velocity: number;
}

export interface PianoRollView {
  readonly ppq: number;
  readonly totalTicks: number;
  readonly subdivision: number;
  readonly minPitch: number;
  readonly maxPitch: number;
  readonly notes: readonly PianoRollNoteView[];
  readonly selectedNoteIds: readonly string[];
}

export interface PianoRollCell {
  readonly pitch: number;
  readonly startTick: number;
}

export interface PianoRollRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const KEYBOARD_WIDTH = 68;
const RULER_HEIGHT = 28;

export function pianoRollCellAtPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  view: PianoRollView,
): PianoRollCell | undefined {
  if (
    x < KEYBOARD_WIDTH || x >= width || y < RULER_HEIGHT || y >= height
    || width <= KEYBOARD_WIDTH || height <= RULER_HEIGHT
  ) {
    return undefined;
  }

  const rowCount = view.maxPitch - view.minPitch + 1;
  const rowHeight = (height - RULER_HEIGHT) / rowCount;
  const row = Math.floor((y - RULER_HEIGHT) / rowHeight);
  const pitch = view.maxPitch - row;
  const gridWidth = width - KEYBOARD_WIDTH;
  const rawTick = ((x - KEYBOARD_WIDTH) / gridWidth) * view.totalTicks;
  const stepTicks = view.ppq / view.subdivision;
  const startTick = Math.max(0, Math.min(view.totalTicks - stepTicks, Math.floor(rawTick / stepTicks) * stepTicks));
  return { pitch, startTick };
}

export function pianoRollNoteAtPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  view: PianoRollView,
): PianoRollNoteView | undefined {
  return [...view.notes].reverse().find((note) => {
    const rect = pianoRollNoteRect(note, width, height, view);
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  });
}

export function pianoRollNotesInRect(
  selection: PianoRollRect,
  width: number,
  height: number,
  view: PianoRollView,
): readonly PianoRollNoteView[] {
  return view.notes.filter((note) => {
    const rect = pianoRollNoteRect(note, width, height, view);
    return selection.left <= rect.right && selection.right >= rect.left
      && selection.top <= rect.bottom && selection.bottom >= rect.top;
  });
}

export function pianoRollNoteRect(
  note: PianoRollNoteView,
  width: number,
  height: number,
  view: PianoRollView,
): PianoRollRect {
  const rowCount = view.maxPitch - view.minPitch + 1;
  const rowHeight = (height - RULER_HEIGHT) / rowCount;
  const gridWidth = width - KEYBOARD_WIDTH;
  const left = KEYBOARD_WIDTH + (note.startTick / view.totalTicks) * gridWidth + 1;
  const top = RULER_HEIGHT + (view.maxPitch - note.pitch) * rowHeight + 1;
  return {
    left,
    top,
    right: left + Math.max(4, (note.durationTick / view.totalTicks) * gridWidth - 2),
    bottom: top + Math.max(3, rowHeight - 2),
  };
}

export function pianoRollTickAtX(x: number, width: number, view: PianoRollView): number {
  const gridWidth = width - KEYBOARD_WIDTH;
  const rawTick = ((x - KEYBOARD_WIDTH) / gridWidth) * view.totalTicks;
  const stepTicks = view.ppq / view.subdivision;
  return Math.max(0, Math.min(view.totalTicks, Math.round(rawTick / stepTicks) * stepTicks));
}

export function drawPianoRoll(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  view: PianoRollView,
): void {
  const rowCount = view.maxPitch - view.minPitch + 1;
  const rowHeight = (height - RULER_HEIGHT) / rowCount;
  const gridWidth = width - KEYBOARD_WIDTH;
  const stepTicks = view.ppq / view.subdivision;
  const stepCount = view.totalTicks / stepTicks;
  const stepWidth = gridWidth / stepCount;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#0e1117";
  context.fillRect(0, 0, width, height);
  context.font = "10px system-ui";
  context.textBaseline = "middle";

  for (let pitch = view.maxPitch; pitch >= view.minPitch; pitch -= 1) {
    const row = view.maxPitch - pitch;
    const y = RULER_HEIGHT + row * rowHeight;
    const isBlack = [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
    context.fillStyle = isBlack ? "#11151d" : "#171b24";
    context.fillRect(KEYBOARD_WIDTH, y, gridWidth, rowHeight);
    context.strokeStyle = "#242936";
    context.beginPath();
    context.moveTo(0, Math.round(y) + 0.5);
    context.lineTo(width, Math.round(y) + 0.5);
    context.stroke();

    context.fillStyle = isBlack ? "#292e39" : "#d8dbe4";
    context.fillRect(0, y, isBlack ? KEYBOARD_WIDTH * 0.68 : KEYBOARD_WIDTH, rowHeight);
    if (pitch % 12 === 0) {
      context.fillStyle = isBlack ? "#d8dbe4" : "#20242d";
      context.fillText(`C${Math.floor(pitch / 12) - 1}`, 7, y + rowHeight / 2);
    }
  }

  context.fillStyle = "#11151d";
  context.fillRect(0, 0, width, RULER_HEIGHT);
  for (let step = 0; step <= stepCount; step += 1) {
    const x = KEYBOARD_WIDTH + step * stepWidth;
    const isBeat = step % view.subdivision === 0;
    const isBar = step % (view.subdivision * 4) === 0;
    context.strokeStyle = isBar ? "#4a5060" : isBeat ? "#343a48" : "#252a35";
    context.beginPath();
    context.moveTo(Math.round(x) + 0.5, isBeat ? 0 : RULER_HEIGHT);
    context.lineTo(Math.round(x) + 0.5, height);
    context.stroke();
    if (isBeat && step < stepCount) {
      const beat = step / view.subdivision;
      context.fillStyle = "#7f879a";
      context.fillText(`${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}`, x + 5, RULER_HEIGHT / 2);
    }
  }

  for (const note of view.notes) {
    const rect = pianoRollNoteRect(note, width, height, view);
    const x = rect.left;
    const y = rect.top;
    const noteWidth = rect.right - rect.left;
    const noteHeight = rect.bottom - rect.top;
    const selected = view.selectedNoteIds.includes(note.id);
    context.fillStyle = selected ? "#f9e2af" : "#8bd5ca";
    context.fillRect(x, y, noteWidth, noteHeight);
    context.fillStyle = selected ? "#8b6f35" : "#3a706b";
    context.fillRect(x, y + noteHeight - 2, noteWidth * (note.velocity / 127), 2);
    if (selected) {
      context.strokeStyle = "#fff3cf";
      context.strokeRect(x + 0.5, y + 0.5, noteWidth - 1, noteHeight - 1);
      context.fillStyle = "#8b6f35";
      context.fillRect(x + noteWidth - 3, y + 2, 2, Math.max(2, noteHeight - 4));
    }
  }

  context.strokeStyle = "#363c49";
  context.beginPath();
  context.moveTo(KEYBOARD_WIDTH + 0.5, 0);
  context.lineTo(KEYBOARD_WIDTH + 0.5, height);
  context.stroke();
}
