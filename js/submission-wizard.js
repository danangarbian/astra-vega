/**
 * VEGA Web Integrated Reimburse & Work Report Wizard (#/pengajuan).
 * Pure ESM, 0 CDN. Deterministic JSON schema v1.0 compatible with ASTRA Platform importer.
 */

import { escapeXml, safeExportUrl, sanitizeExcelCell } from "./exporter.js";
import { escapeHtml, iconSvg, safeHref } from "./utils.js";

export const SUBMISSIONS_STORAGE_KEY = "vega_submissions_v1";
export const ADMIN_REIMBURSE_QUEUE_KEY = "vega_admin_reimburse_queue_v1";
export const ADMIN_REVIEW_STATUSES = ["pending", "approved", "revision_requested", "rejected"];
export const SUBMISSION_SCHEMA_VERSION = "1.0";
export const SUBMISSION_KIND = "vega_reimburse_or_report_submission";
export const LYRA_REFERENCE_CACHE_URL = "https://danangarbian.github.io/astra-lyra/api/v1/journals/reference-cache.json";
export const TEMPLATE_DOCX_URL = "./downloads/Template_Laporan_Penelitian_Mandiri_ITB_Asia.docx";

export const PUBLICATION_TYPES = ["Jurnal", "Seminar/Prosiding", "Buku", "HKI", "Paten"];
export const FAKULTAS_OPTIONS = ["FTD", "FEB", "Pascasarjana"];
export const KATEGORI_OPTIONS = ["Mandiri", "Kolaborasi Antar Dosen", "Kolaborasi dengan Mahasiswa"];
export const SIFAT_REIMBURSE = "Pengajuan Hibah Internal / Reimburse";
export const SIFAT_PELAPORAN = "Hanya Pendataan / Pelaporan";
export const KESESUAIAN_OPTIONS = ["Semua Sesuai", "Semua Tidak Sesuai", "Sebagian Tidak Sesuai"];
export const REKOGNISI_KATEGORI_OPTIONS = [
  "Invited / Keynote Speaker",
  "Editor / Reviewer Jurnal Bereputasi",
  "Visiting Lecturer / Professor",
  "Narasumber / Juri / Konsultan Ahli",
  "Pengurus Asosiasi Profesi / Ilmiah",
  "Penghargaan Akademik / Hibah Kompetitif",
  "Lainnya",
];
export const REKOGNISI_TINGKAT_OPTIONS = ["Internasional", "Nasional", "Regional / Lokal"];

let lyraRemoteCachePromise = null;
let lyraRemoteCacheData = null;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function subtractThreeMonthsParts(year, month1To12, day1To31) {
  let targetMonth = month1To12 - 3;
  let targetYear = year;
  while (targetMonth <= 0) {
    targetMonth += 12;
    targetYear -= 1;
  }
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, day1To31), maxDay);
  return `${targetYear}-${pad2(targetMonth)}-${pad2(clampedDay)}`;
}

/**
 * Compute default Tanggal Surat Tugas (H-3 months).
 * If publishDateIso (YYYY-MM-DD) is given and valid, returns 3 months before publishDateIso.
 * Otherwise returns 3 months before todayRef.
 */
export function computeDefaultSuratTugasDate(publishDateIso = "", todayRef = new Date()) {
  const raw = String(publishDateIso || "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const check = new Date(Date.UTC(y, mo - 1, d));
      if (check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d) {
        return subtractThreeMonthsParts(y, mo, d);
      }
    }
  }
  const ref = todayRef instanceof Date && !Number.isNaN(todayRef.getTime()) ? todayRef : new Date();
  return subtractThreeMonthsParts(ref.getFullYear(), ref.getMonth() + 1, ref.getDate());
}

export function resolveSuratTugasInfo(tanggalSuratTugas, tanggalTerbit, todayRef = new Date(), forceDefaultFlag = undefined) {
  const custom = String(tanggalSuratTugas || "").trim();
  if (forceDefaultFlag !== true && /^\d{4}-\d{2}-\d{2}$/.test(custom)) {
    return {
      tanggal_surat_tugas: custom,
      tanggal_surat_tugas_is_default_h_minus_3m: false,
    };
  }
  return {
    tanggal_surat_tugas: computeDefaultSuratTugasDate(tanggalTerbit, todayRef),
    tanggal_surat_tugas_is_default_h_minus_3m: true,
  };
}

export function derivePeringkatFromPub(pub = {}) {
  const q = String(pub.lyra_quartile || pub.quartile_sinta || "").trim();
  const sr = String(pub.lyra_sinta_rank || pub.sinta_accred || "").trim();
  if (/^Q[1-4]$/i.test(q)) return `Scopus ${q.toUpperCase()}`;
  if (/^S[1-6]$/i.test(sr)) return `Sinta ${sr.slice(1)}`;
  if (/^Sinta\s*[1-6]$/i.test(sr)) return sr;
  return String(pub.rank_label || "").trim();
}

function defaultFakultasFromProfile(profile) {
  const fk = String(profile?.fakultas || "").trim();
  if (FAKULTAS_OPTIONS.includes(fk)) return fk;
  return "FTD";
}

function generateSubmissionId() {
  return `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeAdminReview(rawReview, isReimburse) {
  const rev = rawReview && typeof rawReview === "object" ? rawReview : {};
  const status = ADMIN_REVIEW_STATUSES.includes(rev.status) ? rev.status : "pending";
  const rawAmt = Number(rev.approved_amount_idr ?? 0);
  const approved_amount_idr =
    isReimburse && status === "approved" && Number.isFinite(rawAmt) && rawAmt >= 0 ? Math.round(rawAmt) : 0;
  return {
    status,
    approved_amount_idr,
    reviewer_name: String(rev.reviewer_name || "Admin LP2M").trim() || "Admin LP2M",
    reviewer_notes: String(rev.reviewer_notes || "").trim(),
    reviewed_at: String(rev.reviewed_at || "").trim(),
    discontinued_override_reason: String(rev.discontinued_override_reason || "").trim(),
  };
}

function formatRupiah(amount) {
  const num = Number(amount || 0);
  const safe = Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
  return `Rp${safe.toLocaleString("id-ID")}`;
}

function formatAdminStatusLabel(status) {
  if (status === "approved") return "Disetujui";
  if (status === "revision_requested") return "Perlu Revisi";
  if (status === "rejected") return "Ditolak";
  return "Menunggu";
}

export function createEmptySubmission(track = "publication_or_ipr", authorProfile = null, prefill = null) {
  const isRec = track === "recognition_report";
  const authorName = String(authorProfile?.display_name || authorProfile?.name || "").trim();
  const defaultAuthors = [{ name: authorName, affiliation: "Institut Teknologi dan Bisnis Asia Malang" }];
  const nowYear = new Date().getFullYear();

  const base = {
    id: generateSubmissionId(),
    created_at: new Date().toISOString(),
    track: isRec ? "recognition_report" : "publication_or_ipr",
    sifat_pendataan: isRec ? SIFAT_PELAPORAN : SIFAT_REIMBURSE,
    judul_publikasi: "",
    kategori_publikasi: "Mandiri",
    authors: defaultAuthors,
    fakultas_penulis_1: defaultFakultasFromProfile(authorProfile),
    tahun_publikasi: nowYear,
    jenis_publikasi: isRec ? "Rekognisi" : "Jurnal",
    kesesuaian_bidang: "Semua Sesuai",
    penjelasan_ketidaksesuaian: "",
    detail: {
      nama_jurnal: "",
      judul_penelitian_pengabdian: "",
      volume: "",
      nomor: "",
      halaman: "",
      issn: "",
      tautan_doi: "",
      penerbit: "",
      peringkat_jurnal: "",
      lyra_check: {
        matched: false,
        status: "",
        scopus_discontinued: false,
      },
      hki_jenis: "",
      hki_nomor: "",
      hki_tanggal: "",
      hki_pemegang: "",
      buku_jenis: "",
      isbn: "",
      rekognisi_kategori: isRec ? REKOGNISI_KATEGORI_OPTIONS[0] : "",
      rekognisi_tingkat: isRec ? "Nasional" : "",
      rekognisi_instansi: "",
      rekognisi_tahun_mulai: isRec ? String(nowYear) : "",
      rekognisi_tahun_selesai: "",
      rekognisi_deskripsi: "",
    },
    lampiran: {
      bukti_peringkat_url: "",
      laporan_penelitian_pkm_url: "",
      bukti_transfer_apc_url: "",
      bukti_sertifikat_url: "",
    },
    konfirmasi_reimburse: isRec
      ? null
      : {
          open_access: "Ya",
          link_full_text: "",
          rekening_bank: "",
          rekening_nomor: "",
          rekening_nama: "",
          rekening_kantor_cabang: "",
          tanggal_terbit: "",
          tanggal_surat_tugas: "",
          tanggal_surat_tugas_is_default_h_minus_3m: true,
          pernyataan_konfirmasi: "",
        },
  };

  if (!isRec && prefill && typeof prefill === "object") {
    base.judul_publikasi = String(prefill.title || "").trim();
    if (prefill.year && Number.isFinite(Number(prefill.year))) {
      base.tahun_publikasi = Number(prefill.year);
    }
    const typeLbl = String(prefill.type_label || prefill.jenis_publikasi || "").trim();
    if (PUBLICATION_TYPES.includes(typeLbl)) {
      base.jenis_publikasi = typeLbl;
    } else if (/prosiding|conference|seminar/i.test(typeLbl)) {
      base.jenis_publikasi = "Seminar/Prosiding";
    }
    base.detail.nama_jurnal = String(prefill.venue || prefill.lyra_journal_title || "").trim();
    base.detail.issn = String(prefill.lyra_issn || prefill.issn || "").trim();
    const rawDoi = String(prefill.doi || "").trim();
    if (rawDoi) {
      base.detail.tautan_doi = rawDoi.startsWith("http") ? rawDoi : `https://doi.org/${rawDoi}`;
    } else if (prefill.url) {
      base.detail.tautan_doi = String(prefill.url).trim();
    }
    base.detail.penerbit = String(prefill.publisher || "").trim();
    base.detail.peringkat_jurnal = derivePeringkatFromPub(prefill);
    const isDisc = Boolean(prefill.lyra_discontinued_alert || String(prefill.lyra_scopus_status || "").toLowerCase() === "discontinued");
    const statusStr = isDisc
      ? "Discontinued"
      : String(prefill.lyra_scopus_status || (base.detail.peringkat_jurnal ? "Active" : "")).trim();
    base.detail.lyra_check = {
      matched: Boolean(prefill.lyra_matched || base.detail.peringkat_jurnal || isDisc || statusStr),
      status: statusStr,
      scopus_discontinued: isDisc,
    };
    if (prefill.open_access === false && base.konfirmasi_reimburse) {
      base.konfirmasi_reimburse.open_access = "Tidak";
      base.konfirmasi_reimburse.link_full_text = String(prefill.url || prefill.google_scholar_url || "").trim();
    }
  }

  return normalizeSubmission(base);
}

