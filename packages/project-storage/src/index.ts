import type { ProjectDocument } from "@wdaw/daw-model";

export interface AssetDescriptor {
  readonly id: string;
  readonly mediaType: string;
  readonly byteLength: number;
}
export interface ProjectRepository {
  load(projectId: string): Promise<ProjectDocument | undefined>;
  save(project: ProjectDocument): Promise<void>;
}

export interface AssetStore {
  put(source: Blob): Promise<AssetDescriptor>;
  get(assetId: string): Promise<Blob | undefined>;
}

export class InMemoryProjectRepository implements ProjectRepository {
  readonly #projects = new Map<string, ProjectDocument>();

  async load(projectId: string): Promise<ProjectDocument | undefined> {
    return this.#projects.get(projectId);
  }

  async save(project: ProjectDocument): Promise<void> {
    this.#projects.set(project.id, structuredClone(project));
  }
}
