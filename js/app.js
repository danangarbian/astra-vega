/**
 * VEGA Web Main SPA Application (Hash Router, All Authors, Campus Dashboard, Discontinued Audit, Extension Import).
 */

import { AstraAuthAdapter, matchSessionToAuthor } from "./auth-adapter.js";
import { renderAuthorDetailPage } from "./author-view.js";
import { renderBarChartSvg, renderDonutChart, renderHorizontalBarChart, renderYearlyTrendChart } from "./charts.js";
import { renderCitationModalContent } from "./citation-format.js";
import {
  applyLiveCacheToPub,
  fetchLiveOpenAlexDetail,
  filterDeepPublications,
  renderDeepModalContent,
  renderDeepSearchPage,
} from "./deep-search.js";
import {
  applyAdminDraftToIndex,
  applyEditsToAuthor,
  buildLecturerUpdateSubmission,
  buildMergedAdminOverrides,
  clearAdminDraft,
  clearLecturerEdits,
  deleteBookEdit,
  deleteIprEdit,
  importPddiktiTextIntoAdminDraft,
  mergeLecturerSubmissionIntoAdminDraft,
  renderBookModalForm,
  renderIprModalForm,
  renderProfileModalForm,
  saveProfileEdit,
  upsertBookEdit,
  upsertIprEdit,
} from "./editor.js";
import {
  buildAstraIngestPayload,
  buildAuthorExcelXml,
  buildAuthorSnapshotJson,
  buildCampusExcelXml,
  buildDeepSearchExcelXml,
  buildDiscontinuedExcelXml,
  triggerDownload,
} from "./exporter.js";
import {
  clearAuthorOverlay,
  loadAuthorOverlay,
  matchPayloadToAuthor,
  mergeExtensionPublications,
  saveAuthorOverlay,
  validateVegaExtensionPayload,
} from "./importer.js";
import { avatarFallbackDataUri, escapeHtml, formatNum, iconSvg, safeHref } from "./utils.js";
import {
  applyAdminReviewDecision,
  buildPrintableSubmissionHtml,
  buildSubmissionExportPackage,
  buildSubmissionsExcelXml,
  computeDefaultSuratTugasDate,
  createEmptySubmission,
  deleteAuthorSubmission,
  exportAdminDecisionsJson,
  loadAdminReimburseQueue,
  loadAuthorSubmissions,
  lookupJournalInLyra,
  normalizeSubmission,
  renderAdminReimburseQueueCard,
  renderPengajuanGateCard,
  renderPengajuanPage,
  saveAdminReimburseQueue,
  SIFAT_REIMBURSE,
  upsertAuthorSubmission,
  validateAndParseSubmissionPackage,
  validateSubmission,
} from "./submission-wizard.js";

export { escapeHtml, safeHref };

const auth = new AstraAuthAdapter({
  mode: "local_hash",
  directoryUrl: "data/auth_directory.json",
  storageKey: "vega_astra_session_v1",
});

const state = {
  campusSummary: null,
  authorsIndex: [],
  publicationsSearch: null,
  authorCache: new Map(),
  discontinuedCache: null,
  route: { page: "authors", key: "" },
  authorTab: "dashboard",
  authorTabSearch: "",
  showProjectsPanel: "",
  simMode: false,
  simDeltas: {},
  filters: {
    q: "",
    prodi: "",
    fakultas: "",
    jabfung: "",
    onlyDiscontinued: false,
    sort: "score_3yr",
  },
  deepFilters: {
    q: "",
    quality: "all",
    prodi: "",
    fakultas: "",
    pubYear: "",
    citedInYear: "all",
    minCitations: 0,
    sort: "year_desc",
  },
  deepPage: 1,
  importPreview: null,
  importTargetKey: "",
  importFeedback: null,
  adminFeedback: null,
  pengajuanDraft: null,
  pengajuanFeedback: null,
  pengajuanLyraMsg: null,
  pengajuanFieldErrors: {},
  pengajuanDirty: false,
  adminReimburseQueue: [],
  adminReimburseFeedback: null,
  adminReimburseFilter: "all",
  localControl: {
    probed: false,
    active: false,
    status: null,
    logs: [],
    pollTimer: null,
    quickOnly: false,
    freshSinta: false,
    repoInput: "",
  },
};

const MODAL_IDS = [
  "login-modal",
  "deep-modal",
  "citation-modal",
  "editor-modal",
  "admin-review-modal",
  "confirm-modal",
];
const modalStack = [];
let pendingConfirmResolve = null;

function announceStatus(message) {
  const el = document.getElementById("vega-live-status");
  if (!el) return;
  el.textContent = "";
  setTimeout(() => {
    el.textContent = String(message || "");
  }, 20);
}