export function normalizeSubmission(raw = {}, todayRef = new Date()) {
  const track = raw?.track === "recognition_report" ? "recognition_report" : "publication_or_ipr";
  const isRec = track === "recognition_report";

  const sifat = isRec
    ? SIFAT_PELAPORAN
    : raw?.sifat_pendataan === SIFAT_PELAPORAN
      ? SIFAT_PELAPORAN
      : SIFAT_REIMBURSE;

  const jenis = isRec
    ? "Rekognisi"
    : PUBLICATION_TYPES.includes(raw?.jenis_publikasi)
      ? raw.jenis_publikasi
      : String(raw?.jenis_publikasi || "Jurnal").trim() || "Jurnal";

  const authorsRaw = Array.isArray(raw?.authors) ? raw.authors : [];
  const authors = authorsRaw.map((a) => ({
    name: String(a?.name || "").trim(),
    affiliation: String(a?.affiliation || "").trim(),
  }));

  const rawDetail = raw?.detail || {};
  const rawLyra = rawDetail?.lyra_check || {};
  const rawLamp = raw?.lampiran || {};

  const isReimburse = !isRec && sifat === SIFAT_REIMBURSE;
  let konf = null;
  if (isReimburse) {
    const rk = raw?.konfirmasi_reimburse || {};
    const tglTerbit = String(rk.tanggal_terbit || "").trim();
    const stInfo = resolveSuratTugasInfo(
      rk.tanggal_surat_tugas,
      tglTerbit,
      todayRef,
      rk.tanggal_surat_tugas_is_default_h_minus_3m
    );
    konf = {
      open_access: rk.open_access === "Tidak" ? "Tidak" : rk.open_access === "Ya" ? "Ya" : String(rk.open_access || "").trim(),
      link_full_text: String(rk.link_full_text || "").trim(),
      rekening_bank: String(rk.rekening_bank || "").trim(),
      rekening_nomor: String(rk.rekening_nomor || "").trim(),
      rekening_nama: String(rk.rekening_nama || "").trim(),
      rekening_kantor_cabang: String(rk.rekening_kantor_cabang || "").trim(),
      tanggal_terbit: tglTerbit,
      tanggal_surat_tugas: stInfo.tanggal_surat_tugas,
      tanggal_surat_tugas_is_default_h_minus_3m: stInfo.tanggal_surat_tugas_is_default_h_minus_3m,
      pernyataan_konfirmasi:
        rk.pernyataan_konfirmasi === "Siap"
          ? "Siap"
          : rk.pernyataan_konfirmasi === "Tidak Siap"
            ? "Tidak Siap"
            : String(rk.pernyataan_konfirmasi || "").trim(),
    };
  }

  return {
    id: String(raw?.id || "").trim() || generateSubmissionId(),
    created_at: String(raw?.created_at || "").trim() || new Date().toISOString(),
    track,
    sifat_pendataan: sifat,
    judul_publikasi: String(raw?.judul_publikasi || "").trim(),
    kategori_publikasi: String(raw?.kategori_publikasi || "Mandiri").trim(),
    authors: authors.length > 0 ? authors : [{ name: "", affiliation: "" }],
    fakultas_penulis_1: String(raw?.fakultas_penulis_1 || "").trim(),
    tahun_publikasi: Number(raw?.tahun_publikasi || new Date().getFullYear()),
    jenis_publikasi: jenis,
    kesesuaian_bidang: String(raw?.kesesuaian_bidang || "Semua Sesuai").trim(),
    penjelasan_ketidaksesuaian: String(raw?.penjelasan_ketidaksesuaian || "").trim(),
    detail: {
      nama_jurnal: String(rawDetail.nama_jurnal || "").trim(),
      judul_penelitian_pengabdian: String(rawDetail.judul_penelitian_pengabdian || "").trim(),
      volume: String(rawDetail.volume || "").trim(),
      nomor: String(rawDetail.nomor || "").trim(),
      halaman: String(rawDetail.halaman || "").trim(),
      issn: String(rawDetail.issn || "").trim(),
      tautan_doi: String(rawDetail.tautan_doi || "").trim(),
      penerbit: String(rawDetail.penerbit || "").trim(),
      peringkat_jurnal: String(rawDetail.peringkat_jurnal || "").trim(),
      lyra_check: {
        matched: Boolean(rawLyra.matched),
        status: String(rawLyra.status || "").trim(),
        scopus_discontinued: Boolean(rawLyra.scopus_discontinued),
      },
      hki_jenis: String(rawDetail.hki_jenis || "").trim(),
      hki_nomor: String(rawDetail.hki_nomor || "").trim(),
      hki_tanggal: String(rawDetail.hki_tanggal || "").trim(),
      hki_pemegang: String(rawDetail.hki_pemegang || "").trim(),
      buku_jenis: String(rawDetail.buku_jenis || "").trim(),
      isbn: String(rawDetail.isbn || "").trim(),
      rekognisi_kategori: String(rawDetail.rekognisi_kategori || "").trim(),
      rekognisi_tingkat: String(rawDetail.rekognisi_tingkat || "").trim(),
      rekognisi_instansi: String(rawDetail.rekognisi_instansi || "").trim(),
      rekognisi_tahun_mulai: String(rawDetail.rekognisi_tahun_mulai || "").trim(),
      rekognisi_tahun_selesai: String(rawDetail.rekognisi_tahun_selesai || "").trim(),
      rekognisi_deskripsi: String(rawDetail.rekognisi_deskripsi || "").trim(),
    },
    lampiran: {
      bukti_peringkat_url: String(rawLamp.bukti_peringkat_url || "").trim(),
      laporan_penelitian_pkm_url: String(rawLamp.laporan_penelitian_pkm_url || "").trim(),
      bukti_transfer_apc_url: String(rawLamp.bukti_transfer_apc_url || "").trim(),
      bukti_sertifikat_url: String(rawLamp.bukti_sertifikat_url || "").trim(),
    },
    konfirmasi_reimburse: konf,
    admin_review: normalizeAdminReview(raw?.admin_review, isReimburse),
  };
}

export function validateSubmission(rawSub) {
  const sub = normalizeSubmission(rawSub);
  const errors = [];
  const fieldErrors = {};
  const addErr = (fieldId, msg) => {
    errors.push(msg);
    if (fieldId && !fieldErrors[fieldId]) fieldErrors[fieldId] = msg;
  };

  if (sub.track === "recognition_report") {
    if (!sub.judul_publikasi) addErr("wiz-judul", "Nama Kegiatan / Judul Rekognisi wajib diisi.");
    if (!sub.detail.rekognisi_kategori) addErr("wiz-rek-kat", "Kategori Rekognisi wajib dipilih.");
    if (!sub.detail.rekognisi_tingkat) addErr("wiz-rek-tingkat", "Tingkat Rekognisi wajib dipilih.");
    if (!sub.detail.rekognisi_instansi) addErr("wiz-rek-instansi", "Instansi / Lembaga Pemberi Rekognisi wajib diisi.");
    if (!sub.detail.rekognisi_tahun_mulai) addErr("wiz-rek-mulai", "Tahun Mulai Rekognisi wajib diisi.");
    if (!FAKULTAS_OPTIONS.includes(sub.fakultas_penulis_1)) {
      addErr("wiz-fakultas", "Fakultas Penulis/Dosen wajib dipilih (FTD / FEB / Pascasarjana).");
    }
    if (sub.kesesuaian_bidang !== "Semua Sesuai" && !sub.penjelasan_ketidaksesuaian) {
      addErr("wiz-ketidaksesuaian", "Penjelasan ketidaksesuaian bidang ilmu wajib diisi.");
    }
    return { ok: errors.length === 0, errors, fieldErrors, normalized: sub };
  }

  if (![SIFAT_REIMBURSE, SIFAT_PELAPORAN].includes(sub.sifat_pendataan)) {
    addErr("wiz-sifat-group", "Sifat Pendataan wajib dipilih.");
  }
  if (!sub.judul_publikasi) {
    addErr("wiz-judul", "Judul Publikasi / Karya wajib diisi.");
  }
  if (!KATEGORI_OPTIONS.includes(sub.kategori_publikasi)) {
    addErr("wiz-kategori", "Kategori Publikasi wajib dipilih.");
  }
  const validAuthors = sub.authors.filter((a) => a.name && a.affiliation);
  if (validAuthors.length === 0) {
    addErr("wiz-author-name-0", "Minimal 1 penulis beserta nama dan afiliasinya wajib diisi.");
  } else {
    const partialIdx = sub.authors.findIndex((a) => (a.name && !a.affiliation) || (!a.name && a.affiliation));
    if (partialIdx >= 0) {
      const targetId = !sub.authors[partialIdx].name ? `wiz-author-name-${partialIdx}` : `wiz-author-affil-${partialIdx}`;
      addErr(targetId, "Setiap baris penulis harus memiliki Nama dan Afiliasi yang lengkap.");
    }
  }
  if (!FAKULTAS_OPTIONS.includes(sub.fakultas_penulis_1)) {
    addErr("wiz-fakultas", "Fakultas Penulis 1 wajib dipilih (FTD / FEB / Pascasarjana).");
  }
  if (!Number.isInteger(sub.tahun_publikasi) || sub.tahun_publikasi < 1990 || sub.tahun_publikasi > 2100) {
    addErr("wiz-tahun", "Tahun Publikasi harus berupa tahun valid (1990–2100).");
  }
  if (!PUBLICATION_TYPES.includes(sub.jenis_publikasi)) {
    addErr("wiz-jenis", "Jenis Publikasi wajib dipilih (Jurnal / Seminar/Prosiding / Buku / HKI / Paten).");
  }
  if (!KESESUAIAN_OPTIONS.includes(sub.kesesuaian_bidang)) {
    addErr("wiz-kesesuaian", "Kesesuaian Bidang Ilmu wajib dipilih.");
  } else if (sub.kesesuaian_bidang !== "Semua Sesuai" && !sub.penjelasan_ketidaksesuaian) {
    addErr("wiz-ketidaksesuaian", "Penjelasan ketidaksesuaian bidang ilmu wajib diisi jika tidak Semua Sesuai.");
  }
  if (!sub.detail.judul_penelitian_pengabdian) {
    addErr("wiz-judul-penelitian", "Judul Penelitian / Pengabdian sumber luaran wajib diisi.");
  }

  if (sub.sifat_pendataan === SIFAT_REIMBURSE) {
    const kr = sub.konfirmasi_reimburse || {};
    if (["Jurnal", "Seminar/Prosiding", "Buku"].includes(sub.jenis_publikasi)) {
      if (kr.open_access !== "Ya" && kr.open_access !== "Tidak") {
        addErr("wiz-oa-group", "Status Open Access (Ya / Tidak) wajib dipilih untuk pengajuan Reimburse.");
      }
      if (kr.open_access === "Tidak" && !kr.link_full_text) {
        addErr("wiz-fulltext", "Tautan Full Text / Preprint wajib diisi jika karya tidak Open Access.");
      }
    }
    if (!kr.rekening_bank) addErr("wiz-rek-bank", "Nama Bank Rekening Penerima wajib diisi.");
    if (!kr.rekening_nomor) addErr("wiz-rek-no", "Nomor Rekening Penerima wajib diisi.");
    if (!kr.rekening_nama) addErr("wiz-rek-nama", "Nama Pemilik Rekening wajib diisi.");
    if (!kr.rekening_kantor_cabang) addErr("wiz-rek-cabang", "Kantor Cabang Bank Rekening wajib diisi (sesuai arahan Bagian Keuangan).");
    if (kr.pernyataan_konfirmasi !== "Siap") {
      addErr("wiz-konf-siap", "Pernyataan Konfirmasi harus dipilih 'Siap' untuk mengajukan Reimburse.");
    }
  }

  return { ok: errors.length === 0, errors, fieldErrors, normalized: sub };
}

function readRawStore() {
  try {
    const raw = globalThis.localStorage?.getItem(SUBMISSIONS_STORAGE_KEY);
    if (!raw) return { schema_version: SUBMISSION_SCHEMA_VERSION, by_author: {} };
    const parsed = JSON.parse(raw);
    return {
      schema_version: SUBMISSION_SCHEMA_VERSION,
      by_author: parsed && typeof parsed.by_author === "object" && parsed.by_author ? parsed.by_author : {},
    };
  } catch {
    return { schema_version: SUBMISSION_SCHEMA_VERSION, by_author: {} };
  }
}

