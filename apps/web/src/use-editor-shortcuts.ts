import { useEffect, useRef } from "react";
import { useEditorStore } from "./editor-store";

export function runEditorHistory(direction: "undo" | "redo"): void {
  const state = useEditorStore.getState();
  if (state.editorView === "playlist") {
    if (direction === "undo") state.undoPlaylistEdit();
    else state.redoPlaylistEdit();
  } else {
    if (direction === "undo") state.undoPatternEdit();
    else state.redoPatternEdit();
  }
}

interface EditorShortcuts {
  readonly enabled: boolean;
  readonly onSave: () => Promise<boolean>;
  readonly onTogglePlayback: () => Promise<void>;
}

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) {
    return !["range", "checkbox", "radio", "button", "submit", "reset", "color", "file"].includes(target.type);
  }
  return target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}

export function useEditorShortcuts(shortcuts: EditorShortcuts): void {
  const latest = useRef(shortcuts);
  useEffect(() => { latest.current = shortcuts; }, [shortcuts]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!latest.current.enabled || event.defaultPrevented || event.isComposing || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('[role="dialog"], dialog')) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "s" && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) void latest.current.onSave();
        return;
      }
      if (isTextEditingTarget(target)) return;
      if (command && (key === "z" || key === "y")) {
        event.preventDefault();
        runEditorHistory(key === "y" || event.shiftKey ? "redo" : "undo");
        return;
      }
      if (key !== " " || command || event.shiftKey) return;
      if (target instanceof Element && target.closest("button, input, select, textarea, summary, a[href]")) return;
      event.preventDefault();
      if (!event.repeat) void latest.current.onTogglePlayback();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
