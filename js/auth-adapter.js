/**
 * AstraAuthAdapter — SSO-Ready Authentication Adapter for VEGA Web Portal.
 *
 * Byte-for-byte PBKDF2-SHA256 parity (100,000 iterations) with LYRA auth_directory.json (schema 1.0 & 1.1).
 * SECURITY: Never embeds password hints, raw passwords, NIDN, or NUPTK values in code.
 */

const DEFAULT_ITERATIONS = 100_000;
const textEncoder = new TextEncoder();

function getSubtleCrypto() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API (crypto.subtle) tidak tersedia pada konteks browser ini.");
  }
  return subtle;
}

function bytesToHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function constantTimeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function pbkdf2Sha256Hex(secretMaterial, saltMaterial, iterations = DEFAULT_ITERATIONS) {
  const subtle = getSubtleCrypto();
  const keyMaterial = await subtle.importKey(
    "raw",
    textEncoder.encode(secretMaterial),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: textEncoder.encode(saltMaterial),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return bytesToHex(derivedBits);
}

export function normalizeAuthIdentifier(username) {
  return String(username ?? "").trim().replace(/[\s-]+/g, "");
}

export async function deriveUserHash(identifier, directorySalt, iterations = DEFAULT_ITERATIONS) {
  return pbkdf2Sha256Hex(normalizeAuthIdentifier(identifier), String(directorySalt), iterations);
}

export async function deriveVerifierHash(
  identifier,
  password,
  directorySalt,
  userSalt,
  iterations = DEFAULT_ITERATIONS
) {
  const cleanId = normalizeAuthIdentifier(identifier);
  return pbkdf2Sha256Hex(`${cleanId}:${password}`, `${directorySalt}:${userSalt}`, iterations);
}

export async function verifyAgainstDirectory(directoryPayload, usernameInput, password) {
  const identifier = normalizeAuthIdentifier(usernameInput);
  const pwd = String(password ?? "");
  if (!identifier || !pwd) {
    return { ok: false, error: "NIDN / NUPTK / Username admin_lp2m dan kata sandi wajib diisi." };
  }
  if (!directoryPayload || !Array.isArray(directoryPayload.entries) || !directoryPayload.salt) {
    return { ok: false, error: "Format direktori autentikasi tidak valid." };
  }

  const rootSalt = String(directoryPayload.salt);
  const rootIterations = Number(directoryPayload.iterations) || DEFAULT_ITERATIONS;
  const userHashCache = new Map();

  async function getUserHash(salt, iterations) {
    const cacheKey = `${iterations}:${salt}`;
    if (!userHashCache.has(cacheKey)) {
      userHashCache.set(cacheKey, await deriveUserHash(identifier, salt, iterations));
    }
    return userHashCache.get(cacheKey);
  }

  let matched = null;
  for (const item of directoryPayload.entries) {
    if (!item || typeof item !== "object") continue;
    const itemSalt = String(item.directory_salt || rootSalt);
    const itemIterations = Number(item.iterations || rootIterations) || DEFAULT_ITERATIONS;
    const targetHash = await getUserHash(itemSalt, itemIterations);

    if (typeof item.user_hash === "string" && constantTimeEqualHex(item.user_hash, targetHash)) {
      matched = { entry: item, cred: item, salt: itemSalt, iterations: itemIterations };
      break;
    }

    if (Array.isArray(item.alt_credentials)) {
      const altMatch = item.alt_credentials.find(
        (alt) => alt && typeof alt.user_hash === "string" && constantTimeEqualHex(alt.user_hash, targetHash)
      );
      if (altMatch) {
        matched = { entry: item, cred: altMatch, salt: itemSalt, iterations: itemIterations };
        break;
      }
    }
  }

  if (!matched || !matched.cred.user_salt || !matched.cred.verifier_hash) {
    return { ok: false, error: "NIDN / NUPTK / Username admin_lp2m atau kata sandi tidak sesuai." };
  }

  const candidateVerifier = await deriveVerifierHash(
    identifier,
    pwd,
    matched.salt,
    matched.cred.user_salt,
    matched.iterations
  );
  if (!constantTimeEqualHex(candidateVerifier, matched.cred.verifier_hash)) {
    return { ok: false, error: "NIDN / NUPTK / Username admin_lp2m atau kata sandi tidak sesuai." };
  }

  const { entry } = matched;
  return {
    ok: true,
    profile: {
      user_hash: entry.user_hash,
      name: entry.name || "Dosen ITB Asia",
      prodi: entry.prodi || "",
      fakultas: entry.fakultas || "",
      role: entry.role || "lecturer",
    },
  };
}

export function matchSessionToAuthor(session, authorsIndex) {
  if (!session || !Array.isArray(authorsIndex)) return null;
  if (session.lecturer_key) {
    const byKey = authorsIndex.find((a) => a.key && a.key === session.lecturer_key);
    if (byKey) return byKey;
  }
  if (session.sinta_id) {
    const bySinta = authorsIndex.find((a) => a.sinta_id && a.sinta_id === session.sinta_id);
    if (bySinta) return bySinta;
  }
  if (session.user_hash) {
    const byHash = authorsIndex.find((a) => a.user_hash && a.user_hash === session.user_hash);
    if (byHash) return byHash;
  }
  const sName = String(session.name || "").trim().toLowerCase();
  if (!sName) return null;
  return (
    authorsIndex.find((a) => String(a.display_name || "").trim().toLowerCase() === sName) ||
    authorsIndex.find((a) => String(a.name || "").trim().toLowerCase() === sName) ||
    null
  );
}

export class AstraAuthAdapter {
  constructor({
    mode = "local_hash",
    directoryUrl = "data/auth_directory.json",
    ssoEndpoint = null,
    storageKey = "vega_astra_session_v1",
  } = {}) {
    this.mode = mode;
    this.directoryUrl = directoryUrl;
    this.ssoEndpoint = ssoEndpoint;
    this.storageKey = storageKey;
    this._directoryCache = null;
    this._memorySession = null;
  }

  _readStorage() {
    if (!globalThis.sessionStorage) {
      return this._memorySession;
    }
    try {
      const raw = globalThis.sessionStorage.getItem(this.storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return this._memorySession;
    }
  }

  _writeStorage(session) {
    this._memorySession = session;
    try {
      if (session) {
        globalThis.sessionStorage?.setItem(this.storageKey, JSON.stringify(session));
      } else {
        globalThis.sessionStorage?.removeItem(this.storageKey);
      }
    } catch {
      // Fallback to in-memory session when storage is restricted
    }
  }

  getSession() {
    return this._readStorage();
  }

  isAuthenticated() {
    const sess = this.getSession();
    return Boolean(sess && (sess.role === "lecturer" || sess.role === "admin_lp2m") && sess.name);
  }

  isAdmin() {
    const sess = this.getSession();
    return Boolean(sess && sess.role === "admin_lp2m");
  }

  canEditAuthor(authorKey, authorsIndex) {
    if (!this.isAuthenticated()) return false;
    if (this.isAdmin()) return true;
    const sess = this.getSession();
    if (sess?.lecturer_key && sess.lecturer_key === authorKey) return true;
    if (sess?.sinta_id && sess.sinta_id === authorKey) return true;
    const matched = matchSessionToAuthor(sess, authorsIndex);
    return Boolean(
      matched &&
        (matched.key === authorKey || (matched.sinta_id && matched.sinta_id === authorKey))
    );
  }

  async _loadDirectory() {
    if (this._directoryCache) {
      return this._directoryCache;
    }
    const resp = await fetch(this.directoryUrl, { cache: "no-store" });
    if (!resp.ok) {
      throw new Error(`Gagal memuat direktori autentikasi (HTTP ${resp.status}).`);
    }
    this._directoryCache = await resp.json();
    return this._directoryCache;
  }

  async login(usernameNuptk, password) {
    if (this.mode === "astra_sso") {
      if (!this.ssoEndpoint) {
        return { ok: false, error: "Endpoint SSO ASTRA belum dikonfigurasi." };
      }
      const resp = await fetch(this.ssoEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "include",
        body: JSON.stringify({ username: usernameNuptk, password }),
      });
      if (!resp.ok) {
        return { ok: false, error: `SSO gagal (HTTP ${resp.status}).` };
      }
      const data = await resp.json();
      const session = {
        mode: "astra_sso",
        user_hash: data.user_hash || "",
        name: data.name || "Dosen ITB Asia",
        prodi: data.prodi || "",
        fakultas: data.fakultas || "",
        role: "lecturer",
        authenticatedAt: new Date().toISOString(),
      };
      this._writeStorage(session);
      return { ok: true, session };
    }

    const directory = await this._loadDirectory();
    const res = await verifyAgainstDirectory(directory, usernameNuptk, password);
    if (!res.ok) {
      return res;
    }
    const session = {
      mode: "local_hash",
      ...res.profile,
      authenticatedAt: new Date().toISOString(),
    };
    this._writeStorage(session);
    return { ok: true, session };
  }

  logout() {
    this._writeStorage(null);
  }
}
