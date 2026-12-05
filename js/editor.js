/**
 * VEGA Web Editor State & Overrides Manager (Lecturer Self-Edit + Admin LP2M Global Overrides).
 */

import { escapeHtml, iconSvg } from "./utils.js";

const LECTURER_EDIT_PREFIX = "vega_web_edits_v1_";
const ADMIN_DRAFT_KEY = "vega_admin_draft_v1";

function emptyAuthorSlot() {
  return {
    profile: {},
    books_added: [],
    books_edited: {},
    books_deleted: [],
    iprs_added: [],
    iprs_edited: {},
    iprs_deleted: [],
  };
}

export function loadLecturerEdits(authorKey) {
  try {
    const raw = globalThis.localStorage?.getItem(`${LECTURER_EDIT_PREFIX}${authorKey}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLecturerEdits(authorKey, slot) {
  try {
    globalThis.localStorage?.setItem(`${LECTURER_EDIT_PREFIX}${authorKey}`, JSON.stringify(slot));
  } catch {
    // ignore
  }
}

export function clearLecturerEdits(authorKey) {
  try {
    globalThis.localStorage?.removeItem(`${LECTURER_EDIT_PREFIX}${authorKey}`);
  } catch {
    // ignore
  }
}

export function loadAdminDraft() {
  try {
    const raw = globalThis.localStorage?.getItem(ADMIN_DRAFT_KEY);
    return raw ? JSON.parse(raw) : { schema_version: "1.0", updated_at: null, authors: {} };
  } catch {
    return { schema_version: "1.0", updated_at: null, authors: {} };
  }
}

export function saveAdminDraft(draft) {
  try {
    draft.updated_at = new Date().toISOString();
    globalThis.localStorage?.setItem(ADMIN_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

export function clearAdminDraft() {
  try {
    globalThis.localStorage?.removeItem(ADMIN_DRAFT_KEY);
  } catch {
    // ignore
  }
}

function applySlotToList(items, slot, prefix) {
  const deleted = new Set(slot?.[`${prefix}_deleted`] || []);
  const edited = slot?.[`${prefix}_edited`] || {};
  const added = slot?.[`${prefix}_added`] || [];
  const out = [];
  (items || []).forEach((it, idx) => {
    const id = String(it.id || `${prefix}_${idx + 1}`);
    if (deleted.has(id)) return;
    const rec = { ...it, id };
    if (edited[id] && typeof edited[id] === "object") {
      Object.assign(rec, edited[id], { id, source: "local_edited" });
    }
    out.push(rec);
  });
  for (const addIt of added) {
    if (addIt && addIt.title) {
      out.unshift({ ...addIt });
    }
  }
  return out;
}

function hasSlotEdits(slot) {
  if (!slot) return false;
  return Boolean(
    Object.keys(slot.profile || {}).length ||
    slot.books_added?.length ||
    Object.keys(slot.books_edited || {}).length ||
    slot.books_deleted?.length ||
    slot.iprs_added?.length ||
    Object.keys(slot.iprs_edited || {}).length ||
    slot.iprs_deleted?.length
  );
}

export function applyEditsToAuthor(authorData, authorKey, isAdmin = false) {
  const adminDraft = loadAdminDraft();
  const adminSlot = adminDraft.authors?.[authorKey] || null;
  const lecSlot = loadLecturerEdits(authorKey);

  const hasLocalEdits = Boolean(hasSlotEdits(lecSlot) || (isAdmin && hasSlotEdits(adminSlot)));

  if (!lecSlot && !adminSlot) {
    return { data: authorData, hasLocalEdits: false, hasLecturerSubmission: false };
  }

  const clone = structuredClone(authorData);
  for (const slot of [lecSlot, adminSlot]) {
    if (!slot) continue;
    if (slot.profile && typeof slot.profile === "object") {
      Object.assign(clone.profile, slot.profile);
      if (slot.profile.status_dosen !== undefined) {
        clone.profile.active = String(slot.profile.status_dosen).toLowerCase() === "aktif";
      }
    }
    clone.books = applySlotToList(clone.books, slot, "books");
    clone.iprs = applySlotToList(clone.iprs, slot, "iprs");
  }
  clone.dashboard.counts.books = (clone.books || []).length;
  clone.dashboard.counts.iprs = (clone.iprs || []).length;

  return {
    data: clone,
    hasLocalEdits,
    hasLecturerSubmission: Boolean(lecSlot),
  };
}

export function applyAdminDraftToIndex(authorsIndex) {
  const adminDraft = loadAdminDraft();
  return (authorsIndex || []).map((a) => {
    const slot = adminDraft.authors?.[a.key];
    if (!slot?.profile) return a;
    const merged = { ...a, ...slot.profile };
    if (slot.profile.status_dosen !== undefined) {
      merged.active = String(slot.profile.status_dosen).toLowerCase() === "aktif";
    }
    return merged;
  });
}

function getTargetSlot(authorKey, asAdmin) {
  if (asAdmin) {
    const draft = loadAdminDraft();
    draft.authors[authorKey] = draft.authors[authorKey] || emptyAuthorSlot();
    return { container: draft, slot: draft.authors[authorKey], save: () => saveAdminDraft(draft) };
  }
  const slot = loadLecturerEdits(authorKey) || emptyAuthorSlot();
  return { container: slot, slot, save: () => saveLecturerEdits(authorKey, slot) };
}

export function upsertBookEdit(authorKey, bookPayload, existingId = "", asAdmin = false) {
  const { slot, save } = getTargetSlot(authorKey, asAdmin);
  const clean = {
    id: existingId || `book_local_${Date.now()}`,
    source: asAdmin ? "admin_lp2m" : "lecturer_local",
    title: String(bookPayload.title || "").trim(),
    category: String(bookPayload.category || "Buku Ajar").trim(),
    authors: String(bookPayload.authors || "").trim(),
    isbn: String(bookPayload.isbn || "").trim(),
    publisher: String(bookPayload.publisher || "").trim(),
    year: bookPayload.year ? Number(bookPayload.year) : null,
    url: String(bookPayload.url || "").trim(),
  };

  if (!existingId) {
    slot.books_added = slot.books_added || [];
    slot.books_added.unshift(clean);
  } else {
    const addedIdx = (slot.books_added || []).findIndex((b) => b.id === existingId);
    if (addedIdx >= 0) {
      slot.books_added[addedIdx] = clean;
    } else {
      slot.books_edited = slot.books_edited || {};
      slot.books_edited[existingId] = clean;
    }
  }
  save();
  return clean;
}

export function deleteBookEdit(authorKey, bookId, asAdmin = false) {
  const { slot, save } = getTargetSlot(authorKey, asAdmin);
  const addedIdx = (slot.books_added || []).findIndex((b) => b.id === bookId);
  if (addedIdx >= 0) {
    slot.books_added.splice(addedIdx, 1);
  } else {
    slot.books_deleted = slot.books_deleted || [];
    if (!slot.books_deleted.includes(bookId)) slot.books_deleted.push(bookId);
  }
  save();
}

export function upsertIprEdit(authorKey, iprPayload, existingId = "", asAdmin = false) {
  const { slot, save } = getTargetSlot(authorKey, asAdmin);
  const clean = {
    id: existingId || `ipr_local_${Date.now()}`,
    source: asAdmin ? "admin_lp2m" : "lecturer_local",
    title: String(iprPayload.title || "").trim(),
    ip_type: String(iprPayload.ip_type || "Hak Cipta").trim(),
    application_number: String(iprPayload.application_number || "").trim(),
    inventor: String(iprPayload.inventor || "").trim(),
    institution: String(iprPayload.institution || "Institut Teknologi dan Bisnis Asia Malang").trim(),
    year: iprPayload.year ? Number(iprPayload.year) : null,
    status: String(iprPayload.status || "Granted").trim(),
    url: String(iprPayload.url || "").trim(),
  };

  if (!existingId) {
    slot.iprs_added = slot.iprs_added || [];
    slot.iprs_added.unshift(clean);
  } else {
    const addedIdx = (slot.iprs_added || []).findIndex((i) => i.id === existingId);
    if (addedIdx >= 0) {
      slot.iprs_added[addedIdx] = clean;
    } else {
      slot.iprs_edited = slot.iprs_edited || {};
      slot.iprs_edited[existingId] = clean;
    }
  }
  save();
  return clean;
}

export const saveIprEdit = upsertIprEdit;

export function deleteIprEdit(authorKey, iprId, asAdmin = false) {
  const { slot, save } = getTargetSlot(authorKey, asAdmin);
  const addedIdx = (slot.iprs_added || []).findIndex((i) => i.id === iprId);
  if (addedIdx >= 0) {
    slot.iprs_added.splice(addedIdx, 1);
  } else {
    slot.iprs_deleted = slot.iprs_deleted || [];
    if (!slot.iprs_deleted.includes(iprId)) slot.iprs_deleted.push(iprId);
  }
  save();
}

export function saveProfileEdit(authorKey, profilePatch, asAdmin = false) {
  const { slot, save } = getTargetSlot(authorKey, asAdmin);
  slot.profile = slot.profile || {};
  const allowed = [
    "display_name", "jabfung", "pendidikan", "status_dosen", "subjects",
    "scopus_id", "gscholar_id", "garuda_id", "wos_id", "orcid", "verified",
  ];
  for (const k of allowed) {
    if (profilePatch[k] !== undefined) {
      slot.profile[k] = profilePatch[k];
    }
  }
  if (profilePatch.status_dosen !== undefined) {
    slot.profile.active = String(profilePatch.status_dosen).toLowerCase() === "aktif";
    slot.profile.status_source = asAdmin
      ? String(profilePatch.status_source || "Terverifikasi PDDikti (Admin LP2M)")
      : "Pengajuan Lokal Dosen (Menunggu LP2M)";
  }
  save();
  return slot.profile;
}

export function buildLecturerUpdateSubmission(authorKey, authorProfile) {
  const lecSlot = loadLecturerEdits(authorKey) || emptyAuthorSlot();
  return {
    schema_version: "1.0",
    kind: "vega_lecturer_update_submission",
    submitted_at: new Date().toISOString(),
    author_key: authorKey,
    display_name: authorProfile?.display_name || authorProfile?.name || authorKey,
    nidn: authorProfile?.nidn || "",
    sinta_id: authorProfile?.sinta_id || "",
    changes: lecSlot,
  };
}

export function mergeLecturerSubmissionIntoAdminDraft(submission) {
  if (!submission || submission.kind !== "vega_lecturer_update_submission" || !submission.author_key || !submission.changes) {
    throw new Error("Format file pengajuan update dosen tidak valid.");
  }
  const ak = String(submission.author_key);
  const draft = loadAdminDraft();
  const cur = draft.authors[ak] || emptyAuthorSlot();
  const inc = submission.changes;

  if (inc.profile && typeof inc.profile === "object") {
    cur.profile = { ...cur.profile, ...inc.profile };
    if (cur.profile.status_dosen !== undefined) {
      cur.profile.active = String(cur.profile.status_dosen).toLowerCase() === "aktif";
      cur.profile.status_source = "Disetujui Admin LP2M";
    }
  }
  for (const b of inc.books_added || []) {
    if (!cur.books_added.some((x) => x.id === b.id)) cur.books_added.push(b);
  }
  cur.books_edited = { ...cur.books_edited, ...(inc.books_edited || {}) };
  for (const d of inc.books_deleted || []) {
    if (!cur.books_deleted.includes(d)) cur.books_deleted.push(d);
  }
  for (const ip of inc.iprs_added || []) {
    if (!cur.iprs_added.some((x) => x.id === ip.id)) cur.iprs_added.push(ip);
  }
  cur.iprs_edited = { ...cur.iprs_edited, ...(inc.iprs_edited || {}) };
  for (const d of inc.iprs_deleted || []) {
    if (!cur.iprs_deleted.includes(d)) cur.iprs_deleted.push(d);
  }
  draft.authors[ak] = cur;
  saveAdminDraft(draft);
  return ak;
}

export const buildLecturerSubmissionPayload = buildLecturerUpdateSubmission;
export const importLecturerSubmission = mergeLecturerSubmissionIntoAdminDraft;

export function importPddiktiTextIntoAdminDraft(rawText, authorsIndex) {
  const text = String(rawText || "").trim();
  if (!text) throw new Error("Berkas ekspor PDDikti/Neo Feeder kosong.");

  const byNidn = new Map();
  const byName = new Map();
  for (const a of authorsIndex || []) {
    if (a.nidn) byNidn.set(String(a.nidn).trim(), a);
    if (a.name) byName.set(String(a.name).trim().toLowerCase(), a);
  }

  let records = [];
  if (text.startsWith("[") || text.startsWith("{")) {
    const parsed = JSON.parse(text);
    records = Array.isArray(parsed) ? parsed : (parsed.data || parsed.rows || []);
  } else {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error("CSV minimal memiliki baris header dan 1 baris data.");
    const delim = lines[0].includes(";") ? ";" : ",";
    const headers = lines[0].split(delim).map((h) => h.trim().replace(/^"|"$/g, "").toUpperCase());
    for (let i = 1; i < lines.length; i += 1) {
      const vals = lines[i].split(delim).map((v) => v.trim().replace(/^"|"$/g, ""));
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = vals[idx] || ""; });
      records.push(obj);
    }
  }

  const draft = loadAdminDraft();
  let matched = 0;
  for (const r of records) {
    const up = {};
    for (const [k, v] of Object.entries(r)) up[k.toUpperCase()] = String(v ?? "").trim();
    const nidn = up.NIDN || up["NIDN/NUP"] || "";
    const nama = up.NAMA || up["NAMA DOSEN"] || up.NAMA_DOSEN || "";
    const lec = (nidn && byNidn.get(nidn)) || (nama && byName.get(nama.toLowerCase()));
    if (!lec) continue;

    matched += 1;
    const slot = draft.authors[lec.key] || emptyAuthorSlot();
    const status = up.STATUS || up["STATUS KEAKTIFAN"] || up.STATUS_DOSEN || "";
    const pend = up.PENDIDIKAN || up["PENDIDIKAN TERAKHIR"] || up.JENJANG || "";
    const jab = up["JABATAN FUNGSIONAL"] || up.JABFUNG || "";
    if (status) {
      slot.profile.status_dosen = status;
      slot.profile.active = status.toLowerCase() === "aktif";
    }
    if (pend) slot.profile.pendidikan = pend.toUpperCase();
    if (jab) slot.profile.jabfung = jab;
    slot.profile.status_source = "Terverifikasi PDDikti (Neo Feeder)";
    draft.authors[lec.key] = slot;
  }
  saveAdminDraft(draft);
  return { matched, totalRows: records.length };
}

export function buildMergedAdminOverrides(baseOverrides = { authors: {} }) {
  const draft = loadAdminDraft();
  const out = {
    schema_version: "1.0",
    updated_at: new Date().toISOString(),
    authors: structuredClone(baseOverrides?.authors || {}),
  };
  for (const [ak, slot] of Object.entries(draft.authors || {})) {
    const cur = out.authors[ak] || emptyAuthorSlot();
    cur.profile = { ...(cur.profile || {}), ...(slot.profile || {}) };
    cur.books_added = [...(cur.books_added || []), ...(slot.books_added || [])];
    cur.books_edited = { ...(cur.books_edited || {}), ...(slot.books_edited || {}) };
    cur.books_deleted = [...new Set([...(cur.books_deleted || []), ...(slot.books_deleted || [])])];
    cur.iprs_added = [...(cur.iprs_added || []), ...(slot.iprs_added || [])];
    cur.iprs_edited = { ...(cur.iprs_edited || {}), ...(slot.iprs_edited || {}) };
    cur.iprs_deleted = [...new Set([...(cur.iprs_deleted || []), ...(slot.iprs_deleted || [])])];
    out.authors[ak] = cur;
  }
  return out;
}

export function renderBookModalForm(book = null) {
  const b = book || {};
  const cats = ["Buku Ajar", "Buku Referensi", "Buku Monograf", "Lainnya"];
  return `
    <form id="form-edit-book" data-edit-id="${escapeHtml(b.id || "")}" novalidate>
      <div class="form-grid">
        <div class="form-field full">
          <label for="ed-book-title">Judul Buku *</label>
          <input id="ed-book-title" class="input" required aria-describedby="err-ed-book-title" value="${escapeHtml(b.title || "")}" />
          <div class="field-error hidden" id="err-ed-book-title" role="alert"></div>
        </div>
        <div class="form-field">
          <label for="ed-book-cat">Kategori</label>
          <select id="ed-book-cat" class="select">
            ${cats.map((c) => `<option value="${escapeHtml(c)}" ${b.category === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
          </select>
        </div>
        <div class="form-field">
          <label for="ed-book-year">Tahun Terbit</label>
          <input id="ed-book-year" class="input" type="number" min="1990" max="2035" aria-describedby="err-ed-book-year" value="${escapeHtml(b.year || "")}" />
          <div class="field-error hidden" id="err-ed-book-year" role="alert"></div>
        </div>
        <div class="form-field full">
          <label for="ed-book-authors">Penulis (pisahkan titik koma)</label>
          <input id="ed-book-authors" class="input" value="${escapeHtml(b.authors || "")}" />
        </div>
        <div class="form-field">
          <label for="ed-book-isbn">ISBN</label>
          <input id="ed-book-isbn" class="input" value="${escapeHtml(b.isbn || "")}" />
        </div>
        <div class="form-field">
          <label for="ed-book-pub">Penerbit</label>
          <input id="ed-book-pub" class="input" value="${escapeHtml(b.publisher || "")}" />
        </div>
        <div class="form-field full">
          <label for="ed-book-url">Tautan Bukti / Google Drive (opsional)</label>
          <input id="ed-book-url" class="input" type="url" placeholder="https://..." aria-describedby="err-ed-book-url" value="${escapeHtml(b.url || "")}" />
          <div class="field-error hidden" id="err-ed-book-url" role="alert"></div>
        </div>
      </div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;gap:8px;">
        <button type="submit" class="btn btn-primary">${iconSvg("save", 15)} Simpan Buku</button>
      </div>
    </form>
  `;
}

export function renderIprModalForm(ipr = null) {
  const ip = ipr || {};
  const types = ["Hak Cipta", "Paten", "Paten Sederhana", "Desain Industri", "Merek", "Lainnya"];
  return `
    <form id="form-edit-ipr" data-edit-id="${escapeHtml(ip.id || "")}" novalidate>
      <div class="form-grid">
        <div class="form-field full">
          <label for="ed-ipr-title">Judul HKI / Paten / Hak Cipta *</label>
          <input id="ed-ipr-title" class="input" required aria-describedby="err-ed-ipr-title" value="${escapeHtml(ip.title || "")}" />
          <div class="field-error hidden" id="err-ed-ipr-title" role="alert"></div>
        </div>
        <div class="form-field">
          <label for="ed-ipr-type">Jenis HKI</label>
          <select id="ed-ipr-type" class="select">
            ${types.map((t) => `<option value="${escapeHtml(t)}" ${ip.ip_type === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
          </select>
        </div>
        <div class="form-field">
          <label for="ed-ipr-no">Nomor Permohonan / Sertifikat</label>
          <input id="ed-ipr-no" class="input" value="${escapeHtml(ip.application_number || "")}" />
        </div>
        <div class="form-field">
          <label for="ed-ipr-year">Tahun</label>
          <input id="ed-ipr-year" class="input" type="number" min="1990" max="2035" aria-describedby="err-ed-ipr-year" value="${escapeHtml(ip.year || "")}" />
          <div class="field-error hidden" id="err-ed-ipr-year" role="alert"></div>
        </div>
        <div class="form-field">
          <label for="ed-ipr-status">Status</label>
          <input id="ed-ipr-status" class="input" value="${escapeHtml(ip.status || "Granted")}" />
        </div>
        <div class="form-field full">
          <label for="ed-ipr-inv">Inventor</label>
          <input id="ed-ipr-inv" class="input" value="${escapeHtml(ip.inventor || "")}" />
        </div>
        <div class="form-field full">
          <label for="ed-ipr-url">Tautan Bukti / Sertifikat (opsional)</label>
          <input id="ed-ipr-url" class="input" type="url" placeholder="https://..." aria-describedby="err-ed-ipr-url" value="${escapeHtml(ip.url || "")}" />
          <div class="field-error hidden" id="err-ed-ipr-url" role="alert"></div>
        </div>
      </div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;gap:8px;">
        <button type="submit" class="btn btn-primary">${iconSvg("save", 15)} Simpan HKI</button>
      </div>
    </form>
  `;
}

export function renderProfileModalForm(profile, isAdmin = false) {
  const p = profile || {};
  const statuses = ["Aktif", "Tugas Belajar", "Ijin Belajar", "Cuti", "Tidak Aktif"];
  const jabfungs = ["Profesor", "Lektor Kepala", "Lektor", "Asisten Ahli", "Tenaga Pengajar", "(menunggu SK LK)", "(menunggu SK Lektor)", "(menunggu SK AA)"];
  return `
    <form id="form-edit-profile" novalidate>
      <div class="form-grid">
        <div class="form-field full">
          <label for="ed-prof-disp">Nama Lengkap &amp; Gelar *</label>
          <input id="ed-prof-disp" class="input" required aria-describedby="err-ed-prof-disp" value="${escapeHtml(p.display_name || p.name || "")}" />
          <div class="field-error hidden" id="err-ed-prof-disp" role="alert"></div>
        </div>
        <div class="form-field">
          <label for="ed-prof-jab">Jabatan Fungsional</label>
          <select id="ed-prof-jab" class="select">
            ${jabfungs.map((j) => `<option value="${escapeHtml(j)}" ${p.jabfung === j ? "selected" : ""}>${escapeHtml(j)}</option>`).join("")}
          </select>
        </div>
        <div class="form-field">
          <label for="ed-prof-pend">Pendidikan Terakhir</label>
          <select id="ed-prof-pend" class="select">
            <option value="S2" ${p.pendidikan === "S2" ? "selected" : ""}>S2</option>
            <option value="S3" ${p.pendidikan === "S3" ? "selected" : ""}>S3</option>
          </select>
        </div>
        <div class="form-field">
          <label for="ed-prof-status">Status Keaktifan Dosen (PDDikti)</label>
          <select id="ed-prof-status" class="select">
            ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${(p.status_dosen || "Aktif") === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
          </select>
        </div>
        <div class="form-field">
          <label for="ed-prof-subj">Bidang Keilmuan (pisahkan koma)</label>
          <input id="ed-prof-subj" class="input" value="${escapeHtml((p.subjects || []).join(", "))}" />
        </div>
        <div class="form-field"><label for="ed-prof-scopus">Scopus Author ID</label><input id="ed-prof-scopus" class="input" value="${escapeHtml(p.scopus_id || "")}" /></div>
        <div class="form-field"><label for="ed-prof-gs">Google Scholar ID</label><input id="ed-prof-gs" class="input" value="${escapeHtml(p.gscholar_id || "")}" /></div>
        <div class="form-field"><label for="ed-prof-garuda">Garuda ID</label><input id="ed-prof-garuda" class="input" value="${escapeHtml(p.garuda_id || "")}" /></div>
        <div class="form-field"><label for="ed-prof-wos">WoS Researcher ID</label><input id="ed-prof-wos" class="input" value="${escapeHtml(p.wos_id || "")}" /></div>
        <div class="form-field"><label for="ed-prof-orcid">ORCID</label><input id="ed-prof-orcid" class="input" value="${escapeHtml(p.orcid || "")}" /></div>
        ${isAdmin ? `<div class="form-field"><label for="ed-prof-ver">Status Verifikasi VEGA</label><select id="ed-prof-ver" class="select"><option value="1" ${p.verified ? "selected" : ""}>Terverifikasi</option><option value="0" ${!p.verified ? "selected" : ""}>Belum Terverifikasi</option></select></div>` : ""}
      </div>
      <div style="margin-top:14px;display:flex;justify-content:flex-end;gap:8px;">
        <button type="submit" class="btn btn-primary">${iconSvg("save", 15)} Simpan Identitas Akademik</button>
      </div>
    </form>
  `;
}