function getFocusableElements(container) {
  if (!container) return [];
  const selectors = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  return Array.from(container.querySelectorAll(selectors)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
}

function openModal(modalOrId, triggerEl = null, focusSelector = null) {
  const modal = typeof modalOrId === "string" ? document.getElementById(modalOrId) : modalOrId;
  if (!modal) return;
  const trig = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const existingIdx = modalStack.findIndex((item) => item.el === modal);
  if (existingIdx >= 0) modalStack.splice(existingIdx, 1);
  modalStack.push({ el: modal, trigger: trig });
  modal.classList.remove("hidden");
  document.body?.classList.add("modal-open");
  const focusTarget =
    (focusSelector ? modal.querySelector(focusSelector) : null) ||
    getFocusableElements(modal)[0] ||
    modal.querySelector(".modal-card");
  if (focusTarget instanceof HTMLElement) {
    focusTarget.focus();
  }
}

function closeModal(modalOrId, { restoreFocus = true } = {}) {
  const modal = typeof modalOrId === "string" ? document.getElementById(modalOrId) : modalOrId;
  if (!modal) return;
  if (modal.id === "confirm-modal" && pendingConfirmResolve) {
    const res = pendingConfirmResolve;
    pendingConfirmResolve = null;
    res(false);
  }
  modal.classList.add("hidden");
  const idx = modalStack.findIndex((item) => item.el === modal);
  let entry = null;
  if (idx >= 0) {
    entry = modalStack.splice(idx, 1)[0];
  }
  if (modalStack.length === 0) {
    document.body?.classList.remove("modal-open");
  }
  if (restoreFocus && entry?.trigger instanceof HTMLElement && entry.trigger.isConnected) {
    entry.trigger.focus();
  }
}

function openConfirmDialog({
  title = "Konfirmasi Tindakan",
  message = "",
  confirmLabel = "Hapus",
  confirmClass = "btn-danger-solid",
  triggerEl = null,
} = {}) {
  const modal = document.getElementById("confirm-modal");
  const titleEl = document.getElementById("confirm-modal-title");
  const descEl = document.getElementById("confirm-modal-desc");
  const acceptBtn = document.getElementById("btn-confirm-accept");
  if (!modal || !titleEl || !descEl || !acceptBtn) {
    return Promise.resolve(false);
  }
  if (pendingConfirmResolve) {
    const prev = pendingConfirmResolve;
    pendingConfirmResolve = null;
    prev(false);
  }
  titleEl.textContent = title;
  descEl.textContent = message;
  acceptBtn.textContent = confirmLabel;
  acceptBtn.className = `btn btn-sm ${confirmClass}`;

  return new Promise((resolve) => {
    pendingConfirmResolve = resolve;
    openModal(modal, triggerEl, "#btn-confirm-cancel");
  });
}

function resolveConfirmDialog(accepted) {
  const modal = document.getElementById("confirm-modal");
  const res = pendingConfirmResolve;
  pendingConfirmResolve = null;
  closeModal(modal, { restoreFocus: true });
  if (res) res(Boolean(accepted));
}

function isPengajuanDraftDirty() {
  if (state.pengajuanDirty) return true;
  if (!state.pengajuanDraft) return false;
  const cur = syncPengajuanDraftFromDom();
  const d = cur.detail || {};
  const kr = cur.konfirmasi_reimburse || {};
  return Boolean(
    String(cur.judul_publikasi || "").trim() ||
    String(d.nama_jurnal || "").trim() ||
    String(d.judul_penelitian_pengabdian || "").trim() ||
    String(d.tautan_doi || "").trim() ||
    String(d.hki_nomor || "").trim() ||
    String(d.isbn || "").trim() ||
    String(d.rekognisi_instansi || "").trim() ||
    String(d.rekognisi_deskripsi || "").trim() ||
    String(kr.rekening_bank || "").trim() ||
    String(kr.rekening_nomor || "").trim() ||
    String(kr.rekening_nama || "").trim() ||
    String(kr.rekening_kantor_cabang || "").trim() ||
    String(kr.link_full_text || "").trim() ||
    String(kr.pernyataan_konfirmasi || "").trim()
  );
}

function parseHashRoute() {
  const rawFull = String(globalThis.location?.hash || "#/authors").replace(/^#/, "");
  const [rawPath, rawQuery = ""] = rawFull.split("?");
  const params = new URLSearchParams(rawQuery);
  const parts = rawPath.split("/").filter(Boolean);
  if (parts[0] === "author" && parts[1]) {
    return {
      page: "author",
      key: decodeURIComponent(parts[1]),
      tab: params.get("tab") || "",
      sim: params.get("sim") === "1",
    };
  }
  if (parts[0] === "dashboard") return { page: "dashboard", key: "", tab: "", sim: false };
  if (parts[0] === "deep-search") return { page: "deep-search", key: "", tab: "", sim: false };
  if (parts[0] === "discontinued") return { page: "discontinued", key: "", tab: "", sim: false };
  if (parts[0] === "pengajuan") return { page: "pengajuan", key: "", tab: "", sim: false };
  if (parts[0] === "import") return { page: "import", key: "", tab: "", sim: false };
  if (parts[0] === "admin") return { page: "admin", key: "", tab: "", sim: false };
  return { page: "authors", key: "", tab: "", sim: false };
}

function syncStateFromRoute(route) {
  state.authorTab = route?.tab || "dashboard";
  state.authorTabSearch = "";
  state.showProjectsPanel = "";
  state.simMode = Boolean(route?.sim);
  state.simDeltas = {};
}

function navigate(hash) {
  if (globalThis.location) {
    globalThis.location.hash = hash;
  }
}

async function fetchJson(url) {
  const resp = await fetch(url, { cache: "no-store" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} saat memuat ${url}`);
  return resp.json();
}

async function loadAuthorProfile(key) {
  let baseData = null;
  let hasOverlay = false;
  const overlay = loadAuthorOverlay(key);
  if (overlay) {
    baseData = overlay;
    hasOverlay = true;
  } else if (state.authorCache.has(key)) {
    baseData = state.authorCache.get(key);
  } else {
    baseData = await fetchJson(`data/authors/${encodeURIComponent(key)}.json`);
    state.authorCache.set(key, baseData);
  }
  const edited = applyEditsToAuthor(baseData, key, auth.isAdmin());
  return {
    data: edited.data,
    hasOverlay,
    hasLocalEdits: edited.hasLocalEdits,
    hasLecturerSubmission: edited.hasLecturerSubmission,
  };
}

export function getCurrentUserAuthorKey() {
  if (!auth.isAuthenticated() || auth.isAdmin()) return "";
  const sess = auth.getSession();
  const baseList = applyAdminDraftToIndex(state.authorsIndex || []);
  const matched = matchSessionToAuthor(sess, baseList);
  return matched?.key ? String(matched.key) : "";
}

export function canViewAuthorDiscontinued(authorKey) {
  if (!auth.isAuthenticated()) return false;
  if (auth.isAdmin()) return true;
  const ownKey = getCurrentUserAuthorKey();
  return Boolean(ownKey && String(authorKey || "") === ownKey);
}

function getFilteredAuthors() {
  const f = state.filters;
  const q = f.q.trim().toLowerCase();
  const baseList = applyAdminDraftToIndex(state.authorsIndex);
  const filtered = baseList.filter((a) => {
    if (f.prodi && a.prodi !== f.prodi) return false;
    if (f.fakultas && a.fakultas !== f.fakultas) return false;
    if (f.jabfung && a.jabfung !== f.jabfung) return false;
    if (auth.isAdmin() && f.onlyDiscontinued && Number(a.counts?.discontinued_alerts || 0) <= 0) return false;
    if (q) {
      const hay = `${a.display_name || ""} ${a.name || ""} ${a.sinta_id || ""} ${a.gscholar_id || ""} ${a.nidn || ""} ${a.prodi || ""} ${(a.subjects || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (f.sort === "score_overall") return (b.sinta_score_overall || 0) - (a.sinta_score_overall || 0);
    if (f.sort === "scopus_docs") return (b.counts?.scopus || 0) - (a.counts?.scopus || 0);
    if (f.sort === "h_scopus") return (b.h_index_scopus || 0) - (a.h_index_scopus || 0);
    if (f.sort === "name_az") return String(a.name || "").localeCompare(String(b.name || ""), "id");
    return (b.sinta_score_3yr || 0) - (a.sinta_score_3yr || 0);
  });

  return filtered;
}

export function computeAuthorsSideStats(authorsList = []) {
  const list = Array.isArray(authorsList) ? authorsList : [];
  let withSinta = 0;
  let activeCount = 0;
  let mergedPublications = 0;
  let scopus = 0;
  let garuda = 0;
  let gs = 0;
  let wos = 0;
  let discontinuedAlerts = 0;
  const jabfung = {};

  for (const a of list) {
    if (a?.sinta_id) withSinta += 1;
    if (a?.active) activeCount += 1;
    const c = a?.counts || {};
    mergedPublications += Number(c.merged_publications || 0);
    scopus += Number(c.scopus || 0);
    garuda += Number(c.garuda || 0);
    gs += Number(c.gs || 0);
    wos += Number(c.wos || 0);
    discontinuedAlerts += Number(c.discontinued_alerts || 0);
    const jf = String(a?.jabfung || "Tidak Diketahui").trim() || "Tidak Diketahui";
    jabfung[jf] = (jabfung[jf] || 0) + 1;
  }

  const jabfungSorted = Object.fromEntries(
    Object.entries(jabfung).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "id"))
  );

  return {
    totalAuthors: list.length,
    withSinta,
    activeCount,
    mergedPublications,
    scopus,
    garuda,
    gs,
    wos,
    discontinuedAlerts,
    jabfung: jabfungSorted,
  };
}

function buildAuthorsScopeBadge(filters, totalCount) {
  const f = filters || {};
  const parts = [];
  if (f.fakultas) parts.push(`Fakultas ${f.fakultas}`);
  if (f.prodi) parts.push(`Prodi ${f.prodi}`);
  if (f.jabfung) parts.push(`Jabfung ${f.jabfung}`);
  if (String(f.q || "").trim()) parts.push(`Pencarian "${String(f.q).trim()}"`);
  if (f.onlyDiscontinued) parts.push("Discontinued Alert");
  if (parts.length === 0) {
    return `Cakupan: Seluruh Kampus (${totalCount} Dosen)`;
  }
  return `Cakupan: ${parts.join(" • ")} — ${totalCount} Dosen`;
}

function renderLecturerWorkspaceCard() {
  if (!auth.isAuthenticated() || auth.isAdmin()) return "";
  const sess = auth.getSession();
  const baseList = applyAdminDraftToIndex(state.authorsIndex);
  const matched = matchSessionToAuthor(sess, baseList);
  if (!matched) return "";

  const c = matched.counts || {};
  const cached = state.authorCache.get(matched.key);
  const gsCites = cached?.dashboard?.stat_table?.gscholar?.citation;
  const scCites = cached?.dashboard?.stat_table?.scopus?.citation;
  const citeMain = cached ? formatNum(Number(gsCites || 0)) : "Memuat...";
  const citeSub = cached ? `Scopus: ${formatNum(Number(scCites || 0))} • GS: ${formatNum(Number(gsCites || 0))}` : "Sinkron profil...";
  const discCount = Number(c.discontinued_alerts || 0);

  return `
    <section class="card lecturer-workspace-card" id="lecturer-workspace-card">
      <div class="card-title" style="margin-bottom:8px;">
        <span class="card-title-text">${iconSvg("user", 16)} Meja Kerja Saya — Halo, ${escapeHtml(matched.display_name || matched.name)}</span>
        <span class="badge badge-teal">${escapeHtml(matched.prodi)} · ${escapeHtml(matched.fakultas)}</span>
      </div>
      <div class="summary-metrics-strip workspace-kpis-strip">
        <div class="summary-metric-cell">
          <span class="summary-metric-lbl">Publikasi Saya</span>
          <strong class="summary-metric-val">${formatNum(c.merged_publications || 0)}</strong>
          <span class="summary-metric-sub">Scopus: ${Number(c.scopus || 0)} · GS: ${Number(c.gs || 0)}</span>
        </div>
        <div class="summary-metric-cell">
          <span class="summary-metric-lbl">Sitasi</span>
          <strong class="summary-metric-val">${escapeHtml(citeMain)}</strong>
          <span class="summary-metric-sub">${escapeHtml(citeSub)}</span>
        </div>
        <div class="summary-metric-cell">
          <span class="summary-metric-lbl">Skor SINTA</span>
          <strong class="summary-metric-val">${formatNum(matched.sinta_score_overall || 0)} <small class="metric-inline-sub">/ ${formatNum(matched.sinta_score_3yr || 0)}</small></strong>
          <span class="summary-metric-sub">Total / 3Th (#${Number(matched.affil_rank_3yr || 0)})</span>
        </div>
        <div class="summary-metric-cell">
          <span class="summary-metric-lbl">Audit Discontinued</span>
          <strong class="summary-metric-val" style="color:${discCount > 0 ? "var(--crimson)" : "var(--emerald)"}">${discCount > 0 ? `${discCount} Artikel` : "Bersih"}</strong>
          <span class="summary-metric-sub">${discCount > 0 ? "Periksa tab Mutasi di profil" : "Tidak ada temuan"}</span>
        </div>
      </div>
      <div class="workspace-actions">
        <button type="button" class="btn btn-sm btn-primary" data-open-author="${escapeHtml(matched.key)}">${iconSvg("user", 14)} Buka Profil &amp; Sunting Data Saya</button>
        <button type="button" class="btn btn-sm btn-gold" id="btn-workspace-pengajuan">${iconSvg("file", 14)} Ajukan Reimburse / Lapor Karya</button>
        <button type="button" class="btn btn-sm btn-gold" id="btn-workspace-sim" data-key="${escapeHtml(matched.key)}">${iconSvg("calc", 14)} Simulator What-If SINTA</button>
        <button type="button" class="btn btn-sm" id="btn-workspace-import">${iconSvg("download", 14)} Impor JSON VEGA Ext</button>
        <button type="button" class="btn btn-sm" id="btn-workspace-export-xls" data-key="${escapeHtml(matched.key)}">${iconSvg("download", 14)} Ekspor Excel Karya Saya</button>
      </div>
    </section>
  `;
}

function buildAcademicRankSegments(jabfungMap) {
  const palette = {
    Profesor: "#b45309",
    "Lektor Kepala": "#0f766e",
    Lektor: "#1b3b6f",
    "Asisten Ahli": "#334155",
    "Tenaga Pengajar": "#64748b",
  };
  return Object.entries(jabfungMap || {}).map(([label, value], idx) => ({
    label,
    value,
    color: palette[label] || ["#1b3b6f", "#0f766e", "#b45309", "#64748b", "#991b1b"][idx % 5],
  }));
}

function renderAllAuthorsPage() {
  const cs = state.campusSummary || {};
  const dist = cs.distributions || {};
  const prodis = Object.keys(dist.prodi || {}).sort();
  const fakultas = Object.keys(dist.fakultas || {}).sort();
  const jabfungs = Object.keys(dist.jabatan_fungsional || {});
  const isLoggedIn = auth.isAuthenticated();
  const isAdmin = auth.isAdmin();
  const ownKey = getCurrentUserAuthorKey();
  const ownAuthor = ownKey ? applyAdminDraftToIndex(state.authorsIndex).find((a) => a.key === ownKey) : null;
  const ownDiscCount = Number(ownAuthor?.counts?.discontinued_alerts || 0);
  const f = !isAdmin && state.filters.onlyDiscontinued
    ? { ...state.filters, onlyDiscontinued: false }
    : state.filters;
  const filtered = getFilteredAuthors();
  const sideStats = computeAuthorsSideStats(filtered);
  const scopeBadgeText = buildAuthorsScopeBadge(f, sideStats.totalAuthors);
  const workspaceHtml = renderLecturerWorkspaceCard();
  const hasActiveFilter = Boolean(
    String(f.q || "").trim() || f.prodi || f.fakultas || f.jabfung || f.onlyDiscontinued || (f.sort && f.sort !== "score_3yr")
  );

  const listHtml =
    filtered.length === 0
      ? `<div class="empty-state">
           <h2 class="empty-title">Tidak ada dosen yang cocok</h2>
           <p class="empty-desc">Ubah kata kunci pencarian atau setel ulang filter Program Studi, Fakultas, atau Jabatan Fungsional.</p>
           <div class="empty-actions">
             <button type="button" class="btn btn-sm btn-primary" id="btn-reset-authors-filter">${iconSvg("reset", 14)} Reset Filter Pencarian</button>
           </div>
         </div>`
      : filtered
          .map((a) => {
            const c = a.counts || {};
            const disc = Number(c.discontinued_alerts || 0);
            const fallback = avatarFallbackDataUri(a.name);
            const src = safeHref(a.avatar_url) || fallback;
            const statusChips = [];
            if (!a.active) {
              statusChips.push(`<span class="badge badge-slate">Non-Aktif</span>`);
            }
            if (canViewAuthorDiscontinued(a.key) && disc > 0) {
              statusChips.push(`<span class="badge badge-red">${iconSvg("alert", 12)} ${disc} Discontinued</span>`);
            }
            return `
              <article class="author-card">
                <img class="author-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(a.display_name)}" loading="lazy" onerror="this.onerror=null;this.src='${escapeHtml(fallback)}'" />
                <div class="author-info">
                  <div class="author-name-row">
                    <button type="button" class="author-name-btn" data-open-author="${escapeHtml(a.key)}">${escapeHtml(a.display_name || a.name)}</button>
                    ${statusChips.length ? `<div class="author-badges">${statusChips.join("")}</div>` : ""}
                  </div>
                  <div class="author-meta-primary">
                    <span>${escapeHtml(a.prodi)}</span>
                    <span aria-hidden="true">·</span>
                    <span>${escapeHtml(a.fakultas)}</span>
                    <span aria-hidden="true">·</span>
                    <span>${escapeHtml(a.jabfung)}</span>
                  </div>
                  <div class="author-meta-secondary">
                    <span>Scopus <strong>${Number(c.scopus || 0)}</strong> · Garuda <strong>${Number(c.garuda || 0)}</strong> · Google Scholar <strong>${Number(c.gs || 0)}</strong></span>
                    <span class="author-id-sub">SINTA ${escapeHtml(a.sinta_id || "-")}${a.verified ? " · Terverifikasi" : ""}</span>
                  </div>
                </div>
                <div class="author-scores">
                  <div class="score-metrics">
                    <div class="score-metric">
                      <strong class="score-val-primary">${formatNum(a.sinta_score_3yr)}</strong>
                      <span>Skor 3Th</span>
                    </div>
                    <div class="score-metric">
                      <strong class="score-val-secondary">${formatNum(a.sinta_score_overall)}</strong>
                      <span>Skor Total</span>
                    </div>
                  </div>
                  <button type="button" class="btn btn-sm btn-primary" data-open-author="${escapeHtml(a.key)}">Lihat Profil</button>
                </div>
              </article>
            `;
          })
          .join("");

  return `
    ${workspaceHtml}

    <section class="scope-summary-strip" id="authors-side-summary" aria-label="Ringkasan Cakupan Direktori">
      <div class="scope-summary-top">
        <div class="scope-badge-wrap">
          <span class="scope-pill" id="authors-scope-badge">${escapeHtml(scopeBadgeText)}</span>
        </div>
        <div class="scope-metrics-inline">
          <div class="scope-metric">
            <span class="scope-metric-lbl">Total Peneliti</span>
            <strong class="scope-metric-val" id="side-total-authors">${sideStats.totalAuthors}</strong>
            <span class="scope-metric-sub">${sideStats.withSinta} ber-SINTA · ${sideStats.activeCount} Aktif</span>
          </div>
          <div class="scope-metric">
            <span class="scope-metric-lbl">Publikasi Terverifikasi</span>
            <strong class="scope-metric-val" id="side-total-pubs">${formatNum(sideStats.mergedPublications)}</strong>
            <span class="scope-metric-sub">Scopus ${formatNum(sideStats.scopus)} · Garuda ${formatNum(sideStats.garuda)} · GS ${formatNum(sideStats.gs)}</span>
          </div>
          ${
            isAdmin
              ? `<button type="button" class="scope-alert-btn" id="card-goto-disc">
                   ${iconSvg("alert", 14)}
                   <span><strong>${sideStats.discontinuedAlerts}</strong> Discontinued Alerts · Lihat Audit</span>
                 </button>`
              : isLoggedIn && ownKey
                ? `<button type="button" class="scope-alert-btn" id="card-goto-disc">
                     ${iconSvg("alert", 14)}
                     <span>Audit Discontinued Saya: <strong>${ownDiscCount}</strong></span>
                   </button>`
                : ""
          }
        </div>
      </div>
      <details class="disclosure-panel scope-disclosure">
        <summary>Lihat Distribusi Peringkat Akademik (Jabfung)</summary>
        <div class="scope-disclosure-body">
          ${renderDonutChart(buildAcademicRankSegments(sideStats.jabfung), { size: 144, thickness: 24, centerLabel: "Dosen" })}
        </div>
      </details>
    </section>

    <section class="filter-panel" aria-label="Pencarian dan Filter Dosen">
      <div class="search-row">
        <label class="sr-only" for="filter-q">Cari nama dosen, program studi, NIDN, atau bidang kepakaran</label>
        <input id="filter-q" class="search-input" type="search" aria-label="Cari nama dosen, program studi, NIDN, atau bidang kepakaran" placeholder="Cari nama dosen, program studi, NIDN, atau bidang kepakaran..." value="${escapeHtml(f.q)}" />
        ${
          hasActiveFilter
            ? `<button type="button" class="btn btn-outline" id="btn-reset-authors-inline">Reset</button>`
            : ""
        }
      </div>

      <div class="filter-grid">
        <label class="filter-field" for="filter-prodi">
          <span>Program Studi</span>
          <select id="filter-prodi">
            <option value="">Semua Prodi (${prodis.length})</option>
            ${prodis.map((p) => `<option value="${escapeHtml(p)}" ${f.prodi === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
          </select>
        </label>
        <label class="filter-field" for="filter-fakultas">
          <span>Fakultas</span>
          <select id="filter-fakultas">
            <option value="">Semua Fakultas</option>
            ${fakultas.map((fk) => `<option value="${escapeHtml(fk)}" ${f.fakultas === fk ? "selected" : ""}>${escapeHtml(fk)}</option>`).join("")}
          </select>
        </label>
        <label class="filter-field" for="filter-jabfung">
          <span>Jabatan Fungsional</span>
          <select id="filter-jabfung">
            <option value="">Semua Jabfung</option>
            ${jabfungs.map((jf) => `<option value="${escapeHtml(jf)}" ${f.jabfung === jf ? "selected" : ""}>${escapeHtml(jf)}</option>`).join("")}
          </select>
        </label>
        <label class="filter-field" for="filter-sort">
          <span>Urutkan</span>
          <select id="filter-sort">
            <option value="score_3yr" ${f.sort === "score_3yr" ? "selected" : ""}>Skor 3 Tahun Tertinggi</option>
            <option value="score_overall" ${f.sort === "score_overall" ? "selected" : ""}>Skor Total Tertinggi</option>
            <option value="scopus_docs" ${f.sort === "scopus_docs" ? "selected" : ""}>Dokumen Scopus Terbanyak</option>
            <option value="h_scopus" ${f.sort === "h_scopus" ? "selected" : ""}>H-Index Scopus Tertinggi</option>
            <option value="name_az" ${f.sort === "name_az" ? "selected" : ""}>Nama A–Z</option>
          </select>
        </label>
      </div>

      <div class="filter-footer">
        <p class="result-summary result-count" aria-live="polite">Menampilkan <strong>${filtered.length}</strong> dari <strong>${state.authorsIndex.length}</strong> dosen ITB Asia Malang</p>
        ${
          isAdmin
            ? `<label class="check-pill" for="filter-disc">
                 <input type="checkbox" id="filter-disc" ${f.onlyDiscontinued ? "checked" : ""} />
                 <span>Hanya tampilkan dosen dengan Discontinued Alert</span>
               </label>`
            : `<span class="filter-hint-text">Klik <strong>Lihat Profil</strong> untuk melihat rekam publikasi &amp; sitasi tiap dosen.</span>`
        }
      </div>
    </section>

    <div class="author-list">${listHtml}</div>
  `;
}

function renderCampusDashboardPage() {
  const cs = state.campusSummary || {};
  const totals = cs.totals || {};
  const lc = cs.lyra_crosscheck || {};
  const dist = cs.distributions || {};
  const isLoggedIn = auth.isAuthenticated();
  const isAdmin = auth.isAdmin();

  return `
    <div class="section-head-row">
      <div>
        <h1 class="page-heading">Dasbor Akademik Kampus — ITB Asia Malang</h1>
        <p class="page-subheading">Rekap kinerja riset dan publikasi ${cs.sources?.sinta_authors_harvested || 0} profil dosen · Pembaruan referensi ${escapeHtml(lc.lyra_generated_at || "-")}</p>
      </div>
      ${
        isLoggedIn
          ? `<button type="button" class="btn btn-primary" id="btn-export-campus-xls">${iconSvg("download", 15)} Ekspor Rekap 84 Dosen (.xls)</button>`
          : `<span class="badge badge-slate">${iconSvg("lock", 13)} Login Dosen untuk Ekspor Excel Rekap</span>`
      }
    </div>

    <section class="campus-kpi-strip" aria-label="Ringkasan Metrik Kampus">
      <div class="campus-kpi-cell">
        <span class="campus-kpi-lbl">Total Dosen</span>
        <strong class="campus-kpi-val">${cs.total_lecturers || 0}</strong>
        <span class="campus-kpi-sub">${cs.lecturers_with_sinta || 0} ber-SINTA ID</span>
      </div>
      <div class="campus-kpi-cell">
        <span class="campus-kpi-lbl">Publikasi Terverifikasi</span>
        <strong class="campus-kpi-val">${formatNum(totals.merged_publications)}</strong>
        <span class="campus-kpi-sub">${formatNum(lc.lyra_matched_publications)} cocok katalog LYRA</span>
      </div>
      <div class="campus-kpi-cell">
        <span class="campus-kpi-lbl">Scopus / Garuda</span>
        <strong class="campus-kpi-val">${formatNum(totals.scopus_documents)} / ${formatNum(totals.garuda_documents)}</strong>
        <span class="campus-kpi-sub">GS: ${formatNum(totals.gs_documents)} · WoS: ${formatNum(totals.wos_documents)}</span>
      </div>
      <div class="campus-kpi-cell">
        <span class="campus-kpi-lbl">Riset &amp; PkM (LP2M)</span>
        <strong class="campus-kpi-val">${formatNum(totals.researches)} / ${formatNum(totals.services)}</strong>
        <span class="campus-kpi-sub">Buku: ${totals.books || 0} · HKI: ${totals.iprs || 0}</span>
      </div>
      ${
        isAdmin
          ? `<button type="button" class="campus-kpi-cell campus-kpi-alert" id="dash-goto-disc">
               <span class="campus-kpi-lbl">${iconSvg("alert", 13)} Discontinued Alerts</span>
               <strong class="campus-kpi-val">${totals.discontinued_alerts || 0}</strong>
               <span class="campus-kpi-sub">DOAJ: ${lc.doaj_matched || 0} · Diamond: ${lc.diamond_oa_matched || 0}</span>
             </button>`
          : `<div class="campus-kpi-cell">
               <span class="campus-kpi-lbl">Sitasi &amp; Open Access</span>
               <strong class="campus-kpi-val">${formatNum(totals.total_yearly_citations || 0)}</strong>
               <span class="campus-kpi-sub">DOAJ: ${lc.doaj_matched || 0} · Diamond OA: ${lc.diamond_oa_matched || 0}</span>
             </div>`
      }
    </section>

    <div class="charts-two-col">
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("trend", 16)} Tren Publikasi Tahunan Kampus</span></div>
        ${renderYearlyTrendChart(cs.publications_by_year || {}, { width: 460, height: 170 })}
      </div>
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("chart", 16)} Tren Sitasi per Tahun Kampus (LP2M DB &amp; OpenAlex)</span></div>
        ${renderBarChartSvg(cs.citations_by_year || {}, { width: 460, height: 170, unitLabel: "sitasi" })}
      </div>
    </div>

    <div class="charts-two-col">
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("award", 16)} Peringkat Akademik (Jabatan Fungsional)</span></div>
        ${renderDonutChart(buildAcademicRankSegments(dist.jabatan_fungsional), { centerLabel: "Dosen" })}
      </div>
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("chart", 16)} Mutu Publikasi Cocok LYRA (Kuartil Scopus)</span></div>
        ${renderDonutChart(
          [
            { label: "Q1", value: lc.quartiles?.Q1 || 0, color: "#0f766e" },
            { label: "Q2", value: lc.quartiles?.Q2 || 0, color: "#1b3b6f" },
            { label: "Q3", value: lc.quartiles?.Q3 || 0, color: "#b45309" },
            { label: "Q4", value: lc.quartiles?.Q4 || 0, color: "#b91c1c" },
            { label: "No-Q/-", value: lc.quartiles?.["-"] || 0, color: "#64748b" },
          ],
          { centerLabel: "Scopus" }
        )}
      </div>
    </div>

    <div class="charts-two-col">
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("building", 16)} Sebaran Dosen per Program Studi</span></div>
        ${renderHorizontalBarChart(dist.prodi, { color: "#1b3b6f" })}
      </div>
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("building", 16)} Sebaran Dosen per Fakultas &amp; Peringkat SINTA</span></div>
        ${renderHorizontalBarChart(dist.fakultas, { color: "#0f766e" })}
        <div style="margin-top:14px;display:flex;gap:6px;flex-wrap:wrap;">
          ${Object.entries(lc.sinta_ranks || {})
            .map(([r, cnt]) => `<span class="badge badge-teal">${escapeHtml(r)}: ${cnt}</span>`)
            .join("")}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title"><span class="card-title-text">${iconSvg("award", 16)} 15 Besar Dosen (Skor SINTA 3 Tahun)</span></div>
      <div class="table-wrap">
        <table class="vega-table">
          <thead><tr><th>Peringkat</th><th>Nama &amp; Gelar</th><th>Prodi</th><th>SINTA ID</th><th>Skor 3Th</th><th>Skor Total</th><th>Aksi</th></tr></thead>
          <tbody>
            ${(cs.top_authors_3yr || [])
              .map(
                (t) => `
              <tr>
                <td class="num-cell"><strong>#${t.affil_rank_3yr}</strong></td>
                <td><strong>${escapeHtml(t.display_name)}</strong></td>
                <td>${escapeHtml(t.prodi)}</td>
                <td class="num-cell">${escapeHtml(t.sinta_id)}</td>
                <td class="num-cell"><strong>${formatNum(t.sinta_score_3yr)}</strong></td>
                <td class="num-cell">${formatNum(t.sinta_score_overall)}</td>
                <td><button type="button" class="btn btn-sm" data-open-author="${escapeHtml(t.key)}">Lihat Profil</button></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function ensureDiscontinuedAlerts() {
  if (!auth.isAuthenticated()) return [];
  const isAdmin = auth.isAdmin();
  const ownKey = getCurrentUserAuthorKey();
  const scopeKey = isAdmin ? "admin" : `own:${ownKey || "none"}`;
  if (state.discontinuedCache && state.discontinuedCache.scopeKey === scopeKey) {
    return state.discontinuedCache.rows;
  }
  const baseList = applyAdminDraftToIndex(state.authorsIndex);
  const targets = isAdmin
    ? baseList.filter((a) => Number(a.counts?.discontinued_alerts || 0) > 0)
    : ownKey
      ? baseList.filter((a) => a.key === ownKey)
      : [];
  const loaded = await Promise.all(targets.map((a) => loadAuthorProfile(a.key)));
  const rows = [];
  loaded.forEach(({ data }, i) => {
    const a = targets[i];
    for (const p of data.publications_merged || []) {
      if (p.lyra_discontinued_alert) {
        rows.push({
          author_key: a.key,
          author_name: a.display_name || a.name,
          prodi: a.prodi,
          sinta_id: a.sinta_id,
          title: p.title,
          venue: p.venue,
          lyra_issn: p.lyra_issn,
          year: p.year,
          lyra_url: p.lyra_url,
        });
      }
    }
  });
  state.discontinuedCache = { scopeKey, rows };
  return rows;
}

export function renderDiscontinuedGateCard() {
  return `
    <div class="card" id="discontinued-gate-card">
      <div class="card-title"><span class="card-title-text">${iconSvg("lock", 16)} Audit Jurnal Scopus Discontinued</span></div>
      <div class="alert-box info" style="margin-top:0;">
        Halaman Audit Jurnal Discontinued khusus untuk <b>Dosen &amp; Admin LP2M ITB Asia Malang</b>.
        Silakan masuk menggunakan <b>NIDN / NUPTK</b> atau akun <b>Admin LP2M</b> untuk melihat rincian audit internal.
      </div>
      <button class="btn btn-primary" type="button" id="btn-open-login-from-disc">${iconSvg("lock", 14)} Login Dosen / Admin</button>
    </div>
  `;
}

export function renderDiscontinuedPage(rows, isLoggedIn = auth.isAuthenticated(), opts = {}) {
  if (!isLoggedIn) {
    return renderDiscontinuedGateCard();
  }
  const isAdminView = opts?.isAdmin !== undefined ? Boolean(opts.isAdmin) : !opts?.ownAuthorKey;
  const ownKey = String(opts?.ownAuthorKey || "");
  const rawRows = Array.isArray(rows) ? rows : [];
  const scopedRows = isAdminView
    ? rawRows
    : ownKey
      ? rawRows.filter((r) => String(r.author_key || "") === ownKey)
      : [];
  const titleText = isAdminView
    ? `Audit Publikasi pada Jurnal Scopus Discontinued (${scopedRows.length} Temuan)`
    : `Audit Publikasi Saya pada Jurnal Scopus Discontinued (${scopedRows.length} Temuan)`;
  const alertHtml = isAdminView
    ? `Daftar di bawah ini adalah publikasi dosen ITB Asia Malang yang terdeteksi berstatus <b>Discontinued</b> pada LYRA Reference Cache (Elsevier Oct 2026 + ScimagoJR). Verifikasi sebelum klaim akreditasi atau insentif.`
    : `Menampilkan hanya publikasi milik <b>akun Anda</b> yang terdeteksi berstatus <b>Discontinued</b> pada LYRA Reference Cache (Elsevier Oct 2026 + ScimagoJR). Audit Discontinued milik dosen lain bersifat privat.`;
  const emptyText = isAdminView
    ? "Tidak ada publikasi yang terdeteksi pada jurnal berstatus Discontinued."
    : "Tidak ada publikasi Anda yang terdeteksi pada jurnal berstatus Discontinued.";
  return `
    <div class="card">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("alert", 16)} ${escapeHtml(titleText)}</span>
        ${scopedRows.length > 0 ? `<button type="button" class="btn btn-sm btn-danger" id="btn-export-disc-xls">${iconSvg("download", 14)} Ekspor Excel Audit (.xls)</button>` : ""}
      </div>
      <div class="alert-box ${scopedRows.length > 0 ? "err" : "info"}" role="alert" style="margin-top:0;">
        ${alertHtml}
      </div>
      ${
        scopedRows.length === 0
          ? `<div class="empty-mini">
               <div>${escapeHtml(emptyText)}</div>
               <a class="btn btn-sm btn-primary" href="#/authors">Kembali ke Direktori Dosen</a>
             </div>`
          : `<div class="table-wrap">
               <table class="vega-table">
                 <thead><tr><th>No</th><th>Dosen</th><th>Prodi</th><th>Judul Publikasi</th><th>Jurnal / Venue</th><th>ISSN</th><th>Tahun</th><th>Aksi</th></tr></thead>
                 <tbody>
                   ${scopedRows
                     .map(
                       (r, idx) => `
                     <tr class="row-disc">
                       <td>${idx + 1}</td>
                       <td><b>${escapeHtml(r.author_name)}</b></td>
                       <td>${escapeHtml(r.prodi)}</td>
                       <td>${escapeHtml(r.title)}</td>
                       <td>${escapeHtml(r.venue)}</td>
                       <td><code>${escapeHtml(r.lyra_issn || "-")}</code></td>
                       <td>${escapeHtml(r.year || "-")}</td>
                       <td><button type="button" class="btn btn-sm" data-open-author="${escapeHtml(r.author_key)}">Lihat Profil</button></td>
                     </tr>`
                     )
                     .join("")}
                 </tbody>
               </table>
             </div>`
      }
    </div>
  `;
}

function renderVegaExtensionDownloadCard() {
  return `
    <div class="card ext-download-card" style="margin-bottom:16px;">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("puzzle", 16)} Unduh &amp; Pasang VEGA Extension v3.0.0</span>
        <span class="badge badge-gold">Chrome · Edge · Firefox</span>
      </div>
      <p style="margin:0 0 12px 0;color:var(--astra-text-secondary);">
        Ekstensi browser resmi ekosistem <b>ASTRA</b> untuk membaca profil Google Scholar dosen secara langsung, mencocokkan jurnal terhadap <b>LYRA (77.838+ jurnal Scopus/SINTA/DOAJ/Discontinued)</b>, dan mengekspor berkas <code>VEGA_ASTRA_*.json</code> siap impor ke VEGA Web.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px;">
        <a class="btn btn-primary" href="./downloads/VEGA_Extension_v3.0.0.zip" download="VEGA_Extension_v3.0.0.zip">${iconSvg("download", 15)} Unduh VEGA Ext v3.0.0 (.zip)</a>
        <a class="btn btn-sm" href="./downloads/CARA_INSTALL_VEGA.md" target="_blank" rel="noopener noreferrer">${iconSvg("book", 14)} Baca Panduan Lengkap (CARA_INSTALL_VEGA.md)</a>
      </div>
      <div class="ext-steps-grid">
        <div class="ext-step-item">
          <div class="ext-step-num">1</div>
          <div>
            <strong>Unduh &amp; Ekstrak ZIP</strong>
            <div class="ext-step-desc">Ekstrak <code>VEGA_Extension_v3.0.0.zip</code> ke folder permanen (misal <code>D:\\VEGA-Extension\\</code>) hingga terlihat berkas <code>manifest.json</code>.</div>
          </div>
        </div>
        <div class="ext-step-item">
          <div class="ext-step-num">2</div>
          <div>
            <strong>Pasang di Browser</strong>
            <div class="ext-step-desc">
              <b>Chrome/Edge:</b> buka <code>chrome://extensions/</code> atau <code>edge://extensions/</code> → aktifkan <b>Developer mode</b> → pilih <b>Load unpacked</b> → pilih folder ekstrak.<br />
              <b>Firefox:</b> buka <code>about:debugging#/runtime/this-firefox</code> → <b>Load Temporary Add-on...</b> → pilih <code>manifest.json</code>.
            </div>
          </div>
        </div>
        <div class="ext-step-item">
          <div class="ext-step-num">3</div>
          <div>
            <strong>Sinkronkan Cache LYRA</strong>
            <div class="ext-step-desc">Sematkan ikon <b>VEGA</b> di bilah alat browser, buka popup-nya, lalu klik <b>Sync Cache LYRA Sekarang</b>.</div>
          </div>
        </div>
        <div class="ext-step-item">
          <div class="ext-step-num">4</div>
          <div>
            <strong>Ekspor JSON ASTRA &amp; Impor</strong>
            <div class="ext-step-desc">Buka profil Google Scholar Anda, periksa lencana Q1–Q4 / S1–S6 / Discontinued, klik <b>Export JSON ASTRA</b>, lalu unggah di formulir bawah.</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderImportPage() {
  const isLoggedIn = auth.isAuthenticated();
  const downloadCard = renderVegaExtensionDownloadCard();
  if (!isLoggedIn) {
    return `
      ${downloadCard}
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("upload", 16)} Impor JSON VEGA Extension (Export JSON ASTRA)</span></div>
        <div class="alert-box info">
          Fitur unggah &amp; penggabungan JSON memerlukan autentikasi dosen (NIDN / NUPTK) atau Admin LP2M. Silakan tekan tombol <b>Login Dosen / Admin</b> pada bilah atas terlebih dahulu.
        </div>
        <button type="button" class="btn btn-primary" id="btn-open-login-from-import">${iconSvg("lock", 14)} Login Dosen Sekarang</button>
      </div>
    `;
  }

  const prev = state.importPreview;
  const fb = state.importFeedback;

  return `
    ${downloadCard}
    <div class="card" style="margin-bottom:16px;">
      <div class="card-title"><span class="card-title-text">${iconSvg("upload", 16)} Impor Hasil Ekstraksi VEGA Extension (.json)</span></div>
      <p style="margin-top:0;color:var(--astra-text-muted);">
        Unggah berkas <code>VEGA_ASTRA_*.json</code> hasil tombol <b>Export JSON ASTRA</b> pada VEGA Extension v3.0.0.
        Sistem memvalidasi skema, mencocokkan profil dosen (SINTA ID, Google Scholar ID, atau Nama), melakukan deduplikasi otomatis (DOI &amp; Judul+Tahun), dan menyimpan overlay lokal di browser Anda.
      </p>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
        <label class="sr-only" for="input-vega-json">Pilih berkas JSON hasil ekspor VEGA Extension</label>
        <input type="file" id="input-vega-json" accept=".json,application/json" class="input" aria-label="Pilih berkas JSON hasil ekspor VEGA Extension" style="max-width:420px;" />
      </div>
      ${fb ? `<div class="alert-box ${fb.ok ? "ok" : "err"}" role="${fb.ok ? "status" : "alert"}" aria-live="${fb.ok ? "polite" : "assertive"}">${escapeHtml(fb.message)}</div>` : ""}
    </div>

    ${
      prev
        ? `<div class="card">
             <div class="card-title"><span class="card-title-text">${iconSvg("search", 16)} Pratinjau Payload Impor</span></div>
             <div class="index-stat-row"><span>Penulis di Payload</span><strong>${escapeHtml(prev.payload.author?.name || "-")} (SINTA ID: ${escapeHtml(prev.payload.author?.sinta_id || "-")})</strong></div>
             <div class="index-stat-row"><span>Jumlah Publikasi di Payload</span><strong>${prev.payload.publications.length} dokumen</strong></div>
             <div style="margin:12px 0;">
               <label for="select-import-target" style="font-weight:700;display:block;margin-bottom:4px;">Target Profil Dosen di VEGA Web:</label>
               <select id="select-import-target" class="select" style="max-width:480px;">
                 <option value="">-- Pilih Profil Dosen --</option>
                 ${state.authorsIndex
                   .map(
                     (a) => `<option value="${escapeHtml(a.key)}" ${state.importTargetKey === a.key ? "selected" : ""}>${escapeHtml(a.display_name)} (${escapeHtml(a.prodi)})</option>`
                   )
                   .join("")}
               </select>
             </div>
             <div style="display:flex;gap:10px;flex-wrap:wrap;">
               <button type="button" class="btn btn-primary" id="btn-commit-import">${iconSvg("check", 14)} Gabungkan &amp; Simpan Overlay Lokal</button>
               ${
                 prev.mergedAuthor
                   ? `<button type="button" class="btn btn-gold" id="btn-download-snapshot">${iconSvg("save", 14)} Unduh Snapshot Author JSON</button>
                      <button type="button" class="btn" data-open-author="${escapeHtml(state.importTargetKey)}">${iconSvg("user", 14)} Buka Profil Dosen →</button>`
                   : ""
               }
             </div>
           </div>`
        : ""
    }
  `;
}

