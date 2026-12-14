import type { EpisodeAsset } from "./types";

const DATABASE = "true-stories-vault-media";
const STORE = "audio";
const VERSION = 1;

interface StoredAudio {
  key: string;
  episodeId: string;
  assetId: string;
  blob: Blob;
}

function openMediaDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("This browser does not provide local media storage."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local media storage."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local media operation failed."));
  });
}

export async function saveEpisodeAudio(episodeId: string, asset: EpisodeAsset, blob: Blob): Promise<void> {
  const db = await openMediaDatabase();
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ key: `${episodeId}:${asset.id}`, episodeId, assetId: asset.id, blob } satisfies StoredAudio);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not save audio in this browser."));
      tx.onabort = () => reject(tx.error ?? new Error("Audio storage was interrupted."));
    });
  } finally {
    db.close();
  }
}

export async function readEpisodeAudio(episodeId: string, assetId: string): Promise<Blob | null> {
  const db = await openMediaDatabase();
  try {
    const tx = db.transaction(STORE, "readonly");
    const record = await requestResult(tx.objectStore(STORE).get(`${episodeId}:${assetId}`) as IDBRequest<StoredAudio | undefined>);
    return record?.blob ?? null;
  } finally {
    db.close();
  }
}

export async function removeEpisodeAudio(episodeId: string, assetId: string): Promise<void> {
  const db = await openMediaDatabase();
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(`${episodeId}:${assetId}`);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not remove local audio."));
    });
  } finally {
    db.close();
  }
}

export function createAudioUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}
