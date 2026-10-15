import type { ProjectDocument } from "@wdaw/daw-model";
import type { ProjectRepository } from "@wdaw/project-storage";

export type ProjectSaveStatus = "저장 중" | "저장됨" | "저장 오류";

interface PendingProject {
  readonly document: ProjectDocument;
  readonly contentKey: string;
}

function contentKey(project: ProjectDocument): string {
  return JSON.stringify({ ...project, updatedAt: 0 });
}

/** 실제 문서 변경만 모으고, 진행 중인 저장 뒤에 최신 스냅샷을 순서대로 저장합니다. */
export class ProjectAutosave {
  readonly #repository: ProjectRepository;
  readonly #onStatus: (status: ProjectSaveStatus) => void;
  readonly #delayMs: number;
  #savedKey: string;
  #latestKey: string;
  #writingKey: string | undefined;
  #pending: PendingProject | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<boolean> | undefined;
  #disposed = false;

  constructor(
    repository: ProjectRepository,
    savedProject: ProjectDocument,
    onStatus: (status: ProjectSaveStatus) => void,
    delayMs = 450,
  ) {
    this.#repository = repository;
    this.#onStatus = onStatus;
    this.#delayMs = delayMs;
    this.#savedKey = contentKey(savedProject);
    this.#latestKey = this.#savedKey;
  }

  get hasUnsavedChanges(): boolean {
    return this.#pending !== undefined
      || this.#latestKey !== this.#savedKey
      || (this.#writingKey !== undefined && this.#writingKey !== this.#latestKey);
  }

  update(project: ProjectDocument): void {
    if (this.#disposed) return;
    const key = contentKey(project);
    if (key === this.#latestKey) return;
    this.#latestKey = key;
    this.#clearTimer();
    if (key === this.#savedKey && this.#writingKey === undefined) {
      this.#pending = undefined;
      this.#onStatus("저장됨");
      return;
    }
    this.#pending = { document: project, contentKey: key };
    this.#onStatus("저장 중");
    this.#timer = setTimeout(() => { void this.flush(); }, this.#delayMs);
  }

  saveNow(project: ProjectDocument): Promise<boolean> {
    if (this.#disposed) return Promise.resolve(false);
    const key = contentKey(project);
    this.#latestKey = key;
    this.#pending = { document: project, contentKey: key };
    this.#onStatus("저장 중");
    return this.flush();
  }

  flush(): Promise<boolean> {
    this.#clearTimer();
    if (this.#disposed) return Promise.resolve(false);
    if (this.#saving) return this.#saving;
    if (!this.#pending) return Promise.resolve(!this.hasUnsavedChanges);
    this.#saving = this.#drain().finally(() => { this.#saving = undefined; });
    return this.#saving;
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    this.#clearTimer();
    this.#pending = undefined;
    await this.#saving;
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #discardSavedPending(): void {
    if (this.#pending?.contentKey === this.#savedKey) this.#pending = undefined;
  }

  async #drain(): Promise<boolean> {
    while (this.#pending && !this.#disposed) {
      const pending = this.#pending;
      this.#pending = undefined;
      this.#writingKey = pending.contentKey;
      try {
        await this.#repository.save(pending.document);
        this.#savedKey = pending.contentKey;
      } catch {
        if (!this.#disposed) {
          this.#pending ??= pending;
          this.#onStatus("저장 오류");
        }
        return false;
      } finally {
        this.#writingKey = undefined;
      }
      this.#discardSavedPending();
    }
    if (!this.#disposed) this.#onStatus("저장됨");
    return true;
  }
}
