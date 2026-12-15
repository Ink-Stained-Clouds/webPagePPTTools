/* Minimal SHA-256, PBKDF2-HMAC-SHA256 and AES-256-GCM in plain JavaScript.
   Used only when the browser has no crypto.subtle (pages opened over plain http), so encrypted
   speaker notes can still be unlocked. Produces the same bytes as Web Crypto, so files encrypted
   either way open either way. Not constant-time; it only protects notes at rest in a shared file. */
(function (root) {
  'use strict';
  /* ---------- SHA-256 ---------- */
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256(data) {
    const len = data.length, bitLen = len * 8;
    const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
    padded.set(data); padded[len] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 4, bitLen >>> 0); dv.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32));
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const W = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    H.forEach((v, i) => ov.setUint32(i * 4, v));
    return out;
  }
  function hmac(key, msg) {
    if (key.length > 64) key = sha256(key);
    const k = new Uint8Array(64); k.set(key);
    const ipad = k.map(b => b ^ 0x36), opad = k.map(b => b ^ 0x5c);
    const inner = new Uint8Array(64 + msg.length); inner.set(ipad); inner.set(msg, 64);
    const outer = new Uint8Array(96); outer.set(opad); outer.set(sha256(inner), 64);
    return sha256(outer);
  }
  function pbkdf2(password, salt, iterations, length) {
    const out = new Uint8Array(length);
    for (let block = 1, pos = 0; pos < length; block++) {
      const s = new Uint8Array(salt.length + 4); s.set(salt); new DataView(s.buffer).setUint32(salt.length, block);
      let u = hmac(password, s);
      const t = u.slice();
      for (let i = 1; i < iterations; i++) { u = hmac(password, u); for (let j = 0; j < 32; j++) t[j] ^= u[j]; }
      out.set(t.subarray(0, Math.min(32, length - pos)), pos);
      pos += 32;
    }
    return out;
  }

  /* ---------- AES-256 ---------- */
  const SBOX = new Uint8Array(256), INV = new Uint8Array(256);
  (() => {
    let p = 1, q = 1;
    do {
      p = p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0); p &= 0xff;
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
      const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
      SBOX[p] = (x ^ 0x63) & 0xff;
    } while (p !== 1);
    SBOX[0] = 0x63;
    for (let i = 0; i < 256; i++) INV[SBOX[i]] = i;
  })();
  const xt = b => ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 0xff;
  function expandKey(key) {
    const w = new Uint8Array(240); w.set(key);
    let rcon = 1;
    for (let i = 32; i < 240; i += 4) {
      let t = w.slice(i - 4, i);
      if (i % 32 === 0) { t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]; rcon = xt(rcon); }
      else if (i % 32 === 16) t = t.map(b => SBOX[b]);
      for (let j = 0; j < 4; j++) w[i + j] = w[i - 32 + j] ^ t[j];
    }
    return w;
  }
  function encryptBlock(w, input) {
    const s = input.slice();
    for (let i = 0; i < 16; i++) s[i] ^= w[i];
    for (let round = 1; round <= 14; round++) {
      for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      // ShiftRows
      let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[3]; s[3] = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = t;
      if (round < 14) for (let c = 0; c < 16; c += 4) {
        const [a0, a1, a2, a3] = [s[c], s[c + 1], s[c + 2], s[c + 3]], x = a0 ^ a1 ^ a2 ^ a3;
        s[c] ^= x ^ xt(a0 ^ a1); s[c + 1] ^= x ^ xt(a1 ^ a2); s[c + 2] ^= x ^ xt(a2 ^ a3); s[c + 3] ^= x ^ xt(a3 ^ a0);
      }
      for (let i = 0; i < 16; i++) s[i] ^= w[round * 16 + i];
    }
    return s;
  }
  /* ---------- GCM ---------- */
  function gmul(x, y) {
    const z = new Uint8Array(16), v = y.slice();
    for (let i = 0; i < 128; i++) {
      if (x[i >> 3] & (0x80 >> (i & 7))) for (let j = 0; j < 16; j++) z[j] ^= v[j];
      const lsb = v[15] & 1;
      for (let j = 15; j > 0; j--) v[j] = (v[j] >>> 1) | ((v[j - 1] & 1) << 7);
      v[0] >>>= 1;
      if (lsb) v[0] ^= 0xe1;
    }
    return z;
  }
  function ghash(h, data) {
    let y = new Uint8Array(16);
    for (let i = 0; i < data.length; i += 16) {
      const block = new Uint8Array(16); block.set(data.subarray(i, i + 16));
      for (let j = 0; j < 16; j++) y[j] ^= block[j];
      y = gmul(y, h);
    }
    return y;
  }
  function gcm(key, iv, data, decrypt) {
    const w = expandKey(key);
    const h = encryptBlock(w, new Uint8Array(16));
    const j0 = new Uint8Array(16); j0.set(iv); j0[15] = 1;
    const ctr = j0.slice();
    const inc = () => { for (let i = 15; i >= 12; i--) if (++ctr[i] & 0xff) break; else ctr[i] = 0; };
    const body = decrypt ? data.subarray(0, data.length - 16) : data;
    const out = new Uint8Array(body.length);
    for (let i = 0; i < body.length; i += 16) {
      inc();
      const ks = encryptBlock(w, ctr);
      for (let j = 0; j < 16 && i + j < body.length; j++) out[i + j] = body[i + j] ^ ks[j];
    }
    const cipher = decrypt ? body : out;
    const padded = new Uint8Array((Math.ceil(cipher.length / 16) * 16) + 16);
    padded.set(cipher);
    new DataView(padded.buffer).setUint32(padded.length - 4, cipher.length * 8);
    const s = ghash(h, padded), e = encryptBlock(w, j0);
    const tag = s.map((b, i) => b ^ e[i]);
    if (decrypt) {
      const given = data.subarray(data.length - 16);
      let diff = 0;
      for (let i = 0; i < 16; i++) diff |= given[i] ^ tag[i];
      if (diff) throw new Error('authentication failed');
      return out;
    }
    const result = new Uint8Array(out.length + 16); result.set(out); result.set(tag, out.length);
    return result;
  }

  /* A tiny subset of crypto.subtle: importKey('raw') → deriveKey(PBKDF2) → encrypt/decrypt(AES-GCM). */
  const subtle = {
    async importKey(format, data) { return { raw: new Uint8Array(data) }; },
    async deriveKey(params, base) { return { aes: pbkdf2(base.raw, new Uint8Array(params.salt), params.iterations, 32) }; },
    async encrypt(params, key, data) { return gcm(key.aes, new Uint8Array(params.iv), new Uint8Array(data), false).buffer; },
    async decrypt(params, key, data) { return gcm(key.aes, new Uint8Array(params.iv), new Uint8Array(data), true).buffer; },
  };
  root.SlideKitCryptoLite = { subtle, sha256, pbkdf2 };
})(typeof window !== 'undefined' ? window : globalThis);
