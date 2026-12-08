import type { AlbumProject, ProofComment, ProjectVersion } from '../types/studio';

const DB_NAME = 'lumina_atelier_studio_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDraftToIndexedDb(project: AlbumProject): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(project);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadDraftFromIndexedDb(projectId: string): Promise<AlbumProject | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(projectId);
      req.onsuccess = () => resolve((req.result as AlbumProject) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function syncProjectToServer(project: AlbumProject): Promise<boolean> {
  try {
    // Strip large inline data-URLs from metadata payload when syncing to server so 500+ photo projects stay lean
    const slimPhotos = project.photos.map((p) => ({
      ...p,
      src: p.src.startsWith('data:') && p.src.length > 180_000 ? '' : p.src,
      thumbSrc: p.thumbSrc.startsWith('data:') && p.thumbSrc.length > 60_000 ? '' : p.thumbSrc,
    }));
    const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...project, photos: slimPhotos }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchProjectFromServer(projectId: string): Promise<AlbumProject | null> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { project?: AlbumProject };
    return data.project ?? null;
  } catch {
    return null;
  }
}

export async function saveVersionOnServer(
  projectId: string,
  version: ProjectVersion
): Promise<boolean> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(version),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function createProofingLink(projectId: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/proof-link`, {
      method: 'POST',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { token?: string };
    if (!data.token) return null;
    return `${window.location.origin}/?proof=${encodeURIComponent(data.token)}`;
  } catch {
    return null;
  }
}

export async function submitProofComment(
  projectId: string,
  comment: ProofComment
): Promise<boolean> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(comment),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Chunked resumable upload to Studio Server (/api/uploads/chunk).
 */
export async function uploadFileInChunks(
  fileName: string,
  totalBytes: number,
  chunkSizeBytes: number,
  onProgress: (uploadedChunks: number, totalChunks: number) => void,
  startFromChunk: number = 0
): Promise<{ uploadId: string; completed: boolean }> {
  const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSizeBytes));
  const initRes = await fetch('/api/uploads/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, totalBytes, totalChunks }),
  });
  const initData = (await initRes.json()) as { uploadId: string };
  const uploadId = initData.uploadId;

  for (let idx = startFromChunk; idx < totalChunks; idx++) {
    await fetch('/api/uploads/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uploadId,
        chunkIndex: idx,
        totalChunks,
        bytes: Math.min(chunkSizeBytes, totalBytes - idx * chunkSizeBytes),
      }),
    });
    onProgress(idx + 1, totalChunks);
  }

  return { uploadId, completed: true };
}
