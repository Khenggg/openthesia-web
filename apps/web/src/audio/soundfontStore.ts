const DB_NAME = "openthesia_sf_store";
const STORE_NAME = "soundfonts";
const memoryFallback = new Map<string, ArrayBuffer>();

async function readOpfs(key: string): Promise<ArrayBuffer | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(key, { create: false });
    const file = await fh.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

async function writeOpfs(key: string, buf: ArrayBuffer): Promise<boolean> {
  try {
    if (!navigator.storage?.getDirectory) return false;
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(key, { create: true });
    const writable = await fh.createWritable();
    await writable.write(buf);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

function readIdb(key: string): Promise<ArrayBuffer | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
      req.onsuccess = () => {
        const tx = req.result.transaction(STORE_NAME, "readonly");
        const get = tx.objectStore(STORE_NAME).get(key);
        get.onsuccess = () => resolve((get.result as ArrayBuffer | undefined) ?? null);
        get.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeIdb(key: string, buf: ArrayBuffer): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
      req.onsuccess = () => {
        const tx = req.result.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(buf, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedSoundFont(
  url = "/soundfonts/piano-default.sf2",
  cacheKey = "piano-default-v1.sf2",
): Promise<ArrayBuffer> {
  const fromMem = memoryFallback.get(cacheKey);
  if (fromMem) return fromMem.slice(0);

  const fromOpfs = await readOpfs(cacheKey);
  if (fromOpfs && fromOpfs.byteLength > 1024) {
    memoryFallback.set(cacheKey, fromOpfs);
    return fromOpfs.slice(0);
  }

  const fromIdb = await readIdb(cacheKey);
  if (fromIdb && fromIdb.byteLength > 1024) {
    memoryFallback.set(cacheKey, fromIdb);
    return fromIdb.slice(0);
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch SoundFont: ${res.status}`);
  const buf = await res.arrayBuffer();
  memoryFallback.set(cacheKey, buf);

  const okOpfs = await writeOpfs(cacheKey, buf);
  if (!okOpfs) {
    await writeIdb(cacheKey, buf);
  }
  return buf.slice(0);
}
