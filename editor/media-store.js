/* Large embedded files (images, video, audio, 3D models, fonts) live outside the project data.
   The open project refers to each one by a short blob: URL, so history snapshots, undo and
   re-rendering copy a few dozen characters instead of tens of megabytes. Only the Blob is kept
   (no base64 copy): a file picked from disk or sliced from a .pptx stays backed by the disk.

   SlideKitMedia.fromBlob(blob, type?)   register a Blob, get its blob: URL
   SlideKitMedia.intern(value)           replace big data: URLs inside value (in place) with blob: URLs
   SlideKitMedia.blobOf(url)             the Blob behind a registered URL (or null)
   SlideKitMedia.adoptUrls(value)        register blob: URLs made elsewhere (show window → editor)
   SlideKitMedia.toBlob(parts, type)     assemble a file from strings and { base64Of: Blob } parts,
                                         streamed so a 400 MB export never becomes one string
   SlideKitDrafts                        IndexedDB draft storage (each file stored once) */
(function (global) {
  'use strict';
  const MIN_CHARS = 8192;
  const byUrl = new Map(); // blob URL → { blob, id }
  let seq = 0;
  const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  function register(blob, id = newId(), url = null) {
    url ||= URL.createObjectURL(blob);
    byUrl.set(url, { blob, id });
    return url;
  }
  // Wrapping a Blob in a Blob only changes its type; the bytes are not copied.
  const typed = (blob, type) => type && blob.type !== type ? new Blob([blob], { type }) : blob;
  const fromBlob = (blob, type) => register(typed(blob, type));

  /* ---------------- base64 ---------------- */
  function bytesFromBase64(text) {
    if (Uint8Array.fromBase64) { try { return Uint8Array.fromBase64(text); } catch (_) { /* fall back */ } }
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function base64FromBytes(bytes) {
    if (bytes.toBase64) return bytes.toBase64();
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function decodeDataURL(data) {
    const comma = data.indexOf(',');
    if (comma < 0) throw new Error('bad data URL');
    const head = data.slice(5, comma);
    const mime = head.split(';')[0] || 'application/octet-stream';
    const bytes = /;base64$/i.test(head) ? bytesFromBase64(data.slice(comma + 1)) : new TextEncoder().encode(decodeURIComponent(data.slice(comma + 1)));
    return new Blob([bytes], { type: mime });
  }
  const isBig = v => typeof v === 'string' && v.length >= MIN_CHARS && v.startsWith('data:');

  /* Big data: URLs become blob: URLs. The same data URL twice in one call shares one file. */
  function intern(value) {
    const seen = new Map();
    const urlFor = data => {
      if (seen.has(data)) return seen.get(data);
      let url = data;
      try { url = register(decodeDataURL(data)); } catch (_) { /* leave unreadable data as it is */ }
      seen.set(data, url);
      return url;
    };
    (function walk(node) {
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          if (isBig(node[i])) node[i] = urlFor(node[i]);
          else if (node[i] && typeof node[i] === 'object') walk(node[i]);
        }
      } else if (node && typeof node === 'object') {
        for (const key of Object.keys(node)) {
          const v = node[key];
          if (isBig(v)) node[key] = urlFor(v);
          else if (v && typeof v === 'object') walk(v);
        }
      }
    })(value);
    return value;
  }

  const blobOf = url => byUrl.get(url)?.blob || null;
  const size = url => byUrl.get(url)?.blob.size ?? null;
  const has = url => byUrl.has(url);
  const BLOB_URL = /blob:[^"\\\s)]+/g;

  /* blob: URLs in a project that this page didn't create (the show window hands its media to
     the editor it turns into). Known Blobs come from window.__skMedia; others are fetched while
     their URL is still alive. Resolves once every URL is registered. */
  let adopting = Promise.resolve();
  function adoptUrls(value) {
    const handed = global.__skMedia instanceof Map ? global.__skMedia : null;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    const missing = [...new Set(text.match(BLOB_URL) || [])].filter(url => !byUrl.has(url));
    const jobs = missing.map(async url => {
      const blob = handed?.get(url) || await fetch(url).then(r => r.blob()).catch(() => null);
      if (blob) register(blob, undefined, url);
    });
    adopting = Promise.all([adopting, ...jobs]).then(() => { });
    return adopting;
  }
  const ready = () => adopting;

  /* ---------------- streamed files ---------------- */
  const CHUNK = 3 * 1024 * 1024; // a multiple of 3, so chunks encode independently
  function streamParts(parts) {
    const enc = new TextEncoder();
    let i = 0, blob = null, at = 0;
    return new ReadableStream({
      async pull(ctrl) {
        for (;;) {
          if (blob) {
            if (at < blob.size) {
              const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
              at += CHUNK;
              ctrl.enqueue(enc.encode(base64FromBytes(bytes)));
              return;
            }
            blob = null;
          }
          if (i >= parts.length) { ctrl.close(); return; }
          const part = parts[i++];
          if (typeof part === 'string') { if (part) { ctrl.enqueue(enc.encode(part)); return; } }
          else if (part?.base64Of) { blob = part.base64Of; at = 0; }
        }
      },
    });
  }
  async function toBlob(parts, type) {
    const blob = await new Response(streamParts(parts)).blob();
    return typed(blob, type);
  }
  /* Project JSON (which holds blob: URLs) as file parts, each URL becoming its data: URL. */
  function jsonParts(json) {
    const parts = [];
    let last = 0;
    for (const m of json.matchAll(/"(blob:[^"\\]+)"/g)) {
      const blob = blobOf(m[1]);
      if (!blob) continue;
      parts.push(json.slice(last, m.index), `"data:${blob.type || 'application/octet-stream'};base64,`, { base64Of: blob }, '"');
      last = m.index + m[0].length;
    }
    parts.push(json.slice(last));
    return parts;
  }
  // A blob: URL as a data: URL (small files; big ones go through toBlob).
  async function dataURLOf(url) {
    const blob = blobOf(url);
    if (!blob) return null;
    const text = await new Response(streamParts([`data:${blob.type || 'application/octet-stream'};base64,`, { base64Of: blob }])).text();
    return text;
  }
  // Each stored file needs a stable key across reloads; a draft re-registers files under it.
  const idOf = url => byUrl.get(url)?.id || null;

  /* The stored files a project text refers to. */
  function entries(json) {
    const out = new Map();
    for (const url of json.match(BLOB_URL) || []) {
      const entry = byUrl.get(url);
      if (entry && !out.has(url)) out.set(url, { url, hash: entry.id, blob: entry.blob });
    }
    return [...out.values()];
  }

  global.SlideKitMedia = { intern, fromBlob, blobOf, size, has, idOf, adoptUrls, ready, toBlob, jsonParts, dataURLOf, entries, register, bytesFromBase64, MIN_CHARS };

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

  // Big drafts: ask the browser to keep the storage (so it is not cleared under pressure).
  let persistAsked = false;
  async function askPersist(bytes) {
    if (persistAsked || bytes < 50 * 1024 * 1024 || !navigator.storage?.persist) return;
    persistAsked = true;
    try { if (!(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (_) { }
  }
  /* Free space the browser will give this page, in bytes (null if unknown). */
  async function freeSpace() {
    try { const { quota, usage } = await navigator.storage.estimate(); return Math.max(0, quota - usage); } catch (_) { return null; }
  }

  // Blobs are stored as they are (Chrome and Firefox keep them on disk, no copy in memory).
  // WebKit refuses Blob values on some pages: those files are stored as { type, buffer } instead.
  let blobsWork = true;
  async function putAsset(id, blob) {
    if (blobsWork) {
      try {
        const tx = (await db()).transaction('assets', 'readwrite');
        tx.objectStore('assets').put(blob, id);
        await done(tx);
        return;
      } catch (err) {
        if (err?.name === 'QuotaExceededError') throw err;
        blobsWork = false;
      }
    }
    const value = { type: blob.type, buffer: await blob.arrayBuffer() };
    const tx = (await db()).transaction('assets', 'readwrite');
    tx.objectStore('assets').put(value, id);
    await done(tx);
  }

  async function rev(key) {
    const tx = (await db()).transaction('drafts');
    const record = await request(tx.objectStore('drafts').get(key));
    return record?.rev ?? null;
  }
  /* record: { rev, json, selected, savedAt }; files: SlideKitMedia.entries(record.json).
     Files already stored are skipped; new ones are written one per transaction. */
  async function save(key, record, files) {
    const read = (await db()).transaction('assets');
    const stored = await Promise.all(files.map(f => request(read.objectStore('assets').count(`${key}|${f.hash}`))));
    const fresh = files.filter((_, i) => !stored[i]);
    const need = fresh.reduce((n, f) => n + f.blob.size, 0);
    if (need) {
      await askPersist(need);
      const free = await freeSpace();
      if (free != null && need > free) {
        const err = new Error('quota');
        err.name = 'QuotaExceededError';
        err.need = need;
        err.free = free;
        throw err;
      }
    }
    for (const f of fresh) await putAsset(`${key}|${f.hash}`, f.blob);
    const tx = (await db()).transaction(['drafts', 'assets'], 'readwrite');
    const keep = new Set(files.map(f => `${key}|${f.hash}`));
    tx.objectStore('assets').openCursor(IDBKeyRange.bound(key + '|', key + '|\uffff')).onsuccess = e => {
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
    tx.objectStore('assets').delete(IDBKeyRange.bound(key + '|', key + '|\uffff'));
    return done(tx);
  }
  /* Resolves to null or { rev, project, selected, savedAt } with files re-registered under
     their stored keys (so the next save does not write them again). */
  async function load(key) {
    const tx = (await db()).transaction(['drafts', 'assets']);
    const record = await request(tx.objectStore('drafts').get(key));
    if (!record) return null;
    const stored = {};
    for (const [url, hash] of Object.entries(record.files || {})) {
      stored[url] = { hash, value: await request(tx.objectStore('assets').get(`${key}|${hash}`)) };
    }
    const fresh = {};
    for (const [url, { hash, value }] of Object.entries(stored)) {
      if (!value) continue;
      const blob = value instanceof Blob ? value : new Blob([value.buffer], { type: value.type || '' });
      fresh[url] = register(blob, hash);
    }
    const json = record.json.replace(BLOB_URL, url => fresh[url] || url);
    return { rev: record.rev, project: JSON.parse(json), selected: record.selected, savedAt: record.savedAt };
  }
  global.SlideKitDrafts = { rev, save, remove, load, freeSpace };
})(window);
