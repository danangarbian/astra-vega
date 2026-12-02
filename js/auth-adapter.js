/**
 * AstraAuthAdapter — SSO-Ready Authentication Adapter for VEGA Web Portal.
 *
 * Byte-for-byte PBKDF2-SHA256 parity (100,000 iterations) with LYRA auth_directory.json.
 * SECURITY: Never embeds password hints, raw passwords, or NUPTK values in code.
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

export async function deriveUserHash(nuptk, directorySalt, iterations = DEFAULT_ITERATIONS) {
  return pbkdf2Sha256Hex(String(nuptk).trim(), String(directorySalt), iterations);
}

export async function deriveVerifierHash(
  nuptk,
  password,
  directorySalt,
  userSalt,
  iterations = DEFAULT_ITERATIONS
) {
  const cleanNuptk = String(nuptk).trim();
  return pbkdf2Sha256Hex(`${cleanNuptk}:${password}`, `${directorySalt}:${userSalt}`, iterations);
}

export async function verifyAgainstDirectory(directoryPayload, usernameNuptk, password) {
  const nuptk = String(usernameNuptk ?? "").trim();
  const pwd = String(password ?? "");
  if (!nuptk || !pwd) {
    return { ok: false, error: "Username (NUPTK) dan kata sandi wajib diisi." };
  }
  if (!directoryPayload || !Array.isArray(directoryPayload.entries) || !directoryPayload.salt) {
    return { ok: false, error: "Format direktori autentikasi tidak valid." };
  }

  const iterations = Number(directoryPayload.iterations) || DEFAULT_ITERATIONS;
  const userHash = await deriveUserHash(nuptk, directoryPayload.salt, iterations);
  const entry = directoryPayload.entries.find((item) => constantTimeEqualHex(item.user_hash, userHash));

  if (!entry) {
    return { ok: false, error: "NUPTK atau kata sandi tidak sesuai." };
  }

  const candidateVerifier = await deriveVerifierHash(
    nuptk,
    pwd,
    directoryPayload.salt,
    entry.user_salt,
    iterations
  );
  if (!constantTimeEqualHex(candidateVerifier, entry.verifier_hash)) {
    return { ok: false, error: "NUPTK atau kata sandi tidak sesuai." };
  }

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
    const matched = matchSessionToAuthor(this.getSession(), authorsIndex);
    return Boolean(matched && matched.key === authorKey);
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