async function probeLocalControl() {
  const lc = state.localControl;
  try {
    const resp = await fetch("/api/local/status", { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (data && data.local_control === true) {
      lc.active = true;
      lc.status = data;
      if (!lc.repoInput && data.repo_path) lc.repoInput = data.repo_path;
      if (data.job?.running) startLocalLogPolling();
    } else {
      lc.active = false;
      lc.status = null;
    }
  } catch {
    lc.active = false;
    lc.status = null;
  }
  lc.probed = true;
}

async function postLocalApi(url, payload) {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload || {}),
  });
  let data = {};
  try {
    data = await resp.json();
  } catch {
    data = { ok: false, error: `Respons non-JSON (HTTP ${resp.status})` };
  }
  return { ok: resp.ok, status: resp.status, data };
}

function stopLocalLogPolling() {
  if (state.localControl.pollTimer) {
    clearInterval(state.localControl.pollTimer);
    state.localControl.pollTimer = null;
  }
}

async function refreshPortalDataAfterLocalJob(mode) {
  try {
    const [cs, idx] = await Promise.all([
      fetchJson("data/campus_summary.json"),
      fetchJson("data/authors_index.json"),
    ]);
    state.campusSummary = cs;
    state.authorsIndex = Array.isArray(idx) ? idx : [];
    state.authorCache.clear();
    state.publicationsSearch = null;
    state.discontinuedCache = null;
    if (mode === "save_overrides") {
      clearAdminDraft();
    }
  } catch {
    // ignore refresh failure; user can still reload manually
  }
}

async function pollLocalJobOnce() {
  const lc = state.localControl;
  try {
    const resp = await fetch("/api/local/job-log", { cache: "no-store" });
    if (!resp.ok) return;
    const data = await resp.json();
    lc.logs = Array.isArray(data.lines) ? data.lines : [];
    if (lc.status) lc.status.job = data.job;

    const logBox = document.getElementById("local-log-box");
    if (logBox) {
      logBox.textContent = lc.logs.join("\n") || "(menunggu log...)";
      logBox.scrollTop = logBox.scrollHeight;
    }
    const badgeEl = document.getElementById("local-job-badge");
    if (badgeEl && data.job) {
      badgeEl.textContent = data.job.running
        ? `Berjalan: ${data.job.step || "proses"}`
        : data.job.exit_code === 0
        ? "Selesai (exit=0)"
        : `Berhenti (exit=${data.job.exit_code})`;
    }

    if (!data.job?.running) {
      stopLocalLogPolling();
      await probeLocalControl();
      if (data.job?.exit_code === 0) {
        await refreshPortalDataAfterLocalJob(data.job?.mode);
        state.adminFeedback = {
          ok: true,
          message: `Proses '${data.job.mode}' selesai sukses, data web diperbarui & siap unggah.`,
        };
      } else {
        state.adminFeedback = {
          ok: false,
          message: `Proses '${data.job?.mode || "update"}' selesai dengan galat (exit=${data.job?.exit_code}). Periksa log di bawah.`,
        };
      }
      if (state.route.page === "admin") renderApp();
    }
  } catch {
    stopLocalLogPolling();
  }
}

function startLocalLogPolling() {
  if (state.localControl.pollTimer) return;
  pollLocalJobOnce();
  state.localControl.pollTimer = setInterval(pollLocalJobOnce, 1000);
}

