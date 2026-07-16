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
  readonly activePitch?: number;
  readonly dragPreview?: PianoRollDragPreview;
}

export interface PianoRollDragPreview {
  readonly sourceNoteIds: readonly string[];
  readonly notes: readonly PianoRollNoteView[];
  readonly copying: boolean;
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

export interface SustainEventView {
  readonly id: string;
  readonly startTick: number;
  readonly enabled: boolean;
}

export interface SustainLaneView {
  readonly ppq: number;
  readonly totalTicks: number;
  readonly subdivision: number;
  readonly events: readonly SustainEventView[];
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

export function pianoRollKeyboardPitchAtPoint(
  x: number,
  y: number,
  height: number,
  view: PianoRollView,
): number | undefined {
  if (x < 0 || x >= KEYBOARD_WIDTH || y < RULER_HEIGHT || y >= height) return undefined;
  const rowCount = view.maxPitch - view.minPitch + 1;
  const rowHeight = (height - RULER_HEIGHT) / rowCount;
  return view.maxPitch - Math.floor((y - RULER_HEIGHT) / rowHeight);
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

export function sustainLaneTickAtX(x: number, width: number, view: SustainLaneView): number {
  const gridWidth = width - KEYBOARD_WIDTH;
  const rawTick = ((x - KEYBOARD_WIDTH) / gridWidth) * view.totalTicks;
  const stepTicks = view.ppq / view.subdivision;
  return Math.max(0, Math.min(view.totalTicks - stepTicks, Math.floor(rawTick / stepTicks) * stepTicks));
}

export function drawSustainLane(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  view: SustainLaneView,
): void {
  const gridWidth = width - KEYBOARD_WIDTH;
  const stepTicks = view.ppq / view.subdivision;
  const stepCount = view.totalTicks / stepTicks;
  const stepWidth = gridWidth / stepCount;
  const sortedEvents = [...view.events].sort((left, right) => left.startTick - right.startTick);

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#11151d";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#202531";
  context.fillRect(0, 0, KEYBOARD_WIDTH, height);
  context.fillStyle = "#c5cad6";
  context.font = "700 9px system-ui";
  context.textBaseline = "middle";
  context.fillText("CC64", 7, height / 2 - 7);
  context.font = "8px system-ui";
  context.fillStyle = "#7f8798";
  context.fillText("서스테인", 7, height / 2 + 7);

  let enabled = false;
  let segmentStart = 0;
  for (const event of sortedEvents) {
    if (enabled) {
      const x = KEYBOARD_WIDTH + (segmentStart / view.totalTicks) * gridWidth;
      const endX = KEYBOARD_WIDTH + (event.startTick / view.totalTicks) * gridWidth;
      context.fillStyle = "rgba(249, 226, 175, 0.2)";
      context.fillRect(x, 0, endX - x, height);
    }
    enabled = event.enabled;
    segmentStart = event.startTick;
  }
  if (enabled) {
    const x = KEYBOARD_WIDTH + (segmentStart / view.totalTicks) * gridWidth;
    context.fillStyle = "rgba(249, 226, 175, 0.2)";
    context.fillRect(x, 0, width - x, height);
  }

  for (let step = 0; step <= stepCount; step += 1) {
    const x = KEYBOARD_WIDTH + step * stepWidth;
    const isBeat = step % view.subdivision === 0;
    const isBar = step % (view.subdivision * 4) === 0;
    context.strokeStyle = isBar ? "#4a5060" : isBeat ? "#343a48" : "#252a35";
    context.beginPath();
    context.moveTo(Math.round(x) + 0.5, 0);
    context.lineTo(Math.round(x) + 0.5, height);
    context.stroke();
  }

  for (const event of sortedEvents) {
    const x = KEYBOARD_WIDTH + (event.startTick / view.totalTicks) * gridWidth;
    context.strokeStyle = event.enabled ? "#f9e2af" : "#f38ba8";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(Math.round(x) + 0.5, 4);
    context.lineTo(Math.round(x) + 0.5, height - 4);
    context.stroke();
    context.fillStyle = event.enabled ? "#f9e2af" : "#f38ba8";
    context.font = "700 8px system-ui";
    context.fillText(event.enabled ? "ON" : "OFF", x + 4, 11);
  }

  context.strokeStyle = "#4a5060";
  context.lineWidth = 1;
  context.strokeRect(0.5, 0.5, width - 1, height - 1);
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
  const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"] as const;

  for (let pitch = view.maxPitch; pitch >= view.minPitch; pitch -= 1) {
    const row = view.maxPitch - pitch;
    const y = RULER_HEIGHT + row * rowHeight;
    const pitchClass = ((pitch % 12) + 12) % 12;
    const isBlack = [1, 3, 6, 8, 10].includes(pitchClass);
    const isC = pitchClass === 0;
    context.fillStyle = isBlack ? "#11151d" : "#171b24";
    context.fillRect(KEYBOARD_WIDTH, y, gridWidth, rowHeight);
    context.strokeStyle = isC ? "#495161" : "#2e3440";
    context.lineWidth = isC ? 1.4 : 1;
    context.beginPath();
    context.moveTo(0, Math.round(y) + 0.5);
    context.lineTo(width, Math.round(y) + 0.5);
    context.stroke();

    const keyWidth = isBlack ? KEYBOARD_WIDTH * 0.7 : KEYBOARD_WIDTH;
    context.fillStyle = pitch === view.activePitch ? "#89b4fa" : isBlack ? "#282d38" : "#d8dbe4";
    context.fillRect(0, y, keyWidth, rowHeight);
    context.strokeStyle = isBlack ? "#0a0c11" : "#6d7480";
    context.lineWidth = 1;
    context.strokeRect(0.5, y + 0.5, keyWidth - 1, Math.max(1, rowHeight - 1));

    context.fillStyle = pitch === view.activePitch ? "#10141c" : isBlack ? "#eef0f6" : "#252933";
    context.font = isC ? "700 11px system-ui" : "500 9px system-ui";
    context.fillText(`${noteNames[pitchClass]}${Math.floor(pitch / 12) - 1}`, 6, y + rowHeight / 2);
  }

  context.font = "10px system-ui";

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
    if (isBeat && step < stepCount && (isBar || stepWidth >= 28)) {
      const beat = step / view.subdivision;
      context.fillStyle = "#7f879a";
      context.fillText(
        stepWidth >= 28
          ? `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}`
          : `${Math.floor(beat / 4) + 1}`,
        x + Math.min(5, Math.max(1, stepWidth * 0.15)),
        RULER_HEIGHT / 2,
      );
    }
  }

  const drawNote = (
    note: PianoRollNoteView,
    selected: boolean,
    opacity = 1,
    preview = false,
  ) => {
    const rect = pianoRollNoteRect(note, width, height, view);
    const x = rect.left;
    const y = rect.top;
    const noteWidth = rect.right - rect.left;
    const noteHeight = rect.bottom - rect.top;
    context.save();
    context.globalAlpha = opacity;
    if (preview) {
      context.shadowColor = "rgba(249, 226, 175, 0.42)";
      context.shadowBlur = 5;
    }
    context.fillStyle = selected ? "#f9e2af" : "#8bd5ca";
    context.fillRect(x, y, noteWidth, noteHeight);
    const pitchClass = ((note.pitch % 12) + 12) % 12;
    const pitchClassName = noteNames[pitchClass]!;
    const fullPitchName = `${pitchClassName}${Math.floor(note.pitch / 12) - 1}`;
    context.beginPath();
    context.rect(x + 1, y + 1, Math.max(0, noteWidth - 2), Math.max(0, noteHeight - 4));
    context.clip();
    context.font = "700 9px system-ui";
    context.textBaseline = "middle";
    context.fillStyle = selected ? "#594719" : "#153f3b";
    const fullNameWidth = context.measureText(fullPitchName).width;
    const pitchClassWidth = context.measureText(pitchClassName).width;
    const availableTextWidth = Math.max(0, noteWidth - (selected ? 8 : 5));
    if (availableTextWidth >= fullNameWidth) {
      context.fillText(fullPitchName, x + 3, y + (noteHeight - 2) / 2);
    } else if (availableTextWidth >= pitchClassWidth) {
      context.fillText(pitchClassName, x + 3, y + (noteHeight - 2) / 2);
    }
    context.restore();
    context.save();
    context.globalAlpha = opacity;
    context.fillStyle = selected ? "#8b6f35" : "#3a706b";
    context.fillRect(x, y + noteHeight - 2, noteWidth * (note.velocity / 127), 2);
    if (selected) {
      context.strokeStyle = "#fff3cf";
      if (preview) context.setLineDash([4, 2]);
      context.strokeRect(x + 0.5, y + 0.5, noteWidth - 1, noteHeight - 1);
      context.fillStyle = "#8b6f35";
      context.fillRect(x + noteWidth - 3, y + 2, 2, Math.max(2, noteHeight - 4));
    }
    context.restore();
  };

  const dragSourceIds = new Set(view.dragPreview?.sourceNoteIds ?? []);
  for (const note of view.notes) {
    const isDragSource = dragSourceIds.has(note.id);
    if (isDragSource && view.dragPreview && !view.dragPreview.copying) continue;
    drawNote(
      note,
      view.selectedNoteIds.includes(note.id),
      isDragSource && view.dragPreview?.copying ? 0.38 : 1,
    );
  }

  if (view.dragPreview) {
    for (const note of view.dragPreview.notes) drawNote(note, true, 0.9, true);
    if (view.dragPreview.copying && view.dragPreview.notes.length > 0) {
      const previewRects = view.dragPreview.notes.map((note) => pianoRollNoteRect(note, width, height, view));
      const left = Math.min(...previewRects.map((rect) => rect.left));
      const top = Math.min(...previewRects.map((rect) => rect.top));
      const badgeY = Math.max(RULER_HEIGHT + 2, top - 15);
      context.save();
      context.fillStyle = "rgba(17, 21, 27, 0.9)";
      context.fillRect(left, badgeY, 28, 13);
      context.strokeStyle = "rgba(249, 226, 175, 0.9)";
      context.strokeRect(left + 0.5, badgeY + 0.5, 27, 12);
      context.fillStyle = "#f9e2af";
      context.font = "700 8px system-ui";
      context.textBaseline = "middle";
      context.fillText("복사", left + 6, badgeY + 7);
      context.restore();
    }
  }

  context.strokeStyle = "#363c49";
  context.beginPath();
  context.moveTo(KEYBOARD_WIDTH + 0.5, 0);
  context.lineTo(KEYBOARD_WIDTH + 0.5, height);
  context.stroke();
}

/** 세로 스크롤과 무관하게 고정 표시할 피아노 롤 시간 눈금만 그립니다. */
export function drawPianoRollRuler(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  view: PianoRollView,
): void {
  const gridWidth = width - KEYBOARD_WIDTH;
  const stepTicks = view.ppq / view.subdivision;
  const stepCount = view.totalTicks / stepTicks;
  const stepWidth = gridWidth / stepCount;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#11151d";
  context.fillRect(0, 0, width, height);
  context.font = "10px system-ui";
  context.textBaseline = "middle";

  for (let step = 0; step <= stepCount; step += 1) {
    const x = KEYBOARD_WIDTH + step * stepWidth;
    const isBeat = step % view.subdivision === 0;
    const isBar = step % (view.subdivision * 4) === 0;
    context.strokeStyle = isBar ? "#4a5060" : isBeat ? "#343a48" : "#252a35";
    context.beginPath();
    context.moveTo(Math.round(x) + 0.5, isBeat ? 0 : height * 0.55);
    context.lineTo(Math.round(x) + 0.5, height);
    context.stroke();
    if (isBeat && step < stepCount && (isBar || stepWidth >= 28)) {
      const beat = step / view.subdivision;
      context.fillStyle = "#7f879a";
      context.fillText(
        stepWidth >= 28
          ? `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}`
          : `${Math.floor(beat / 4) + 1}`,
        x + Math.min(5, Math.max(1, stepWidth * 0.15)),
        height / 2,
      );
    }
  }

  context.fillStyle = "#171b24";
  context.fillRect(0, 0, KEYBOARD_WIDTH, height);
  context.strokeStyle = "#4a5060";
  context.beginPath();
  context.moveTo(KEYBOARD_WIDTH + 0.5, 0);
  context.lineTo(KEYBOARD_WIDTH + 0.5, height);
  context.stroke();
  context.strokeStyle = "#3b4250";
  context.beginPath();
  context.moveTo(0, height - 0.5);
  context.lineTo(width, height - 0.5);
  context.stroke();
}
