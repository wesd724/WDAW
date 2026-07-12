import type { ProjectDocument } from "@wdaw/daw-model";

export interface AssetDescriptor {
  readonly id: string;
  readonly mediaType: string;
  readonly byteLength: number;
}
export interface ProjectRepository {
  list(): Promise<readonly ProjectDocument[]>;
  load(projectId: string): Promise<ProjectDocument | undefined>;
  save(project: ProjectDocument): Promise<void>;
}

export interface AssetStore {
  put(source: Blob): Promise<AssetDescriptor>;
  get(assetId: string): Promise<Blob | undefined>;
}

export class InMemoryProjectRepository implements ProjectRepository {
  readonly #projects = new Map<string, ProjectDocument>();

  async list(): Promise<readonly ProjectDocument[]> {
    return [...this.#projects.values()].map((project) => structuredClone(project));
  }

  async load(projectId: string): Promise<ProjectDocument | undefined> {
    return this.#projects.get(projectId);
  }

  async save(project: ProjectDocument): Promise<void> {
    this.#projects.set(project.id, structuredClone(project));
  }
}

const DATABASE_NAME = "wdaw-local";
const DATABASE_VERSION = 1;
const PROJECT_STORE_NAME = "projects";

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener(
      "error",
      () => reject(request.error ?? new Error("IndexedDB 요청에 실패했습니다.")),
      { once: true },
    );
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(), { once: true });
    transaction.addEventListener(
      "abort",
      () => reject(transaction.error ?? new Error("IndexedDB 트랜잭션이 중단되었습니다.")),
      { once: true },
    );
    transaction.addEventListener(
      "error",
      () => reject(transaction.error ?? new Error("IndexedDB 트랜잭션에 실패했습니다.")),
      { once: true },
    );
  });
}

/** 브라우저의 IndexedDB에 프로젝트 문서를 저장하는 로컬 우선 저장소입니다. */
export class IndexedDbProjectRepository implements ProjectRepository {
  readonly #databasePromise: Promise<IDBDatabase>;

  constructor() {
    this.#databasePromise = this.#openDatabase();
  }

  async list(): Promise<readonly ProjectDocument[]> {
    const database = await this.#databasePromise;
    const transaction = database.transaction(PROJECT_STORE_NAME, "readonly");
    const completion = transactionDone(transaction);
    const projects = await requestResult(
      transaction.objectStore(PROJECT_STORE_NAME).getAll() as IDBRequest<ProjectDocument[]>,
    );
    await completion;
    return projects;
  }

  async load(projectId: string): Promise<ProjectDocument | undefined> {
    const database = await this.#databasePromise;
    const transaction = database.transaction(PROJECT_STORE_NAME, "readonly");
    const completion = transactionDone(transaction);
    const project = await requestResult(
      transaction.objectStore(PROJECT_STORE_NAME).get(projectId) as IDBRequest<
        ProjectDocument | undefined
      >,
    );
    await completion;
    return project;
  }

  async save(project: ProjectDocument): Promise<void> {
    const database = await this.#databasePromise;
    const transaction = database.transaction(PROJECT_STORE_NAME, "readwrite");
    const completion = transactionDone(transaction);
    transaction.objectStore(PROJECT_STORE_NAME).put(structuredClone(project));
    await completion;
  }

  #openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.addEventListener(
        "upgradeneeded",
        () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(PROJECT_STORE_NAME)) {
            database.createObjectStore(PROJECT_STORE_NAME, { keyPath: "id" });
          }
        },
        { once: true },
      );
      request.addEventListener("success", () => resolve(request.result), { once: true });
      request.addEventListener(
        "error",
        () => reject(request.error ?? new Error("IndexedDB를 열 수 없습니다.")),
        { once: true },
      );
    });
  }
}