function renderLocalControlSection() {
  const lc = state.localControl;
  if (!lc.active || !lc.status) {
    return `
      <div class="card" style="margin-bottom:14px;">
        <div class="card-title">
          <span class="card-title-text">${iconSvg("cloud", 16)} Mode Web Statis (GitHub Pages)</span>
          <span class="badge badge-slate">Local Control Server Nonaktif</span>
        </div>
        <div style="font-size:12.5px;color:var(--astra-text-muted);">
          Anda sedang mengakses versi statis (atau bukan melalui <code>BUKA_VEGA_WEB.bat</code>). Gunakan tombol <b>Unduh admin_overrides.json</b> di bawah, lalu simpan ke <code>data/overrides/admin_overrides.json</code>. Untuk mengaktifkan <b>Pembaruan 1-Klik, Sinkronisasi Repo <code>astra-vega</code>, &amp; Unggah GitHub</b>, jalankan <code>BUKA_VEGA_WEB.bat</code> di komputer lokal (<code>http://127.0.0.1:8095</code>).
        </div>
      </div>
    `;
  }

  const st = lc.status;
  const job = st.job || {};
  const running = Boolean(job.running);
  const repoBadge = st.repo_exists && st.repo_is_git
    ? `<span class="badge badge-green">${iconSvg("check", 13)} Repo Git Siap (branch: ${escapeHtml(st.git_branch || "main")})</span>`
    : st.repo_exists
    ? `<span class="badge badge-gold">${iconSvg("alert", 13)} Folder ditemukan, tetapi belum memiliki .git</span>`
    : `<span class="badge badge-slate">${iconSvg("info", 13)} Folder belum diisi / belum di-clone</span>`;

  const jobBadgeText = running
    ? `Berjalan: ${job.step || "proses"}`
    : job.exit_code === 0
    ? "Selesai (exit=0)"
    : job.exit_code !== null && job.exit_code !== undefined
    ? `Berhenti (exit=${job.exit_code})`
    : "Siap";

  return `
    <div class="card local-ctrl-card">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("refresh", 16)} Pusat Kontrol Pembaruan &amp; Publikasi GitHub</span>
        <span class="badge badge-green">Local Control Server Aktif (127.0.0.1:${escapeHtml(st.port)})</span>
      </div>
      <div style="font-size:12.5px;color:var(--astra-text-muted);margin-bottom:8px;">
        Konfigurasi folder repo lokal <code>astra-vega</code> disimpan pribadi di <code>data/raw/local_sync_config.json</code> (ter-<code>.gitignore</code>).
      </div>
      <div class="local-repo-row">
        <label class="sr-only" for="input-local-repo">Lokasi folder repositori lokal astra-vega</label>
        <input id="input-local-repo" class="input" type="text" aria-label="Lokasi folder repositori lokal astra-vega" placeholder="Contoh: C:\\Users\\USER\\Documents\\GitHub\\astra-vega" value="${escapeHtml(lc.repoInput || st.repo_path || "")}" />
        <button class="btn btn-sm btn-primary" id="btn-save-local-repo" type="button" ${running ? "disabled" : ""}>Simpan Folder Repo</button>
        ${repoBadge}
      </div>
      <div class="local-opts-row">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="chk-local-quick" ${lc.quickOnly ? "checked" : ""} ${running ? "disabled" : ""} />
          <span>Bangun Ulang Cepat saja (tanpa tarik ulang SINTA &amp; OpenAlex)</span>
        </label>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="chk-local-fresh" ${lc.freshSinta ? "checked" : ""} ${running || lc.quickOnly ? "disabled" : ""} />
          <span>Tarik ulang SINTA dari awal (tanpa <code>--resume</code>)</span>
        </label>
      </div>
      <div class="local-actions-row">
        <button class="btn btn-sm btn-primary" id="btn-local-save-overrides" type="button" ${running ? "disabled" : ""}>${iconSvg("save", 14)} Simpan Permanen &amp; Bangun Ulang Cepat</button>
        <button class="btn btn-sm btn-gold" id="btn-local-run-update" type="button" ${running ? "disabled" : ""}>${iconSvg("refresh", 14)} Perbarui Semua Data (SINTA + LP2M + OpenAlex + LYRA) &amp; Sinkronkan Repo</button>
        <button class="btn btn-sm btn-success" id="btn-local-open-push" type="button" ${running || !st.repo_exists || !st.repo_is_git ? "disabled" : ""}>${iconSvg("cloud", 14)} Commit &amp; Push ke GitHub</button>
        <span class="badge badge-slate" id="local-job-badge" aria-live="polite">${escapeHtml(jobBadgeText)}</span>
      </div>
      ${
        lc.logs.length || running
          ? `<pre class="local-log-box" id="local-log-box">${escapeHtml(lc.logs.join("\n") || "Memulai tugas lokal...")}</pre>`
          : ""
      }
    </div>
  `;
}

function renderAdminReviewModalBody(item, idx, initialStatus = "approved") {
  const isReimb = item.sifat_pendataan === SIFAT_REIMBURSE;
  const isDisc = Boolean(item.detail?.lyra_check?.scopus_discontinued);
  const rev = item.admin_review || {};
  const chosenStatus = ["approved", "revision_requested", "rejected"].includes(initialStatus) ? initialStatus : "approved";
  const authorLabel = item._meta?.author_name || item.authors?.[0]?.name || "-";
  const kr = item.konfirmasi_reimburse || {};

  return `
    <div class="admin-review-summary">
      <div><b>Judul:</b> ${escapeHtml(item.judul_publikasi || "-")}</div>
      <div style="margin-top:4px;"><b>Pengusul:</b> ${escapeHtml(authorLabel)} (${escapeHtml(item.fakultas_penulis_1 || "-")}) · <span class="badge ${isReimb ? "badge-gold" : "badge-blue"}">${escapeHtml(item.sifat_pendataan)}</span></div>
      ${
        isReimb
          ? `<div style="margin-top:4px;font-size:12.5px;color:var(--astra-text-secondary);"><b>Rekening:</b> ${escapeHtml(kr.rekening_bank || "-")} — <code>${escapeHtml(kr.rekening_nomor || "-")}</code> a.n. ${escapeHtml(kr.rekening_nama || "-")} (${escapeHtml(kr.rekening_kantor_cabang || "-")}) · ST: ${escapeHtml(kr.tanggal_surat_tugas || "-")}</div>`
          : `<div style="margin-top:4px;font-size:12.5px;color:var(--astra-info-text);">Item pelaporan biasa / rekognisi: Nominal disetujui dikunci otomatis ke <b>Rp0</b>.</div>`
      }
    </div>
    <div id="admin-rev-error" class="alert-box err hidden" role="alert" aria-live="assertive"></div>
    <form id="form-admin-review" data-admin-review-idx="${idx}" data-is-reimb="${isReimb ? "1" : "0"}" data-is-disc="${isDisc ? "1" : "0"}" novalidate>
      <div class="form-grid">
        <div class="form-field full">
          <fieldset class="wizard-fieldset">
            <legend class="wizard-legend">Keputusan Verifikasi LP2M *</legend>
            <div class="wizard-radio-row">
              <label><input type="radio" name="admin-rev-status" value="approved" ${chosenStatus === "approved" ? "checked" : ""} /> Setujui</label>
              <label><input type="radio" name="admin-rev-status" value="revision_requested" ${chosenStatus === "revision_requested" ? "checked" : ""} /> Perlu Revisi</label>
              <label><input type="radio" name="admin-rev-status" value="rejected" ${chosenStatus === "rejected" ? "checked" : ""} /> Tolak</label>
            </div>
          </fieldset>
        </div>
        <div class="form-field ${isReimb && chosenStatus === "approved" ? "" : "hidden"}" id="admin-rev-amount-wrap">
          <label for="admin-rev-amount">Nominal Disetujui (Rp) *</label>
          <input id="admin-rev-amount" class="input" type="number" min="0" step="1000" value="${escapeHtml(String(rev.approved_amount_idr || 0))}" />
        </div>
        <div class="form-field">
          <label for="admin-rev-reviewer">Nama Verifikator LP2M *</label>
          <input id="admin-rev-reviewer" class="input" type="text" required value="${escapeHtml(rev.reviewer_name || "Admin LP2M")}" />
        </div>
        <div class="form-field full">
          <label for="admin-rev-notes">Catatan Verifikator LP2M <span id="admin-rev-notes-req" style="color:var(--astra-danger-text);">${chosenStatus === "approved" ? "(Opsional)" : "* (Wajib untuk Revisi / Tolak)"}</span></label>
          <textarea id="admin-rev-notes" class="input" rows="3" placeholder="Tuliskan catatan verifikasi, perbaikan dokumen, atau alasan keputusan...">${escapeHtml(rev.reviewer_notes || "")}</textarea>
        </div>
      </div>
      <div class="admin-disc-override-box ${isDisc && chosenStatus === "approved" ? "" : "hidden"}" id="admin-rev-disc-box">
        <div style="font-weight:800;margin-bottom:6px;">${iconSvg("alert", 15)} PERINGATAN KERAS: Jurnal Berstatus SCOPUS DISCONTINUED</div>
        <div style="margin-bottom:8px;">Audit LYRA mendeteksi jurnal ini berstatus <b>Scopus Discontinued</b>. Persetujuan memerlukan konfirmasi sadar &amp; alasan pengecualian tertulis untuk jejak audit LP2M &amp; Keuangan.</div>
        <label style="display:flex;align-items:flex-start;gap:7px;font-weight:700;cursor:pointer;margin-bottom:8px;">
          <input type="checkbox" id="admin-rev-disc-ack" ${rev.discontinued_override_reason ? "checked" : ""} />
          <span>Saya menyadari jurnal ini berstatus Scopus Discontinued dan tetap menyetujui dengan alasan pengecualian resmi di bawah ini.</span>
        </label>
        <label for="admin-rev-disc-reason" style="display:block;font-weight:700;margin-bottom:4px;">Alasan Pengecualian (Wajib) *</label>
        <input id="admin-rev-disc-reason" class="input" type="text" placeholder="Contoh: LoA &amp; terbit sebelum tanggal discontinuation Scopus sesuai SK Rektor..." value="${escapeHtml(rev.discontinued_override_reason || "")}" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
        <button type="button" class="btn btn-sm" id="btn-cancel-admin-review">Batal</button>
        <button type="submit" class="btn btn-sm btn-primary">${iconSvg("save", 14)} Simpan Keputusan Verifikasi</button>
      </div>
    </form>
  `;
}

function syncAdminReviewModalFields() {
  const form = document.getElementById("form-admin-review");
  if (!form) return;
  const isReimb = form.getAttribute("data-is-reimb") === "1";
  const isDisc = form.getAttribute("data-is-disc") === "1";
  const checked = form.querySelector('input[name="admin-rev-status"]:checked');
  const status = checked ? checked.value : "approved";

  const amtWrap = document.getElementById("admin-rev-amount-wrap");
  if (amtWrap) amtWrap.classList.toggle("hidden", !(isReimb && status === "approved"));

  const notesReq = document.getElementById("admin-rev-notes-req");
  if (notesReq) {
    notesReq.textContent = status === "approved" ? "(Opsional)" : "* (Wajib untuk Revisi / Tolak)";
  }

  const discBox = document.getElementById("admin-rev-disc-box");
  if (discBox) discBox.classList.toggle("hidden", !(isDisc && status === "approved"));
}

