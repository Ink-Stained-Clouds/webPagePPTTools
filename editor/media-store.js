/* Large embedded files (images, video, 3D models, fonts) live outside the project data.
   The open project refers to each one by a short blob: URL, so history snapshots, undo and
   re-rendering copy a few dozen characters instead of tens of megabytes. Exports and drafts
   turn the references back into the original data URLs or stored files.

   SlideKitMedia.intern(value)     replace big data: URLs inside value (in place) with blob: URLs
   SlideKitMedia.externalize(v)    deep copy with blob: URLs turned back into data: URLs
   SlideKitMedia.size(url)         byte size of a stored file, or null
   SlideKitDrafts                  IndexedDB draft storage (files stored once, as Blobs) */
(function (global) {
  'use strict';
  const MIN_CHARS = 8192;
  const byUrl = new Map();  // blob URL → { data, blob, hash }
  const byData = new Map(); // data URL → blob URL

  function decode(data) {
    const comma = data.indexOf(',');
    if (comma < 0) throw new Error('bad data URL');
    const head = data.slice(5, comma);
    const mime = head.split(';')[0] || 'application/octet-stream';
    let bytes;
    if (/;base64$/i.test(head)) {
      const bin = atob(data.slice(comma + 1));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else bytes = new TextEncoder().encode(decodeURIComponent(data.slice(comma + 1)));
    return new Blob([bytes], { type: mime });
  }
  function register(data, blob) {
    const url = URL.createObjectURL(blob);
    byUrl.set(url, { data, blob, hash: null });
    byData.set(data, url);
    return url;
  }
  function urlFor(data) {
    const known = byData.get(data);
    if (known) return known;
    try { return register(data, decode(data)); } catch (_) { return data; }
  }
  const isBig = v => typeof v === 'string' && v.length >= MIN_CHARS && v.startsWith('data:');

  function intern(value) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        if (isBig(value[i])) value[i] = urlFor(value[i]);
        else if (value[i] && typeof value[i] === 'object') intern(value[i]);
      }
    } else if (value && typeof value === 'object') {
      for (const key of Object.keys(value)) {
        const v = value[key];
        if (isBig(v)) value[key] = urlFor(v);
        else if (v && typeof v === 'object') intern(v);
      }
    }
    return value;
  }
  const restore = (_key, v) => typeof v === 'string' && byUrl.has(v) ? byUrl.get(v).data : v;
  const externalJSON = (value, space) => JSON.stringify(value, restore, space);
  const externalize = value => value == null ? value : JSON.parse(externalJSON(value));
  const size = url => byUrl.get(url)?.blob.size ?? null;
  const has = url => byUrl.has(url);

  // Stable content key for draft storage: FNV-1a over the data URL plus its length.
  function hashOf(entry) {
    if (entry.hash) return entry.hash;
    let a = 0x811c9dc5, b = 0x01000193;
    const s = entry.data;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    }
    return (entry.hash = `${s.length.toString(36)}-${a.toString(36)}-${b.toString(36)}`);
  }
  /* The stored files a project text refers to. */
  function entries(json) {
    const out = new Map();
    for (const url of json.match(/blob:[^"\\\s)]+/g) || []) {
      const entry = byUrl.get(url);
      if (entry && !out.has(url)) out.set(url, { url, hash: hashOf(entry), blob: entry.blob });
    }
    return [...out.values()];
  }
  /* Register a file read back from storage; resolves to its new blob URL. */
  function adopt(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const data = String(reader.result);
        resolve(byData.get(data) || register(data, blob));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  const dataOf = url => byUrl.get(url)?.data || null;
  global.SlideKitMedia = { intern, externalize, externalJSON, dataOf, size, has, entries, adopt, MIN_CHARS };

  /* ---------------- Drafts in IndexedDB ---------------- */
  let dbPromise;
  function db() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      const req = global.indexedDB.open('slidekit-drafts', 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('drafts'); req.result.createObjectStore('assets'); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    return dbPromise;
  }
  const done = tx => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('transaction failed'));
  });
  const request = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

  async function rev(key) {
    const tx = (await db()).transaction('drafts');
    const record = await request(tx.objectStore('drafts').get(key));
    return record?.rev ?? null;
  }
  /* record: { rev, json, selected, savedAt }; files: SlideKitMedia.entries(record.json). */
  async function save(key, record, files) {
    // Files are stored as { type, buffer }: WebKit refuses Blob values in IndexedDB on some pages.
    const read = (await db()).transaction('assets');
    const stored = await Promise.all(files.map(f => request(read.objectStore('assets').count(`${key}|${f.hash}`))));
    const fresh = await Promise.all(files.map(async (f, i) => stored[i] ? null : { id: `${key}|${f.hash}`, value: { type: f.blob.type, buffer: await f.blob.arrayBuffer() } }));
    const tx = (await db()).transaction(['drafts', 'assets'], 'readwrite');
    const assets = tx.objectStore('assets');
    const keep = new Set(files.map(f => `${key}|${f.hash}`));
    for (const item of fresh) if (item) assets.put(item.value, item.id);
    assets.openCursor(IDBKeyRange.bound(key + '|', key + '|￿')).onsuccess = e => {
      const cursor = e.target.result;
      if (!cursor) return;
      if (!keep.has(cursor.key)) cursor.delete();
      cursor.continue();
    };
    tx.objectStore('drafts').put({ ...record, files: Object.fromEntries(files.map(f => [f.url, f.hash])) }, key);
    return done(tx);
  }
  async function remove(key) {
    const tx = (await db()).transaction(['drafts', 'assets'], 'readwrite');
    tx.objectStore('drafts').delete(key);
    tx.objectStore('assets').delete(IDBKeyRange.bound(key + '|', key + '|￿'));
    return done(tx);
  }
  /* Resolves to null or { rev, project, selected, savedAt } with files re-registered. */
  async function load(key) {
    const tx = (await db()).transaction(['drafts', 'assets']);
    const record = await request(tx.objectStore('drafts').get(key));
    if (!record) return null;
    const blobs = {};
    for (const [url, hash] of Object.entries(record.files || {})) {
      blobs[url] = await request(tx.objectStore('assets').get(`${key}|${hash}`));
    }
    const fresh = {};
    for (const [url, stored] of Object.entries(blobs)) {
      if (!stored) continue;
      const blob = stored instanceof Blob ? stored : new Blob([stored.buffer], { type: stored.type || '' });
      fresh[url] = await adopt(blob);
    }
    const json = record.json.replace(/blob:[^"\\\s)]+/g, url => fresh[url] || url);
    return { rev: record.rev, project: JSON.parse(json), selected: record.selected, savedAt: record.savedAt };
  }
  global.SlideKitDrafts = { rev, save, remove, load };
})(window);
