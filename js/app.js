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
import { avatarFallbackDataUri, escapeHtml, formatNum, safeHref } from "./utils.js";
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
    sort: "cites_desc",
  },
  deepPage: 1,
  importPreview: null,
  importTargetKey: "",
  importFeedback: null,
  adminFeedback: null,
  pengajuanDraft: null,
  pengajuanFeedback: null,
  pengajuanLyraMsg: null,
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

function getFilteredAuthors() {
  const f = state.filters;
  const q = f.q.trim().toLowerCase();
  const baseList = applyAdminDraftToIndex(state.authorsIndex);
  const filtered = baseList.filter((a) => {
    if (f.prodi && a.prodi !== f.prodi) return false;
    if (f.fakultas && a.fakultas !== f.fakultas) return false;
    if (f.jabfung && a.jabfung !== f.jabfung) return false;
    if (f.onlyDiscontinued && Number(a.counts?.discontinued_alerts || 0) <= 0) return false;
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
      <div class="card-title" style="margin-bottom:4px;">
        <span>👋 Meja Kerja Saya — Halo, ${escapeHtml(matched.display_name || matched.name)}</span>
        <span class="badge badge-teal">${escapeHtml(matched.prodi)} • ${escapeHtml(matched.fakultas)}</span>
      </div>
      <div class="workspace-kpis">
        <div class="workspace-kpi">
          <div class="workspace-kpi-lbl">Publikasi Saya</div>
          <div class="workspace-kpi-val">${formatNum(c.merged_publications || 0)}</div>
          <div class="kpi-sub">Scopus: ${Number(c.scopus || 0)} • GS: ${Number(c.gs || 0)}</div>
        </div>
        <div class="workspace-kpi">
          <div class="workspace-kpi-lbl">Sitasi</div>
          <div class="workspace-kpi-val">${escapeHtml(citeMain)}</div>
          <div class="kpi-sub">${escapeHtml(citeSub)}</div>
        </div>
        <div class="workspace-kpi">
          <div class="workspace-kpi-lbl">Skor SINTA</div>
          <div class="workspace-kpi-val">${formatNum(matched.sinta_score_overall || 0)} <small style="font-size:12px;color:#475569;">/ ${formatNum(matched.sinta_score_3yr || 0)}</small></div>
          <div class="kpi-sub">Overall / 3Yr (#${Number(matched.affil_rank_3yr || 0)})</div>
        </div>
        <div class="workspace-kpi">
          <div class="workspace-kpi-lbl">Audit Discontinued</div>
          <div class="workspace-kpi-val" style="color:${discCount > 0 ? "#b91c1c" : "#15803d"}">${discCount > 0 ? `⚠️ ${discCount} Artikel` : "✓ Bersih"}</div>
          <div class="kpi-sub">${discCount > 0 ? "Periksa tab Mutation di profil" : "Tidak ada temuan"}</div>
        </div>
      </div>
      <div class="workspace-actions">
        <button type="button" class="btn btn-sm btn-primary" data-open-author="${escapeHtml(matched.key)}">👤 Buka Profil &amp; Edit Data Saya</button>
        <button type="button" class="btn btn-sm btn-gold" id="btn-workspace-pengajuan">📝 Ajukan Reimburse / Lapor Karya</button>
        <button type="button" class="btn btn-sm btn-gold" id="btn-workspace-sim" data-key="${escapeHtml(matched.key)}">🧮 Simulator What-If SINTA</button>
        <button type="button" class="btn btn-sm" id="btn-workspace-import">📥 Impor JSON VEGA Ext</button>
        <button type="button" class="btn btn-sm" id="btn-workspace-export-xls" data-key="${escapeHtml(matched.key)}">📊 Export Excel Karya Saya</button>
      </div>
    </section>
  `;
}

function buildAcademicRankSegments(jabfungMap) {
  const palette = {
    Profesor: "#f59e0b",
    "Lektor Kepala": "#34d399",
    Lektor: "#38bdf8",
    "Asisten Ahli": "#14b8a6",
    "Tenaga Pengajar": "#a78bfa",
  };
  return Object.entries(jabfungMap || {}).map(([label, value], idx) => ({
    label,
    value,
    color: palette[label] || ["#a78bfa", "#fb7185", "#f59e0b", "#38bdf8"][idx % 4],
  }));
}

function renderAllAuthorsPage() {
  const cs = state.campusSummary || {};
  const dist = cs.distributions || {};
  const prodis = Object.keys(dist.prodi || {}).sort();
  const fakultas = Object.keys(dist.fakultas || {}).sort();
  const jabfungs = Object.keys(dist.jabatan_fungsional || {});
  const isLoggedIn = auth.isAuthenticated();
  const f = !isLoggedIn && state.filters.onlyDiscontinued
    ? { ...state.filters, onlyDiscontinued: false }
    : state.filters;
  const filtered = getFilteredAuthors();
  const sideStats = computeAuthorsSideStats(filtered);
  const scopeBadgeText = buildAuthorsScopeBadge(f, sideStats.totalAuthors);
  const workspaceHtml = renderLecturerWorkspaceCard();

  const listHtml =
    filtered.length === 0
      ? `<div class="card empty-mini">Tidak ada dosen yang cocok dengan filter pencarian.</div>`
      : filtered
          .map((a) => {
            const c = a.counts || {};
            const disc = Number(c.discontinued_alerts || 0);
            const fallback = avatarFallbackDataUri(a.name);
            const src = safeHref(a.avatar_url) || fallback;
            return `
              <article class="author-card">
                <img class="author-avatar" src="${escapeHtml(src)}" alt="${escapeHtml(a.display_name)}" loading="lazy" onerror="this.onerror=null;this.src='${escapeHtml(fallback)}'" />
                <div>
                  <div class="author-name" data-open-author="${escapeHtml(a.key)}">${escapeHtml(a.display_name || a.name)}</div>
                  <div class="author-meta">
                    <span>🏛️ ${escapeHtml(a.prodi)} (${escapeHtml(a.fakultas)})</span>
                    <span>• ${escapeHtml(a.jabfung)}</span>
                    <span>• SINTA ID: <b>${escapeHtml(a.sinta_id || "-")}</b></span>
                    <span>• NIDN: <b>${escapeHtml(a.nidn || "-")}</b></span>
                  </div>
                  <div class="author-badges">
                    <span class="badge badge-blue">Scopus: ${Number(c.scopus || 0)}</span>
                    <span class="badge badge-teal">Garuda: ${Number(c.garuda || 0)}</span>
                    <span class="badge badge-slate">GS: ${Number(c.gs || 0)}</span>
                    <span class="badge ${a.active ? "badge-green" : "badge-slate"}">${a.active ? "Active" : "Non-Aktif"}</span>
                    ${a.verified ? `<span class="badge badge-gold">✓ Verified SINTA</span>` : `<span class="badge badge-slate">Belum Ada SINTA ID</span>`}
                    ${isLoggedIn && disc > 0 ? `<span class="badge badge-red">⚠️ ${disc} Discontinued</span>` : ""}
                  </div>
                </div>
                <div class="author-scores">
                  <div class="score-box">
                    <div class="score-item"><strong>${formatNum(a.sinta_score_3yr)}</strong><span>Score 3Yr</span></div>
                    <div class="score-item"><strong>${formatNum(a.sinta_score_overall)}</strong><span>Overall</span></div>
                  </div>
                  <button class="btn btn-sm btn-primary" data-open-author="${escapeHtml(a.key)}">Buka Profil (10 Tab) →</button>
                </div>
              </article>
            `;
          })
          .join("");

  return `
    ${workspaceHtml}
    <div class="authors-layout">
      <div>
        <div class="card" style="margin-bottom:14px;">
          <div class="filter-bar">
            <input id="filter-q" class="input" type="search" placeholder="Cari Nama, SINTA ID, NIDN, Prodi, atau Bidang..." value="${escapeHtml(f.q)}" />
            <select id="filter-prodi" class="select">
              <option value="">Semua Prodi (${prodis.length})</option>
              ${prodis.map((p) => `<option value="${escapeHtml(p)}" ${f.prodi === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
            </select>
            <select id="filter-fakultas" class="select">
              <option value="">Semua Fakultas</option>
              ${fakultas.map((fk) => `<option value="${escapeHtml(fk)}" ${f.fakultas === fk ? "selected" : ""}>${escapeHtml(fk)}</option>`).join("")}
            </select>
            <select id="filter-jabfung" class="select">
              <option value="">Semua Jabfung</option>
              ${jabfungs.map((jf) => `<option value="${escapeHtml(jf)}" ${f.jabfung === jf ? "selected" : ""}>${escapeHtml(jf)}</option>`).join("")}
            </select>
            <select id="filter-sort" class="select">
              <option value="score_3yr" ${f.sort === "score_3yr" ? "selected" : ""}>Sort: Score 3Yr</option>
              <option value="score_overall" ${f.sort === "score_overall" ? "selected" : ""}>Sort: Score Overall</option>
              <option value="scopus_docs" ${f.sort === "scopus_docs" ? "selected" : ""}>Sort: Scopus Docs</option>
              <option value="h_scopus" ${f.sort === "h_scopus" ? "selected" : ""}>Sort: H-Index Scopus</option>
              <option value="name_az" ${f.sort === "name_az" ? "selected" : ""}>Sort: Nama A–Z</option>
            </select>
          </div>
          <div class="filter-subrow">
            ${
              isLoggedIn
                ? `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                     <input type="checkbox" id="filter-disc" ${f.onlyDiscontinued ? "checked" : ""} />
                     <span>⚠️ Hanya tampilkan dosen dengan Discontinued Alert</span>
                   </label>`
                : `<span class="badge badge-slate">🎓 Mode Publik / Mahasiswa — Klik profil dosen atau Deep Search untuk sitasi artikel</span>`
            }
            <span>Menampilkan <b>${filtered.length}</b> dari <b>${state.authorsIndex.length}</b> dosen ITB Asia Malang</span>
          </div>
        </div>
        <div class="author-list">${listHtml}</div>
      </div>

      <aside class="side-stack" id="authors-side-summary">
        <div class="badge badge-blue" id="authors-scope-badge" style="align-self:flex-start;padding:5px 10px;font-size:11.5px;white-space:normal;line-height:1.35;">📍 ${escapeHtml(scopeBadgeText)}</div>
        <div class="kpi-card">
          <div class="kpi-lbl">Total Authors</div>
          <div class="kpi-val" id="side-total-authors">${sideStats.totalAuthors}</div>
          <div class="kpi-sub">${sideStats.withSinta} ber-SINTA ID • ${sideStats.activeCount} Aktif</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Total Publikasi Terdeduplikasi</div>
          <div class="kpi-val" id="side-total-pubs">${formatNum(sideStats.mergedPublications)}</div>
          <div class="kpi-sub">Scopus: ${formatNum(sideStats.scopus)} • Garuda: ${formatNum(sideStats.garuda)} • GS: ${formatNum(sideStats.gs)}</div>
        </div>
        ${
          isLoggedIn
            ? `<div class="kpi-card alert" style="cursor:pointer;" id="card-goto-disc">
                 <div class="kpi-lbl">⚠️ Discontinued Alerts (Scopus)</div>
                 <div class="kpi-val">${sideStats.discontinuedAlerts}</div>
                 <div class="kpi-sub">Klik untuk melihat audit jurnal Discontinued →</div>
               </div>`
            : ""
        }
        <div class="card">
          <div class="card-title">🎓 Academic Rank (Jabfung)</div>
          ${renderDonutChart(buildAcademicRankSegments(sideStats.jabfung), { size: 142, thickness: 24, centerLabel: "Dosen" })}
        </div>
      </aside>
    </div>
  `;
}

function renderCampusDashboardPage() {
  const cs = state.campusSummary || {};
  const totals = cs.totals || {};
  const lc = cs.lyra_crosscheck || {};
  const dist = cs.distributions || {};
  const isLoggedIn = auth.isAuthenticated();

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
      <div>
        <h2 style="margin:0;color:#0b132b;">Dashboard Akademik Kampus — ITB Asia Malang (072023)</h2>
        <div style="font-size:12.5px;color:#64748b;">Sinkronisasi SINTA Live (${cs.sources?.sinta_authors_harvested || 0} profil) + LP2M Local + LYRA Knowledge Base (${escapeHtml(lc.lyra_generated_at || "-")})</div>
      </div>
      ${
        isLoggedIn
          ? `<button class="btn btn-primary" id="btn-export-campus-xls">📊 Export Rekap 84 Dosen (.xls)</button>`
          : `<span class="badge badge-slate">🔒 Login Dosen untuk Export Excel Rekap</span>`
      }
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-lbl">Total Dosen</div><div class="kpi-val">${cs.total_lecturers || 0}</div><div class="kpi-sub">${cs.lecturers_with_sinta || 0} SINTA ID</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Publikasi Terdeduplikasi</div><div class="kpi-val">${formatNum(totals.merged_publications)}</div><div class="kpi-sub">${formatNum(lc.lyra_matched_publications)} Termatch LYRA</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Scopus / Garuda / GS</div><div class="kpi-val">${formatNum(totals.scopus_documents)} / ${formatNum(totals.garuda_documents)}</div><div class="kpi-sub">GS: ${formatNum(totals.gs_documents)} • WoS: ${formatNum(totals.wos_documents)}</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Riset & PkM (LP2M)</div><div class="kpi-val">${formatNum(totals.researches)} / ${formatNum(totals.services)}</div><div class="kpi-sub">Buku: ${totals.books || 0} • HKI: ${totals.iprs || 0}</div></div>
      ${
        isLoggedIn
          ? `<div class="kpi-card alert" style="cursor:pointer;" id="dash-goto-disc"><div class="kpi-lbl">⚠️ Discontinued Alerts</div><div class="kpi-val">${totals.discontinued_alerts || 0}</div><div class="kpi-sub">DOAJ: ${lc.doaj_matched || 0} • Diamond: ${lc.diamond_oa_matched || 0}</div></div>`
          : `<div class="kpi-card"><div class="kpi-lbl">Sitasi &amp; Open Access</div><div class="kpi-val">${formatNum(totals.total_yearly_citations || 0)}</div><div class="kpi-sub">DOAJ: ${lc.doaj_matched || 0} • Diamond OA: ${lc.diamond_oa_matched || 0}</div></div>`
      }
    </div>

    <div class="charts-two-col">
      <div class="card">
        <div class="card-title">📈 Tren Publikasi Tahunan Kampus</div>
        ${renderYearlyTrendChart(cs.publications_by_year || {}, { width: 460, height: 170 })}
      </div>
      <div class="card">
        <div class="card-title">📊 Tren Sitasi per Tahun Kampus (LP2M DB &amp; OpenAlex)</div>
        ${renderBarChartSvg(cs.citations_by_year || {}, { width: 460, height: 170, unitLabel: "sitasi" })}
      </div>
    </div>

    <div class="charts-two-col">
      <div class="card">
        <div class="card-title">🍩 Academic Rank (Jabatan Fungsional)</div>
        ${renderDonutChart(buildAcademicRankSegments(dist.jabatan_fungsional), { centerLabel: "Dosen" })}
      </div>
      <div class="card">
        <div class="card-title">🍩 Mutu Publikasi Termatch LYRA (Scopus Quartile)</div>
        ${renderDonutChart(
          [
            { label: "Q1", value: lc.quartiles?.Q1 || 0, color: "#34d399" },
            { label: "Q2", value: lc.quartiles?.Q2 || 0, color: "#38bdf8" },
            { label: "Q3", value: lc.quartiles?.Q3 || 0, color: "#f59e0b" },
            { label: "Q4", value: lc.quartiles?.Q4 || 0, color: "#fb7185" },
            { label: "No-Q/-", value: lc.quartiles?.["-"] || 0, color: "#a78bfa" },
          ],
          { centerLabel: "Scopus" }
        )}
      </div>
    </div>

    <div class="charts-two-col">
      <div class="card">
        <div class="card-title">🏛️ Sebaran Dosen per Program Studi</div>
        ${renderHorizontalBarChart(dist.prodi, { color: "#38bdf8" })}
      </div>
      <div class="card">
        <div class="card-title">🏫 Sebaran Dosen per Fakultas & SINTA Rank</div>
        ${renderHorizontalBarChart(dist.fakultas, { color: "#14b8a6" })}
        <div style="margin-top:14px;display:flex;gap:6px;flex-wrap:wrap;">
          ${Object.entries(lc.sinta_ranks || {})
            .map(([r, cnt]) => `<span class="badge badge-teal">${escapeHtml(r)}: ${cnt}</span>`)
            .join("")}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">🏆 Top 15 Dosen (SINTA Score 3Yr)</div>
      <div class="table-wrap">
        <table class="vega-table">
          <thead><tr><th>Rank</th><th>Nama & Gelar</th><th>Prodi</th><th>SINTA ID</th><th>Score 3Yr</th><th>Score Overall</th><th>Aksi</th></tr></thead>
          <tbody>
            ${(cs.top_authors_3yr || [])
              .map(
                (t) => `
              <tr>
                <td><b>#${t.affil_rank_3yr}</b></td>
                <td><b>${escapeHtml(t.display_name)}</b></td>
                <td>${escapeHtml(t.prodi)}</td>
                <td>${escapeHtml(t.sinta_id)}</td>
                <td><b>${formatNum(t.sinta_score_3yr)}</b></td>
                <td>${formatNum(t.sinta_score_overall)}</td>
                <td><button class="btn btn-sm" data-open-author="${escapeHtml(t.key)}">Profil →</button></td>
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
  if (state.discontinuedCache) return state.discontinuedCache;
  const targets = state.authorsIndex.filter((a) => Number(a.counts?.discontinued_alerts || 0) > 0);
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
  state.discontinuedCache = rows;
  return rows;
}

export function renderDiscontinuedGateCard() {
  return `
    <div class="card" id="discontinued-gate-card">
      <div class="card-title">🔒 Audit Jurnal Scopus Discontinued</div>
      <div class="alert-box info" style="margin-top:0;">
        Halaman Audit Jurnal Discontinued khusus untuk <b>Dosen &amp; Admin LP2M ITB Asia Malang</b>.
        Silakan masuk menggunakan <b>NIDN / NUPTK</b> atau akun <b>Admin LP2M</b> untuk melihat rincian audit internal.
      </div>
      <button class="btn btn-primary" type="button" id="btn-open-login-from-disc">🔐 Login Dosen / Admin</button>
    </div>
  `;
}

export function renderDiscontinuedPage(rows, isLoggedIn = auth.isAuthenticated()) {
  if (!isLoggedIn) {
    return renderDiscontinuedGateCard();
  }
  return `
    <div class="card">
      <div class="card-title">
        <span>⚠️ Audit Publikasi di Jurnal Scopus Discontinued (${rows.length} Temuan)</span>
        <button class="btn btn-sm btn-danger" id="btn-export-disc-xls">📊 Export Excel Audit (.xls)</button>
      </div>
      <div class="alert-box err" style="margin-top:0;">
        Daftar di bawah ini adalah publikasi dosen ITB Asia Malang yang terdeteksi berstatus <b>Discontinued</b> pada LYRA Reference Cache (Elsevier Oct 2026 + ScimagoJR). Verifikasi sebelum klaim akreditasi atau insentif.
      </div>
      <div class="table-wrap">
        <table class="vega-table">
          <thead><tr><th>No</th><th>Dosen</th><th>Prodi</th><th>Judul Publikasi</th><th>Jurnal / Venue</th><th>ISSN</th><th>Tahun</th><th>Aksi</th></tr></thead>
          <tbody>
            ${rows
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
                <td><button class="btn btn-sm" data-open-author="${escapeHtml(r.author_key)}">Buka Profil →</button></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderVegaExtensionDownloadCard() {
  return `
    <div class="card ext-download-card" style="margin-bottom:16px;">
      <div class="card-title">
        <span>🧩 Unduh &amp; Pasang VEGA Extension v3.0.0</span>
        <span class="badge badge-gold">Chrome • Edge • Firefox</span>
      </div>
      <p style="margin:0 0 12px 0;color:#334155;">
        Ekstensi browser resmi ekosistem <b>ASTRA</b> untuk membaca profil Google Scholar dosen secara langsung, mencocokkan jurnal terhadap <b>LYRA (77.838+ jurnal Scopus/SINTA/DOAJ/Discontinued)</b>, dan mengekspor file <code>VEGA_ASTRA_*.json</code> siap impor ke VEGA Web.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px;">
        <a class="btn btn-primary" href="./downloads/VEGA_Extension_v3.0.0.zip" download="VEGA_Extension_v3.0.0.zip">⬇️ Unduh VEGA Ext v3.0.0 (.zip)</a>
        <a class="btn btn-sm" href="./downloads/CARA_INSTALL_VEGA.md" target="_blank" rel="noopener noreferrer">📖 Baca Panduan Lengkap (CARA_INSTALL_VEGA.md)</a>
      </div>
      <div class="ext-steps-grid">
        <div class="ext-step-item">
          <div class="ext-step-num">1</div>
          <div>
            <strong>Unduh &amp; Ekstrak ZIP</strong>
            <div class="ext-step-desc">Ekstrak <code>VEGA_Extension_v3.0.0.zip</code> ke folder permanen (misal <code>D:\\VEGA-Extension\\</code>) hingga terlihat file <code>manifest.json</code>.</div>
          </div>
        </div>
        <div class="ext-step-item">
          <div class="ext-step-num">2</div>
          <div>
            <strong>Pasang di Browser</strong>
            <div class="ext-step-desc">
              <b>Chrome/Edge:</b> buka <code>chrome://extensions/</code> atau <code>edge://extensions/</code> → aktifkan <b>Developer mode</b> → klik <b>Load unpacked</b> → pilih folder ekstrak.<br />
              <b>Firefox:</b> buka <code>about:debugging#/runtime/this-firefox</code> → <b>Load Temporary Add-on...</b> → pilih <code>manifest.json</code>.
            </div>
          </div>
        </div>
        <div class="ext-step-item">
          <div class="ext-step-num">3</div>
          <div>
            <strong>Sync Cache LYRA</strong>
            <div class="ext-step-desc">Pin ikon <b>VEGA</b> di toolbar browser, buka popup-nya, lalu klik <b>🔄 Sync Cache LYRA Sekarang</b>.</div>
          </div>
        </div>
        <div class="ext-step-item">
          <div class="ext-step-num">4</div>
          <div>
            <strong>Ekspor JSON ASTRA &amp; Impor</strong>
            <div class="ext-step-desc">Buka profil Google Scholar Anda, cek badge Q1–Q4 / S1–S6 / Discontinued, klik <b>🚀 Export JSON ASTRA</b>, lalu unggah di form bawah.</div>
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
        <div class="card-title">📥 Impor JSON VEGA Extension (Export JSON ASTRA)</div>
        <div class="alert-box info">
          Fitur unggah &amp; penggabungan JSON memerlukan autentikasi dosen (NIDN / NUPTK) atau Admin LP2M. Silakan klik tombol <b>🔐 Login Dosen / Admin</b> pada bilah atas terlebih dahulu.
        </div>
        <button class="btn btn-primary" id="btn-open-login-from-import">🔐 Login Dosen Sekarang</button>
      </div>
    `;
  }

  const prev = state.importPreview;
  const fb = state.importFeedback;

  return `
    ${downloadCard}
    <div class="card" style="margin-bottom:16px;">
      <div class="card-title">📥 Impor Hasil Ekstraksi VEGA Extension (.json)</div>
      <p style="margin-top:0;color:#475569;">
        Unggah file <code>VEGA_ASTRA_*.json</code> hasil tombol <b>Export JSON ASTRA</b> pada VEGA Extension v3.0.0.
        Sistem memvalidasi skema, mencocokkan profil dosen (SINTA ID, Google Scholar ID, atau Nama), melakukan deduplikasi otomatis (DOI &amp; Judul+Tahun), dan menyimpan overlay lokal di browser Anda.
      </p>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
        <input type="file" id="input-vega-json" accept=".json,application/json" class="input" style="max-width:420px;" />
      </div>
      ${fb ? `<div class="alert-box ${fb.ok ? "ok" : "err"}">${escapeHtml(fb.message)}</div>` : ""}
    </div>

    ${
      prev
        ? `<div class="card">
             <div class="card-title">🔍 Pratinjau Payload Impor</div>
             <div class="index-stat-row"><span>Penulis di Payload</span><strong>${escapeHtml(prev.payload.author?.name || "-")} (SINTA ID: ${escapeHtml(prev.payload.author?.sinta_id || "-")})</strong></div>
             <div class="index-stat-row"><span>Jumlah Publikasi di Payload</span><strong>${prev.payload.publications.length} dokumen</strong></div>
             <div style="margin:12px 0;">
               <label style="font-weight:700;display:block;margin-bottom:4px;">Target Profil Dosen di VEGA Web:</label>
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
               <button class="btn btn-primary" id="btn-commit-import">✓ Gabungkan & Simpan Overlay Lokal</button>
               ${
                 prev.mergedAuthor
                   ? `<button class="btn btn-gold" id="btn-download-snapshot">💾 Unduh Snapshot Author JSON</button>
                      <button class="btn" data-open-author="${escapeHtml(state.importTargetKey)}">👤 Buka Profil Dosen →</button>`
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
        ? `⏳ Berjalan: ${data.job.step || "proses"}`
        : data.job.exit_code === 0
        ? "✓ Selesai (exit=0)"
        : `⚠️ Berhenti (exit=${data.job.exit_code})`;
    }

    if (!data.job?.running) {
      stopLocalLogPolling();
      await probeLocalControl();
      if (data.job?.exit_code === 0) {
        await refreshPortalDataAfterLocalJob(data.job?.mode);
        state.adminFeedback = {
          ok: true,
          message: `✓ Proses '${data.job.mode}' selesai sukses, data web diperbarui & siap push.`,
        };
      } else {
        state.adminFeedback = {
          ok: false,
          message: `Proses '${data.job?.mode || "update"}' selesai dengan error (exit=${data.job?.exit_code}). Periksa log di bawah.`,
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
          <span>☁️ Mode Web Statis (GitHub Pages)</span>
          <span class="badge badge-slate">Local Control Server Nonaktif</span>
        </div>
        <div style="font-size:12.5px;color:#475569;">
          Anda sedang mengakses versi statis (atau bukan melalui <code>BUKA_VEGA_WEB.bat</code>). Gunakan tombol <b>💾 Unduh admin_overrides.json</b> di bawah, lalu simpan ke <code>data/overrides/admin_overrides.json</code>. Untuk mengaktifkan <b>Tombol 1-Klik Update, Auto-Sync Repo <code>astra-vega</code>, &amp; Push GitHub</b>, jalankan <code>BUKA_VEGA_WEB.bat</code> di komputer lokal (<code>http://127.0.0.1:8095</code>).
        </div>
      </div>
    `;
  }

  const st = lc.status;
  const job = st.job || {};
  const running = Boolean(job.running);
  const repoBadge = st.repo_exists && st.repo_is_git
    ? `<span class="badge badge-green">✓ Repo Git Siap (branch: ${escapeHtml(st.git_branch || "main")})</span>`
    : st.repo_exists
    ? `<span class="badge badge-gold">⚠️ Folder ditemukan, tetapi belum memiliki .git</span>`
    : `<span class="badge badge-slate">ℹ️ Folder belum diisi / belum di-clone</span>`;

  const jobBadgeText = running
    ? `⏳ Berjalan: ${job.step || "proses"}`
    : job.exit_code === 0
    ? "✓ Selesai (exit=0)"
    : job.exit_code !== null && job.exit_code !== undefined
    ? `⚠️ Berhenti (exit=${job.exit_code})`
    : "Siap";

  return `
    <div class="card local-ctrl-card">
      <div class="card-title">
        <span>🚀 Pusat Kontrol 1-Klik Update &amp; Publish GitHub</span>
        <span class="badge badge-green">🟢 Local Control Server Aktif (127.0.0.1:${escapeHtml(st.port)})</span>
      </div>
      <div style="font-size:12px;color:#475569;margin-bottom:8px;">
        Konfigurasi folder repo lokal <code>astra-vega</code> disimpan pribadi di <code>data/raw/local_sync_config.json</code> (ter-<code>.gitignore</code>).
      </div>
      <div class="local-repo-row">
        <input id="input-local-repo" class="input" type="text" placeholder="Contoh: C:\\Users\\USER\\Documents\\GitHub\\astra-vega" value="${escapeHtml(lc.repoInput || st.repo_path || "")}" />
        <button class="btn btn-sm btn-primary" id="btn-save-local-repo" type="button" ${running ? "disabled" : ""}>Simpan Folder Repo</button>
        ${repoBadge}
      </div>
      <div class="local-opts-row">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="chk-local-quick" ${lc.quickOnly ? "checked" : ""} ${running ? "disabled" : ""} />
          <span>Quick Rebuild saja (tanpa harvest ulang SINTA &amp; OpenAlex)</span>
        </label>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="chk-local-fresh" ${lc.freshSinta ? "checked" : ""} ${running || lc.quickOnly ? "disabled" : ""} />
          <span>Tarik ulang SINTA dari awal (tanpa <code>--resume</code>)</span>
        </label>
      </div>
      <div class="local-actions-row">
        <button class="btn btn-sm btn-primary" id="btn-local-save-overrides" type="button" ${running ? "disabled" : ""}>💾 Simpan Permanen &amp; Rebuild Cepat</button>
        <button class="btn btn-sm btn-gold" id="btn-local-run-update" type="button" ${running ? "disabled" : ""}>⚡ 1-Klik Update Semua Data (SINTA + LP2M + OpenAlex + LYRA) &amp; Sync Repo</button>
        <button class="btn btn-sm btn-success" id="btn-local-open-push" type="button" ${running || !st.repo_exists || !st.repo_is_git ? "disabled" : ""}>☁️ Commit &amp; Push ke GitHub</button>
        <span class="badge badge-slate" id="local-job-badge">${escapeHtml(jobBadgeText)}</span>
      </div>
      ${
        lc.logs.length || running
          ? `<pre class="local-log-box" id="local-log-box">${escapeHtml(lc.logs.join("\n") || "Memulai job lokal...")}</pre>`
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
      <div style="margin-top:4px;"><b>Pengusul:</b> ${escapeHtml(authorLabel)} (${escapeHtml(item.fakultas_penulis_1 || "-")}) • <span class="badge ${isReimb ? "badge-gold" : "badge-blue"}">${escapeHtml(item.sifat_pendataan)}</span></div>
      ${
        isReimb
          ? `<div style="margin-top:4px;font-size:12px;color:#334155;"><b>Rekening:</b> ${escapeHtml(kr.rekening_bank || "-")} — <code>${escapeHtml(kr.rekening_nomor || "-")}</code> a.n. ${escapeHtml(kr.rekening_nama || "-")} (${escapeHtml(kr.rekening_kantor_cabang || "-")}) • ST: ${escapeHtml(kr.tanggal_surat_tugas || "-")}</div>`
          : `<div style="margin-top:4px;font-size:12px;color:#0369a1;">ℹ️ Item pelaporan biasa / rekognisi: Nominal disetujui dikunci otomatis ke <b>Rp 0</b>.</div>`
      }
    </div>
    <div id="admin-rev-error" class="alert-box err hidden"></div>
    <form id="form-admin-review" data-admin-review-idx="${idx}" data-is-reimb="${isReimb ? "1" : "0"}" data-is-disc="${isDisc ? "1" : "0"}">
      <div class="form-grid">
        <div class="form-field full">
          <label>Keputusan Verifikasi LP2M *</label>
          <div class="wizard-radio-row">
            <label><input type="radio" name="admin-rev-status" value="approved" ${chosenStatus === "approved" ? "checked" : ""} /> ✅ Setujui</label>
            <label><input type="radio" name="admin-rev-status" value="revision_requested" ${chosenStatus === "revision_requested" ? "checked" : ""} /> ↩️ Perlu Revisi</label>
            <label><input type="radio" name="admin-rev-status" value="rejected" ${chosenStatus === "rejected" ? "checked" : ""} /> ❌ Tolak</label>
          </div>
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
          <label for="admin-rev-notes">Catatan Verifikator LP2M <span id="admin-rev-notes-req" style="color:#b91c1c;">${chosenStatus === "approved" ? "(Opsional)" : "* (Wajib untuk Revisi / Tolak)"}</span></label>
          <textarea id="admin-rev-notes" class="input" rows="3" placeholder="Tuliskan catatan verifikasi, perbaikan dokumen, atau alasan keputusan...">${escapeHtml(rev.reviewer_notes || "")}</textarea>
        </div>
      </div>
      <div class="admin-disc-override-box ${isDisc && chosenStatus === "approved" ? "" : "hidden"}" id="admin-rev-disc-box">
        <div style="font-weight:800;margin-bottom:6px;">⚠️ PERINGATAN KERAS: Jurnal Berstatus SCOPUS DISCONTINUED</div>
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
        <button type="submit" class="btn btn-sm btn-primary">💾 Simpan Keputusan Verifikasi</button>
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
        <div class="card-title">🛠️ Panel Admin LP2M</div>
        <div class="alert-box err">Akses dibatasi khusus akun <b>Admin LP2M</b> (<code>admin_lp2m</code>).</div>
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
        <span>🛠️ Panel Admin LP2M — Manajemen Status Dosen, Pengajuan &amp; PDDikti</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-sm btn-primary" id="btn-export-admin-overrides">💾 Unduh admin_overrides.json</button>
          <button class="btn btn-sm btn-danger" id="btn-reset-admin-draft">↩ Reset Draft Admin</button>
        </div>
      </div>
      <div class="charts-two-col" style="margin-bottom:8px;">
        <div class="card" style="padding:12px;">
          <div style="font-weight:700;margin-bottom:6px;">📥 Gabung Pengajuan Update Dosen (.json)</div>
          <input type="file" id="input-admin-submission" accept=".json,application/json" class="input" />
        </div>
        <div class="card" style="padding:12px;">
          <div style="font-weight:700;margin-bottom:6px;">📥 Impor Ekspor PDDikti / Neo Feeder (.csv / .json)</div>
          <input type="file" id="input-admin-pddikti" accept=".csv,.json,text/csv,application/json" class="input" />
        </div>
      </div>
      <div style="font-size:12px;color:#475569;">
        Setelah selesai mengedit, klik <b>💾 Unduh admin_overrides.json</b> lalu simpan ke <code>data/overrides/admin_overrides.json</code> dan jalankan <code>UPDATE_DATA_VEGA.bat</code> agar permanen di GitHub Pages.
      </div>
      ${fb ? `<div class="alert-box ${fb.ok ? "ok" : "err"}">${escapeHtml(fb.message)}</div>` : ""}
    </div>

    ${renderAdminReimburseQueueCard(state.adminReimburseQueue, state.adminReimburseFeedback, state.adminReimburseFilter)}

    <div class="card">
      <div class="card-title">📋 Daftar Cepat Status Keaktifan &amp; Pendidikan (${list.length} Dosen)</div>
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
                  <select class="select" data-admin-status="${escapeHtml(a.key)}" style="min-width:130px;padding:4px 6px;">
                    ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${(a.status_dosen || (a.active ? "Aktif" : "Tidak Aktif")) === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
                  </select>
                </td>
                <td>
                  <select class="select" data-admin-pend="${escapeHtml(a.key)}" style="min-width:75px;padding:4px 6px;">
                    <option value="S2" ${a.pendidikan === "S2" ? "selected" : ""}>S2</option>
                    <option value="S3" ${a.pendidikan === "S3" ? "selected" : ""}>S3</option>
                  </select>
                </td>
                <td><span class="badge badge-slate">${escapeHtml(a.status_source || "Master LP2M")}</span></td>
                <td><button class="btn btn-sm" data-open-author="${escapeHtml(a.key)}">Edit Detail →</button></td>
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
    host.innerHTML = `<button class="btn btn-primary btn-sm" id="btn-open-login">🔐 Login Dosen / Admin</button>`;
    return;
  }
  const sess = auth.getSession();
  const matched = matchSessionToAuthor(sess, state.authorsIndex);
  host.innerHTML = `
    <span class="badge ${auth.isAdmin() ? "badge-gold" : "badge-green"}">✓ ${escapeHtml(sess.name)}</span>
    ${matched ? `<button class="btn btn-gold btn-sm" id="btn-my-profile" data-open-author="${escapeHtml(matched.key)}">👤 Profil Saya</button>` : ""}
    ${auth.isAdmin() ? `<a class="btn btn-gold btn-sm" href="#/admin">🛠️ Panel Admin</a>` : ""}
    <button class="btn btn-sm" id="btn-logout">Keluar</button>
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

function updateNavCounts() {
  const totalAuth = state.authorsIndex.length;
  const totalDisc = state.campusSummary?.totals?.discontinued_alerts || 0;
  const totalPubs = state.campusSummary?.totals?.unique_publications || state.campusSummary?.totals?.merged_publications || 0;
  const elA = document.getElementById("nav-count-authors");
  const elD = document.getElementById("nav-count-disc");
  const elP = document.getElementById("nav-count-pubs");
  if (elA) elA.textContent = String(totalAuth);
  if (elD) elD.textContent = String(totalDisc);
  if (elP) elP.textContent = String(totalPubs);

  document.querySelectorAll(".nav-link[data-route]").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-route") === state.route.page);
  });
}

async function renderApp({ preserveFocusId = null } = {}) {
  state.route = parseHashRoute();
  renderAuthBar();
  updateNavCounts();

  const viewEl = document.getElementById("vega-view");
  const crumbEl = document.getElementById("topbar-crumb");
  if (!viewEl) return;

  try {
    if (state.route.page === "authors") {
      crumbEl.textContent = "All Authors — Direktori Verifikasi Dosen ITB Asia Malang";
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
      crumbEl.textContent = "Dashboard Akademik Kampus";
      viewEl.innerHTML = renderCampusDashboardPage();
    } else if (state.route.page === "deep-search") {
      crumbEl.textContent = "Deep Search Publikasi & Sitasi per Tahun";
      if (!state.publicationsSearch) {
        viewEl.innerHTML = `<div class="card empty-mini">Memuat indeks pencarian global publikasi...</div>`;
      }
      const allPubs = await ensurePublicationsSearch();
      viewEl.innerHTML = renderDeepSearchPage(allPubs, state.campusSummary, {
        deepFilters: state.deepFilters,
        deepPage: state.deepPage,
        isAuthenticated: auth.isAuthenticated(),
      });
    } else if (state.route.page === "discontinued") {
      crumbEl.textContent = "Audit Jurnal Scopus Discontinued";
      if (!auth.isAuthenticated()) {
        viewEl.innerHTML = renderDiscontinuedGateCard();
      } else {
        viewEl.innerHTML = `<div class="card empty-mini">Memuat daftar temuan Discontinued dari profil dosen...</div>`;
        const rows = await ensureDiscontinuedAlerts();
        viewEl.innerHTML = renderDiscontinuedPage(rows, true);
      }
    } else if (state.route.page === "pengajuan") {
      crumbEl.textContent = "Wizard Pengajuan Reimburse & Lapor Karya";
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
        });
      }
    } else if (state.route.page === "import") {
      crumbEl.textContent = "Impor JSON VEGA Extension";
      viewEl.innerHTML = renderImportPage();
    } else if (state.route.page === "admin") {
      crumbEl.textContent = "Panel Admin LP2M ITB Asia Malang";
      if (auth.isAdmin() && !state.localControl.probed) {
        await probeLocalControl();
      }
      viewEl.innerHTML = renderAdminPanelPage();
    } else if (state.route.page === "author") {
      viewEl.innerHTML = `<div class="card empty-mini">Memuat profil dosen...</div>`;
      const { data, hasOverlay, hasLocalEdits, hasLecturerSubmission } = await loadAuthorProfile(state.route.key);
      crumbEl.textContent = `Profil Verifikasi — ${data.profile?.display_name || state.route.key}`;
      viewEl.innerHTML = renderAuthorDetailPage(data, {
        authorTab: state.authorTab,
        authorTabSearch: state.authorTabSearch,
        showProjectsPanel: state.showProjectsPanel,
        simMode: state.simMode,
        simDeltas: state.simDeltas,
        isAuthenticated: auth.isAuthenticated(),
        isAdmin: auth.isAdmin(),
        canEdit: auth.canEditAuthor(state.route.key, state.authorsIndex),
        hasOverlay,
        hasLocalEdits,
        hasLecturerSubmission,
      });
    }
  } catch (err) {
    viewEl.innerHTML = `<div class="alert-box err">Gagal memuat tampilan: ${escapeHtml(err.message)}</div>`;
  }

  if (preserveFocusId) {
    const el = document.getElementById(preserveFocusId);
    if (el) {
      el.focus();
      const val = el.value || "";
      if (typeof el.setSelectionRange === "function") {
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

function bindGlobalEvents() {
  globalThis.addEventListener("hashchange", () => {
    syncStateFromRoute(parseHashRoute());
    renderApp();
  });

  document.getElementById("btn-menu-toggle")?.addEventListener("click", () => {
    document.getElementById("vega-sidebar")?.classList.toggle("open");
  });

  document.addEventListener("click", async (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;

    const openAuth = t.closest("[data-open-author]");
    if (openAuth) {
      const key = openAuth.getAttribute("data-open-author");
      if (key) {
        document.getElementById("vega-sidebar")?.classList.remove("open");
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

    const citeBtn = t.closest("[data-cite-pub]");
    if (citeBtn) {
      const modal = document.getElementById("citation-modal");
      const body = document.getElementById("citation-modal-body");
      try {
        const pub = JSON.parse(citeBtn.getAttribute("data-cite-pub") || "{}");
        if (modal && body) {
          body.innerHTML = renderCitationModalContent(pub, pub.author_context || null);
          modal.classList.remove("hidden");
        }
      } catch (err) {
        if (body && modal) {
          body.innerHTML = `<div class="alert-box err">Gagal memformat sitasi: ${escapeHtml(err.message)}</div>`;
          modal.classList.remove("hidden");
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
          const orig = copyCiteBtn.textContent;
          copyCiteBtn.textContent = "✓ Tersalin!";
          if (toastEl) toastEl.classList.remove("hidden");
          setTimeout(() => {
            copyCiteBtn.textContent = orig;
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
          modal.classList.remove("hidden");
          body.innerHTML = `<div class="empty-mini">Menghubungi OpenAlex API secara langsung untuk memverifikasi sitasi per tahun &amp; artikel penyitasi...</div>`;
          const detail = await fetchLiveOpenAlexDetail(pub);
          body.innerHTML = renderDeepModalContent(pub, detail);
          renderApp();
        }
      } catch (err) {
        if (body) body.innerHTML = `<div class="alert-box err">Gagal memuat OpenAlex Live: ${escapeHtml(err.message)}</div>`;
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
        et.textContent = "✏️ Edit Buku";
        eb.innerHTML = renderBookModalForm(book ? { ...book, id: bid } : null);
        em.classList.remove("hidden");
      }
      return;
    }

    const delBookBtn = t.closest("[data-del-book]");
    if (delBookBtn && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const bid = delBookBtn.getAttribute("data-del-book");
      if (bid) {
        deleteBookEdit(state.route.key, bid, auth.isAdmin());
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
        et.textContent = "✏️ Edit HKI / IPR";
        eb.innerHTML = renderIprModalForm(ipr ? { ...ipr, id: ipid } : null);
        em.classList.remove("hidden");
      }
      return;
    }

    const delIprBtn = t.closest("[data-del-ipr]");
    if (delIprBtn && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const ipid = delIprBtn.getAttribute("data-del-ipr");
      if (ipid) {
        deleteIprEdit(state.route.key, ipid, auth.isAdmin());
        renderApp();
      }
      return;
    }

    if (t.id === "btn-back-authors") {
      navigate("#/authors");
    } else if (t.id === "btn-close-editor-modal" || t.id === "editor-modal") {
      document.getElementById("editor-modal")?.classList.add("hidden");
    } else if (t.id === "btn-add-book" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "➕ Tambah Buku";
        eb.innerHTML = renderBookModalForm(null);
        em.classList.remove("hidden");
      }
    } else if (t.id === "btn-add-ipr" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "➕ Tambah HKI / IPR";
        eb.innerHTML = renderIprModalForm(null);
        em.classList.remove("hidden");
      }
    } else if (t.id === "btn-edit-profile" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      const { data } = await loadAuthorProfile(state.route.key);
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "✏️ Edit Identitas Akademik";
        eb.innerHTML = renderProfileModalForm(data.profile, auth.isAdmin());
        em.classList.remove("hidden");
      }
    } else if (t.id === "btn-download-submission" && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      const sub = buildLecturerUpdateSubmission(state.route.key, data.profile);
      triggerDownload(JSON.stringify(sub, null, 2), "application/json;charset=utf-8;", `VEGA_Pengajuan_Update_${state.route.key}.json`);
    } else if (t.id === "btn-reset-local-edits" && state.route.key) {
      clearLecturerEdits(state.route.key);
      renderApp();
    } else if (t.id === "btn-reset-admin-draft" && auth.isAdmin()) {
      clearAdminDraft();
      state.adminFeedback = { ok: true, message: "✓ Draft lokal Admin LP2M berhasil direset." };
      renderApp();
    } else if (t.id === "btn-export-admin-overrides" && auth.isAdmin()) {
      let baseOv = { authors: {} };
      try { baseOv = await fetchJson("data/admin_overrides.json"); } catch { /* ignore */ }
      const mergedOv = buildMergedAdminOverrides(baseOv);
      triggerDownload(JSON.stringify(mergedOv, null, 2), "application/json;charset=utf-8;", "admin_overrides.json");
    } else if (t.id === "btn-save-local-repo" && auth.isAdmin()) {
      const repoVal = document.getElementById("input-local-repo")?.value ?? state.localControl.repoInput;
      state.localControl.repoInput = String(repoVal || "").trim();
      const res = await postLocalApi("/api/local/config", { repo_path: state.localControl.repoInput });
      if (res.ok) {
        state.localControl.status = res.data;
        state.adminFeedback = {
          ok: true,
          message: res.data.repo_path
            ? `✓ Path repo lokal tersimpan (${res.data.repo_is_git ? `Git siap, branch ${res.data.git_branch || "main"}` : "belum memiliki .git"}).`
            : "✓ Path repo lokal dikosongkan.",
        };
      } else {
        state.adminFeedback = { ok: false, message: res.data.error || "Gagal menyimpan path repo." };
      }
      renderApp();
    } else if (t.id === "btn-local-save-overrides" && auth.isAdmin()) {
      let baseOv = { authors: {} };
      try { baseOv = await fetchJson("data/admin_overrides.json"); } catch { /* ignore */ }
      const mergedOv = buildMergedAdminOverrides(baseOv);
      const res = await postLocalApi("/api/local/save-overrides", { overrides: mergedOv });
      if (res.ok) {
        state.localControl.logs = [];
        if (state.localControl.status) state.localControl.status.job = res.data.job;
        state.adminFeedback = { ok: true, message: "⏳ Menyimpan admin_overrides.json & menjalankan rebuild cepat..." };
        startLocalLogPolling();
      } else {
        state.adminFeedback = { ok: false, message: res.data.error || "Gagal menyimpan overrides ke server lokal." };
      }
      renderApp();
    } else if (t.id === "btn-local-run-update" && auth.isAdmin()) {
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
            ? "⏳ Menjalankan update lengkap (SINTA + OpenAlex + Build + Package + Verify + Sync)..."
            : "⏳ Menjalankan quick rebuild & sync ke repo...",
        };
        startLocalLogPolling();
      } else {
        state.adminFeedback = { ok: false, message: res.data.error || "Gagal memulai proses update." };
      }
      renderApp();
    } else if (t.id === "btn-local-open-push" && auth.isAdmin()) {
      const st = state.localControl.status || {};
      const em = document.getElementById("editor-modal");
      const eb = document.getElementById("editor-modal-body");
      const et = document.getElementById("editor-modal-title");
      if (em && eb && et) {
        et.textContent = "☁️ Konfirmasi Commit & Push ke GitHub";
        eb.innerHTML = `
          <form id="form-local-git-push">
            <div class="alert-box warn">
              Tindakan ini akan menjalankan <code>git add -A</code>, <code>git commit</code>, dan <code>git push</code> pada repo lokal:<br/>
              <b>${escapeHtml(st.repo_path || "-")}</b> (branch: <code>${escapeHtml(st.git_branch || "main")}</code>).
            </div>
            <div style="margin-bottom:12px;">
              <label for="local-commit-msg" style="display:block;font-weight:600;margin-bottom:4px;">Commit Message</label>
              <input id="local-commit-msg" class="input" type="text" required value="Update data VEGA Web" />
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button class="btn btn-sm" type="button" id="btn-cancel-git-push">Batal</button>
              <button class="btn btn-sm btn-success" type="submit">✓ Konfirmasi Commit &amp; Push</button>
            </div>
          </form>
        `;
        em.classList.remove("hidden");
      }
    } else if (t.id === "btn-cancel-git-push") {
      document.getElementById("editor-modal")?.classList.add("hidden");
    } else if (t.id === "card-goto-disc" || t.id === "dash-goto-disc") {
      navigate("#/discontinued");
    } else if (t.id === "btn-close-deep-modal" || t.id === "deep-modal") {
      document.getElementById("deep-modal")?.classList.add("hidden");
    } else if (t.id === "btn-close-citation-modal" || t.id === "citation-modal") {
      document.getElementById("citation-modal")?.classList.add("hidden");
    } else if (t.id === "btn-download-bib") {
      const bibText = document.getElementById("cite-text-bibtex")?.textContent || "";
      const bibKey = t.getAttribute("data-bib-key") || "citation";
      if (bibText) {
        triggerDownload(bibText + "\n", "application/x-bibtex;charset=utf-8;", `${bibKey}.bib`);
      }
    } else if (t.id === "btn-workspace-sim") {
      const key = t.getAttribute("data-key");
      if (key) {
        navigate(`#/author/${encodeURIComponent(key)}?tab=metric&sim=1`);
      }
    } else if (t.id === "btn-workspace-pengajuan") {
      const idInfo = getCurrentPengajuanIdentity();
      state.pengajuanDraft = createEmptySubmission("publication_or_ipr", idInfo.authorProfile);
      state.pengajuanFeedback = null;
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
          message: `✓ Data publikasi "${pub.title || ""}" diisi otomatis ke Wizard Reimburse. Lengkapi detail lampiran & rekening di bawah.`,
        };
        state.pengajuanLyraMsg = null;
        navigate("#/pengajuan");
      } catch {
        // ignore invalid payload
      }
    } else if (t.closest("[data-wiz-track]")) {
      const trackBtn = t.closest("[data-wiz-track]");
      const newTrack = trackBtn.getAttribute("data-wiz-track");
      const idInfo = getCurrentPengajuanIdentity();
      state.pengajuanDraft = createEmptySubmission(newTrack, idInfo.authorProfile);
      state.pengajuanFeedback = null;
      state.pengajuanLyraMsg = null;
      renderApp();
    } else if (t.id === "btn-wiz-add-author") {
      const cur = syncPengajuanDraftFromDom();
      cur.authors.push({ name: "", affiliation: "Institut Teknologi dan Bisnis Asia Malang" });
      state.pengajuanDraft = cur;
      renderApp();
    } else if (t.closest("[data-wiz-del-author]")) {
      const idx = Number(t.closest("[data-wiz-del-author]").getAttribute("data-wiz-del-author"));
      const cur = syncPengajuanDraftFromDom();
      if (cur.authors.length > 1 && idx >= 0 && idx < cur.authors.length) {
        cur.authors.splice(idx, 1);
        state.pengajuanDraft = cur;
        renderApp();
      }
    } else if (t.id === "btn-wiz-check-lyra") {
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
            ? `⚠️ Ditemukan di ${res.source}: Status SCOPUS DISCONTINUED.`
            : `✓ Ditemukan di ${res.source}: ${res.peringkat_jurnal || res.status}.`,
        };
      } else {
        cur.detail.lyra_check = { matched: false, status: "Tidak ditemukan di cache lokal/LYRA", scopus_discontinued: false };
        state.pengajuanLyraMsg = {
          ok: false,
          message: "Jurnal belum ditemukan pada cache lokal/LYRA berdasarkan ISSN/Judul tersebut. Silakan isi Peringkat Jurnal secara manual.",
        };
      }
      state.pengajuanDraft = cur;
      renderApp();
    } else if (t.id === "btn-wiz-reset") {
      const idInfo = getCurrentPengajuanIdentity();
      const curTrack = state.pengajuanDraft?.track || "publication_or_ipr";
      state.pengajuanDraft = createEmptySubmission(curTrack, idInfo.authorProfile);
      state.pengajuanFeedback = null;
      state.pengajuanLyraMsg = null;
      renderApp();
    } else if (t.closest("[data-wiz-edit]")) {
      const id = t.closest("[data-wiz-edit]").getAttribute("data-wiz-edit");
      const idInfo = getCurrentPengajuanIdentity();
      const found = loadAuthorSubmissions(idInfo.storageKey).find((x) => x.id === id);
      if (found) {
        state.pengajuanDraft = normalizeSubmission(found);
        state.pengajuanFeedback = { ok: true, message: `✏️ Mengedit pengajuan "${found.judul_publikasi}".` };
        state.pengajuanLyraMsg = null;
        renderApp();
        if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } else if (t.closest("[data-wiz-del]")) {
      const id = t.closest("[data-wiz-del]").getAttribute("data-wiz-del");
      const idInfo = getCurrentPengajuanIdentity();
      deleteAuthorSubmission(idInfo.storageKey, id);
      state.pengajuanFeedback = { ok: true, message: "✓ Pengajuan dihapus dari daftar lokal." };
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
    } else if (t.id === "btn-wiz-export-json") {
      const idInfo = getCurrentPengajuanIdentity();
      const savedList = loadAuthorSubmissions(idInfo.storageKey);
      const pkg = buildSubmissionExportPackage(idInfo.authorKey, idInfo.authorName, savedList);
      const safeKey = String(idInfo.authorKey || "dosen").replace(/[^a-zA-Z0-9_-]/g, "_");
      triggerDownload(JSON.stringify(pkg, null, 2), "application/json;charset=utf-8;", `reimburse_submission_${safeKey}.json`);
    } else if (t.id === "btn-wiz-export-xls") {
      const idInfo = getCurrentPengajuanIdentity();
      const savedList = loadAuthorSubmissions(idInfo.storageKey);
      const xml = buildSubmissionsExcelXml(savedList);
      const safeKey = String(idInfo.authorKey || "dosen").replace(/[^a-zA-Z0-9_-]/g, "_");
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `VEGA_Pengajuan_${safeKey}.xls`);
    } else if (t.id === "btn-admin-export-reimburse-xls" && auth.isAdmin()) {
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const xml = buildSubmissionsExcelXml(state.adminReimburseQueue);
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `rekap_keuangan_reimburse_lp2m_${ymd}.xls`);
    } else if (t.id === "btn-admin-export-decisions-json" && auth.isAdmin()) {
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const payload = exportAdminDecisionsJson(state.adminReimburseQueue);
      triggerDownload(JSON.stringify(payload, null, 2), "application/json;charset=utf-8;", `vega_reimburse_decisions_${ymd}.json`);
    } else if (t.id === "btn-admin-clear-reimburse-queue" && auth.isAdmin()) {
      state.adminReimburseQueue = [];
      state.adminReimburseFilter = "all";
      saveAdminReimburseQueue(state.adminReimburseQueue);
      state.adminReimburseFeedback = { ok: true, message: "✓ Antrean rekap pengajuan dikosongkan." };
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
              ? "✅ Setujui Pengajuan — Verifikasi LP2M"
              : statusChoice === "revision_requested"
                ? "↩️ Minta Revisi — Verifikasi LP2M"
                : "❌ Tolak Pengajuan — Verifikasi LP2M";
          body.innerHTML = renderAdminReviewModalBody(item, idx, statusChoice);
          modal.classList.remove("hidden");
        }
      }
    } else if (t.closest("[data-admin-del-sub]") && auth.isAdmin()) {
      const idx = Number(t.closest("[data-admin-del-sub]").getAttribute("data-admin-del-sub"));
      if (Number.isInteger(idx) && idx >= 0 && idx < state.adminReimburseQueue.length) {
        const removed = state.adminReimburseQueue.splice(idx, 1)[0];
        saveAdminReimburseQueue(state.adminReimburseQueue);
        state.adminReimburseFeedback = {
          ok: true,
          message: `✓ Item "${removed?.judul_publikasi || "-"}" dihapus dari antrean Admin.`,
        };
        renderApp();
      }
    } else if (t.id === "btn-close-admin-review-modal" || t.id === "admin-review-modal" || t.id === "btn-cancel-admin-review") {
      document.getElementById("admin-review-modal")?.classList.add("hidden");
    } else if (t.closest("[data-admin-print-sub]") && auth.isAdmin()) {
      const idx = Number(t.closest("[data-admin-print-sub]").getAttribute("data-admin-print-sub"));
      const item = state.adminReimburseQueue[idx];
      if (item) {
        openPrintableHtmlWindow(
          buildPrintableSubmissionHtml(item, { display_name: item._meta?.author_name || item.authors?.[0]?.name || "" }),
          `VEGA_Admin_Pengajuan_${item.id}.html`
        );
      }
    } else if (t.id === "btn-workspace-import") {
      navigate("#/import");
    } else if (t.id === "btn-workspace-export-xls") {
      const key = t.getAttribute("data-key");
      if (key) {
        const { data } = await loadAuthorProfile(key);
        const xml = buildAuthorExcelXml(data);
        const safe = String(data.profile?.name || "Dosen").replace(/[^a-zA-Z0-9]/g, "_");
        triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `VEGA_${safe}.xls`);
      }
    } else if (t.id === "btn-deep-prev") {
      state.deepPage = Math.max(1, state.deepPage - 1);
      renderApp();
    } else if (t.id === "btn-deep-next") {
      state.deepPage += 1;
      renderApp();
    } else if (t.id === "btn-export-deep-xls") {
      const allPubs = (await ensurePublicationsSearch()).map(applyLiveCacheToPub);
      const filtered = filterDeepPublications(allPubs, state.deepFilters);
      const xml = buildDeepSearchExcelXml(filtered);
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", "VEGA_Deep_Search_Publikasi.xls");
    } else if (t.id === "btn-open-login" || t.id === "btn-open-login-from-import" || t.id === "btn-open-login-from-disc" || t.id === "btn-open-login-from-pengajuan") {
      document.getElementById("login-modal")?.classList.remove("hidden");
      document.getElementById("login-error")?.classList.add("hidden");
      document.getElementById("login-nuptk")?.focus();
    } else if (t.id === "btn-close-login" || t.id === "login-modal") {
      document.getElementById("login-modal")?.classList.add("hidden");
    } else if (t.id === "btn-logout") {
      auth.logout();
      renderApp();
    } else if (t.id === "btn-toggle-sim") {
      state.simMode = !state.simMode;
      renderApp();
    } else if (t.id === "btn-reset-sim") {
      state.simDeltas = {};
      renderApp();
    } else if (t.id === "btn-hero-import") {
      navigate("#/import");
    } else if (t.id === "btn-hero-export-xls" && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      const xml = buildAuthorExcelXml(data);
      const safe = String(data.profile?.name || "Dosen").replace(/[^a-zA-Z0-9]/g, "_");
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", `VEGA_${safe}.xls`);
    } else if (t.id === "btn-hero-export-astra" && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      const payload = buildAstraIngestPayload(data, state.campusSummary?.lyra_crosscheck?.lyra_generated_at);
      const safe = String(data.profile?.name || "Dosen").replace(/[^a-zA-Z0-9]/g, "_");
      triggerDownload(JSON.stringify(payload, null, 2), "application/json;charset=utf-8;", `VEGA_ASTRA_${safe}.json`);
    } else if (t.id === "btn-hero-export-snapshot" && state.route.key) {
      const { data } = await loadAuthorProfile(state.route.key);
      triggerDownload(buildAuthorSnapshotJson(data), "application/json;charset=utf-8;", `${state.route.key}.json`);
    } else if (t.id === "btn-clear-overlay" && state.route.key) {
      clearAuthorOverlay(state.route.key);
      state.discontinuedCache = null;
      renderApp();
    } else if (t.id === "btn-export-campus-xls") {
      const xml = buildCampusExcelXml(state.authorsIndex, state.campusSummary);
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", "VEGA_Rekap_84_Dosen_ITB_Asia.xls");
    } else if (t.id === "btn-export-disc-xls") {
      const rows = await ensureDiscontinuedAlerts();
      const xml = buildDiscontinuedExcelXml(rows);
      triggerDownload("\uFEFF" + xml, "application/vnd.ms-excel;charset=utf-8;", "VEGA_Audit_Discontinued_Scopus.xls");
    } else if (t.id === "btn-commit-import" && state.importPreview && state.importTargetKey) {
      const { data } = await loadAuthorProfile(state.importTargetKey);
      const { mergedAuthor, summary } = mergeExtensionPublications(data, state.importPreview.payload);
      saveAuthorOverlay(state.importTargetKey, mergedAuthor);
      state.importPreview.mergedAuthor = mergedAuthor;
      state.discontinuedCache = null;
      state.importFeedback = {
        ok: true,
        message: `✓ Berhasil menggabungkan ${summary.added} publikasi baru & memperbarui ${summary.updated} publikasi untuk ${mergedAuthor.profile?.display_name}.`,
      };
      renderApp();
    } else if (t.id === "btn-download-snapshot" && state.importPreview?.mergedAuthor) {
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
    if (t.id === "filter-q") {
      state.filters.q = t.value;
      renderApp({ preserveFocusId: "filter-q" });
    } else if (t.id === "deep-q") {
      state.deepFilters.q = t.value;
      state.deepPage = 1;
      renderApp({ preserveFocusId: "deep-q" });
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
        prevEl.innerHTML = `Preview otomatis H-3 bulan: <b>${escapeHtml(computeDefaultSuratTugasDate(tt))}</b>`;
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
          message: `✓ Berhasil mengimpor ${added} item pengajuan dari ${t.files.length} berkas (Total antrean: ${state.adminReimburseQueue.length}).`,
        };
      } catch (err) {
        state.adminReimburseFeedback = { ok: false, message: `Gagal mengimpor paket pengajuan: ${err.message}` };
      }
      renderApp();
    } else if (t.hasAttribute("data-admin-status") && auth.isAdmin()) {
      const ak = t.getAttribute("data-admin-status");
      if (ak) {
        saveProfileEdit(ak, { status_dosen: t.value, status_source: "Terverifikasi PDDikti (Admin LP2M)" }, true);
        state.adminFeedback = { ok: true, message: `✓ Status dosen ${ak} diperbarui menjadi "${t.value}" di draft lokal.` };
        renderApp();
      }
    } else if (t.hasAttribute("data-admin-pend") && auth.isAdmin()) {
      const ak = t.getAttribute("data-admin-pend");
      if (ak) {
        saveProfileEdit(ak, { pendidikan: t.value }, true);
        state.adminFeedback = { ok: true, message: `✓ Pendidikan dosen ${ak} diperbarui menjadi "${t.value}" di draft lokal.` };
        renderApp();
      }
    } else if (t.id === "input-admin-submission" && t.files?.[0] && auth.isAdmin()) {
      try {
        const sub = JSON.parse(await t.files[0].text());
        const ak = mergeLecturerSubmissionIntoAdminDraft(sub);
        state.adminFeedback = { ok: true, message: `✓ Pengajuan update dosen (${ak}) berhasil digabung ke Draft Admin LP2M.` };
      } catch (err) {
        state.adminFeedback = { ok: false, message: `Gagal menggabung pengajuan: ${err.message}` };
      }
      renderApp();
    } else if (t.id === "input-admin-pddikti" && t.files?.[0] && auth.isAdmin()) {
      try {
        const res = importPddiktiTextIntoAdminDraft(await t.files[0].text(), state.authorsIndex);
        state.adminFeedback = { ok: true, message: `✓ Impor PDDikti selesai: ${res.matched} dari ${res.totalRows} baris cocok dan diperbarui di Draft Admin.` };
      } catch (err) {
        state.adminFeedback = { ok: false, message: `Gagal impor PDDikti: ${err.message}` };
      }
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
            ? { ok: true, message: `✓ Terdeteksi cocok dengan profil: ${matched.display_name}` }
            : { ok: true, message: "Payload valid. Pilih dosen target di bawah sebelum menggabungkan." };
        }
      } catch (err) {
        state.importPreview = null;
        state.importFeedback = { ok: false, message: `Gagal membaca JSON: ${err.message}` };
      }
      renderApp();
    }
  });

  document.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === "form-edit-book" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      ev.preventDefault();
      const editId = form.getAttribute("data-edit-id") || "";
      upsertBookEdit(
        state.route.key,
        {
          title: document.getElementById("ed-book-title")?.value,
          category: document.getElementById("ed-book-cat")?.value,
          year: document.getElementById("ed-book-year")?.value,
          authors: document.getElementById("ed-book-authors")?.value,
          isbn: document.getElementById("ed-book-isbn")?.value,
          publisher: document.getElementById("ed-book-pub")?.value,
          url: document.getElementById("ed-book-url")?.value,
        },
        editId,
        auth.isAdmin()
      );
      document.getElementById("editor-modal")?.classList.add("hidden");
      renderApp();
    } else if (form.id === "form-edit-ipr" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      ev.preventDefault();
      const editId = form.getAttribute("data-edit-id") || "";
      upsertIprEdit(
        state.route.key,
        {
          title: document.getElementById("ed-ipr-title")?.value,
          ip_type: document.getElementById("ed-ipr-type")?.value,
          application_number: document.getElementById("ed-ipr-no")?.value,
          year: document.getElementById("ed-ipr-year")?.value,
          status: document.getElementById("ed-ipr-status")?.value,
          inventor: document.getElementById("ed-ipr-inv")?.value,
          url: document.getElementById("ed-ipr-url")?.value,
        },
        editId,
        auth.isAdmin()
      );
      document.getElementById("editor-modal")?.classList.add("hidden");
      renderApp();
    } else if (form.id === "form-edit-profile" && state.route.key && auth.canEditAuthor(state.route.key, state.authorsIndex)) {
      ev.preventDefault();
      const subjRaw = document.getElementById("ed-prof-subj")?.value || "";
      const subjects = subjRaw.split(",").map((s) => s.trim()).filter(Boolean);
      const patch = {
        display_name: document.getElementById("ed-prof-disp")?.value,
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
      document.getElementById("editor-modal")?.classList.add("hidden");
      renderApp();
    } else if (form.id === "form-pengajuan-wizard" && auth.isAuthenticated()) {
      ev.preventDefault();
      const draft = syncPengajuanDraftFromDom();
      const val = validateSubmission(draft);
      if (!val.ok) {
        state.pengajuanDraft = val.normalized;
        state.pengajuanFeedback = { ok: false, message: val.errors.join(" ") };
        renderApp();
        return;
      }
      const idInfo = getCurrentPengajuanIdentity();
      upsertAuthorSubmission(idInfo.storageKey, val.normalized);
      state.pengajuanDraft = createEmptySubmission(val.normalized.track, idInfo.authorProfile);
      state.pengajuanLyraMsg = null;
      state.pengajuanFeedback = {
        ok: true,
        message: `✓ Pengajuan "${val.normalized.judul_publikasi}" (${val.normalized.sifat_pendataan}) tersimpan! Anda dapat Cetak PDF atau Unduh Paket JSON di bawah.`,
      };
      renderApp();
    } else if (form.id === "form-admin-review" && auth.isAdmin()) {
      ev.preventDefault();
      const idx = Number(form.getAttribute("data-admin-review-idx"));
      const item = state.adminReimburseQueue[idx];
      const errBox = document.getElementById("admin-rev-error");
      const showModalErr = (msg) => {
        if (errBox) {
          errBox.textContent = msg;
          errBox.classList.remove("hidden");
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
        showModalErr("Centang kotak konfirmasi pengecualian Scopus Discontinued terlebih dahulu.");
        return;
      }
      try {
        const updated = applyAdminReviewDecision(item, {
          status: checkedStatus,
          approved_amount_idr: document.getElementById("admin-rev-amount")?.value ?? 0,
          reviewer_name: document.getElementById("admin-rev-reviewer")?.value || "Admin LP2M",
          reviewer_notes: document.getElementById("admin-rev-notes")?.value || "",
          discontinued_override_reason: document.getElementById("admin-rev-disc-reason")?.value || "",
        });
        state.adminReimburseQueue[idx] = updated;
        saveAdminReimburseQueue(state.adminReimburseQueue);
        document.getElementById("admin-review-modal")?.classList.add("hidden");
        state.adminReimburseFeedback = {
          ok: true,
          message: `✓ Keputusan "${updated.admin_review.status}" disimpan untuk "${updated.judul_publikasi}".`,
        };
        renderApp();
      } catch (err) {
        showModalErr(err.message);
      }
    } else if (form.id === "form-local-git-push" && auth.isAdmin()) {
      ev.preventDefault();
      const msg = document.getElementById("local-commit-msg")?.value || "Update data VEGA Web";
      document.getElementById("editor-modal")?.classList.add("hidden");
      state.adminFeedback = { ok: true, message: "⏳ Menjalankan git add, commit & push ke GitHub..." };
      renderApp();
      postLocalApi("/api/local/git-push", { confirmed: true, commit_message: msg }).then((res) => {
        if (Array.isArray(res.data?.logs)) {
          state.localControl.logs = res.data.logs;
        }
        state.adminFeedback = res.ok
          ? { ok: true, message: `✓ ${res.data.message || "Git push berhasil!"}` }
          : { ok: false, message: res.data.error || "Git push gagal." };
        renderApp();
      });
    }
  });

  document.getElementById("login-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const identifier = String(document.getElementById("login-nuptk")?.value || "")
      .trim()
      .replace(/[\s-]+/g, "");
    const pw = document.getElementById("login-password")?.value || "";
    const errBox = document.getElementById("login-error");
    try {
      const res = await auth.login(identifier, pw);
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.error || "Login gagal.";
          errBox.classList.remove("hidden");
        }
        return;
      }
      document.getElementById("login-form").reset();
      document.getElementById("login-modal")?.classList.add("hidden");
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