function renderAdminPanelPage() {
  if (!auth.isAdmin()) {
    return `
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("settings", 16)} Panel Admin LP2M</span></div>
        <div class="alert-box err" role="alert">Akses dibatasi khusus akun <b>Admin LP2M</b> (<code>admin_lp2m</code>).</div>
      </div>
    `;
  }
  const list = applyAdminDraftToIndex(state.authorsIndex);
  const statuses = ["Aktif", "Tugas Belajar", "Ijin Belajar", "Cuti", "Tidak Aktif"];
  const fb = state.adminFeedback;
  return `
    ${renderLocalControlSection()}
    <div class="card" style="margin-bottom:14px;">
      <div class="card-title">
        <span class="card-title-text">${iconSvg("settings", 16)} Panel Admin LP2M — Manajemen Status Dosen, Pengajuan &amp; PDDikti</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-primary" id="btn-export-admin-overrides">${iconSvg("save", 14)} Unduh admin_overrides.json</button>
          <button type="button" class="btn btn-sm btn-danger" id="btn-reset-admin-draft">${iconSvg("reset", 14)} Reset Draf Admin</button>
        </div>
      </div>
      <div class="charts-two-col" style="margin-bottom:10px;">
        <div class="admin-upload-slot">
          <label for="input-admin-submission" style="font-weight:700;display:block;margin-bottom:6px;">${iconSvg("upload", 14)} Gabung Pengajuan Pembaruan Dosen (.json)</label>
          <input type="file" id="input-admin-submission" accept=".json,application/json" class="input" />
        </div>
        <div class="admin-upload-slot">
          <label for="input-admin-pddikti" style="font-weight:700;display:block;margin-bottom:6px;">${iconSvg("upload", 14)} Impor Ekspor PDDikti / Neo Feeder (.csv / .json)</label>
          <input type="file" id="input-admin-pddikti" accept=".csv,.json,text/csv,application/json" class="input" />
        </div>
      </div>
      <div style="font-size:12.5px;color:var(--astra-text-muted);">
        Setelah selesai menyunting, pilih <b>Unduh admin_overrides.json</b> lalu simpan ke <code>data/overrides/admin_overrides.json</code> dan jalankan <code>UPDATE_DATA_VEGA.bat</code> agar permanen di GitHub Pages.
      </div>
      ${fb ? `<div class="alert-box ${fb.ok ? "ok" : "err"}" role="${fb.ok ? "status" : "alert"}" aria-live="${fb.ok ? "polite" : "assertive"}">${escapeHtml(fb.message)}</div>` : ""}
    </div>

    ${renderAdminReimburseQueueCard(state.adminReimburseQueue, state.adminReimburseFeedback, state.adminReimburseFilter)}

    <div class="card">
      <div class="card-title"><span class="card-title-text">${iconSvg("clipboard", 16)} Daftar Cepat Status Keaktifan &amp; Pendidikan (${list.length} Dosen)</span></div>
      <div class="table-wrap">
        <table class="vega-table">
          <thead><tr><th>Nama &amp; Gelar</th><th>Prodi</th><th>NIDN</th><th>Status Keaktifan</th><th>Pendidikan</th><th>Sumber Status</th><th>Aksi</th></tr></thead>
          <tbody>
            ${list
              .map(
                (a) => `
              <tr>
                <td><b>${escapeHtml(a.display_name || a.name)}</b></td>
                <td>${escapeHtml(a.prodi)}</td>
                <td>${escapeHtml(a.nidn || "-")}</td>
                <td>
                  <select class="select" data-admin-status="${escapeHtml(a.key)}" aria-label="Status keaktifan ${escapeHtml(a.display_name || a.name)}" style="min-width:130px;padding:4px 6px;">
                    ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${(a.status_dosen || (a.active ? "Aktif" : "Tidak Aktif")) === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
                  </select>
                </td>
                <td>
                  <select class="select" data-admin-pend="${escapeHtml(a.key)}" aria-label="Pendidikan terakhir ${escapeHtml(a.display_name || a.name)}" style="min-width:75px;padding:4px 6px;">
                    <option value="S2" ${a.pendidikan === "S2" ? "selected" : ""}>S2</option>
                    <option value="S3" ${a.pendidikan === "S3" ? "selected" : ""}>S3</option>
                  </select>
                </td>
                <td><span class="badge badge-slate">${escapeHtml(a.status_source || "Master LP2M")}</span></td>
                <td><button type="button" class="btn btn-sm" data-open-author="${escapeHtml(a.key)}">Sunting Detail →</button></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderAuthBar() {
  const host = document.getElementById("topbar-auth");
  const adminNav = document.getElementById("nav-admin-link");
  const discNav = document.getElementById("nav-discontinued");
  const pengajuanNav = document.getElementById("nav-pengajuan");
  if (adminNav) {
    adminNav.classList.toggle("hidden", !auth.isAdmin());
  }
  if (discNav) {
    discNav.classList.toggle("hidden", !auth.isAuthenticated());
  }
  if (pengajuanNav) {
    pengajuanNav.classList.toggle("hidden", !auth.isAuthenticated());
  }
  if (!host) return;
  if (!auth.isAuthenticated()) {
    host.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="btn-open-login">${iconSvg("lock", 14)} Login Dosen / Admin</button>`;
    return;
  }
  const sess = auth.getSession();
  const matched = matchSessionToAuthor(sess, state.authorsIndex);
  host.innerHTML = `
    <span class="badge ${auth.isAdmin() ? "badge-gold" : "badge-green"}">${iconSvg("check", 13)} ${escapeHtml(sess.name)}</span>
    ${matched ? `<button type="button" class="btn btn-gold btn-sm" id="btn-my-profile" data-open-author="${escapeHtml(matched.key)}">${iconSvg("user", 14)} Profil Saya</button>` : ""}
    ${auth.isAdmin() ? `<a class="btn btn-gold btn-sm" href="#/admin">${iconSvg("settings", 14)} Panel Admin</a>` : ""}
    <button type="button" class="btn btn-sm" id="btn-logout">Keluar</button>
  `;
}

function getCurrentPengajuanIdentity() {
  const sess = auth.getSession() || {};
  const matched = matchSessionToAuthor(sess, applyAdminDraftToIndex(state.authorsIndex));
  if (matched) {
    return {
      authorKey: matched.sinta_id || matched.key,
      storageKey: matched.key,
      authorName: matched.display_name || matched.name || sess.name || "",
      authorProfile: matched,
    };
  }
  return {
    authorKey: auth.isAdmin() ? "admin_lp2m" : String(sess.user_hash || "dosen").slice(0, 12),
    storageKey: auth.isAdmin() ? "admin_lp2m" : String(sess.user_hash || "dosen").slice(0, 12),
    authorName: sess.name || "Dosen ITB Asia Malang",
    authorProfile: { display_name: sess.name || "", fakultas: sess.fakultas || "FTD" },
  };
}

function syncPengajuanDraftFromDom() {
  const cur = normalizeSubmission(state.pengajuanDraft || createEmptySubmission("publication_or_ipr", getCurrentPengajuanIdentity().authorProfile));
  const val = (id) => {
    const el = document.getElementById(id);
    return el ? el.value : null;
  };
  const checkedVal = (name) => {
    const el = document.querySelector(`input[name="${name}"]:checked`);
    return el ? el.value : null;
  };

  const judul = val("wiz-judul");
  if (judul !== null) cur.judul_publikasi = judul;
  const fakultas = val("wiz-fakultas");
  if (fakultas !== null) cur.fakultas_penulis_1 = fakultas;
  const kesesuaian = val("wiz-kesesuaian");
  if (kesesuaian !== null) cur.kesesuaian_bidang = kesesuaian;
  const ketidaksesuaian = val("wiz-ketidaksesuaian");
  if (ketidaksesuaian !== null) cur.penjelasan_ketidaksesuaian = ketidaksesuaian;

  const lampSert = val("wiz-lamp-sert");
  if (lampSert !== null) cur.lampiran.bukti_sertifikat_url = lampSert;

  if (cur.track === "recognition_report") {
    const kat = val("wiz-rek-kat");
    if (kat !== null) cur.detail.rekognisi_kategori = kat;
    const tgk = val("wiz-rek-tingkat");
    if (tgk !== null) cur.detail.rekognisi_tingkat = tgk;
    const inst = val("wiz-rek-instansi");
    if (inst !== null) cur.detail.rekognisi_instansi = inst;
    const mulai = val("wiz-rek-mulai");
    if (mulai !== null) cur.detail.rekognisi_tahun_mulai = mulai;
    const selesai = val("wiz-rek-selesai");
    if (selesai !== null) cur.detail.rekognisi_tahun_selesai = selesai;
    const desk = val("wiz-rek-desk");
    if (desk !== null) cur.detail.rekognisi_deskripsi = desk;
  } else {
    const sifat = checkedVal("wiz-sifat");
    if (sifat !== null) cur.sifat_pendataan = sifat;
    const jenis = val("wiz-jenis");
    if (jenis !== null) cur.jenis_publikasi = jenis;
    const kat = val("wiz-kategori");
    if (kat !== null) cur.kategori_publikasi = kat;
    const tahun = val("wiz-tahun");
    if (tahun !== null) cur.tahun_publikasi = Number(tahun || new Date().getFullYear());

    const nameEls = document.querySelectorAll("[data-wiz-author-name]");
    if (nameEls.length > 0) {
      cur.authors = Array.from(nameEls).map((el) => {
        const idx = el.getAttribute("data-wiz-author-name");
        const affEl = document.querySelector(`[data-wiz-author-affil="${idx}"]`);
        return { name: el.value, affiliation: affEl ? affEl.value : "" };
      });
    }

    const jp = val("wiz-judul-penelitian");
    if (jp !== null) cur.detail.judul_penelitian_pengabdian = jp;
    const nj = val("wiz-nama-jurnal");
    if (nj !== null) cur.detail.nama_jurnal = nj;
    const issn = val("wiz-issn");
    if (issn !== null) cur.detail.issn = issn;
    const per = val("wiz-peringkat");
    if (per !== null) cur.detail.peringkat_jurnal = per;
    const vol = val("wiz-volume");
    if (vol !== null) cur.detail.volume = vol;
    const nom = val("wiz-nomor");
    if (nom !== null) cur.detail.nomor = nom;
    const hal = val("wiz-halaman");
    if (hal !== null) cur.detail.halaman = hal;
    const pen = val("wiz-penerbit");
    if (pen !== null) cur.detail.penerbit = pen;
    const doi = val("wiz-doi");
    if (doi !== null) cur.detail.tautan_doi = doi;

    const hj = val("wiz-hki-jenis");
    if (hj !== null) cur.detail.hki_jenis = hj;
    const hn = val("wiz-hki-nomor");
    if (hn !== null) cur.detail.hki_nomor = hn;
    const ht = val("wiz-hki-tgl");
    if (ht !== null) cur.detail.hki_tanggal = ht;
    const hp = val("wiz-hki-pemegang");
    if (hp !== null) cur.detail.hki_pemegang = hp;

    const bj = val("wiz-buku-jenis");
    if (bj !== null) cur.detail.buku_jenis = bj;
    const isbn = val("wiz-isbn");
    if (isbn !== null) cur.detail.isbn = isbn;

    const lp = val("wiz-lamp-peringkat");
    if (lp !== null) cur.lampiran.bukti_peringkat_url = lp;
    const ll = val("wiz-lamp-laporan");
    if (ll !== null) cur.lampiran.laporan_penelitian_pkm_url = ll;
    const la = val("wiz-lamp-apc");
    if (la !== null) cur.lampiran.bukti_transfer_apc_url = la;

    if (cur.sifat_pendataan === SIFAT_REIMBURSE) {
      cur.konfirmasi_reimburse = cur.konfirmasi_reimburse || {};
      const oa = checkedVal("wiz-oa");
      if (oa !== null) cur.konfirmasi_reimburse.open_access = oa;
      const ft = val("wiz-fulltext");
      if (ft !== null) cur.konfirmasi_reimburse.link_full_text = ft;
      const rb = val("wiz-rek-bank");
      if (rb !== null) cur.konfirmasi_reimburse.rekening_bank = rb;
      const rn = val("wiz-rek-no");
      if (rn !== null) cur.konfirmasi_reimburse.rekening_nomor = rn;
      const rnm = val("wiz-rek-nama");
      if (rnm !== null) cur.konfirmasi_reimburse.rekening_nama = rnm;
      const rc = val("wiz-rek-cabang");
      if (rc !== null) cur.konfirmasi_reimburse.rekening_kantor_cabang = rc;
      const tt = val("wiz-tgl-terbit");
      if (tt !== null) cur.konfirmasi_reimburse.tanggal_terbit = tt;
      const tst = val("wiz-tgl-st");
      if (tst !== null) {
        cur.konfirmasi_reimburse.tanggal_surat_tugas = tst;
        cur.konfirmasi_reimburse.tanggal_surat_tugas_is_default_h_minus_3m = !String(tst).trim();
      }
      const konf = checkedVal("wiz-konf");
      if (konf !== null) cur.konfirmasi_reimburse.pernyataan_konfirmasi = konf;
    }
  }

  state.pengajuanDraft = normalizeSubmission(cur);
  return state.pengajuanDraft;
}

function openPrintableHtmlWindow(htmlString, fallbackName = "pengajuan_vega.html") {
  const win = typeof window !== "undefined" ? window.open("", "_blank") : null;
  if (win) {
    win.document.open();
    win.document.write(htmlString);
    win.document.close();
  } else {
    triggerDownload(htmlString, "text/html;charset=utf-8;", fallbackName);
  }
}

async function ensurePublicationsSearch() {
  if (state.publicationsSearch) return state.publicationsSearch;
  const data = await fetchJson("data/publications_search.json");
  state.publicationsSearch = Array.isArray(data) ? data : [];
  return state.publicationsSearch;
}

function renderHeroStats() {
  const host = document.getElementById("vega-hero-stats");
  if (!host) return;
  const cs = state.campusSummary || {};
  const tot = cs.totals || {};
  const totalLect = cs.total_lecturers || state.authorsIndex.length || 0;
  host.innerHTML = `
    <div class="stat-chip"><span class="stat-val">${formatNum(totalLect)}</span><span class="stat-lbl">Total Peneliti</span></div>
    <div class="stat-chip"><span class="stat-val">${formatNum(tot.merged_publications || 0)}</span><span class="stat-lbl">Publikasi Terverifikasi</span></div>
    <div class="stat-chip"><span class="stat-val">${formatNum(tot.scopus_documents || 0)}</span><span class="stat-lbl">Dokumen Scopus</span></div>
    <div class="stat-chip"><span class="stat-val">${formatNum(tot.garuda_documents || 0)}</span><span class="stat-lbl">Dokumen Garuda</span></div>
  `;
}

function updateNavCounts() {
  const totalAuth = state.authorsIndex.length;
  const isAdmin = auth.isAdmin();
  const isLoggedIn = auth.isAuthenticated();
  const ownKey = getCurrentUserAuthorKey();
  const ownAuthor = ownKey ? applyAdminDraftToIndex(state.authorsIndex).find((a) => a.key === ownKey) : null;
  const totalDisc = isAdmin
    ? Number(state.campusSummary?.totals?.discontinued_alerts || 0)
    : isLoggedIn
      ? Number(ownAuthor?.counts?.discontinued_alerts || 0)
      : 0;
  const totalPubs = state.campusSummary?.totals?.unique_publications || state.campusSummary?.totals?.merged_publications || 0;
  const elA = document.getElementById("nav-count-authors");
  const elD = document.getElementById("nav-count-disc");
  const elP = document.getElementById("nav-count-pubs");
  if (elA) elA.textContent = String(totalAuth);
  if (elD) {
    elD.textContent = String(totalDisc);
    elD.classList.toggle("danger", totalDisc > 0);
  }
  if (elP) elP.textContent = String(totalPubs);

  document.querySelectorAll(".nav-link[data-route]").forEach((el) => {
    const active = el.getAttribute("data-route") === state.route.page;
    el.classList.toggle("active", active);
    if (active) {
      el.setAttribute("aria-current", "page");
    } else {
      el.removeAttribute("aria-current");
    }
  });
}

async function renderApp({ preserveFocusId = null } = {}) {
  state.route = parseHashRoute();
  renderAuthBar();
  renderHeroStats();
  updateNavCounts();

  const viewEl = document.getElementById("vega-view");
  const crumbEl = document.getElementById("topbar-crumb");
  if (!viewEl) return;

  try {
    if (state.route.page === "authors") {
      if (crumbEl) crumbEl.textContent = "Direktori Dosen — ITB Asia Malang";
      viewEl.innerHTML = renderAllAuthorsPage();
      if (auth.isAuthenticated() && !auth.isAdmin()) {
        const matched = matchSessionToAuthor(auth.getSession(), applyAdminDraftToIndex(state.authorsIndex));
        if (matched && !state.authorCache.has(matched.key) && !state.authorPreloading?.has(matched.key)) {
          state.authorPreloading = state.authorPreloading || new Set();
          state.authorPreloading.add(matched.key);
          loadAuthorProfile(matched.key)
            .then(() => {
              if (state.route.page === "authors") renderApp();
            })
            .catch(() => {});
        }
      }
    } else if (state.route.page === "dashboard") {
      if (crumbEl) crumbEl.textContent = "Dasbor Akademik Kampus";
      viewEl.innerHTML = renderCampusDashboardPage();
    } else if (state.route.page === "deep-search") {
      if (crumbEl) crumbEl.textContent = "Pencarian Publikasi & Sitasi per Tahun";
      if (!state.publicationsSearch) {
        viewEl.innerHTML = `<div class="card empty-mini">Memuat indeks pencarian global publikasi...</div>`;
      }
      const allPubs = await ensurePublicationsSearch();
      viewEl.innerHTML = renderDeepSearchPage(allPubs, state.campusSummary, {
        deepFilters: state.deepFilters,
        deepPage: state.deepPage,
        isAuthenticated: auth.isAuthenticated(),
        isAdmin: auth.isAdmin(),
        ownAuthorKey: getCurrentUserAuthorKey(),
      });
    } else if (state.route.page === "discontinued") {
      if (crumbEl) crumbEl.textContent = "Audit Jurnal Scopus Discontinued";
      if (!auth.isAuthenticated()) {
        viewEl.innerHTML = renderDiscontinuedGateCard();
      } else {
        viewEl.innerHTML = `<div class="card empty-mini">Memuat daftar temuan Discontinued...</div>`;
        const rows = await ensureDiscontinuedAlerts();
        viewEl.innerHTML = renderDiscontinuedPage(rows, true, {
          isAdmin: auth.isAdmin(),
          ownAuthorKey: getCurrentUserAuthorKey(),
        });
      }
    } else if (state.route.page === "pengajuan") {
      if (crumbEl) crumbEl.textContent = "Formulir Pengajuan Reimburse & Lapor Karya";
      if (!auth.isAuthenticated()) {
        viewEl.innerHTML = renderPengajuanGateCard();
      } else {
        const idInfo = getCurrentPengajuanIdentity();
        if (!state.pengajuanDraft) {
          state.pengajuanDraft = createEmptySubmission("publication_or_ipr", idInfo.authorProfile);
        }
        const savedList = loadAuthorSubmissions(idInfo.storageKey);
        viewEl.innerHTML = renderPengajuanPage({
          isAuthenticated: true,
          authorKey: idInfo.authorKey,
          authorName: idInfo.authorName,
          draft: state.pengajuanDraft,
          savedList,
          feedback: state.pengajuanFeedback,
          lyraStatusMsg: state.pengajuanLyraMsg,
          fieldErrors: state.pengajuanFieldErrors,
        });
      }
    } else if (state.route.page === "import") {
      if (crumbEl) crumbEl.textContent = "Impor JSON VEGA Extension";
      viewEl.innerHTML = renderImportPage();
    } else if (state.route.page === "admin") {
      if (crumbEl) crumbEl.textContent = "Panel Admin LP2M ITB Asia Malang";
      if (auth.isAdmin() && !state.localControl.probed) {
        await probeLocalControl();
      }
      viewEl.innerHTML = renderAdminPanelPage();
    } else if (state.route.page === "author") {
      viewEl.innerHTML = `<div class="card empty-mini">Memuat profil dosen...</div>`;
      const { data, hasOverlay, hasLocalEdits, hasLecturerSubmission } = await loadAuthorProfile(state.route.key);
      if (crumbEl) crumbEl.textContent = `Profil Verifikasi — ${data.profile?.display_name || state.route.key}`;
      const ownKey = getCurrentUserAuthorKey();
      viewEl.innerHTML = renderAuthorDetailPage(data, {
        authorTab: state.authorTab,
        authorTabSearch: state.authorTabSearch,
        showProjectsPanel: state.showProjectsPanel,
        simMode: state.simMode,
        simDeltas: state.simDeltas,
        isAuthenticated: auth.isAuthenticated(),
        isAdmin: auth.isAdmin(),
        ownAuthorKey: ownKey,
        isOwnProfile: Boolean(ownKey && String(state.route.key || "") === ownKey),
        canEdit: auth.canEditAuthor(state.route.key, state.authorsIndex),
        hasOverlay,
        hasLocalEdits,
        hasLecturerSubmission,
      });
    }
  } catch (err) {
    viewEl.innerHTML = `<div class="alert-box err" role="alert">Gagal memuat tampilan: ${escapeHtml(err.message)}</div>`;
  }

  if (preserveFocusId) {
    const el = document.getElementById(preserveFocusId);
    if (el) {
      el.focus();
      if (typeof el.scrollIntoView === "function" && el.getAttribute("aria-invalid") === "true") {
        el.scrollIntoView({ behavior: "auto", block: "center" });
      }
      const val = el.value || "";
      if (typeof el.setSelectionRange === "function" && el.type !== "radio" && el.type !== "checkbox" && el.type !== "number") {
        el.setSelectionRange(val.length, val.length);
      }
    }
  }
}

async function copyTextSafe(text) {
  try {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

function clearFieldError(inputEl) {
  if (!(inputEl instanceof HTMLElement)) return;
  inputEl.removeAttribute("aria-invalid");
  const errId = inputEl.getAttribute("aria-describedby");
  if (errId) {
    const errEl = document.getElementById(errId);
    if (errEl) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    }
  }
}

function setFieldError(inputId, message) {
  const el = document.getElementById(inputId);
  if (!el) return null;
  el.setAttribute("aria-invalid", "true");
  const errId = el.getAttribute("aria-describedby");
  if (errId) {
    const errEl = document.getElementById(errId);
    if (errEl) {
      errEl.textContent = message;
      errEl.classList.remove("hidden");
    }
  }
  return el;
}

function bindGlobalEvents() {
  globalThis.addEventListener("hashchange", () => {
    syncStateFromRoute(parseHashRoute());
    renderApp();
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (modalStack.length > 0) {
        ev.preventDefault();
        const top = modalStack[modalStack.length - 1];
        closeModal(top.el, { restoreFocus: true });
        return;
      }
      const openModalEl = MODAL_IDS.map((id) => document.getElementById(id)).find(
        (el) => el && !el.classList.contains("hidden")
      );
      if (openModalEl) {
        ev.preventDefault();
        closeModal(openModalEl, { restoreFocus: true });
      }
      return;
    }

    if (ev.key === "Tab" && modalStack.length > 0) {
      const topModal = modalStack[modalStack.length - 1]?.el;
      if (!topModal || topModal.classList.contains("hidden")) return;
      const focusables = getFocusableElements(topModal);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (ev.shiftKey && (document.activeElement === first || !topModal.contains(document.activeElement))) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && (document.activeElement === last || !topModal.contains(document.activeElement))) {
        ev.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener("click", async (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;

    if (t.closest("#btn-confirm-accept")) {
      resolveConfirmDialog(true);
      return;
    }
    if (t.closest("#btn-confirm-cancel") || t.closest("#btn-close-confirm-modal") || t.id === "confirm-modal") {
      resolveConfirmDialog(false);
      return;
    }

    const openAuth = t.closest("[data-open-author]");
    if (openAuth) {
      const key = openAuth.getAttribute("data-open-author");
      if (key) {
        navigate(`#/author/${encodeURIComponent(key)}`);
      }
      return;
    }

    const tabBtn = t.closest("[data-author-tab]");
    if (tabBtn) {
      state.authorTab = tabBtn.getAttribute("data-author-tab") || "dashboard";
      state.authorTabSearch = "";
      renderApp();
      return;
    }

    const projBtn = t.closest("[data-toggle-proj]");
    if (projBtn) {
      const kind = projBtn.getAttribute("data-toggle-proj") || "";
      state.showProjectsPanel = state.showProjectsPanel === kind ? "" : kind;
      renderApp();
      return;
    }

    if (t.closest("#btn-reset-authors-filter") || t.closest("#btn-reset-authors-inline")) {
      state.filters = { q: "", prodi: "", fakultas: "", jabfung: "", onlyDiscontinued: false, sort: "score_3yr" };
      announceStatus("Filter direktori dosen direset.");
      renderApp({ preserveFocusId: "filter-q" });
      return;
    }

    if (t.closest("#btn-reset-deep-filter") || t.closest("#btn-reset-deep-inline")) {
      state.deepFilters = { q: "", quality: "all", prodi: "", fakultas: "", pubYear: "", citedInYear: "all", minCitations: 0, sort: "year_desc" };
      state.deepPage = 1;
      announceStatus("Filter pencarian publikasi direset.");
      renderApp({ preserveFocusId: "deep-q" });
      return;
    }

    if (t.closest("#btn-reset-author-tab-search")) {
      state.authorTabSearch = "";
      announceStatus("Filter pencarian publikasi dosen direset.");
      renderApp({ preserveFocusId: "author-tab-search" });
      return;
    }

    if (t.closest("#btn-goto-pengajuan-rec") || t.closest("#btn-goto-pengajuan-rec-empty")) {
      const idInfo = getCurrentPengajuanIdentity();
      state.pengajuanDraft = createEmptySubmission("recognition_only", idInfo.authorProfile);
      state.pengajuanFeedback = null;
      state.pengajuanFieldErrors = {};
      state.pengajuanDirty = false;
      state.pengajuanLyraMsg = null;
      navigate("#/pengajuan");
      return;
    }

    if (t.closest("#btn-wiz-focus-first")) {
      document.getElementById("wiz-judul")?.focus();
      return;
    }

    const citeBtn = t.closest("[data-cite-pub]");
    if (citeBtn) {
      const modal = document.getElementById("citation-modal");
      const body = document.getElementById("citation-modal-body");
      try {
        const pub = JSON.parse(citeBtn.getAttribute("data-cite-pub") || "{}");
        if (modal && body) {
          body.innerHTML = renderCitationModalContent(pub, pub.author_context || null);
          openModal(modal, citeBtn);
        }
      } catch (err) {
        if (body && modal) {
          body.innerHTML = `<div class="alert-box err">Gagal memformat sitasi: ${escapeHtml(err.message)}</div>`;
          openModal(modal, citeBtn);
        }
      }
      return;
    }

    const copyCiteBtn = t.closest("[data-copy-cite]");
    if (copyCiteBtn) {
      const kind = copyCiteBtn.getAttribute("data-copy-cite");
      const textEl = document.getElementById(`cite-text-${kind}`);
      const toastEl = document.getElementById("cite-copy-toast");
      if (textEl) {
        const ok = await copyTextSafe(textEl.textContent || "");
        if (ok) {
          const origHtml = copyCiteBtn.innerHTML;
          copyCiteBtn.textContent = "Tersalin";
          if (toastEl) toastEl.classList.remove("hidden");
          announceStatus("Format sitasi berhasil disalin ke papan klip.");
          setTimeout(() => {
            copyCiteBtn.innerHTML = origHtml;
            if (toastEl) toastEl.classList.add("hidden");
          }, 1800);
        }
      }
      return;
    }

    const deepBtn = t.closest("[data-deep-check]");
    if (deepBtn) {
      const modal = document.getElementById("deep-modal");
      const body = document.getElementById("deep-modal-body");
      try {
        const pub = JSON.parse(deepBtn.getAttribute("data-deep-check") || "{}");
        if (modal && body) {
          body.innerHTML = `<div class="empty-mini">Menghubungi OpenAlex API secara langsung untuk memverifikasi sitasi per tahun dan artikel penyitasi...</div>`;
          openModal(modal, deepBtn);
          const detail = await fetchLiveOpenAlexDetail(pub);
          body.innerHTML = renderDeepModalContent(pub, detail);
          renderApp();
        }
      } catch (err) {
        if (body) body.innerHTML = `<div class="alert-box err">Gagal memuat OpenAlex Langsung: ${escapeHtml(err.message)}</div>`;
      }
      return;
    }

    const editBookBtn = t.closest("[data-edit-book]");
    if (editBookBtn && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const bid = editBookBtn.getAttribute("data-edit-book");
      const { data } = await loadAuthorProfile(state.route.key);
      const book = (data.books || []).find((b, i) => String(b.id || `books_${i + 1}`) === bid);
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "Edit Buku";
        eb.innerHTML = renderBookModalForm(book ? { ...book, id: bid } : null);
        openModal(em, editBookBtn, "#ed-book-title");
      }
      return;
    }

    const delBookBtn = t.closest("[data-del-book]");
    if (delBookBtn && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const bid = delBookBtn.getAttribute("data-del-book");
      if (bid) {
        const ok = await openConfirmDialog({
          title: "Hapus Buku?",
          message: "Data buku ini akan dihapus dari draf profil lokal dosen. Lanjutkan?",
          confirmLabel: "Ya, Hapus Buku",
          triggerEl: delBookBtn,
        });
        if (!ok) return;
        deleteBookEdit(state.route.key, bid, auth.isAdmin());
        announceStatus("Buku dihapus dari draf lokal.");
        renderApp();
      }
      return;
    }

    const editIprBtn = t.closest("[data-edit-ipr]");
    if (editIprBtn && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const ipid = editIprBtn.getAttribute("data-edit-ipr");
      const { data } = await loadAuthorProfile(state.route.key);
      const ipr = (data.iprs || []).find((x, i) => String(x.id || `iprs_${i + 1}`) === ipid);
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "Edit HKI / IPR";
        eb.innerHTML = renderIprModalForm(ipr ? { ...ipr, id: ipid } : null);
        openModal(em, editIprBtn, "#ed-ipr-title");
      }
      return;
    }

    const delIprBtn = t.closest("[data-del-ipr]");
    if (delIprBtn && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const ipid = delIprBtn.getAttribute("data-del-ipr");
      if (ipid) {
        const ok = await openConfirmDialog({
          title: "Hapus HKI / IPR?",
          message: "Data HKI ini akan dihapus dari draf profil lokal dosen. Lanjutkan?",
          confirmLabel: "Ya, Hapus HKI",
          triggerEl: delIprBtn,
        });
        if (!ok) return;
        deleteIprEdit(state.route.key, ipid, auth.isAdmin());
        announceStatus("HKI dihapus dari draf lokal.");
        renderApp();
      }
      return;
    }

    const addBookTrig = t.closest("#btn-add-book, [data-action-add-book]");
    if (addBookTrig && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "Tambah Buku";
        eb.innerHTML = renderBookModalForm(null);
        openModal(em, addBookTrig, "#ed-book-title");
      }
      return;
    }

    const addIprTrig = t.closest("#btn-add-ipr, [data-action-add-ipr]");
    if (addIprTrig && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "Tambah HKI / IPR";
        eb.innerHTML = renderIprModalForm(null);
        openModal(em, addIprTrig, "#ed-ipr-title");
      }
      return;
    }

    if (t.closest("#btn-back-authors")) {
      navigate("#/authors");
    } else if (t.closest("#btn-close-editor-modal") || t.id === "editor-modal") {
      closeModal("editor-modal", { restoreFocus: true });
    } else if (t.closest("#btn-edit-profile") && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const trig = t.closest("#btn-edit-profile");
      const { data } = await loadAuthorProfile(state.route.key);
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "Edit Identitas Akademik";
        eb.innerHTML = renderProfileModalForm(data.profile, auth.isAdmin());
        openModal(em, trig, "#ed-prof-disp");
      }
    } else if (t.closest("#btn-download-submission") && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      const sub = buildLecturerUpdateSubmission(state.route.key, data.profile);
      triggerDownload(JSON.stringify(sub, null, 2), "application/json;charset=utf-8;", `VEGA_Pengajuan_Update_${state.route.key}.json`);
    } else if (t.closest("#btn-reset-local-edits") && state.route.key) {
      const trig = t.closest("#btn-reset-local-edits");
      const ok = await openConfirmDialog({
        title: "Reset Draf Lokal Dosen?",
        message: "Semua perubahan buku, HKI, dan profil lokal yang belum diajukan akan dihapus.",
        confirmLabel: "Ya, Reset Draf",
        triggerEl: trig,
      });
      if (!ok) return;
      clearLecturerEdits(state.route.key);
      announceStatus("Draf lokal dosen direset.");
      renderApp();
    } else if (t.closest("#btn-reset-admin-draft") && auth.isAdmin()) {
      const trig = t.closest("#btn-reset-admin-draft");
      const ok = await openConfirmDialog({
        title: "Reset Draf Admin LP2M?",
        message: "Semua perubahan overrides Admin LP2M yang belum disimpan akan dibersihkan.",
        confirmLabel: "Ya, Reset Draf Admin",
        triggerEl: trig,
      });
      if (!ok) return;
      clearAdminDraft();
      state.adminFeedback = { ok: true, message: "Draf lokal Admin LP2M berhasil direset." };
      announceStatus("Draf lokal Admin LP2M berhasil direset.");
      renderApp();
    } else if (t.closest("#btn-export-admin-overrides") && auth.isAdmin()) {
      let baseOv = { authors: {} };
      try { baseOv = await fetchJson("data/admin_overrides.json"); } catch { /* ignore */ }
      const mergedOv = buildMergedAdminOverrides(baseOv);
      triggerDownload(JSON.stringify(mergedOv, null, 2), "application/json;charset=utf-8;", "admin_overrides.json");
    } else if (t.closest("#btn-save-local-repo") && auth.isAdmin()) {
      const repoVal = document.getElementById("input-local-repo")?.value ?? state.localControl.repoInput;
      state.localControl.repoInput = String(repoVal || "").trim();
      const res = await postLocalApi("/api/local/config", { repo_path: state.localControl.repoInput });
      if (res.ok) {
        state.localControl.status = res.data;
        state.adminFeedback = {
          ok: true,
          message: res.data.repo_path
            ? `Path repo lokal tersimpan (${res.data.repo_is_git ? `Git siap, branch ${res.data.git_branch || "main"}` : "belum memiliki .git"}).`
            : "Path repo lokal dikosongkan.",
        };
      } else {
        state.adminFeedback = { ok: false, message: res.data.error || "Gagal menyimpan path repo." };
      }
      renderApp();
    } else if (t.closest("#btn-local-save-overrides") && auth.isAdmin()) {
      let baseOv = { authors: {} };
      try { baseOv = await fetchJson("data/admin_overrides.json"); } catch { /* ignore */ }
      const mergedOv = buildMergedAdminOverrides(baseOv);
      const res = await postLocalApi("/api/local/save-overrides", { overrides: mergedOv });
      if (res.ok) {
        state.localControl.logs = [];
        if (state.localControl.status) state.localControl.status.job = res.data.job;
        state.adminFeedback = { ok: true, message: "Menyimpan admin_overrides.json dan menjalankan rebuild cepat..." };
        startLocalLogPolling();
      } else {
        state.adminFeedback = { ok: false, message: res.data.error || "Gagal menyimpan overrides ke server lokal." };
      }
      renderApp();
    } else if (t.closest("#btn-local-run-update") && auth.isAdmin()) {
      const mode = state.localControl.quickOnly ? "quick" : "full";
      const res = await postLocalApi("/api/local/run-update", {
        mode,
        fresh_sinta: Boolean(state.localControl.freshSinta),
      });
      if (res.ok) {
        state.localControl.logs = [];
        if (state.localControl.status) state.localControl.status.job = res.data.job;
        state.adminFeedback = {
          ok: true,
          message: mode === "full"
            ? "Menjalankan pembaruan lengkap (SINTA + OpenAlex + Build + Package + Verify + Sync)..."
            : "Menjalankan rebuild cepat dan sinkronisasi ke repo...",
        };
        startLocalLogPolling();
      } else {
        state.adminFeedback = { ok: false, message: res.data.error || "Gagal memulai proses update." };
      }
      renderApp();
    } else if (t.closest("#btn-local-open-push") && auth.isAdmin()) {
      const trig = t.closest("#btn-local-open-push");
      const st = state.localControl.status || {};
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "Konfirmasi Commit dan Push ke GitHub";
        eb.innerHTML = `
          <form id="form-local-git-push">
            <div class="alert-box warn">
              Tindakan ini akan menjalankan <code>git add -A</code>, <code>git commit</code>, dan <code>git push</code> pada repo lokal:<br/>
              <b>${escapeHtml(st.repo_path || "-")}</b> (branch: <code>${escapeHtml(st.git_branch || "main")}</code>).
            </div>
            <div style="margin-bottom:12px;">
              <label for="local-commit-msg" style="display:block;font-weight:600;margin-bottom:4px;">Pesan Commit</label>
              <input id="local-commit-msg" class="input" type="text" required value="Update data VEGA Web" />
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button class="btn btn-sm" type="button" id="btn-cancel-git-push">Batal</button>
              <button class="btn btn-sm btn-success" type="submit">Konfirmasi Commit dan Push</button>
            </div>
          </form>
        `;
        openModal(em, trig, "#local-commit-msg");
      }
    } else if (t.closest("#btn-cancel-git-push")) {
      closeModal("editor-modal", { restoreFocus: true });
    } else if (t.closest("#card-goto-disc") || t.closest("#dash-goto-disc")) {
      navigate("#/discontinued");
    } else if (t.closest("#btn-close-deep-modal") || t.id === "deep-modal") {
      closeModal("deep-modal", { restoreFocus: true });
    } else if (t.closest("#btn-close-citation-modal") || t.id === "citation-modal") {
      closeModal("citation-modal", { restoreFocus: true });
    } else if (t.closest("#btn-download-bib")) {
      const btn = t.closest("#btn-download-bib");
      const bibText = document.getElementById("cite-text-bibtex")?.textContent || "";
      const bibKey = btn.getAttribute("data-bib-key") || "citation";
      if (bibText) {
        triggerDownload(bibText + "\n", "application/x-bibtex;charset=utf-8;", `${bibKey}.bib`);
      }
    } else if (t.closest("#btn-workspace-sim")) {
      const key = t.closest("#btn-workspace-sim").getAttribute("data-key");
      if (key) {
        navigate(`#/author/${encodeURIComponent(key)}?tab=metric&sim=1`);
      }
    } else if (t.closest("#btn-workspace-pengajuan")) {
      const idInfo = getCurrentPengajuanIdentity();
      state.pengajuanDraft = createEmptySubmission("publication_or_ipr", idInfo.authorProfile);
      state.pengajuanFeedback = null;
      state.pengajuanFieldErrors = {};
      state.pengajuanDirty = false;
      state.pengajuanLyraMsg = null;
      navigate("#/pengajuan");
    } else if (t.closest("[data-reimburse-pub]")) {
      const btn = t.closest("[data-reimburse-pub]");
      try {
        const pub = JSON.parse(btn.getAttribute("data-reimburse-pub") || "{}");
        const idInfo = getCurrentPengajuanIdentity();
        state.pengajuanDraft = createEmptySubmission("publication_or_ipr", idInfo.authorProfile, pub);
        state.pengajuanFeedback = {
          ok: true,
          message: `Data publikasi "${pub.title || ""}" diisi otomatis ke Wizard Reimburse. Lengkapi detail lampiran dan rekening di bawah.`,
        };
        state.pengajuanFieldErrors = {};
        state.pengajuanDirty = true;
        state.pengajuanLyraMsg = null;
        navigate("#/pengajuan");
      } catch {
        // ignore invalid payload
      }
    } else if (t.closest("[data-wiz-track]")) {
      const trackBtn = t.closest("[data-wiz-track]");
      const newTrack = trackBtn.getAttribute("data-wiz-track");
      const curTrack = state.pengajuanDraft?.track || "publication_or_ipr";
      if (newTrack && newTrack !== curTrack && isPengajuanDraftDirty()) {
        const ok = await openConfirmDialog({
          title: "Ganti Jalur Pengajuan?",
          message: "Isian draf yang belum disimpan akan direset apabila berpindah jalur. Lanjutkan?",
          confirmLabel: "Ya, Ganti Jalur",
          confirmClass: "btn-primary",
          triggerEl: trackBtn,
        });
        if (!ok) return;
      }
      const idInfo = getCurrentPengajuanIdentity();
      state.pengajuanDraft = createEmptySubmission(newTrack, idInfo.authorProfile);
      state.pengajuanFeedback = null;
      state.pengajuanFieldErrors = {};
      state.pengajuanDirty = false;
      state.pengajuanLyraMsg = null;
      renderApp();
    } else if (t.closest("#btn-wiz-add-author")) {
      const cur = syncPengajuanDraftFromDom();
      cur.authors.push({ name: "", affiliation: "Institut Teknologi dan Bisnis Asia Malang" });
      state.pengajuanDraft = cur;
      state.pengajuanDirty = true;
      renderApp();
    } else if (t.closest("[data-wiz-del-author]")) {
      const idx = Number(t.closest("[data-wiz-del-author]").getAttribute("data-wiz-del-author"));
      const cur = syncPengajuanDraftFromDom();
      if (cur.authors.length > 1 && idx >= 0 && idx < cur.authors.length) {
        cur.authors.splice(idx, 1);
        state.pengajuanDraft = cur;
        state.pengajuanDirty = true;
        renderApp();
      }
    } else if (t.closest("#btn-wiz-check-lyra")) {
      const cur = syncPengajuanDraftFromDom();
      const allPubs = await ensurePublicationsSearch();
      const res = await lookupJournalInLyra({
        issn: cur.detail.issn,
        journalName: cur.detail.nama_jurnal,
        publicationsSearch: allPubs,
        allowRemote: true,
      });
      if (res.matched) {
        if (res.peringkat_jurnal) cur.detail.peringkat_jurnal = res.peringkat_jurnal;
        if (res.issn && !cur.detail.issn) cur.detail.issn = res.issn;
        cur.detail.lyra_check = {
          matched: true,
          status: res.status || "Matched",
          scopus_discontinued: Boolean(res.scopus_discontinued),
        };
        state.pengajuanLyraMsg = {
          ok: !res.scopus_discontinued,
          message: res.scopus_discontinued
            ? `Ditemukan di ${res.source}: Status SCOPUS DISCONTINUED.`
            : `Ditemukan di ${res.source}: ${res.peringkat_jurnal || res.status}.`,
        };
      } else {
        cur.detail.lyra_check = { matched: false, status: "Tidak ditemukan di cache lokal/LYRA", scopus_discontinued: false };
        state.pengajuanLyraMsg = {
          ok: false,
          message: "Jurnal belum ditemukan pada cache lokal/LYRA berdasarkan ISSN/Judul tersebut. Silakan isi Peringkat Jurnal secara manual.",
        };
      }
      state.pengajuanDraft = cur;
      announceStatus(state.pengajuanLyraMsg.message);
      renderApp();
    } else if (t.closest("#btn-wiz-reset")) {
      const trig = t.closest("#btn-wiz-reset");
      if (isPengajuanDraftDirty()) {
        const ok = await openConfirmDialog({
          title: "Kosongkan Draf Pengajuan?",
          message: "Seluruh isian yang belum disimpan pada formulir ini akan dihapus.",
          confirmLabel: "Ya, Kosongkan",
          triggerEl: trig,
        });
        if (!ok) return;
      }
      const idInfo = getCurrentPengajuanIdentity();
      const curTrack = state.pengajuanDraft?.track || "publication_or_ipr";
      state.pengajuanDraft = createEmptySubmission(curTrack, idInfo.authorProfile);
      state.pengajuanFeedback = null;
      state.pengajuanFieldErrors = {};
      state.pengajuanDirty = false;
      state.pengajuanLyraMsg = null;
      announceStatus("Formulir pengajuan dikosongkan.");
      renderApp();
    } else if (t.closest("[data-wiz-edit]")) {
      const id = t.closest("[data-wiz-edit]").getAttribute("data-wiz-edit");
      const idInfo = getCurrentPengajuanIdentity();
      const found = loadAuthorSubmissions(idInfo.storageKey).find((x) => x.id === id);
      if (found) {
        state.pengajuanDraft = normalizeSubmission(found);
        state.pengajuanFeedback = { ok: true, message: `Mengedit pengajuan "${found.judul_publikasi}".` };
        state.pengajuanFieldErrors = {};
        state.pengajuanDirty = false;
        state.pengajuanLyraMsg = null;
        renderApp();
        if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } else if (t.closest("[data-wiz-del]")) {
      const delBtn = t.closest("[data-wiz-del]");
      const id = delBtn.getAttribute("data-wiz-del");
      const titleText = delBtn.getAttribute("data-wiz-del-title") || "pengajuan ini";
      const ok = await openConfirmDialog({
        title: "Hapus Pengajuan dari Daftar Lokal?",
        message: `Pengajuan "${titleText}" akan dihapus permanen dari penyimpanan peramban. Tindakan ini tidak dapat dibatalkan.`,
        confirmLabel: "Ya, Hapus Pengajuan",
        triggerEl: delBtn,
      });
      if (!ok) return;
      const idInfo = getCurrentPengajuanIdentity();
      deleteAuthorSubmission(idInfo.storageKey, id);
      state.pengajuanFeedback = { ok: true, message: "Pengajuan dihapus dari daftar lokal." };
      announceStatus("Pengajuan dihapus dari daftar lokal.");
      renderApp();
    } else if (t.closest("[data-wiz-print]")) {
      const id = t.closest("[data-wiz-print]").getAttribute("data-wiz-print");
      const idInfo = getCurrentPengajuanIdentity();
      const found = loadAuthorSubmissions(idInfo.storageKey).find((x) => x.id === id);
      if (found) {
        openPrintableHtmlWindow(
          buildPrintableSubmissionHtml(found, idInfo.authorProfile),
          `VEGA_Pengajuan_${id}.html`
        );
      }
    } else if (t.closest("#btn-wiz-export-json")) {
      const idInfo = getCurrentPengajuanIdentity();
      const savedList = loadAuthorSubmissions(idInfo.storageKey);
      const pkg = buildSubmissionExportPackage(idInfo.authorKey, idInfo.authorName, savedList);
      const safeKey = String(idInfo.authorKey || "dosen").replace(/[^a-zA-Z0-9_-]/g, "_");
      triggerDownload(JSON.stringify(pkg, null, 2), "application/json;charset=utf-8;", `reimburse_submission_${safeKey}.json`);
    } else if (t.closest("#btn-wiz-export-xls")) {
      const idInfo = getCurrentPengajuanIdentity();
      const savedList = loadAuthorSubmissions(idInfo.storageKey);
      const xml = buildSubmissionsExcelXml(savedList);
      const safeKey = String(idInfo.authorKey || "dosen").replace(/[^a-zA-Z0-9_-]/g, "_");
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `VEGA_Pengajuan_${safeKey}.xls`);
    } else if (t.closest("#btn-admin-export-reimburse-xls") && auth.isAdmin()) {
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const xml = buildSubmissionsExcelXml(state.adminReimburseQueue);
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `rekap_keuangan_reimburse_lp2m_${ymd}.xls`);
    } else if (t.closest("#btn-admin-export-decisions-json") && auth.isAdmin()) {
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const payload = exportAdminDecisionsJson(state.adminReimburseQueue);
      triggerDownload(JSON.stringify(payload, null, 2), "application/json;charset=utf-8;", `vega_reimburse_decisions_${ymd}.json`);
    } else if (t.closest("#btn-admin-clear-reimburse-queue") && auth.isAdmin()) {
      const trig = t.closest("#btn-admin-clear-reimburse-queue");
      const count = state.adminReimburseQueue.length;
      if (!count) return;
      const ok = await openConfirmDialog({
        title: "Kosongkan Antrean Rekap Admin LP2M?",
        message: `Seluruh ${count} item pengajuan di antrean rekap Admin akan dihapus dari penyimpanan lokal. Pastikan berkas Excel/JSON sudah diekspor bila masih diperlukan.`,
        confirmLabel: "Ya, Kosongkan Antrean",
        triggerEl: trig,
      });
      if (!ok) return;
      state.adminReimburseQueue = [];
      state.adminReimburseFilter = "all";
      saveAdminReimburseQueue(state.adminReimburseQueue);
      state.adminReimburseFeedback = { ok: true, message: "Antrean rekap pengajuan dikosongkan." };
      announceStatus("Antrean rekap pengajuan Admin dikosongkan.");
      renderApp();
    } else if (t.closest("[data-admin-queue-filter]") && auth.isAdmin()) {
      state.adminReimburseFilter = t.closest("[data-admin-queue-filter]").getAttribute("data-admin-queue-filter") || "all";
      renderApp();
    } else if (t.closest("[data-admin-decide]") && auth.isAdmin()) {
      const btn = t.closest("[data-admin-decide]");
      const statusChoice = btn.getAttribute("data-admin-decide") || "approved";
      const idx = Number(btn.getAttribute("data-admin-idx"));
      const item = state.adminReimburseQueue[idx];
      if (item) {
        const modal = document.getElementById("admin-review-modal");
        const body = document.getElementById("admin-review-modal-body");
        const title = document.getElementById("admin-review-modal-title");
        if (modal && body && title) {
          title.textContent =
            statusChoice === "approved"
              ? "Setujui Pengajuan — Verifikasi LP2M"
              : statusChoice === "revision_requested"
                ? "Minta Revisi — Verifikasi LP2M"
                : "Tolak Pengajuan — Verifikasi LP2M";
          body.innerHTML = renderAdminReviewModalBody(item, idx, statusChoice);
          openModal(modal, btn, "#admin-rev-amount");
        }
      }
    } else if (t.closest("[data-admin-del-sub]") && auth.isAdmin()) {
      const delBtn = t.closest("[data-admin-del-sub]");
      const idx = Number(delBtn.getAttribute("data-admin-del-sub"));
      if (Number.isInteger(idx) && idx >= 0 && idx < state.adminReimburseQueue.length) {
        const target = state.adminReimburseQueue[idx];
        const ok = await openConfirmDialog({
          title: "Hapus Item dari Antrean Admin?",
          message: `Item "${target?.judul_publikasi || "-"}" akan dihapus dari antrean verifikasi Admin LP2M.`,
          confirmLabel: "Ya, Hapus Item",
          triggerEl: delBtn,
        });
        if (!ok) return;
        const removed = state.adminReimburseQueue.splice(idx, 1)[0];
        saveAdminReimburseQueue(state.adminReimburseQueue);
        state.adminReimburseFeedback = {
          ok: true,
          message: `Item "${removed?.judul_publikasi || "-"}" dihapus dari antrean Admin.`,
        };
        announceStatus("Item dihapus dari antrean Admin.");
        renderApp();
      }
    } else if (t.closest("#btn-close-admin-review-modal") || t.id === "admin-review-modal" || t.closest("#btn-cancel-admin-review")) {
      closeModal("admin-review-modal", { restoreFocus: true });
    } else if (t.closest("[data-admin-print-sub]") && auth.isAdmin()) {
      const idx = Number(t.closest("[data-admin-print-sub]").getAttribute("data-admin-print-sub"));
      const item = state.adminReimburseQueue[idx];
      if (item) {
        openPrintableHtmlWindow(
          buildPrintableSubmissionHtml(item, { display_name: item._meta?.author_name || item.authors?.[0]?.name || "" }),
          `VEGA_Admin_Pengajuan_${item.id}.html`
        );
      }
    } else if (t.closest("#btn-workspace-import")) {
      navigate("#/import");
    } else if (t.closest("#btn-workspace-export-xls")) {
      const key = t.closest("#btn-workspace-export-xls").getAttribute("data-key");
      if (key) {
        const { data } = await loadAuthorProfile(key);
        const xml = buildAuthorExcelXml(data, { showDiscontinued: canViewAuthorDiscontinued(key) });
        const safe = String(data.profile?.name || "Dosen").replace(/[^a-zA-Z0-9]/g, "_");
        triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `VEGA_${safe}.xls`);
      }
    } else if (t.closest("#btn-deep-prev")) {
      state.deepPage = Math.max(1, state.deepPage - 1);
      renderApp();
    } else if (t.closest("#btn-deep-next")) {
      state.deepPage += 1;
      renderApp();
    } else if (t.closest("#btn-export-deep-xls")) {
      const isAdmin = auth.isAdmin();
      const ownKey = getCurrentUserAuthorKey();
      const canFilterDisc = Boolean(auth.isAuthenticated() && (isAdmin || ownKey));
      const allPubs = (await ensurePublicationsSearch()).map(applyLiveCacheToPub);
      const filtered = filterDeepPublications(allPubs, {
        ...state.deepFilters,
        quality: !canFilterDisc && state.deepFilters.quality === "discontinued" ? "all" : state.deepFilters.quality,
        allowDiscontinued: canFilterDisc,
        discontinuedScopeAuthorKey: isAdmin ? "" : ownKey,
      });
      const xml = buildDeepSearchExcelXml(filtered, { isAdmin, ownAuthorKey: ownKey });
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", "VEGA_Deep_Search_Publikasi.xls");
    } else if (
      t.closest("#btn-open-login") ||
      t.closest("#btn-open-login-from-import") ||
      t.closest("#btn-open-login-from-disc") ||
      t.closest("#btn-open-login-from-pengajuan")
    ) {
      const trig = t.closest("#btn-open-login, #btn-open-login-from-import, #btn-open-login-from-disc, #btn-open-login-from-pengajuan");
      document.getElementById("login-error")?.classList.add("hidden");
      clearFieldError(document.getElementById("login-nuptk"));
      clearFieldError(document.getElementById("login-password"));
      openModal("login-modal", trig, "#login-nuptk");
    } else if (t.closest("#btn-close-login") || t.id === "login-modal") {
      closeModal("login-modal", { restoreFocus: true });
    } else if (t.closest("#btn-logout")) {
      auth.logout();
      state.discontinuedCache = null;
      state.filters.onlyDiscontinued = false;
      if (state.deepFilters.quality === "discontinued") state.deepFilters.quality = "all";
      announceStatus("Anda telah keluar dari sesi VEGA Web.");
      renderApp();
    } else if (t.closest("#btn-toggle-sim")) {
      state.simMode = !state.simMode;
      renderApp();
    } else if (t.closest("#btn-reset-sim")) {
      state.simDeltas = {};
      renderApp();
    } else if (t.closest("#btn-hero-import")) {
      navigate("#/import");
    } else if (t.closest("#btn-hero-export-xls") && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      const xml = buildAuthorExcelXml(data, { showDiscontinued: canViewAuthorDiscontinued(state.route.key) });
      const safe = String(data.profile?.name || "Dosen").replace(/[^a-zA-Z0-9]/g, "_");
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `VEGA_${safe}.xls`);
    } else if (t.closest("#btn-hero-export-astra") && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      const payload = buildAstraIngestPayload(
        data,
        state.campusSummary?.lyra_crosscheck?.lyra_generated_at,
        { showDiscontinued: canViewAuthorDiscontinued(state.route.key) }
      );
      const safe = String(data.profile?.name || "Dosen").replace(/[^a-zA-Z0-9]/g, "_");
      triggerDownload(JSON.stringify(payload, null, 2), "application/json;charset=utf-8;", `VEGA_ASTRA_${safe}.json`);
    } else if (t.closest("#btn-hero-export-snapshot") && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      triggerDownload(buildAuthorSnapshotJson(data), "application/json;charset=utf-8;", `${state.route.key}.json`);
    } else if (t.closest("#btn-clear-overlay") && state.route.key) {
      const trig = t.closest("#btn-clear-overlay");
      const ok = await openConfirmDialog({
        title: "Hapus Overlay Lokal Ekstensi?",
        message: "Data publikasi impor sementara dari VEGA Extension untuk dosen ini akan dihapus dari peramban.",
        confirmLabel: "Ya, Hapus Overlay",
        triggerEl: trig,
      });
      if (!ok) return;
      clearAuthorOverlay(state.route.key);
      state.discontinuedCache = null;
      announceStatus("Overlay lokal dihapus.");
      renderApp();
    } else if (t.closest("#btn-export-campus-xls")) {
      const xml = buildCampusExcelXml(state.authorsIndex, state.campusSummary, {
        isAdmin: auth.isAdmin(),
        ownAuthorKey: getCurrentUserAuthorKey(),
      });
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", "VEGA_Rekap_84_Dosen_ITB_Asia.xls");
    } else if (t.closest("#btn-export-disc-xls")) {
      if (!auth.isAuthenticated()) return;
      const isAdmin = auth.isAdmin();
      const ownKey = getCurrentUserAuthorKey();
      const rows = (await ensureDiscontinuedAlerts()).filter(
        (r) => isAdmin || (ownKey && String(r.author_key || "") === ownKey)
      );
      if (rows.length === 0) return;
      const xml = buildDiscontinuedExcelXml(rows);
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", "VEGA_Audit_Discontinued_Scopus.xls");
    } else if (t.closest("#btn-commit-import") && state.importPreview && state.importTargetKey) {
      const { data } = await loadAuthorProfile(state.importTargetKey);
      const { mergedAuthor, summary } = mergeExtensionPublications(data, state.importPreview.payload);
      saveAuthorOverlay(state.importTargetKey, mergedAuthor);
      state.importPreview.mergedAuthor = mergedAuthor;
      state.discontinuedCache = null;
      state.importFeedback = {
        ok: true,
        message: `Berhasil menggabungkan ${summary.added} publikasi baru dan memperbarui ${summary.updated} publikasi untuk ${mergedAuthor.profile?.display_name}.`,
      };
      announceStatus(state.importFeedback.message);
      renderApp();
    } else if (t.closest("#btn-download-snapshot") && state.importPreview?.mergedAuthor) {
      triggerDownload(
        buildAuthorSnapshotJson(state.importPreview.mergedAuthor),
        "application/json;charset=utf-8;",
        `${state.importTargetKey}.json`
      );
    }
  });

  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.closest("#form-pengajuan-wizard")) {
      state.pengajuanDirty = true;
      if (t.id && state.pengajuanFieldErrors?.[t.id]) {
        delete state.pengajuanFieldErrors[t.id];
      }
      clearFieldError(t);
    } else if (t.closest("#form-edit-book, #form-edit-ipr, #form-edit-profile, #form-admin-review, #login-form")) {
      clearFieldError(t);
    }

    if (t.id === "filter-q") {
      state.filters.q = t.value;
      renderApp({ preserveFocusId: "filter-q" }).then(() => {
        const countEl = document.querySelector(".result-count");
        if (countEl) announceStatus(countEl.textContent || "");
      });
    } else if (t.id === "deep-q") {
      state.deepFilters.q = t.value;
      state.deepPage = 1;
      renderApp({ preserveFocusId: "deep-q" }).then(() => {
        const countEl = document.querySelector(".result-count");
        if (countEl) announceStatus(countEl.textContent || "");
      });
    } else if (t.id === "deep-mincites") {
      state.deepFilters.minCitations = Math.max(0, parseInt(t.value, 10) || 0);
      state.deepPage = 1;
      renderApp({ preserveFocusId: "deep-mincites" });
    } else if (t.id === "author-tab-search") {
      state.authorTabSearch = t.value;
      renderApp({ preserveFocusId: "author-tab-search" });
    } else if (t.id === "input-local-repo") {
      state.localControl.repoInput = t.value;
    } else if (t.id === "wiz-tgl-terbit" || t.id === "wiz-tgl-st") {
      const tt = document.getElementById("wiz-tgl-terbit")?.value || "";
      const prevEl = document.getElementById("wiz-st-preview");
      if (prevEl) {
        prevEl.innerHTML = `Pratinjau otomatis H-3 bulan: <b>${escapeHtml(computeDefaultSuratTugasDate(tt))}</b>`;
      }
    } else if (t.hasAttribute("data-sim-code")) {
      const code = t.getAttribute("data-sim-code");
      state.simDeltas[code] = Math.max(0, parseFloat(t.value) || 0);
      renderApp();
    }
  });

  document.addEventListener("change", async (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.closest("#form-pengajuan-wizard")) {
      state.pengajuanDirty = true;
      if (t.id && state.pengajuanFieldErrors?.[t.id]) {
        delete state.pengajuanFieldErrors[t.id];
      }
      if (t.getAttribute("name") === "wiz-sifat") delete state.pengajuanFieldErrors["wiz-sifat-group"];
      if (t.getAttribute("name") === "wiz-oa") delete state.pengajuanFieldErrors["wiz-oa-group"];
      if (t.getAttribute("name") === "wiz-konf") {
        delete state.pengajuanFieldErrors["wiz-konf-siap"];
        delete state.pengajuanFieldErrors["wiz-konf-group"];
      }
      clearFieldError(t);
    }
    if (t.id === "filter-prodi") { state.filters.prodi = t.value; renderApp(); }
    else if (t.id === "filter-fakultas") { state.filters.fakultas = t.value; renderApp(); }
    else if (t.id === "filter-jabfung") { state.filters.jabfung = t.value; renderApp(); }
    else if (t.id === "filter-sort") { state.filters.sort = t.value; renderApp(); }
    else if (t.id === "filter-disc") { state.filters.onlyDiscontinued = t.checked; renderApp(); }
    else if (t.id === "deep-quality") { state.deepFilters.quality = t.value; state.deepPage = 1; renderApp(); }
    else if (t.id === "deep-prodi") { state.deepFilters.prodi = t.value; state.deepPage = 1; renderApp(); }
    else if (t.id === "deep-fakultas") { state.deepFilters.fakultas = t.value; state.deepPage = 1; renderApp(); }
    else if (t.id === "deep-pubyear") { state.deepFilters.pubYear = t.value; state.deepPage = 1; renderApp(); }
    else if (t.id === "deep-citedyear") { state.deepFilters.citedInYear = t.value; state.deepPage = 1; renderApp(); }
    else if (t.id === "deep-sort") { state.deepFilters.sort = t.value; state.deepPage = 1; renderApp(); }
    else if (t.id === "select-import-target") { state.importTargetKey = t.value; }
    else if (t.id === "chk-local-quick") { state.localControl.quickOnly = t.checked; renderApp(); }
    else if (t.id === "chk-local-fresh") { state.localControl.freshSinta = t.checked; renderApp(); }
    else if (
      state.route.page === "pengajuan" &&
      (t.id === "wiz-jenis" || t.id === "wiz-kesesuaian" || t.getAttribute("name") === "wiz-sifat" || t.getAttribute("name") === "wiz-oa")
    ) {
      syncPengajuanDraftFromDom();
      renderApp();
    } else if (t.getAttribute("name") === "admin-rev-status" && auth.isAdmin()) {
      syncAdminReviewModalFields();
    } else if (t.id === "input-admin-reimburse-json" && t.files?.length && auth.isAdmin()) {
      try {
        let added = 0;
        const existingIds = new Set(state.adminReimburseQueue.map((x) => x.id));
        for (const file of Array.from(t.files)) {
          const parsed = JSON.parse(await file.text());
          const res = validateAndParseSubmissionPackage(parsed);
          for (const item of res.items) {
            if (!existingIds.has(item.id)) {
              state.adminReimburseQueue.push(item);
              existingIds.add(item.id);
              added += 1;
            }
          }
        }
        saveAdminReimburseQueue(state.adminReimburseQueue);
        state.adminReimburseFeedback = {
          ok: true,
          message: `Berhasil mengimpor ${added} item pengajuan dari ${t.files.length} berkas (Total antrean: ${state.adminReimburseQueue.length}).`,
        };
      } catch (err) {
        state.adminReimburseFeedback = { ok: false, message: `Gagal mengimpor paket pengajuan: ${err.message}` };
      }
      announceStatus(state.adminReimburseFeedback.message);
      renderApp();
    } else if (t.hasAttribute("data-admin-status") && auth.isAdmin()) {
      const ak = t.getAttribute("data-admin-status");
      if (ak) {
        saveProfileEdit(ak, { status_dosen: t.value, status_source: "Terverifikasi PDDikti (Admin LP2M)" }, true);
        state.adminFeedback = { ok: true, message: `Status dosen ${ak} diperbarui menjadi "${t.value}" di draf lokal.` };
        announceStatus(state.adminFeedback.message);
        renderApp();
      }
    } else if (t.hasAttribute("data-admin-pend") && auth.isAdmin()) {
      const ak = t.getAttribute("data-admin-pend");
      if (ak) {
        saveProfileEdit(ak, { pendidikan: t.value }, true);
        state.adminFeedback = { ok: true, message: `Pendidikan dosen ${ak} diperbarui menjadi "${t.value}" di draf lokal.` };
        announceStatus(state.adminFeedback.message);
        renderApp();
      }
    } else if (t.id === "input-admin-submission" && t.files?.[0] && auth.isAdmin()) {
      try {
        const sub = JSON.parse(await t.files[0].text());
        const ak = mergeLecturerSubmissionIntoAdminDraft(sub);
        state.adminFeedback = { ok: true, message: `Pengajuan pembaruan dosen (${ak}) berhasil digabung ke Draf Admin LP2M.` };
      } catch (err) {
        state.adminFeedback = { ok: false, message: `Gagal menggabung pengajuan: ${err.message}` };
      }
      announceStatus(state.adminFeedback.message);
      renderApp();
    } else if (t.id === "input-admin-pddikti" && t.files?.[0] && auth.isAdmin()) {
      try {
        const res = importPddiktiTextIntoAdminDraft(await t.files[0].text(), state.authorsIndex);
        state.adminFeedback = { ok: true, message: `Impor PDDikti selesai: ${res.matched} dari ${res.totalRows} baris cocok dan diperbarui di Draf Admin.` };
      } catch (err) {
        state.adminFeedback = { ok: false, message: `Gagal impor PDDikti: ${err.message}` };
      }
      announceStatus(state.adminFeedback.message);
      renderApp();
    } else if (t.id === "input-vega-json" && t.files?.[0]) {
      try {
        const text = await t.files[0].text();
        const parsed = JSON.parse(text);
        const val = validateVegaExtensionPayload(parsed);
        if (!val.ok) {
          state.importPreview = null;
          state.importFeedback = { ok: false, message: val.error };
        } else {
          const matched = matchPayloadToAuthor(parsed, state.authorsIndex);
          state.importPreview = { payload: parsed, mergedAuthor: null };
          state.importTargetKey = matched ? matched.key : "";
          state.importFeedback = matched
            ? { ok: true, message: `Terdeteksi cocok dengan profil: ${matched.display_name}` }
            : { ok: true, message: "Payload valid. Pilih dosen target di bawah sebelum menggabungkan." };
        }
      } catch (err) {
        state.importPreview = null;
        state.importFeedback = { ok: false, message: `Gagal membaca JSON: ${err.message}` };
      }
      announceStatus(state.importFeedback.message);
      renderApp();
    }
  });

  document.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === "form-edit-book" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      ev.preventDefault();
      const titleEl = document.getElementById("ed-book-title");
      const yearEl = document.getElementById("ed-book-year");
      const urlEl = document.getElementById("ed-book-url");
      [titleEl, yearEl, urlEl].forEach(clearFieldError);
      let firstBad = null;
      if (!String(titleEl?.value || "").trim()) {
        firstBad = setFieldError("ed-book-title", "Judul buku wajib diisi.");
      }
      const yrRaw = String(yearEl?.value || "").trim();
      if (yrRaw && (Number(yrRaw) < 1990 || Number(yrRaw) > 2035)) {
        firstBad = firstBad || setFieldError("ed-book-year", "Tahun terbit harus antara 1990 hingga 2035.");
      }
      const urlRaw = String(urlEl?.value || "").trim();
      if (urlRaw && !/^https?:\/\//i.test(urlRaw)) {
        firstBad = firstBad || setFieldError("ed-book-url", "Tautan harus diawali http:// atau https://.");
      }
      if (firstBad) {
        firstBad.focus();
        return;
      }
      const editId = form.getAttribute("data-edit-id") || "";
      upsertBookEdit(
        state.route.key,
        {
          title: titleEl?.value,
          category: document.getElementById("ed-book-cat")?.value,
          year: yearEl?.value,
          authors: document.getElementById("ed-book-authors")?.value,
          isbn: document.getElementById("ed-book-isbn")?.value,
          publisher: document.getElementById("ed-book-pub")?.value,
          url: urlEl?.value,
        },
        editId,
        auth.isAdmin()
      );
      closeModal("editor-modal", { restoreFocus: true });
      announceStatus("Data buku berhasil disimpan.");
      renderApp();
    } else if (form.id === "form-edit-ipr" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      ev.preventDefault();
      const titleEl = document.getElementById("ed-ipr-title");
      const yearEl = document.getElementById("ed-ipr-year");
      const urlEl = document.getElementById("ed-ipr-url");
      [titleEl, yearEl, urlEl].forEach(clearFieldError);
      let firstBad = null;
      if (!String(titleEl?.value || "").trim()) {
        firstBad = setFieldError("ed-ipr-title", "Judul HKI / Paten wajib diisi.");
      }
      const yrRaw = String(yearEl?.value || "").trim();
      if (yrRaw && (Number(yrRaw) < 1990 || Number(yrRaw) > 2035)) {
        firstBad = firstBad || setFieldError("ed-ipr-year", "Tahun HKI harus antara 1990 hingga 2035.");
      }
      const urlRaw = String(urlEl?.value || "").trim();
      if (urlRaw && !/^https?:\/\//i.test(urlRaw)) {
        firstBad = firstBad || setFieldError("ed-ipr-url", "Tautan harus diawali http:// atau https://.");
      }
      if (firstBad) {
        firstBad.focus();
        return;
      }
      const editId = form.getAttribute("data-edit-id") || "";
      upsertIprEdit(
        state.route.key,
        {
          title: titleEl?.value,
          ip_type: document.getElementById("ed-ipr-type")?.value,
          application_number: document.getElementById("ed-ipr-no")?.value,
          year: yearEl?.value,
          status: document.getElementById("ed-ipr-status")?.value,
          inventor: document.getElementById("ed-ipr-inv")?.value,
          url: urlEl?.value,
        },
        editId,
        auth.isAdmin()
      );
      closeModal("editor-modal", { restoreFocus: true });
      announceStatus("Data HKI berhasil disimpan.");
      renderApp();
    } else if (form.id === "form-edit-profile" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      ev.preventDefault();
      const dispEl = document.getElementById("ed-prof-disp");
      clearFieldError(dispEl);
      if (!String(dispEl?.value || "").trim()) {
        setFieldError("ed-prof-disp", "Nama lengkap dan gelar wajib diisi.");
        dispEl?.focus();
        return;
      }
      const subjRaw = document.getElementById("ed-prof-subj")?.value || "";
      const subjects = subjRaw.split(",").map((s) => s.trim()).filter(Boolean);
      const patch = {
        display_name: dispEl?.value,
        jabfung: document.getElementById("ed-prof-jab")?.value,
        pendidikan: document.getElementById("ed-prof-pend")?.value,
        status_dosen: document.getElementById("ed-prof-status")?.value,
        subjects,
        scopus_id: document.getElementById("ed-prof-scopus")?.value,
        gscholar_id: document.getElementById("ed-prof-gs")?.value,
        garuda_id: document.getElementById("ed-prof-garuda")?.value,
        wos_id: document.getElementById("ed-prof-wos")?.value,
        orcid: document.getElementById("ed-prof-orcid")?.value,
      };
      if (auth.isAdmin()) {
        patch.verified = document.getElementById("ed-prof-ver")?.value === "1";
      }
      saveProfileEdit(state.route.key, patch, auth.isAdmin());
      closeModal("editor-modal", { restoreFocus: true });
      announceStatus("Identitas akademik dosen disimpan.");
      renderApp();
    } else if (form.id === "form-pengajuan-wizard" && auth.isAuthenticated()) {
      ev.preventDefault();
      const draft = syncPengajuanDraftFromDom();
      const val = validateSubmission(draft);
      if (!val.ok) {
        state.pengajuanDraft = val.normalized;
        state.pengajuanFieldErrors = val.fieldErrors || {};
        state.pengajuanFeedback = { ok: false, message: val.errors.join(" ") };
        announceStatus(`Terdapat ${val.errors.length} kolom yang perlu dilengkapi pada formulir pengajuan.`);
        renderApp().then(() => {
          const firstFieldId = Object.keys(state.pengajuanFieldErrors)[0];
          const targetEl = firstFieldId ? document.getElementById(firstFieldId) : null;
          if (targetEl instanceof HTMLElement) {
            targetEl.focus();
            targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
          } else {
            document.getElementById("wiz-feedback-alert")?.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        });
        return;
      }
      const idInfo = getCurrentPengajuanIdentity();
      upsertAuthorSubmission(idInfo.storageKey, val.normalized);
      state.pengajuanDraft = createEmptySubmission(val.normalized.track, idInfo.authorProfile);
      state.pengajuanFieldErrors = {};
      state.pengajuanDirty = false;
      state.pengajuanLyraMsg = null;
      state.pengajuanFeedback = {
        ok: true,
        message: `Pengajuan "${val.normalized.judul_publikasi}" (${val.normalized.sifat_pendataan}) tersimpan. Anda dapat Cetak PDF atau Unduh Paket JSON di bawah.`,
      };
      announceStatus("Pengajuan berhasil disimpan.");
      renderApp();
    } else if (form.id === "form-admin-review" && auth.isAdmin()) {
      ev.preventDefault();
      const idx = Number(form.getAttribute("data-admin-review-idx"));
      const item = state.adminReimburseQueue[idx];
      const errBox = document.getElementById("admin-rev-error");
      const amountEl = document.getElementById("admin-rev-amount");
      const notesEl = document.getElementById("admin-rev-notes");
      const discReasonEl = document.getElementById("admin-rev-disc-reason");
      [amountEl, notesEl, discReasonEl].forEach(clearFieldError);
      const showModalErr = (msg, targetEl = null) => {
        if (errBox) {
          errBox.textContent = msg;
          errBox.classList.remove("hidden");
        }
        if (targetEl instanceof HTMLElement) {
          targetEl.setAttribute("aria-invalid", "true");
          targetEl.focus();
        }
      };
      if (!item) {
        showModalErr("Item pengajuan tidak ditemukan di antrean.");
        return;
      }
      const checkedStatus = form.querySelector('input[name="admin-rev-status"]:checked')?.value || "approved";
      const isDisc = form.getAttribute("data-is-disc") === "1";
      const discAck = document.getElementById("admin-rev-disc-ack")?.checked;
      if (checkedStatus === "approved" && isDisc && !discAck) {
        showModalErr("Centang kotak konfirmasi pengecualian Scopus Discontinued terlebih dahulu.", document.getElementById("admin-rev-disc-ack"));
        return;
      }
      try {
        const updated = applyAdminReviewDecision(item, {
          status: checkedStatus,
          approved_amount_idr: amountEl?.value ?? 0,
          reviewer_name: document.getElementById("admin-rev-reviewer")?.value || "Admin LP2M",
          reviewer_notes: notesEl?.value || "",
          discontinued_override_reason: discReasonEl?.value || "",
        });
        state.adminReimburseQueue[idx] = updated;
        saveAdminReimburseQueue(state.adminReimburseQueue);
        closeModal("admin-review-modal", { restoreFocus: true });
        state.adminReimburseFeedback = {
          ok: true,
          message: `Keputusan "${updated.admin_review.status}" disimpan untuk "${updated.judul_publikasi}".`,
        };
        announceStatus(state.adminReimburseFeedback.message);
        renderApp();
      } catch (err) {
        const msg = String(err.message || "");
        const badEl = /nominal|dana/i.test(msg)
          ? amountEl
          : /alasan/i.test(msg) && isDisc
            ? discReasonEl
            : /catatan|revisi|tolak/i.test(msg)
              ? notesEl
              : null;
        showModalErr(msg, badEl);
      }
    } else if (form.id === "form-local-git-push" && auth.isAdmin()) {
      ev.preventDefault();
      const msgEl = document.getElementById("local-commit-msg");
      const msg = String(msgEl?.value || "").trim() || "Update data VEGA Web";
      closeModal("editor-modal", { restoreFocus: true });
      state.adminFeedback = { ok: true, message: "Menjalankan git add, commit, dan push ke GitHub..." };
      renderApp();
      postLocalApi("/api/local/git-push", { confirmed: true, commit_message: msg }).then((res) => {
        if (Array.isArray(res.data?.logs)) {
          state.localControl.logs = res.data.logs;
        }
        state.adminFeedback = res.ok
          ? { ok: true, message: res.data.message || "Git push berhasil." }
          : { ok: false, message: res.data.error || "Git push gagal." };
        announceStatus(state.adminFeedback.message);
        renderApp();
      });
    }
  });

  document.getElementById("login-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const nuptkEl = document.getElementById("login-nuptk");
    const pwEl = document.getElementById("login-password");
    const errBox = document.getElementById("login-error");
    [nuptkEl, pwEl].forEach(clearFieldError);
    if (errBox) errBox.classList.add("hidden");

    const identifier = String(nuptkEl?.value || "")
      .trim()
      .replace(/[\s-]+/g, "");
    const pw = pwEl?.value || "";
    if (!identifier) {
      if (errBox) {
        errBox.textContent = "NIDN, NUPTK, atau nama pengguna Admin wajib diisi.";
        errBox.classList.remove("hidden");
      }
      nuptkEl?.setAttribute("aria-invalid", "true");
      nuptkEl?.focus();
      return;
    }
    if (!pw) {
      if (errBox) {
        errBox.textContent = "Kata sandi wajib diisi.";
        errBox.classList.remove("hidden");
      }
      pwEl?.setAttribute("aria-invalid", "true");
      pwEl?.focus();
      return;
    }
    try {
      const res = await auth.login(identifier, pw);
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.error || "Login gagal.";
          errBox.classList.remove("hidden");
        }
        pwEl?.setAttribute("aria-invalid", "true");
        pwEl?.focus();
        return;
      }
      document.getElementById("login-form").reset();
      state.discontinuedCache = null;
      closeModal("login-modal", { restoreFocus: true });
      announceStatus("Berhasil masuk ke portal VEGA Web.");
      renderApp();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      }
    }
  });
}

async function initApp() {
  state.adminReimburseQueue = loadAdminReimburseQueue();
  syncStateFromRoute(parseHashRoute());
  bindGlobalEvents();
  try {
    const [cs, idx] = await Promise.all([
      fetchJson("data/campus_summary.json"),
      fetchJson("data/authors_index.json"),
    ]);
    state.campusSummary = cs;
    state.authorsIndex = Array.isArray(idx) ? idx : [];
    await renderApp();
  } catch (err) {
    const viewEl = document.getElementById("vega-view");
    if (viewEl) {
      viewEl.innerHTML = `<div class="alert-box err">Gagal menginisialisasi data VEGA Web: ${escapeHtml(err.message)}</div>`;
    }
  }
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  document.addEventListener("DOMContentLoaded", initApp);
}
