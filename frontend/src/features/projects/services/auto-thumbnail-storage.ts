const DATABASE_NAME = "vodai-local-cache";
const DATABASE_VERSION = 1;
const STORE_NAME = "auto-thumbnails";

type AutoThumbnailRecord = {
  projectId: string
  blob: Blob
};

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available"));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "projectId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

export async function getAutoThumbnail(projectId: string): Promise<Blob | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const record = await requestToPromise<AutoThumbnailRecord | undefined>(
      transaction.objectStore(STORE_NAME).get(projectId),
    );
    return record?.blob ?? null;
  }
  finally {
    database.close();
  }
}

export async function saveAutoThumbnail(projectId: string, blob: Blob): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    await requestToPromise(transaction.objectStore(STORE_NAME).put({ projectId, blob } satisfies AutoThumbnailRecord));
  }
  finally {
    database.close();
  }
}

export async function deleteAutoThumbnail(projectId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    await requestToPromise(transaction.objectStore(STORE_NAME).delete(projectId));
  }
  finally {
    database.close();
  }
}