function writeRawStore(store) {
  try {
    globalThis.localStorage?.setItem(SUBMISSIONS_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function loadAuthorSubmissions(authorKey) {
  const key = String(authorKey || "").trim();
  if (!key) return [];
  const store = readRawStore();
  const list = Array.isArray(store.by_author[key]) ? store.by_author[key] : [];
  return list.map((it) => normalizeSubmission(it));
}

export function saveAuthorSubmissions(authorKey, list) {
  const key = String(authorKey || "").trim();
  if (!key) return false;
  const store = readRawStore();
  store.by_author[key] = (Array.isArray(list) ? list : []).map((it) => normalizeSubmission(it));
  return writeRawStore(store);
}

export function upsertAuthorSubmission(authorKey, sub) {
  const norm = normalizeSubmission(sub);
  const current = loadAuthorSubmissions(authorKey);
  const idx = current.findIndex((x) => x.id === norm.id);
  if (idx >= 0) {
    current[idx] = norm;
  } else {
    current.unshift(norm);
  }
  saveAuthorSubmissions(authorKey, current);
  return norm;
}

export function deleteAuthorSubmission(authorKey, subId) {
  const current = loadAuthorSubmissions(authorKey).filter((x) => x.id !== subId);
  saveAuthorSubmissions(authorKey, current);
  return current;
}

export function buildSubmissionExportPackage(authorKey, authorName, submissionsList) {
  const list = Array.isArray(submissionsList) ? submissionsList.map((s) => normalizeSubmission(s)) : [];
  return {
    schema_version: SUBMISSION_SCHEMA_VERSION,
    kind: SUBMISSION_KIND,
    exported_at: new Date().toISOString(),
    author_key: String(authorKey || "").trim(),
    author_name: String(authorName || "").trim(),
    submissions: list,
  };
}

export function validateAndParseSubmissionPackage(parsed) {
  if (!parsed || typeof parsed !== "object") {
    throw new Error("File JSON tidak valid.");
  }
  if (parsed.kind !== SUBMISSION_KIND) {
    throw new Error(`Jenis payload tidak sesuai (harus '${SUBMISSION_KIND}').`);
  }
  if (!Array.isArray(parsed.submissions)) {
    throw new Error("Payload tidak memiliki daftar 'submissions'.");
  }
  const authorKey = String(parsed.author_key || "").trim();
  const authorName = String(parsed.author_name || "").trim();
  const exportedAt = String(parsed.exported_at || "").trim();
  const items = parsed.submissions.map((raw) => {
    const norm = normalizeSubmission(raw);
    return {
      ...norm,
      _meta: {
        author_key: String(raw?._meta?.author_key || authorKey || "").trim(),
        author_name: String(raw?._meta?.author_name || authorName || "").trim(),
        exported_at: String(raw?._meta?.exported_at || exportedAt || "").trim(),
      },
    };
  });
  return {
    author_key: authorKey,
    author_name: authorName,
    exported_at: exportedAt,
    items,
  };
}

function normalizeQueueItem(raw) {
  const norm = normalizeSubmission(raw);
  if (raw?._meta && typeof raw._meta === "object") {
    return {
      ...norm,
      _meta: {
        author_key: String(raw._meta.author_key || "").trim(),
        author_name: String(raw._meta.author_name || "").trim(),
        exported_at: String(raw._meta.exported_at || "").trim(),
      },
    };
  }
  return norm;
}

export function loadAdminReimburseQueue() {
  try {
    const raw = globalThis.localStorage?.getItem(ADMIN_REIMBURSE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.submissions) ? parsed.submissions : [];
    return list.map((it) => normalizeQueueItem(it));
  } catch {
    return [];
  }
}

export function saveAdminReimburseQueue(items = []) {
  try {
    const list = (Array.isArray(items) ? items : []).map((it) => normalizeQueueItem(it));
    globalThis.localStorage?.setItem(ADMIN_REIMBURSE_QUEUE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function applyAdminReviewDecision(
  item,
  {
    status = "pending",
    approved_amount_idr = 0,
    reviewer_name = "Admin LP2M",
    reviewer_notes = "",
    discontinued_override_reason = "",
  } = {}
) {
  if (!item || typeof item !== "object") {
    throw new Error("Item pengajuan tidak valid.");
  }
  const cleanStatus = String(status || "").trim();
  if (!ADMIN_REVIEW_STATUSES.includes(cleanStatus)) {
    throw new Error(`Status keputusan tidak valid: '${cleanStatus}'.`);
  }

  const base = normalizeQueueItem(item);
  const cleanNotes = String(reviewer_notes || "").trim();
  const cleanReviewer = String(reviewer_name || "Admin LP2M").trim() || "Admin LP2M";
  const cleanOverride = String(discontinued_override_reason || "").trim();
  const isReimburse = base.sifat_pendataan === SIFAT_REIMBURSE;
  const isDiscontinued = Boolean(base.detail?.lyra_check?.scopus_discontinued);

  if ((cleanStatus === "revision_requested" || cleanStatus === "rejected") && !cleanNotes) {
    throw new Error("Catatan verifikator LP2M wajib diisi untuk keputusan Revisi atau Tolak.");
  }

  if (cleanStatus === "approved" && isDiscontinued && !cleanOverride) {
    throw new Error("Alasan pengecualian wajib diisi sebelum menyetujui jurnal berstatus SCOPUS DISCONTINUED.");
  }

  let finalAmount = 0;
  if (isReimburse && cleanStatus === "approved") {
    if (approved_amount_idr === "" || approved_amount_idr === null || approved_amount_idr === undefined) {
      throw new Error("Nominal disetujui (Rp) harus berupa angka >= 0.");
    }
    const numAmt = Number(approved_amount_idr);
    if (!Number.isFinite(numAmt) || numAmt < 0) {
      throw new Error("Nominal disetujui (Rp) harus berupa angka >= 0.");
    }
    finalAmount = Math.round(numAmt);
  }

  return {
    ...base,
    admin_review: {
      status: cleanStatus,
      approved_amount_idr: finalAmount,
      reviewer_name: cleanReviewer,
      reviewer_notes: cleanNotes,
      reviewed_at: new Date().toISOString(),
      discontinued_override_reason: cleanStatus === "approved" && isDiscontinued ? cleanOverride : "",
    },
  };
}

export function exportAdminDecisionsJson(queueItems = []) {
  const list = Array.isArray(queueItems) ? queueItems.map((it) => normalizeQueueItem(it)) : [];
  return {
    schema_version: SUBMISSION_SCHEMA_VERSION,
    kind: SUBMISSION_KIND,
    exported_at: new Date().toISOString(),
    exported_by: "admin_lp2m",
    submissions: list,
  };
}

function normalizeIssn(val) {
  const clean = String(val || "").toUpperCase().replace(/[^0-9X]/g, "");
  if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return clean;
}

function normalizeJournalName(val) {
  return String(val || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchEntryFromLyraRecord(rec) {
  if (!rec || typeof rec !== "object") return null;
  const title = String(rec.title || rec.journal_title || rec.name || rec.venue || "").trim();
  const issn = normalizeIssn(rec.issn || rec.eissn || rec.pissn || rec.lyra_issn || (Array.isArray(rec.issns) ? rec.issns[0] : ""));
  const q = String(rec.scopus_quartile || rec.quartile || rec.lyra_quartile || "").trim();
  const s = String(rec.sinta_rank || rec.sinta || rec.lyra_sinta_rank || "").trim();
  const scStatus = String(rec.scopus_status || rec.status || rec.lyra_scopus_status || "").trim();
  const disc = Boolean(rec.scopus_discontinued || rec.discontinued || rec.lyra_discontinued_alert || /discontinued/i.test(scStatus));
  let peringkat = "";
  if (/^Q[1-4]$/i.test(q)) peringkat = `Scopus ${q.toUpperCase()}`;
  else if (/^S[1-6]$/i.test(s)) peringkat = `Sinta ${s.slice(1)}`;
  else if (/^Sinta\s*[1-6]$/i.test(s)) peringkat = s;
  const status = disc ? "Discontinued" : scStatus || (peringkat ? "Active" : "");
  return {
    matched: Boolean(title || issn || peringkat || status),
    journal_title: title,
    issn,
    peringkat_jurnal: peringkat,
    status,
    scopus_discontinued: disc,
  };
}

async function fetchLyraRemoteCache() {
  if (lyraRemoteCacheData) return lyraRemoteCacheData;
  if (!lyraRemoteCachePromise) {
    lyraRemoteCachePromise = fetch(LYRA_REFERENCE_CACHE_URL, { cache: "default" })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data) => {
        lyraRemoteCacheData = data;
        return data;
      })
      .catch(() => null);
  }
  return lyraRemoteCachePromise;
}

export async function lookupJournalInLyra({ issn = "", journalName = "", publicationsSearch = [], allowRemote = true } = {}) {
  const targetIssn = normalizeIssn(issn);
  const targetName = normalizeJournalName(journalName);
  if (!targetIssn && !targetName) {
    return { matched: false, journal_title: "", issn: "", peringkat_jurnal: "", status: "", scopus_discontinued: false, source: "" };
  }

  const localList = Array.isArray(publicationsSearch) ? publicationsSearch : [];
  for (const p of localList) {
    const pIssn = normalizeIssn(p.issn || p.lyra_issn);
    const pTitle = normalizeJournalName(p.lyra_journal_title || p.venue);
    const issnHit = targetIssn && pIssn && targetIssn === pIssn;
    const nameHit = targetName && pTitle && (pTitle === targetName || (targetName.length >= 8 && pTitle.includes(targetName)));
    if (issnHit || nameHit) {
      const m = matchEntryFromLyraRecord(p);
      if (m && (m.peringkat_jurnal || m.status || m.scopus_discontinued)) {
        return { ...m, source: "VEGA Local Index (LYRA)" };
      }
    }
  }

  if (allowRemote && typeof fetch === "function") {
    const remote = await fetchLyraRemoteCache();
    if (remote) {
      let entries = [];
      if (Array.isArray(remote)) entries = remote;
      else if (Array.isArray(remote.journals)) entries = remote.journals;
      else if (Array.isArray(remote.entries)) entries = remote.entries;
      else if (remote.by_issn && targetIssn && remote.by_issn[targetIssn]) {
        const direct = matchEntryFromLyraRecord(remote.by_issn[targetIssn]);
        if (direct) return { ...direct, source: "LYRA Live Cache" };
      }

      for (const rec of entries) {
        const rIssns = [rec.issn, rec.eissn, rec.pissn, ...(Array.isArray(rec.issns) ? rec.issns : [])]
          .map(normalizeIssn)
          .filter(Boolean);
        const rTitle = normalizeJournalName(rec.title || rec.journal_title || rec.name);
        const issnHit = targetIssn && rIssns.includes(targetIssn);
        const nameHit = targetName && rTitle && rTitle === targetName;
        if (issnHit || nameHit) {
          const m = matchEntryFromLyraRecord(rec);
          if (m) return { ...m, source: "LYRA Live Cache" };
        }
      }
    }
  }

  return {
    matched: false,
    journal_title: journalName || "",
    issn: targetIssn || issn || "",
    peringkat_jurnal: "",
    status: "",
    scopus_discontinued: false,
    source: "",
  };
}

export function buildPrintableSubmissionHtml(rawSub, authorProfile = null) {
  const sub = normalizeSubmission(rawSub);
  const isRec = sub.track === "recognition_report";
  const isReimburse = !isRec && sub.sifat_pendataan === SIFAT_REIMBURSE;
  const dosenName = authorProfile?.display_name || authorProfile?.name || sub.authors?.[0]?.name || "-";
  const dosenNidn = authorProfile?.nidn || "-";
  const dosenProdi = authorProfile?.prodi || "-";

  const safeLinkRow = (label, url) => {
    const href = safeHref(url);
    return `<tr><th>${escapeHtml(label)}</th><td>${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a>` : "-"}</td></tr>`;
  };

  const authorsHtml = (sub.authors || [])
    .map((a, idx) => `${idx + 1}. ${escapeHtml(a.name || "-")} — <i>${escapeHtml(a.affiliation || "-")}</i>`)
    .join("<br/>");

  const detail = sub.detail || {};
  const lamp = sub.lampiran || {};
  const kr = sub.konfirmasi_reimburse || {};
  const rev = sub.admin_review || normalizeAdminReview(null, isReimburse);

  const discAlertHtml = detail.lyra_check?.scopus_discontinued
    ? `<div class="warn-box"><b>PERINGATAN AUDIT LYRA:</b> Jurnal terdeteksi berstatus <b>SCOPUS DISCONTINUED</b> (${escapeHtml(detail.lyra_check.status || "Discontinued")}). Mohon verifikasi kelayakan insentif/reimburse oleh LP2M.</div>`
    : "";

  let decisionStampHtml = "";
  if (rev && rev.status !== "pending") {
    const stampMap = {
      approved: { cls: "stamp-approved", badgeCls: "stamp-badge-approved", label: "DISETUJUI LP2M" },
      revision_requested: { cls: "stamp-revision", badgeCls: "stamp-badge-revision", label: "PERLU REVISI" },
      rejected: { cls: "stamp-rejected", badgeCls: "stamp-badge-rejected", label: "DITOLAK" },
    };
    const st = stampMap[rev.status] || stampMap.revision_requested;
    const revDate = rev.reviewed_at ? rev.reviewed_at.slice(0, 19).replace("T", " ") + " UTC" : "-";
    const amtText = isReimburse ? formatRupiah(rev.approved_amount_idr) : `${formatRupiah(0)} (Non-Reimburse)`;
    decisionStampHtml = `
      <div class="decision-stamp ${st.cls}">
        <div class="decision-stamp-head">
          <span class="decision-stamp-title">KEPUTUSAN VERIFIKASI LP2M</span>
          <span class="stamp-badge ${st.badgeCls}">${escapeHtml(st.label)}</span>
        </div>
        <table class="decision-table">
          <tr><th>Nominal Disetujui</th><td><b>${escapeHtml(amtText)}</b></td></tr>
          <tr><th>Verifikator LP2M</th><td>${escapeHtml(rev.reviewer_name || "Admin LP2M")}</td></tr>
          <tr><th>Tanggal Keputusan</th><td>${escapeHtml(revDate)}</td></tr>
          <tr><th>Catatan Verifikator</th><td>${escapeHtml(rev.reviewer_notes || "-")}</td></tr>
          ${
            rev.discontinued_override_reason
              ? `<tr><th>Alasan Pengecualian (Scopus Discontinued)</th><td><b>${escapeHtml(rev.discontinued_override_reason)}</b></td></tr>`
              : ""
          }
        </table>
      </div>
    `;
  }

  let specificRows = "";
  if (isRec) {
    specificRows = `
      <tr><th>Kategori Rekognisi</th><td>${escapeHtml(detail.rekognisi_kategori || "-")}</td></tr>
      <tr><th>Tingkat</th><td>${escapeHtml(detail.rekognisi_tingkat || "-")}</td></tr>
      <tr><th>Instansi Pemberi</th><td>${escapeHtml(detail.rekognisi_instansi || "-")}</td></tr>
      <tr><th>Periode Tahun</th><td>${escapeHtml(detail.rekognisi_tahun_mulai || "-")} ${detail.rekognisi_tahun_selesai ? `s.d. ${escapeHtml(detail.rekognisi_tahun_selesai)}` : ""}</td></tr>
      <tr><th>Deskripsi Kegiatan</th><td>${escapeHtml(detail.rekognisi_deskripsi || "-")}</td></tr>
      ${safeLinkRow("Bukti Sertifikat / SK", lamp.bukti_sertifikat_url)}
    `;
  } else {
    specificRows = `
      <tr><th>Judul Penelitian / Pengabdian</th><td><b>${escapeHtml(detail.judul_penelitian_pengabdian || "-")}</b></td></tr>
      ${sub.jenis_publikasi === "HKI" || sub.jenis_publikasi === "Paten"
        ? `<tr><th>Jenis ${escapeHtml(sub.jenis_publikasi)}</th><td>${escapeHtml(detail.hki_jenis || "-")}</td></tr>
           <tr><th>Nomor Permohonan / Sertifikat</th><td>${escapeHtml(detail.hki_nomor || "-")}</td></tr>
           <tr><th>Tanggal Terdaftar / Granted</th><td>${escapeHtml(detail.hki_tanggal || "-")}</td></tr>
           <tr><th>Pemegang Hak</th><td>${escapeHtml(detail.hki_pemegang || "-")}</td></tr>`
        : sub.jenis_publikasi === "Buku"
          ? `<tr><th>Jenis Buku</th><td>${escapeHtml(detail.buku_jenis || "-")}</td></tr>
             <tr><th>Penerbit</th><td>${escapeHtml(detail.penerbit || "-")}</td></tr>
             <tr><th>ISBN</th><td>${escapeHtml(detail.isbn || "-")}</td></tr>`
          : `<tr><th>Nama Jurnal / Prosiding</th><td>${escapeHtml(detail.nama_jurnal || "-")}</td></tr>
             <tr><th>Volume / Nomor / Halaman</th><td>Vol. ${escapeHtml(detail.volume || "-")} / No. ${escapeHtml(detail.nomor || "-")} / Hal. ${escapeHtml(detail.halaman || "-")}</td></tr>
             <tr><th>ISSN</th><td>${escapeHtml(detail.issn || "-")}</td></tr>
             <tr><th>Penerbit</th><td>${escapeHtml(detail.penerbit || "-")}</td></tr>
             <tr><th>Peringkat / Indeksasi</th><td>${escapeHtml(detail.peringkat_jurnal || "-")} ${detail.lyra_check?.matched ? `(LYRA: ${escapeHtml(detail.lyra_check.status || "Matched")})` : ""}</td></tr>`
      }
      ${safeLinkRow("Tautan DOI / Artikel / PDKI", detail.tautan_doi)}
      ${safeLinkRow("Bukti Peringkat (Drive)", lamp.bukti_peringkat_url)}
      ${safeLinkRow("Laporan Penelitian / PkM (Drive)", lamp.laporan_penelitian_pkm_url)}
      ${safeLinkRow("Bukti Transfer APC (Drive)", lamp.bukti_transfer_apc_url)}
      ${safeLinkRow("Bukti Sertifikat (Drive)", lamp.bukti_sertifikat_url)}
    `;
  }

  const reimburseSection = isReimburse
    ? `
      <h2>Bagian III — Konfirmasi &amp; Informasi Reimburse (Untuk Bagian Keuangan &amp; LP2M)</h2>
      <table>
        <tr><th>Open Access</th><td>${escapeHtml(kr.open_access || "-")}</td></tr>
        ${safeLinkRow("Tautan Full Text / Preprint", kr.link_full_text)}
        <tr><th>Bank Penerima</th><td>${escapeHtml(kr.rekening_bank || "-")}</td></tr>
        <tr><th>Nomor Rekening</th><td><code>${escapeHtml(kr.rekening_nomor || "-")}</code></td></tr>
        <tr><th>Nama Pemilik Rekening</th><td>${escapeHtml(kr.rekening_nama || "-")}</td></tr>
        <tr><th>Kantor Cabang Bank</th><td>${escapeHtml(kr.rekening_kantor_cabang || "-")}</td></tr>
        <tr><th>Tanggal Terbit</th><td>${escapeHtml(kr.tanggal_terbit || "-")}</td></tr>
        <tr><th>Tanggal Surat Tugas</th><td>${escapeHtml(kr.tanggal_surat_tugas || "-")} ${kr.tanggal_surat_tugas_is_default_h_minus_3m ? "(Otomatis H-3 Bulan)" : ""}</td></tr>
        <tr><th>Pernyataan Konfirmasi</th><td><b>${escapeHtml(kr.pernyataan_konfirmasi || "-")}</b> — Menyiapkan dokumen pendukung &amp; pertanggungjawaban sesuai ketentuan LP2M &amp; Keuangan ITB Asia Malang.</td></tr>
      </table>
    `
    : `<div class="info-box"><b>Status:</b> ${escapeHtml(sub.sifat_pendataan)} — Formulir ini bukan pengajuan pencairan dana/reimburse.</div>`;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Lembar Pengajuan VEGA — ${escapeHtml(sub.id)}</title>
  <style>
    @page { size: A4; margin: 15mm; }
    body { font-family: "Segoe UI", Arial, sans-serif; font-size: 11pt; color: #0f172a; margin: 0; padding: 20px; background: #fff; }
    .toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 14px; }
    .btn-print { padding: 8px 14px; background: #0284c7; color: #fff; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; }
    .header { border-bottom: 3px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .header h1 { margin: 0; font-size: 14pt; color: #0f172a; }
    .header .sub { font-size: 9.5pt; color: #475569; margin-top: 2px; }
    .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 9pt; font-weight: 700; border: 1px solid #cbd5e1; background: #f8fafc; }
    h2 { font-size: 11.5pt; color: #0369a1; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 16px 0 8px 0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; font-size: 10pt; }
    th { width: 32%; background: #f8fafc; font-weight: 700; color: #334155; }
    .warn-box { border: 1px solid #dc2626; background: #fee2e2; color: #991b1b; padding: 8px 10px; border-radius: 6px; margin-bottom: 10px; font-size: 10pt; }
    .info-box { border: 1px solid #bae6fd; background: #f0f9ff; color: #0c4a6e; padding: 8px 10px; border-radius: 6px; margin-top: 10px; font-size: 10pt; }
    .decision-stamp { border: 2px solid #0f172a; border-radius: 8px; padding: 10px 12px; margin: 14px 0; page-break-inside: avoid; }
    .decision-stamp.stamp-approved { border-color: #15803d; background: #f0fdf4; }
    .decision-stamp.stamp-revision { border-color: #d97706; background: #fffbeb; }
    .decision-stamp.stamp-rejected { border-color: #dc2626; background: #fef2f2; }
    .decision-stamp-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 6px; }
    .decision-stamp-title { font-weight: 800; font-size: 10.5pt; letter-spacing: 0.4px; color: #0f172a; }
    .stamp-badge { display: inline-block; padding: 3px 10px; border-radius: 6px; font-size: 9.5pt; font-weight: 800; letter-spacing: 0.5px; }
    .stamp-badge-approved { background: #dcfce7; color: #15803d; border: 1.5px solid #15803d; }
    .stamp-badge-revision { background: #fef3c7; color: #b45309; border: 1.5px solid #d97706; }
    .stamp-badge-rejected { background: #fee2e2; color: #b91c1c; border: 1.5px solid #dc2626; }
    .decision-table { margin-bottom: 0; background: #ffffff; }
    .sign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 24px; page-break-inside: avoid; }
    .sign-box { text-align: center; font-size: 10pt; }
    .sign-space { height: 54px; }
    @media print {
      body { padding: 0; }
      .toolbar { display: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn-print" onclick="window.print()">Cetak / Simpan PDF (A4)</button>
  </div>
  <div class="header">
    <div>
      <h1>LEMBAR ${isRec ? "PELAPORAN REKOGNISI DOSEN" : isReimburse ? "PENGAJUAN REIMBURSE & PENDATAAN KARYA" : "PENDATAAN KARYA ILMIAH"}</h1>
      <div class="sub">LP2M &amp; Bagian Keuangan — Institut Teknologi dan Bisnis Asia Malang (072023)</div>
    </div>
    <div style="text-align:right;">
      <span class="badge">${escapeHtml(sub.sifat_pendataan)}</span><br/>
      <small style="color:#64748b;">ID: ${escapeHtml(sub.id)}</small>
    </div>
  </div>
  ${discAlertHtml}
  <h2>Bagian I — Identitas Pengusul &amp; Karya</h2>
  <table>
    <tr><th>Dosen Pengusul</th><td><b>${escapeHtml(dosenName)}</b> (NIDN: ${escapeHtml(dosenNidn)} • Prodi: ${escapeHtml(dosenProdi)})</td></tr>
    <tr><th>Jenis / Track</th><td>${escapeHtml(sub.jenis_publikasi)} (${escapeHtml(sub.track)})</td></tr>
    <tr><th>${isRec ? "Nama Kegiatan / Rekognisi" : "Judul Publikasi / Karya"}</th><td><b>${escapeHtml(sub.judul_publikasi)}</b></td></tr>
    <tr><th>Kategori Publikasi</th><td>${escapeHtml(sub.kategori_publikasi)}</td></tr>
    <tr><th>Daftar Penulis &amp; Afiliasi</th><td>${authorsHtml || "-"}</td></tr>
    <tr><th>Fakultas Penulis 1 / Tahun</th><td>${escapeHtml(sub.fakultas_penulis_1 || "-")} / ${escapeHtml(String(sub.tahun_publikasi || "-"))}</td></tr>
    <tr><th>Kesesuaian Bidang Ilmu</th><td>${escapeHtml(sub.kesesuaian_bidang)}${sub.penjelasan_ketidaksesuaian ? ` — ${escapeHtml(sub.penjelasan_ketidaksesuaian)}` : ""}</td></tr>
  </table>
  <h2>Bagian II — Rincian &amp; Bukti Pendukung</h2>
  <table>${specificRows}</table>
  ${reimburseSection}
  ${decisionStampHtml}
  <div class="sign-grid">
    <div class="sign-box">
      <div>Mengetahui,</div>
      <div>Ketua LP2M ITB Asia Malang</div>
      <div class="sign-space"></div>
      <div><b><u>Philip Faster Eka Adipraja, S.Pd., M.Kom., Ph.D</u></b></div>
    </div>
    <div class="sign-box">
      <div>Malang, ${escapeHtml(new Date().toISOString().slice(0, 10))}</div>
      <div>Dosen Pengusul,</div>
      <div class="sign-space"></div>
      <div><b><u>${escapeHtml(dosenName)}</u></b></div>
    </div>
  </div>
</body>
</html>`;
}

export function buildSubmissionsExcelXml(submissionsList = []) {
  const list = Array.isArray(submissionsList) ? submissionsList : [];
  const headers = [
    "No", "ID Pengajuan", "Waktu Dibuat", "Track", "Sifat Pendataan",
    "Nama Pengaju", "Author Key", "Fakultas Penulis 1", "Jenis Publikasi",
    "Judul Publikasi / Rekognisi", "Kategori", "Daftar Penulis", "Tahun",
    "Nama Jurnal / Instansi / HKI", "Peringkat", "Status LYRA", "Scopus Discontinued",
    "Judul Penelitian / PkM", "Open Access", "Link Full Text",
    "Status Keputusan", "Nominal Disetujui (Rp)",
    "Bank", "Nomor Rekening", "Nama Penerima", "Kantor Cabang",
    "Tanggal Terbit", "Tanggal Surat Tugas", "Default H-3 Bln", "Pernyataan",
    "Verifikator", "Tanggal Keputusan", "Catatan Verifikator", "Alasan Pengecualian Discontinued",
    "Bukti Peringkat URL", "Laporan Penelitian URL", "Bukti Transfer APC URL", "Bukti Sertifikat URL",
  ];

  let totalApprovedIdr = 0;
  const bodyRows = list
    .map((raw, idx) => {
      const sub = normalizeSubmission(raw);
      const meta = raw?._meta || {};
      const d = sub.detail || {};
      const lamp = sub.lampiran || {};
      const kr = sub.konfirmasi_reimburse || null;
      const rev = sub.admin_review || normalizeAdminReview(null, sub.sifat_pendataan === SIFAT_REIMBURSE);
      const isDisc = Boolean(d.lyra_check?.scopus_discontinued);
      const authorsStr = (sub.authors || []).map((a) => `${a.name} (${a.affiliation})`).join("; ");
      const venueOrInst = d.nama_jurnal || d.rekognisi_instansi || d.hki_nomor || d.penerbit || "-";
      const linkCell = (u) => {
        const clean = safeExportUrl(u);
        return clean ? `<a href="${escapeXml(clean)}">${escapeXml(clean)}</a>` : "-";
      };
      if (rev.status === "approved") {
        totalApprovedIdr += Number(rev.approved_amount_idr || 0);
      }
      const statusStyle =
        rev.status === "approved"
          ? 'style="background-color:#dcfce7;color:#15803d;font-weight:bold;"'
          : rev.status === "revision_requested"
            ? 'style="background-color:#fef3c7;color:#b45309;font-weight:bold;"'
            : rev.status === "rejected"
              ? 'style="background-color:#fee2e2;color:#b91c1c;font-weight:bold;"'
              : "";

      return `<tr>
        <td align="center">${idx + 1}</td>
        <td>${escapeXml(sanitizeExcelCell(sub.id))}</td>
        <td>${escapeXml(sanitizeExcelCell(sub.created_at))}</td>
        <td>${escapeXml(sanitizeExcelCell(sub.track))}</td>
        <td><b>${escapeXml(sanitizeExcelCell(sub.sifat_pendataan))}</b></td>
        <td>${escapeXml(sanitizeExcelCell(meta.author_name || sub.authors?.[0]?.name || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(meta.author_key || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(sub.fakultas_penulis_1 || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(sub.jenis_publikasi))}</td>
        <td><b>${escapeXml(sanitizeExcelCell(sub.judul_publikasi))}</b></td>
        <td>${escapeXml(sanitizeExcelCell(sub.kategori_publikasi))}</td>
        <td>${escapeXml(sanitizeExcelCell(authorsStr || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(sub.tahun_publikasi || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(venueOrInst))}</td>
        <td>${escapeXml(sanitizeExcelCell(d.peringkat_jurnal || d.rekognisi_tingkat || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(d.lyra_check?.status || "-"))}</td>
        <td align="center" ${isDisc ? 'style="background-color:#dc2626;color:#ffffff;font-weight:bold;"' : ""}>${isDisc ? "DISCONTINUED" : "Tidak"}</td>
        <td>${escapeXml(sanitizeExcelCell(d.judul_penelitian_pengabdian || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(kr ? kr.open_access || "-" : "-"))}</td>
        <td>${kr ? linkCell(kr.link_full_text) : "-"}</td>
        <td align="center" ${statusStyle}>${escapeXml(sanitizeExcelCell(formatAdminStatusLabel(rev.status)))}</td>
        <td align="right">${Number(rev.approved_amount_idr || 0)}</td>
        <td>${escapeXml(sanitizeExcelCell(kr ? kr.rekening_bank || "-" : "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(kr ? kr.rekening_nomor || "-" : "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(kr ? kr.rekening_nama || "-" : "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(kr ? kr.rekening_kantor_cabang || "-" : "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(kr ? kr.tanggal_terbit || "-" : "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(kr ? kr.tanggal_surat_tugas || "-" : "-"))}</td>
        <td align="center">${kr ? (kr.tanggal_surat_tugas_is_default_h_minus_3m ? "Ya (H-3 Bln)" : "Manual") : "-"}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(kr ? kr.pernyataan_konfirmasi || "-" : "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(rev.status === "pending" ? "-" : rev.reviewer_name || "Admin LP2M"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(rev.reviewed_at || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(rev.reviewer_notes || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(rev.discontinued_override_reason || "-"))}</td>
        <td>${linkCell(lamp.bukti_peringkat_url)}</td>
        <td>${linkCell(lamp.laporan_penelitian_pkm_url)}</td>
        <td>${linkCell(lamp.bukti_transfer_apc_url)}</td>
        <td>${linkCell(lamp.bukti_sertifikat_url)}</td>
      </tr>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"
      xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <title>VEGA WEB — REKAP PENGAJUAN REIMBURSE &amp; PELAPORAN DOSEN</title>
  <style type="text/css">
    body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; color: #0f172a; margin: 18px; }
    h1 { font-size: 14.5pt; color: #0b132b; margin: 0 0 4px 0; }
    .subtitle { font-size: 10pt; color: #475569; margin-bottom: 12px; }
    table.data { border-collapse: collapse; width: 100%; border: 1px solid #cbd5e1; }
    table.data th { background-color: #0b132b; color: #e5b84b; font-weight: bold; font-size: 9.5pt; border: 1px solid #334155; padding: 7px 9px; text-align: left; }
    table.data td { border: 1px solid #cbd5e1; padding: 5px 8px; font-size: 9.5pt; vertical-align: top; }
  </style>
</head>
<body>
  <h1>VEGA WEB — REKAP KEUANGAN &amp; VERIFIKASI REIMBURSE / PELAPORAN LP2M</h1>
  <div class="subtitle">Total Item: ${list.length} | Total Nominal Disetujui: ${escapeXml(formatRupiah(totalApprovedIdr))} | Diekspor pada ${escapeXml(new Date().toISOString().slice(0, 19).replace("T", " "))} UTC</div>
  <table class="data">
    <thead><tr>${headers.map((h) => `<th>${escapeXml(h)}</th>`).join("")}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
</body>
</html>`;
}

export function renderPengajuanGateCard() {
  return `
    <div class="card" id="pengajuan-gate-card">
      <div class="card-title"><span class="card-title-text">${iconSvg("lock", 16)} Pengajuan Reimburse &amp; Pelaporan Karya (#/pengajuan)</span></div>
      <div class="alert-box info" style="margin-top:0;">
        Halaman Wizard <b>Reimburse &amp; Lapor Karya</b> khusus untuk <b>Dosen &amp; Admin LP2M ITB Asia Malang</b>.
        Silakan masuk menggunakan <b>NIDN / NUPTK</b> untuk mengisi formulir pengajuan reimburse, mengunduh templat laporan penelitian (.docx), atau melaporkan kegiatan rekognisi.
      </div>
      <button class="btn btn-primary" type="button" id="btn-open-login-from-pengajuan">${iconSvg("lock", 14)} Login Dosen / Admin</button>
    </div>
  `;
}

export function renderPengajuanPage({
  isAuthenticated = false,
  authorKey = "",
  authorName = "",
  draft = null,
  savedList = [],
  feedback = null,
  lyraStatusMsg = null,
  fieldErrors = {},
} = {}) {
  if (!isAuthenticated) {
    return renderPengajuanGateCard();
  }

  const sub = normalizeSubmission(draft || createEmptySubmission("publication_or_ipr"));
  const isRec = sub.track === "recognition_report";
  const isReimburse = !isRec && sub.sifat_pendataan === SIFAT_REIMBURSE;
  const d = sub.detail;
  const lamp = sub.lampiran;
  const kr = sub.konfirmasi_reimburse || {};
  const previewH3 = computeDefaultSuratTugasDate(kr.tanggal_terbit || "");
  const fe = fieldErrors && typeof fieldErrors === "object" ? fieldErrors : {};
  const invAttr = (id) => (fe[id] ? `aria-invalid="true" aria-describedby="err-${id}"` : "");
  const errHtml = (id) => (fe[id] ? `<div class="field-error" id="err-${id}" role="alert">${escapeHtml(fe[id])}</div>` : "");

  const tabsHtml = `
    <div class="wizard-track-tabs" role="tablist" aria-label="Pilih Jalur Pelaporan">
      <button type="button" role="tab" aria-selected="${!isRec ? "true" : "false"}" class="wizard-track-tab ${!isRec ? "active" : ""}" data-wiz-track="publication_or_ipr">
        <span>${iconSvg("wallet", 15)} Pengajuan Reimburse &amp; Pendataan Karya</span>
        <small>Jurnal · Seminar/Prosiding · Buku · HKI · Paten</small>
      </button>
      <button type="button" role="tab" aria-selected="${isRec ? "true" : "false"}" class="wizard-track-tab ${isRec ? "active" : ""}" data-wiz-track="recognition_report">
        <span>${iconSvg("award", 15)} Pelaporan Pengakuan / Rekognisi (Non-Reimburse)</span>
        <small>Keynote · Reviewer · Visiting · Penghargaan (Pelaporan Saja)</small>
      </button>
    </div>
  `;

  let formBodyHtml = "";
  if (isRec) {
    formBodyHtml = `
      <div class="alert-box info" style="margin-top:0;">
        <b>Pelaporan Saja (Bukan Pengajuan Reimburse)</b> — Jalur ini khusus untuk pendataan pengakuan/rekognisi dosen pada SINTA &amp; ASTRA LP2M. Kolom rekening bank, bukti transfer APC, dan surat tugas dinonaktifkan otomatis.
      </div>
      <div class="wizard-section">
        <div class="wizard-section-title">Detail Pengakuan / Rekognisi Dosen</div>
        <div class="form-grid">
          <div class="form-field full">
            <label for="wiz-judul">Nama Kegiatan / Judul Rekognisi *</label>
            <input id="wiz-judul" class="input" type="text" required ${invAttr("wiz-judul")} placeholder="Contoh: Keynote Speaker International Conference on AI 2026" value="${escapeHtml(sub.judul_publikasi)}" />
            ${errHtml("wiz-judul")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-kat">Kategori Rekognisi *</label>
            <select id="wiz-rek-kat" class="select" ${invAttr("wiz-rek-kat")}>
              ${REKOGNISI_KATEGORI_OPTIONS.map((o) => `<option value="${escapeHtml(o)}" ${d.rekognisi_kategori === o ? "selected" : ""}>${escapeHtml(o)}</option>`).join("")}
            </select>
            ${errHtml("wiz-rek-kat")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-tingkat">Tingkat Rekognisi *</label>
            <select id="wiz-rek-tingkat" class="select" ${invAttr("wiz-rek-tingkat")}>
              ${REKOGNISI_TINGKAT_OPTIONS.map((o) => `<option value="${escapeHtml(o)}" ${d.rekognisi_tingkat === o ? "selected" : ""}>${escapeHtml(o)}</option>`).join("")}
            </select>
            ${errHtml("wiz-rek-tingkat")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-instansi">Instansi / Lembaga Pemberi *</label>
            <input id="wiz-rek-instansi" class="input" type="text" required ${invAttr("wiz-rek-instansi")} placeholder="Nama universitas / penyelenggara / penerbit jurnal" value="${escapeHtml(d.rekognisi_instansi)}" />
            ${errHtml("wiz-rek-instansi")}
          </div>
          <div class="form-field">
            <label for="wiz-fakultas">Fakultas *</label>
            <select id="wiz-fakultas" class="select" ${invAttr("wiz-fakultas")}>
              ${FAKULTAS_OPTIONS.map((fk) => `<option value="${escapeHtml(fk)}" ${sub.fakultas_penulis_1 === fk ? "selected" : ""}>${escapeHtml(fk)}</option>`).join("")}
            </select>
            ${errHtml("wiz-fakultas")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-mulai">Tahun Mulai *</label>
            <input id="wiz-rek-mulai" class="input" type="number" min="1990" max="2100" required ${invAttr("wiz-rek-mulai")} value="${escapeHtml(d.rekognisi_tahun_mulai)}" />
            ${errHtml("wiz-rek-mulai")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-selesai">Tahun Selesai (Opsional)</label>
            <input id="wiz-rek-selesai" class="input" type="number" min="1990" max="2100" placeholder="Kosongkan jika sama" value="${escapeHtml(d.rekognisi_tahun_selesai)}" />
          </div>
          <div class="form-field">
            <label for="wiz-kesesuaian">Kesesuaian Bidang Ilmu *</label>
            <select id="wiz-kesesuaian" class="select">
              ${KESESUAIAN_OPTIONS.map((k) => `<option value="${escapeHtml(k)}" ${sub.kesesuaian_bidang === k ? "selected" : ""}>${escapeHtml(k)}</option>`).join("")}
            </select>
          </div>
          <div class="form-field">
            <label for="wiz-lamp-sert">Tautan Bukti Sertifikat / SK (Google Drive)</label>
            <input id="wiz-lamp-sert" class="input" type="url" placeholder="https://drive.google.com/..." value="${escapeHtml(lamp.bukti_sertifikat_url)}" />
          </div>
          ${
            sub.kesesuaian_bidang !== "Semua Sesuai"
              ? `<div class="form-field full">
                   <label for="wiz-ketidaksesuaian">Penjelasan Ketidaksesuaian Bidang *</label>
                   <textarea id="wiz-ketidaksesuaian" class="input" rows="2" ${invAttr("wiz-ketidaksesuaian")} placeholder="Jelaskan alasan relevansi kegiatan di luar bidang prodi...">${escapeHtml(sub.penjelasan_ketidaksesuaian)}</textarea>
                   ${errHtml("wiz-ketidaksesuaian")}
                 </div>`
              : ""
          }
          <div class="form-field full">
            <label for="wiz-rek-desk">Deskripsi Singkat Peran / Kegiatan</label>
            <textarea id="wiz-rek-desk" class="input" rows="2" placeholder="Ringkasan peran, topik, atau capaian rekognisi...">${escapeHtml(d.rekognisi_deskripsi)}</textarea>
          </div>
        </div>
      </div>
    `;
  } else {
    const authorsRowsHtml = (sub.authors || [])
      .map(
        (a, idx) => `
      <div class="wizard-author-row">
        <div>
          <label class="sr-only" for="wiz-author-name-${idx}">Nama Penulis ${idx + 1}</label>
          <input id="wiz-author-name-${idx}" class="input" type="text" data-wiz-author-name="${idx}" ${invAttr(`wiz-author-name-${idx}`)} placeholder="Nama Penulis ${idx + 1} (Lengkap &amp; Gelar)" value="${escapeHtml(a.name)}" />
          ${errHtml(`wiz-author-name-${idx}`)}
        </div>
        <div>
          <label class="sr-only" for="wiz-author-affil-${idx}">Afiliasi Penulis ${idx + 1}</label>
          <input id="wiz-author-affil-${idx}" class="input" type="text" data-wiz-author-affil="${idx}" ${invAttr(`wiz-author-affil-${idx}`)} placeholder="Afiliasi / Institusi Penulis ${idx + 1}" value="${escapeHtml(a.affiliation)}" />
          ${errHtml(`wiz-author-affil-${idx}`)}
        </div>
        ${
          (sub.authors || []).length > 1
            ? `<button type="button" class="btn btn-sm btn-danger" data-wiz-del-author="${idx}" aria-label="Hapus penulis ke-${idx + 1}">${iconSvg("x", 14)}</button>`
            : `<span class="badge badge-slate">Penulis 1</span>`
        }
      </div>`
      )
      .join("");

    const lyraBadgeHtml = d.lyra_check?.matched
      ? d.lyra_check.scopus_discontinued
        ? `<div class="alert-box err" role="alert" style="margin:8px 0 0 0;">${iconSvg("alert", 14)} <b>PERINGATAN LYRA:</b> Jurnal ini berstatus <b>SCOPUS DISCONTINUED</b> (${escapeHtml(d.lyra_check.status)}). Periksa kebijakan insentif LP2M sebelum mengajukan reimburse.</div>`
        : `<div class="alert-box ok" role="status" style="margin:8px 0 0 0;">${iconSvg("check", 14)} <b>Terverifikasi LYRA:</b> Status <b>${escapeHtml(d.lyra_check.status || "Active")}</b>${d.peringkat_jurnal ? ` · Peringkat: <b>${escapeHtml(d.peringkat_jurnal)}</b>` : ""}</div>`
      : lyraStatusMsg
        ? `<div class="alert-box ${lyraStatusMsg.ok ? "ok" : "warn"}" role="status" style="margin:8px 0 0 0;">${escapeHtml(lyraStatusMsg.message)}</div>`
        : "";

    let detailFieldsHtml = "";
    if (sub.jenis_publikasi === "HKI" || sub.jenis_publikasi === "Paten") {
      detailFieldsHtml = `
        <div class="form-field">
          <label for="wiz-hki-jenis">Jenis ${escapeHtml(sub.jenis_publikasi)}</label>
          <input id="wiz-hki-jenis" class="input" type="text" placeholder="${sub.jenis_publikasi === "Paten" ? "Paten / Paten Sederhana" : "Hak Cipta / Merek / Desain Industri"}" value="${escapeHtml(d.hki_jenis)}" />
        </div>
        <div class="form-field">
          <label for="wiz-hki-nomor">Nomor Permohonan / Sertifikat</label>
          <input id="wiz-hki-nomor" class="input" type="text" placeholder="Contoh: EC002026..." value="${escapeHtml(d.hki_nomor)}" />
        </div>
        <div class="form-field">
          <label for="wiz-hki-tgl">Tanggal Terdaftar / Granted</label>
          <input id="wiz-hki-tgl" class="input" type="date" value="${escapeHtml(d.hki_tanggal)}" />
        </div>
        <div class="form-field">
          <label for="wiz-hki-pemegang">Pemegang Hak (Institusi / Inventor)</label>
          <input id="wiz-hki-pemegang" class="input" type="text" placeholder="ITB Asia Malang / Nama Pemegang" value="${escapeHtml(d.hki_pemegang)}" />
        </div>
        <div class="form-field full">
          <label for="wiz-doi">Tautan PDKI / Sertifikat / DOI</label>
          <input id="wiz-doi" class="input" type="url" placeholder="https://pdki-indonesia.dgip.go.id/..." value="${escapeHtml(d.tautan_doi)}" />
        </div>
      `;
    } else if (sub.jenis_publikasi === "Buku") {
      detailFieldsHtml = `
        <div class="form-field">
          <label for="wiz-buku-jenis">Jenis Buku</label>
          <select id="wiz-buku-jenis" class="select">
            <option value="">-- Pilih Jenis Buku --</option>
            ${["Buku Ajar", "Monograf", "Buku Referensi", "Book Chapter"].map((b) => `<option value="${escapeHtml(b)}" ${d.buku_jenis === b ? "selected" : ""}>${escapeHtml(b)}</option>`).join("")}
          </select>
        </div>
        <div class="form-field">
          <label for="wiz-isbn">ISBN</label>
          <input id="wiz-isbn" class="input" type="text" placeholder="978-602-..." value="${escapeHtml(d.isbn)}" />
        </div>
        <div class="form-field">
          <label for="wiz-penerbit">Penerbit</label>
          <input id="wiz-penerbit" class="input" type="text" placeholder="Nama penerbit anggota IKAPI" value="${escapeHtml(d.penerbit)}" />
        </div>
        <div class="form-field">
          <label for="wiz-halaman">Jumlah Halaman</label>
          <input id="wiz-halaman" class="input" type="text" placeholder="Contoh: 184 hlm" value="${escapeHtml(d.halaman)}" />
        </div>
        <div class="form-field full">
          <label for="wiz-doi">Tautan Buku / Repositori / DOI</label>
          <input id="wiz-doi" class="input" type="url" placeholder="https://..." value="${escapeHtml(d.tautan_doi)}" />
        </div>
      `;
    } else {
      const isJournal = sub.jenis_publikasi === "Jurnal";
      detailFieldsHtml = `
        <div class="form-field full">
          <label for="wiz-nama-jurnal">${isJournal ? "Nama Jurnal *" : "Nama Seminar / Prosiding *"}</label>
          <div class="wiz-jurnal-row">
            <input id="wiz-nama-jurnal" class="input" type="text" placeholder="${isJournal ? "Contoh: International Journal on Informatics Visualization" : "Contoh: Seminar Nasional Teknologi Informasi 2026"}" value="${escapeHtml(d.nama_jurnal)}" />
            ${isJournal ? `<button type="button" class="btn btn-gold btn-sm" id="btn-wiz-check-lyra">${iconSvg("search", 14)} Cek Mutu LYRA (ISSN/Judul)</button>` : ""}
          </div>
          ${lyraBadgeHtml}
        </div>
        <div class="form-field">
          <label for="wiz-issn">${isJournal ? "ISSN / E-ISSN" : "ISSN / ISBN Prosiding"}</label>
          <input id="wiz-issn" class="input" type="text" placeholder="Contoh: 2549-9904" value="${escapeHtml(d.issn)}" />
        </div>
        <div class="form-field">
          <label for="wiz-peringkat">Peringkat Jurnal / Indeksasi</label>
          <input id="wiz-peringkat" class="input" type="text" placeholder="Scopus Q1–Q4 / Sinta 1–6 / Prosiding Terindeks" value="${escapeHtml(d.peringkat_jurnal)}" />
        </div>
        <div class="form-field">
          <label for="wiz-volume">Volume</label>
          <input id="wiz-volume" class="input" type="text" placeholder="Contoh: 10" value="${escapeHtml(d.volume)}" />
        </div>
        <div class="form-field">
          <label for="wiz-nomor">Nomor / Terbitan</label>
          <input id="wiz-nomor" class="input" type="text" placeholder="Contoh: 3" value="${escapeHtml(d.nomor)}" />
        </div>
        <div class="form-field">
          <label for="wiz-halaman">Halaman</label>
          <input id="wiz-halaman" class="input" type="text" placeholder="Contoh: 112-125" value="${escapeHtml(d.halaman)}" />
        </div>
        <div class="form-field">
          <label for="wiz-penerbit">Penerbit / Penyelenggara</label>
          <input id="wiz-penerbit" class="input" type="text" placeholder="Nama penerbit" value="${escapeHtml(d.penerbit)}" />
        </div>
        <div class="form-field full">
          <label for="wiz-doi">Tautan DOI / URL Artikel</label>
          <input id="wiz-doi" class="input" type="url" placeholder="https://doi.org/10...." value="${escapeHtml(d.tautan_doi)}" />
        </div>
      `;
    }

    const needOa = ["Jurnal", "Seminar/Prosiding", "Buku"].includes(sub.jenis_publikasi);
    const reimburseSectionHtml = isReimburse
      ? `
      <div class="wizard-section wizard-reimburse-box">
        <div class="wizard-section-title">Bagian 3 — Konfirmasi &amp; Informasi Reimburse (LP2M &amp; Keuangan)</div>
        <div class="form-grid">
          ${
            needOa
              ? `<div class="form-field">
                   <fieldset class="wizard-fieldset" id="wiz-oa-group" ${invAttr("wiz-oa-group")}>
                     <legend class="wizard-legend">Apakah Artikel/Buku Bersifat Open Access? *</legend>
                     <div class="wizard-radio-row">
                       <label><input type="radio" name="wiz-oa" value="Ya" ${kr.open_access === "Ya" ? "checked" : ""} /> Ya (Open Access)</label>
                       <label><input type="radio" name="wiz-oa" value="Tidak" ${kr.open_access === "Tidak" ? "checked" : ""} /> Tidak (Berbayar / Tertutup)</label>
                     </div>
                   </fieldset>
                   ${errHtml("wiz-oa-group")}
                 </div>
                 <div class="form-field">
                   <label for="wiz-fulltext">Tautan Full Text / Preprint ${kr.open_access === "Tidak" ? "*" : "(Opsional)"}</label>
                   <input id="wiz-fulltext" class="input" type="url" ${invAttr("wiz-fulltext")} placeholder="https://drive.google.com/... atau repositori preprint" value="${escapeHtml(kr.link_full_text || "")}" />
                   ${errHtml("wiz-fulltext")}
                 </div>`
              : ""
          }
          <div class="form-field">
            <label for="wiz-rek-bank">Nama Bank Penerima *</label>
            <input id="wiz-rek-bank" class="input" type="text" ${invAttr("wiz-rek-bank")} placeholder="Bank (mis. BCA / Mandiri / BRI / BNI)" value="${escapeHtml(kr.rekening_bank || "")}" />
            ${errHtml("wiz-rek-bank")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-no">Nomor Rekening Penerima *</label>
            <input id="wiz-rek-no" class="input" type="text" inputmode="numeric" ${invAttr("wiz-rek-no")} placeholder="No. Rekening penerima" value="${escapeHtml(kr.rekening_nomor || "")}" />
            ${errHtml("wiz-rek-no")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-nama">Nama Pemilik Rekening *</label>
            <input id="wiz-rek-nama" class="input" type="text" ${invAttr("wiz-rek-nama")} placeholder="Nama Penerima sesuai buku tabungan" value="${escapeHtml(kr.rekening_nama || "")}" />
            ${errHtml("wiz-rek-nama")}
          </div>
          <div class="form-field">
            <label for="wiz-rek-cabang">Kantor Cabang Bank * <span class="badge badge-gold">Wajib Keuangan</span></label>
            <input id="wiz-rek-cabang" class="input" type="text" ${invAttr("wiz-rek-cabang")} placeholder="Kantor Cabang (mis. KCP Malang ...)" value="${escapeHtml(kr.rekening_kantor_cabang || "")}" />
            ${errHtml("wiz-rek-cabang")}
          </div>
          <div class="form-field">
            <label for="wiz-tgl-terbit">Tanggal Terbit Karya</label>
            <input id="wiz-tgl-terbit" class="input" type="date" value="${escapeHtml(kr.tanggal_terbit || "")}" />
          </div>
          <div class="form-field">
            <label for="wiz-tgl-st">Tanggal Surat Tugas <small style="color:var(--astra-text-muted);">(Kosongkan untuk otomatis H-3 bulan)</small></label>
            <input id="wiz-tgl-st" class="input" type="date" value="${escapeHtml(kr.tanggal_surat_tugas_is_default_h_minus_3m ? "" : kr.tanggal_surat_tugas || "")}" />
            <div style="font-size:12px;color:var(--astra-info-text);margin-top:2px;" id="wiz-st-preview">
              Pratinjau otomatis H-3 bulan: <b>${escapeHtml(previewH3)}</b>
            </div>
          </div>
          <div class="form-field full">
            <fieldset class="wizard-fieldset">
              <legend class="wizard-legend">Pernyataan Konfirmasi Dosen *</legend>
              <div class="wizard-radio-row">
                <label for="wiz-konf-siap"><input type="radio" id="wiz-konf-siap" name="wiz-konf" value="Siap" ${invAttr("wiz-konf-siap")} ${kr.pernyataan_konfirmasi === "Siap" ? "checked" : ""} /> <b>Siap</b> — Saya menyatakan data benar dan siap melengkapi dokumen pertanggungjawaban LP2M serta Bagian Keuangan.</label>
                <label for="wiz-konf-tidak"><input type="radio" id="wiz-konf-tidak" name="wiz-konf" value="Tidak Siap" ${kr.pernyataan_konfirmasi === "Tidak Siap" ? "checked" : ""} /> Tidak Siap</label>
              </div>
            </fieldset>
            ${errHtml("wiz-konf-siap")}
          </div>
        </div>
      </div>
      `
      : `<div class="alert-box info"><b>Mode Hanya Pendataan / Pelaporan:</b> Bagian 3 (Konfirmasi &amp; Reimburse) disembunyikan karena pengajuan ini tidak mengajukan pencairan dana.</div>`;

    formBodyHtml = `
      <div class="wizard-section">
        <div class="wizard-section-title">Bagian 1 — Identitas Karya, Daftar Penulis &amp; Kesesuaian Bidang</div>
        <div class="form-grid">
          <div class="form-field full">
            <fieldset class="wizard-fieldset" id="wiz-sifat-group" ${invAttr("wiz-sifat-group")}>
              <legend class="wizard-legend">Sifat Pendataan *</legend>
              <div class="wizard-radio-row">
                <label><input type="radio" name="wiz-sifat" value="${SIFAT_REIMBURSE}" ${isReimburse ? "checked" : ""} /> <b>${SIFAT_REIMBURSE}</b></label>
                <label><input type="radio" name="wiz-sifat" value="${SIFAT_PELAPORAN}" ${!isReimburse ? "checked" : ""} /> ${SIFAT_PELAPORAN}</label>
              </div>
            </fieldset>
            ${errHtml("wiz-sifat-group")}
          </div>
          <div class="form-field full">
            <label for="wiz-judul">Judul Publikasi / Karya Ilmiah *</label>
            <input id="wiz-judul" class="input" type="text" required ${invAttr("wiz-judul")} placeholder="Tulis judul lengkap artikel, buku, atau HKI/Paten" value="${escapeHtml(sub.judul_publikasi)}" />
            ${errHtml("wiz-judul")}
          </div>
          <div class="form-field">
            <label for="wiz-jenis">Jenis Publikasi *</label>
            <select id="wiz-jenis" class="select" ${invAttr("wiz-jenis")}>
              ${PUBLICATION_TYPES.map((jt) => `<option value="${escapeHtml(jt)}" ${sub.jenis_publikasi === jt ? "selected" : ""}>${escapeHtml(jt)}</option>`).join("")}
            </select>
            ${errHtml("wiz-jenis")}
          </div>
          <div class="form-field">
            <label for="wiz-kategori">Kategori Publikasi *</label>
            <select id="wiz-kategori" class="select" ${invAttr("wiz-kategori")}>
              ${KATEGORI_OPTIONS.map((k) => `<option value="${escapeHtml(k)}" ${sub.kategori_publikasi === k ? "selected" : ""}>${escapeHtml(k)}</option>`).join("")}
            </select>
            ${errHtml("wiz-kategori")}
          </div>
          <div class="form-field">
            <label for="wiz-fakultas">Fakultas Penulis 1 *</label>
            <select id="wiz-fakultas" class="select" ${invAttr("wiz-fakultas")}>
              ${FAKULTAS_OPTIONS.map((fk) => `<option value="${escapeHtml(fk)}" ${sub.fakultas_penulis_1 === fk ? "selected" : ""}>${escapeHtml(fk)}</option>`).join("")}
            </select>
            ${errHtml("wiz-fakultas")}
          </div>
          <div class="form-field">
            <label for="wiz-tahun">Tahun Publikasi *</label>
            <input id="wiz-tahun" class="input" type="number" min="1990" max="2100" required ${invAttr("wiz-tahun")} value="${escapeHtml(String(sub.tahun_publikasi || 2026))}" />
            ${errHtml("wiz-tahun")}
          </div>
          <div class="form-field full">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <span style="font-weight:600;font-size:12.5px;color:var(--astra-text-secondary);">Daftar Penulis &amp; Afiliasi *</span>
              <button type="button" class="btn btn-sm" id="btn-wiz-add-author">${iconSvg("plus", 14)} Tambah Penulis</button>
            </div>
            <div class="wizard-authors-list">${authorsRowsHtml}</div>
          </div>
          <div class="form-field">
            <label for="wiz-kesesuaian">Kesesuaian Bidang Ilmu *</label>
            <select id="wiz-kesesuaian" class="select" ${invAttr("wiz-kesesuaian")}>
              ${KESESUAIAN_OPTIONS.map((k) => `<option value="${escapeHtml(k)}" ${sub.kesesuaian_bidang === k ? "selected" : ""}>${escapeHtml(k)}</option>`).join("")}
            </select>
            ${errHtml("wiz-kesesuaian")}
          </div>
          ${
            sub.kesesuaian_bidang !== "Semua Sesuai"
              ? `<div class="form-field">
                   <label for="wiz-ketidaksesuaian">Penjelasan Ketidaksesuaian *</label>
                   <input id="wiz-ketidaksesuaian" class="input" type="text" ${invAttr("wiz-ketidaksesuaian")} placeholder="Jelaskan alasan lintas bidang..." value="${escapeHtml(sub.penjelasan_ketidaksesuaian)}" />
                   ${errHtml("wiz-ketidaksesuaian")}
                 </div>`
              : `<div class="form-field"><span style="font-weight:600;font-size:12.5px;color:var(--astra-text-secondary);">Keterangan Bidang</span><div style="font-size:12.5px;color:var(--astra-text-muted);padding-top:6px;">Semua penulis sesuai rumpun ilmu.</div></div>`
          }
        </div>
      </div>

      <div class="wizard-section">
        <div class="wizard-section-title" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <span>Bagian 2 — Detail Spesifik (${escapeHtml(sub.jenis_publikasi)}) &amp; Lampiran Google Drive</span>
          <a class="btn btn-sm btn-gold" href="${TEMPLATE_DOCX_URL}" download="Template_Laporan_Penelitian_Mandiri_ITB_Asia.docx">${iconSvg("download", 14)} Unduh Templat Laporan Penelitian (.docx)</a>
        </div>
        <div class="form-grid">
          <div class="form-field full">
            <label for="wiz-judul-penelitian">Judul Penelitian / Pengabdian Sumber Luaran *</label>
            <input id="wiz-judul-penelitian" class="input" type="text" required ${invAttr("wiz-judul-penelitian")} placeholder="Judul penelitian/PkM sesuai kontrak atau laporan penelitian mandiri" value="${escapeHtml(d.judul_penelitian_pengabdian)}" />
            ${errHtml("wiz-judul-penelitian")}
          </div>
          ${detailFieldsHtml}
          <div class="form-field">
            <label for="wiz-lamp-peringkat">Tautan Google Drive — Bukti Peringkat SINTA/Scopus</label>
            <input id="wiz-lamp-peringkat" class="input" type="url" placeholder="https://drive.google.com/..." value="${escapeHtml(lamp.bukti_peringkat_url)}" />
          </div>
          <div class="form-field">
            <label for="wiz-lamp-laporan">Tautan Google Drive — Laporan Penelitian / PkM (.pdf/.docx)</label>
            <input id="wiz-lamp-laporan" class="input" type="url" placeholder="https://drive.google.com/..." value="${escapeHtml(lamp.laporan_penelitian_pkm_url)}" />
          </div>
          <div class="form-field">
            <label for="wiz-lamp-apc">Tautan Google Drive — Bukti Transfer APC / Biaya Publikasi</label>
            <input id="wiz-lamp-apc" class="input" type="url" placeholder="https://drive.google.com/..." value="${escapeHtml(lamp.bukti_transfer_apc_url)}" />
          </div>
          <div class="form-field">
            <label for="wiz-lamp-sert">Tautan Google Drive — Bukti Sertifikat / LoA</label>
            <input id="wiz-lamp-sert" class="input" type="url" placeholder="https://drive.google.com/..." value="${escapeHtml(lamp.bukti_sertifikat_url)}" />
          </div>
        </div>
      </div>

      ${reimburseSectionHtml}
    `;
  }

  const historyRowsHtml =
    savedList.length === 0
      ? `<div class="empty-mini">
           <div>Belum ada pengajuan atau pelaporan tersimpan untuk <b>${escapeHtml(authorName || authorKey)}</b> di browser ini.</div>
           <button type="button" class="btn btn-sm btn-primary" id="btn-wiz-focus-first">${iconSvg("edit", 14)} Isi Formulir di Atas</button>
         </div>`
      : `<div class="pub-list">${savedList
          .map((item) => {
            const it = normalizeSubmission(item);
            const isItemRec = it.track === "recognition_report";
            const isItemReimb = !isItemRec && it.sifat_pendataan === SIFAT_REIMBURSE;
            const isDisc = Boolean(it.detail?.lyra_check?.scopus_discontinued);
            return `
            <div class="pub-item ${isDisc ? "disc" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                <div>
                  <div class="pub-title">${escapeHtml(it.judul_publikasi)}</div>
                  <div class="pub-meta">
                    <span class="badge ${isItemReimb ? "badge-gold" : "badge-blue"}">${escapeHtml(it.sifat_pendataan)}</span>
                    <span class="badge badge-teal">${escapeHtml(it.jenis_publikasi)}</span>
                    ${it.detail?.peringkat_jurnal ? `<span class="badge badge-green">${escapeHtml(it.detail.peringkat_jurnal)}</span>` : ""}
                    ${isDisc ? `<span class="badge badge-red">${iconSvg("alert", 13)} Scopus Discontinued</span>` : ""}
                    <span>${iconSvg("calendar", 13)} ${escapeHtml(String(it.tahun_publikasi || "-"))}</span>
                    ${it.detail?.nama_jurnal ? `<span>${iconSvg("book", 13)} ${escapeHtml(it.detail.nama_jurnal)}</span>` : ""}
                    ${it.detail?.rekognisi_instansi ? `<span>${iconSvg("building", 13)} ${escapeHtml(it.detail.rekognisi_instansi)}</span>` : ""}
                  </div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0;">
                  <button type="button" class="btn btn-sm" data-wiz-print="${escapeHtml(it.id)}">${iconSvg("printer", 14)} Cetak PDF</button>
                  <button type="button" class="btn btn-sm" data-wiz-edit="${escapeHtml(it.id)}">${iconSvg("edit", 14)} Sunting</button>
                  <button type="button" class="btn btn-sm btn-danger" data-wiz-del="${escapeHtml(it.id)}" data-wiz-del-title="${escapeHtml(it.judul_publikasi)}">${iconSvg("trash", 14)} Hapus</button>
                </div>
              </div>
            </div>`;
          })
          .join("")}</div>`;

  return `
    <div class="card" style="margin-bottom:14px;border-left:4px solid #1d4ed8;background:#f8fafc;" role="region" aria-label="Pintasan Hibah Eksternal MIRA">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div style="flex:1 1 320px;">
          <div style="font-weight:700;font-size:14px;color:#0f172a;margin-bottom:2px;">
            Mendapat Hibah Eksternal (BIMA, BRIN, Kedaireka, atau Luar Negeri)?
          </div>
          <div style="font-size:13px;color:#334155;">
            Laporkan hibah eksternal dan lengkapi 5 berkas pelaksanaan BIMA langsung di Portal MIRA.
          </div>
        </div>
        <a
          class="btn btn-primary btn-sm"
          href="https://danangarbian.github.io/astra-mira/#/hibah-eksternal"
          target="_blank"
          rel="noopener noreferrer"
          id="btn-vega-mira-external-grants"
        >${iconSvg("external", 14)} Buka Hibah Eksternal di MIRA</a>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("file", 16)} Formulir Pengajuan Reimburse &amp; Lapor Karya — ${escapeHtml(authorName || authorKey)}</span>
        <span class="badge badge-teal">Skema ASTRA v1.0</span>
      </div>
      ${tabsHtml}
      ${feedback ? `<div class="alert-box ${feedback.ok ? "ok" : "err"}" role="${feedback.ok ? "status" : "alert"}" aria-live="${feedback.ok ? "polite" : "assertive"}">${escapeHtml(feedback.message)}</div>` : ""}
      <form id="form-pengajuan-wizard" novalidate>
        ${formBodyHtml}
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
          <button type="submit" class="btn btn-primary">${iconSvg("save", 15)} Simpan ke Daftar Pengajuan Saya</button>
          <button type="button" class="btn" id="btn-wiz-reset">${iconSvg("reset", 14)} Reset Formulir</button>
        </div>
      </form>
    </div>

    <div class="card">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("clipboard", 16)} Daftar Riwayat Pengajuan &amp; Pelaporan Saya (${savedList.length})</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-gold" id="btn-wiz-export-json" ${savedList.length === 0 ? "disabled" : ""}>${iconSvg("upload", 14)} Unduh Paket JSON</button>
          <button type="button" class="btn btn-sm" id="btn-wiz-export-xls" ${savedList.length === 0 ? "disabled" : ""}>${iconSvg("download", 14)} Unduh Rekap (.xls)</button>
        </div>
      </div>
      <div class="alert-box info" style="margin-top:0;">
        <b>Catatan Integrasi ASTRA:</b> Pada mode web statis, pengajuan tersimpan aman di browser ini dan dapat diunduh sebagai berkas <code>reimburse_submission_${escapeHtml(authorKey || "dosen")}.json</code> untuk diimpor Admin LP2M. <b>Saat ASTRA Platform daring di <code>lppm.asia.ac.id</code>, paket pengajuan ini akan langsung terkirim ke server secara otomatis.</b>
      </div>
      ${historyRowsHtml}
    </div>
  `;
}

export function renderAdminReimburseQueueCard(queueItems = [], feedback = null, filterStatus = "all") {
  const items = Array.isArray(queueItems) ? queueItems : [];
  const activeFilter = ["all", ...ADMIN_REVIEW_STATUSES].includes(filterStatus) ? filterStatus : "all";

  let pendingCnt = 0;
  let approvedCnt = 0;
  let approvedTotalIdr = 0;
  let revisionCnt = 0;
  let rejectedCnt = 0;
  let reimbCnt = 0;
  let discCnt = 0;

  const indexed = items.map((item, origIdx) => {
    const rev = item?.admin_review || normalizeAdminReview(null, item?.sifat_pendataan === SIFAT_REIMBURSE);
    const st = ADMIN_REVIEW_STATUSES.includes(rev.status) ? rev.status : "pending";
    if (st === "approved") {
      approvedCnt += 1;
      approvedTotalIdr += Number(rev.approved_amount_idr || 0);
    } else if (st === "revision_requested") {
      revisionCnt += 1;
    } else if (st === "rejected") {
      rejectedCnt += 1;
    } else {
      pendingCnt += 1;
    }
    if (item?.sifat_pendataan === SIFAT_REIMBURSE) reimbCnt += 1;
    if (item?.detail?.lyra_check?.scopus_discontinued) discCnt += 1;
    return { item, origIdx, rev, status: st };
  });

  const repCnt = items.length - reimbCnt;
  const visible = activeFilter === "all" ? indexed : indexed.filter((row) => row.status === activeFilter);

  const filterBtns = [
    { key: "all", label: `Semua (${items.length})` },
    { key: "pending", label: `Menunggu (${pendingCnt})` },
    { key: "approved", label: `Disetujui (${approvedCnt})` },
    { key: "revision_requested", label: `Revisi (${revisionCnt})` },
    { key: "rejected", label: `Ditolak (${rejectedCnt})` },
  ]
    .map(
      (f) =>
        `<button type="button" class="btn btn-sm ${activeFilter === f.key ? "btn-primary" : ""}" data-admin-queue-filter="${escapeHtml(f.key)}" aria-pressed="${activeFilter === f.key ? "true" : "false"}">${escapeHtml(f.label)}</button>`
    )
    .join("");

  return `
    <div class="card" style="margin-bottom:14px;">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("wallet", 16)} Impor &amp; Verifikasi Pengajuan Reimburse / Pelaporan Dosen (${items.length})</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-primary" id="btn-admin-export-reimburse-xls" ${items.length === 0 ? "disabled" : ""}>${iconSvg("download", 14)} Ekspor Rekap Keuangan (.xls)</button>
          <button type="button" class="btn btn-sm btn-gold" id="btn-admin-export-decisions-json" ${items.length === 0 ? "disabled" : ""}>${iconSvg("upload", 14)} Unduh JSON Keputusan</button>
          ${items.length > 0 ? `<button type="button" class="btn btn-sm btn-danger" id="btn-admin-clear-reimburse-queue">${iconSvg("trash", 14)} Kosongkan Antrean</button>` : ""}
        </div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
        <label class="sr-only" for="input-admin-reimburse-json">Unggah berkas JSON pengajuan reimburse dosen</label>
        <input type="file" id="input-admin-reimburse-json" accept=".json,application/json" multiple class="input" aria-label="Unggah berkas JSON pengajuan reimburse dosen" style="max-width:440px;" />
        <span class="badge badge-gold">Reimburse: ${reimbCnt}</span>
        <span class="badge badge-blue">Pelaporan Saja: ${repCnt}</span>
        ${discCnt > 0 ? `<span class="badge badge-red">${iconSvg("alert", 13)} Discontinued: ${discCnt}</span>` : ""}
      </div>
      <div class="admin-queue-summary">
        <span class="badge badge-slate">Menunggu (${pendingCnt})</span>
        <span class="badge badge-green">Disetujui (${approvedCnt} — Total ${escapeHtml(formatRupiah(approvedTotalIdr))})</span>
        <span class="badge badge-gold">Revisi (${revisionCnt})</span>
        <span class="badge badge-red">Ditolak (${rejectedCnt})</span>
      </div>
      <div class="admin-filter-pills">${filterBtns}</div>
      ${feedback ? `<div class="alert-box ${feedback.ok ? "ok" : "err"}" role="${feedback.ok ? "status" : "alert"}" aria-live="${feedback.ok ? "polite" : "assertive"}">${escapeHtml(feedback.message)}</div>` : ""}
      ${
        items.length === 0
          ? `<div class="empty-mini">
               <div>Unggah satu atau beberapa berkas <code>reimburse_submission_*.json</code> dari dosen untuk melihat antrean verifikasi LP2M &amp; Keuangan.</div>
             </div>`
          : visible.length === 0
            ? `<div class="empty-mini">
                 <div>Tidak ada item dengan filter status terpilih.</div>
                 <button type="button" class="btn btn-sm btn-primary" data-admin-queue-filter="all">${iconSvg("reset", 14)} Tampilkan Semua Status</button>
               </div>`
            : `<div class="table-wrap">
                 <table class="vega-table">
                   <thead>
                     <tr>
                       <th>No</th><th>Dosen Pengusul</th><th>Sifat &amp; Jenis</th>
                       <th>Judul Karya / Rekognisi</th><th>Jurnal / Instansi &amp; LYRA</th><th>Rekening / Surat Tugas</th><th>Keputusan LP2M</th><th>Aksi</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${visible
                       .map(({ item, origIdx, rev, status }, rowIdx) => {
                         const isDisc = Boolean(item.detail?.lyra_check?.scopus_discontinued);
                         const isReimb = item.sifat_pendataan === SIFAT_REIMBURSE;
                         const kr = item.konfirmasi_reimburse || {};
                         const statusBadge =
                           status === "approved"
                             ? `<span class="badge badge-green">Disetujui</span>`
                             : status === "revision_requested"
                               ? `<span class="badge badge-gold">Revisi</span>`
                               : status === "rejected"
                                 ? `<span class="badge badge-red">Ditolak</span>`
                                 : `<span class="badge badge-slate">Menunggu</span>`;
                         const amtHtml =
                           status === "approved"
                             ? `<div style="font-weight:700;color:#166534;font-size:12px;margin-top:3px;">${escapeHtml(formatRupiah(rev.approved_amount_idr))}</div>`
                             : "";
                         const notePreview = rev.reviewer_notes
                           ? `<div style="font-size:12px;color:#475569;margin-top:3px;max-width:210px;">Catatan: ${escapeHtml(rev.reviewer_notes.length > 90 ? rev.reviewer_notes.slice(0, 87) + "..." : rev.reviewer_notes)}</div>`
                           : "";
                         const overridePreview = rev.discontinued_override_reason
                           ? `<div style="font-size:12px;color:#991b1b;margin-top:2px;max-width:210px;">Pengecualian: ${escapeHtml(rev.discontinued_override_reason.length > 70 ? rev.discontinued_override_reason.slice(0, 67) + "..." : rev.discontinued_override_reason)}</div>`
                           : "";

                         return `
                         <tr class="${isDisc ? "row-disc" : ""}">
                           <td>${rowIdx + 1}</td>
                           <td><b>${escapeHtml(item._meta?.author_name || item.authors?.[0]?.name || "-")}</b><br/><small>${escapeHtml(item._meta?.author_key || "-")} · ${escapeHtml(item.fakultas_penulis_1 || "-")}</small></td>
                           <td><span class="badge ${isReimb ? "badge-gold" : "badge-blue"}">${escapeHtml(item.sifat_pendataan)}</span><br/><small>${escapeHtml(item.jenis_publikasi)}</small></td>
                           <td><b>${escapeHtml(item.judul_publikasi)}</b><br/><small>Tahun ${escapeHtml(String(item.tahun_publikasi || "-"))}</small></td>
                           <td>
                             ${escapeHtml(item.detail?.nama_jurnal || item.detail?.rekognisi_instansi || item.detail?.hki_nomor || "-")}
                             ${item.detail?.peringkat_jurnal ? `<br/><span class="badge badge-teal">${escapeHtml(item.detail.peringkat_jurnal)}</span>` : ""}
                             ${isDisc ? `<br/><span class="badge badge-red">${iconSvg("alert", 12)} Discontinued</span>` : ""}
                           </td>
                           <td>
                             ${
                               isReimb
                                 ? `<small>${escapeHtml(kr.rekening_bank || "-")} — ${escapeHtml(kr.rekening_nomor || "-")}<br/>a.n. ${escapeHtml(kr.rekening_nama || "-")} (${escapeHtml(kr.rekening_kantor_cabang || "-")})<br/>ST: ${escapeHtml(kr.tanggal_surat_tugas || "-")}</small>`
                                 : `<span class="badge badge-slate">Non-Reimburse</span>`
                             }
                           </td>
                           <td>
                             ${statusBadge}
                             ${amtHtml}
                             ${notePreview}
                             ${overridePreview}
                           </td>
                           <td>
                             <div style="display:flex;gap:4px;flex-wrap:wrap;">
                               <button type="button" class="btn btn-sm btn-success" data-admin-decide="approved" data-admin-idx="${origIdx}">Setujui</button>
                               <button type="button" class="btn btn-sm btn-gold" data-admin-decide="revision_requested" data-admin-idx="${origIdx}">Revisi</button>
                               <button type="button" class="btn btn-sm btn-danger" data-admin-decide="rejected" data-admin-idx="${origIdx}">Tolak</button>
                               <button type="button" class="btn btn-sm" data-admin-print-sub="${origIdx}">${iconSvg("printer", 13)} Cetak</button>
                               <button type="button" class="btn btn-sm" data-admin-del-sub="${origIdx}" data-admin-del-title="${escapeHtml(item.judul_publikasi || "")}" aria-label="Hapus item ${escapeHtml(item.judul_publikasi || "")} dari antrean">${iconSvg("trash", 14)}</button>
                             </div>
                           </td>
                         </tr>`;
                       })
                       .join("")}
                   </tbody>
                 </table>
               </div>`
      }
    </div>
  `;
}
