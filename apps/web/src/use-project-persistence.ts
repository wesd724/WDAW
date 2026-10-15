import { useCallback, useEffect, useRef, useState } from "react";
import { isProjectDocument } from "@wdaw/daw-model";
import type { ProjectRepository } from "@wdaw/project-storage";
import { editorStateToProject, useEditorStore, type EditorState } from "./editor-store";
import { ProjectAutosave, type ProjectSaveStatus } from "./project-autosave";

type LoadFailure = "invalid" | "unavailable" | undefined;

interface PersistenceState {
  readonly storageReady: boolean;
  readonly saveStatus: ProjectSaveStatus | "불러오는 중";
  readonly loadFailure: LoadFailure;
  readonly unreadableProject: unknown;
}

interface PersistenceSession {
  active: boolean;
  loading: boolean;
  autosave: ProjectAutosave | undefined;
}

function projectFieldsChanged(next: EditorState, previous: EditorState): boolean {
  return next.projectId !== previous.projectId
    || next.projectName !== previous.projectName
    || next.bpm !== previous.bpm
    || next.masterEffects !== previous.masterEffects
    || next.playlistTracks !== previous.playlistTracks
    || next.playlistClips !== previous.playlistClips
    || next.playlistBars !== previous.playlistBars
    || next.patterns !== previous.patterns
    || next.activePatternId !== previous.activePatternId
    || next.draftPatternId !== previous.draftPatternId
    || next.notes !== previous.notes
    || next.sustainEvents !== previous.sustainEvents
    || next.totalBars !== previous.totalBars;
}

/** 편집 UI 상태와 프로젝트 저장 수명주기를 분리합니다. */
export function useProjectPersistence(repository: ProjectRepository) {
  const [state, setState] = useState<PersistenceState>({
    storageReady: false,
    saveStatus: "불러오는 중",
    loadFailure: undefined,
    unreadableProject: undefined,
  });
  const sessionRef = useRef<PersistenceSession | undefined>(undefined);
  const settlingWrites = useRef<Promise<boolean>>(Promise.resolve(true));

  const activateAutosave = useCallback((session: PersistenceSession) => {
    const autosave = new ProjectAutosave(
      repository,
      editorStateToProject(useEditorStore.getState()),
      (saveStatus) => {
        if (session.active && session.autosave === autosave) {
          setState((current) => ({ ...current, saveStatus }));
        }
      },
    );
    session.autosave = autosave;
    setState({ storageReady: true, saveStatus: "저장됨", loadFailure: undefined, unreadableProject: undefined });
    return autosave;
  }, [repository]);

  useEffect(() => {
    const session: PersistenceSession = { active: true, loading: true, autosave: undefined };
    sessionRef.current = session;
    const hydrate = async () => {
      try {
        const previousSaveSucceeded = await settlingWrites.current;
        if (!session.active) return;
        if (!previousSaveSucceeded) {
          const autosave = activateAutosave(session);
          await autosave.saveNow(editorStateToProject(useEditorStore.getState()));
          return;
        }
        const project = await repository.load(useEditorStore.getState().projectId);
        if (!session.active) return;
        if (project === undefined) {
          await repository.save(editorStateToProject(useEditorStore.getState()));
        } else if (isProjectDocument(project)) {
          useEditorStore.getState().loadProject(project);
        } else {
          setState({ storageReady: false, saveStatus: "저장 오류", loadFailure: "invalid", unreadableProject: project });
          return;
        }
        if (session.active) activateAutosave(session);
      } catch {
        if (session.active) {
          setState({ storageReady: false, saveStatus: "저장 오류", loadFailure: "unavailable", unreadableProject: undefined });
        }
      } finally {
        session.loading = false;
      }
    };
    const unsubscribe = useEditorStore.subscribe((next, previous) => {
      if (session.autosave && projectFieldsChanged(next, previous)) {
        session.autosave.update(editorStateToProject(next));
      }
    });
    const flush = () => { void session.autosave?.flush(); };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!session.autosave?.hasUnsavedChanges) return;
      flush();
      event.preventDefault();
      event.returnValue = "";
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", handleBeforeUnload);
    void hydrate();
    return () => {
      session.active = false;
      if (sessionRef.current === session) sessionRef.current = undefined;
      unsubscribe();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      const autosave = session.autosave;
      session.autosave = undefined;
      if (autosave) {
        settlingWrites.current = autosave.flush().then(async (saved) => {
          await autosave.dispose();
          return saved;
        });
      }
    };
  }, [activateAutosave, repository]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    const autosave = sessionRef.current?.autosave;
    return autosave ? autosave.saveNow(editorStateToProject(useEditorStore.getState())) : false;
  }, []);

  const loadNow = useCallback(async (beforeLoad: () => void): Promise<boolean> => {
    const session = sessionRef.current;
    if (!session?.active || session.loading || !session.autosave) return false;
    session.loading = true;
    const previousAutosave = session.autosave;
    session.autosave = undefined;
    beforeLoad();
    setState({ storageReady: false, saveStatus: "불러오는 중", loadFailure: undefined, unreadableProject: undefined });
    try {
      // 예약된 편집은 버리되, 이미 시작된 쓰기가 끝난 뒤 저장 문서를 읽는다.
      await previousAutosave.dispose();
      if (!session.active) return false;
      const project = await repository.load(useEditorStore.getState().projectId);
      if (!session.active) return false;
      if (project === undefined) {
        activateAutosave(session);
        setState((current) => ({ ...current, saveStatus: "저장 오류" }));
        return false;
      }
      if (!isProjectDocument(project)) {
        setState({ storageReady: false, saveStatus: "저장 오류", loadFailure: "invalid", unreadableProject: project });
        return false;
      }
      useEditorStore.getState().loadProject(project);
      activateAutosave(session);
      return true;
    } catch {
      if (session.active) {
        setState({ storageReady: false, saveStatus: "저장 오류", loadFailure: "unavailable", unreadableProject: undefined });
      }
      return false;
    } finally {
      session.loading = false;
    }
  }, [activateAutosave, repository]);

  return { ...state, saveNow, loadNow };
}
