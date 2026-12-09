/**
 * Author Detail View (10 SINTA Tabs + Hero Banner + What-If Simulator + LP2M Research/PkM Proofs).
 */

import { renderBarChartSvg, renderCitationSparklineSvg, renderDonutChart, renderYearlyTrendChart } from "./charts.js";
import { applyLiveCacheToPub } from "./deep-search.js";
import { simulateMetricsV3 } from "./metrics-sim.js";
import {
  avatarFallbackDataUri,
  escapeHtml,
  formatIdr,
  formatNum,
  iconSvg,
  renderCitationsByYearBlock,
  renderLyraBadges,
  safeHref,
} from "./utils.js";

export const AUTHOR_TABS = [
  { id: "dashboard", label: "Dasbor" },
  { id: "profile", label: "Profil" },
  { id: "mutation", label: "Mutasi & Rekognisi" },
  { id: "metric", label: "Metrik V3" },
  { id: "scopus", label: "Scopus" },
  { id: "google", label: "Google Scholar" },
  { id: "wos", label: "WoS" },
  { id: "garuda", label: "Garuda" },
  { id: "book", label: "Buku" },
  { id: "ipr", label: "HKI" },
];

function renderPubList(items, { emptyMsg = "Belum ada dokumen tercatat pada sumber ini.", showSearch = false, query = "", authorContext = null, canReimburse = false, showDiscontinued = false } = {}) {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? (items || []).filter((it) =>
        `${it.title || ""} ${it.venue || ""} ${it.authors || ""} ${it.doi || ""} ${it.year || ""}`
          .toLowerCase()
          .includes(q)
      )
    : items || [];

  const searchBar = showSearch
    ? `<div style="margin-bottom:12px;">
         <label class="sr-only" for="author-tab-search">Cari dokumen pada tab ini</label>
         <input id="author-tab-search" class="input" type="search" aria-label="Cari judul, jurnal, penulis, DOI, atau tahun" placeholder="Cari judul, jurnal/venue, penulis, DOI, atau tahun..." value="${escapeHtml(query)}" />
       </div>`
    : "";

  if (filtered.length === 0) {
    return `${searchBar}<div class="empty-mini">
      <div>${escapeHtml(emptyMsg)}</div>
      ${q ? `<button type="button" class="btn btn-sm btn-primary" id="btn-reset-author-tab-search">${iconSvg("reset", 14)} Reset Pencarian</button>` : ""}
    </div>`;
  }

  return (
    searchBar +
    `<div class="pub-list">` +
    filtered
      .map((rawPub, idx) => {
        const p = applyLiveCacheToPub(rawPub);
        const disc = Boolean(showDiscontinued && p.lyra_discontinued_alert);
        const linkHref = safeHref(p.url) || safeHref(p.lyra_url) || safeHref(p.google_scholar_url);
        const gsHref = safeHref(p.google_scholar_url);
        const doiHref = p.doi ? safeHref(`https://doi.org/${p.doi}`) : null;
        const spark = renderCitationSparklineSvg(p.citations_by_year);
        const lyraBadgesHtml = renderLyraBadges(p, { showDiscontinued });
        return `
          <div class="pub-item ${disc ? "disc" : ""}">
            <div class="pub-title">
              ${
                linkHref
                  ? `<a href="${escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.title)}</a>`
                  : escapeHtml(p.title)
              }
            </div>
            <div class="pub-meta">
              ${p.venue ? `<span>${iconSvg("book", 13)} ${escapeHtml(p.venue)}</span>` : ""}
              ${p.year ? `<span>${iconSvg("calendar", 13)} ${escapeHtml(p.year)}</span>` : ""}
              <span><b>${Number(p.citations || 0)}</b> sitasi</span>
              ${p.author_order ? `<span>${iconSvg("user", 13)} Urutan ${escapeHtml(p.author_order)}</span>` : ""}
              ${p.authors ? `<span>Penulis: ${escapeHtml(p.authors)}</span>` : ""}
              ${p.lyra_issn ? `<span>ISSN ${escapeHtml(p.lyra_issn)}</span>` : ""}
              ${doiHref ? `<a href="${escapeHtml(doiHref)}" target="_blank" rel="noopener noreferrer">DOI: ${escapeHtml(p.doi)}</a>` : ""}
              ${gsHref && gsHref !== linkHref ? `<a href="${escapeHtml(gsHref)}" target="_blank" rel="noopener noreferrer">Google Scholar</a>` : ""}
            </div>
            ${lyraBadgesHtml ? `<div class="pub-badges" style="margin-bottom:6px;">${lyraBadgesHtml}</div>` : ""}
            ${renderCitationsByYearBlock(p, spark, `auth_${idx}`, { authorContext, articleHref: linkHref, doiHref, canReimburse })}
          </div>
        `;
      })
      .join("") +
    `</div>`
  );
}

function renderProjectsBlock(items, kindLabel) {
  if (!items || items.length === 0) {
    return `<div class="empty-mini">Belum ada catatan ${escapeHtml(kindLabel)} di LP2M atau SINTA untuk dosen ini.</div>`;
  }
  return `<div class="pub-list">` +
    items
      .map((it) => {
        const proofs = (it.proof_links || [])
          .map((pr) => {
            const href = safeHref(pr.url);
            return href
              ? `<a class="btn btn-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${iconSvg("link", 13)} ${escapeHtml(pr.label || "Bukti Drive")}</a>`
              : "";
          })
          .filter(Boolean)
          .join(" ");
        return `
          <div class="pub-item">
            <div class="pub-title">${escapeHtml(it.title)}</div>
            <div class="pub-meta">
              ${it.leader ? `<span>${iconSvg("user", 13)} Ketua: ${escapeHtml(it.leader)}</span>` : ""}
              ${it.scheme ? `<span>Skema: ${escapeHtml(it.scheme)}</span>` : ""}
              ${it.year ? `<span>${iconSvg("calendar", 13)} ${escapeHtml(it.year)}</span>` : ""}
              ${it.funding_idr ? `<span>${iconSvg("wallet", 13)} ${escapeHtml(formatIdr(it.funding_idr))}</span>` : ""}
              ${it.status ? `<span class="badge badge-green">${escapeHtml(it.status)}</span>` : ""}
            </div>
            ${proofs ? `<div class="pub-badges" style="margin-top:6px;">${proofs}</div>` : ""}
          </div>
        `;
      })
      .join("") +
    `</div>`;
}

function buildYearlyTrendFallback(authorData) {
  const scYearly = authorData?.dashboard?.echarts?.scopus_yearly || {};
  if (Object.keys(scYearly).length > 0) {
    return { title: "Tren Publikasi Scopus per Tahun", map: scYearly };
  }
  const mergedMap = {};
  for (const p of authorData?.publications_merged || []) {
    if (p.year && Number(p.year) >= 2010 && Number(p.year) <= 2030) {
      const yk = String(p.year);
      mergedMap[yk] = (mergedMap[yk] || 0) + 1;
    }
  }
  return { title: "Tren Publikasi Terdeduplikasi per Tahun", map: mergedMap };
}

export function renderAuthorDetailPage(authorData, state) {
  const p = authorData.profile || {};
  const sc = authorData.dashboard?.scores || {};
  const st = authorData.dashboard?.stat_table || {};
  const cnt = authorData.dashboard?.counts || {};
  const ec = authorData.dashboard?.echarts || {};
  const activeTab = state.authorTab || "dashboard";
  const isLoggedIn = state.isAuthenticated;
  const canViewDiscontinued = Boolean(isLoggedIn && (state.isAdmin || state.isOwnProfile));

  const avatarSrc = safeHref(p.avatar_url) || avatarFallbackDataUri(p.name);
  const fallbackUri = avatarFallbackDataUri(p.name);

  const tabCounts = {
    dashboard: "",
    profile: "",
    mutation: canViewDiscontinued && cnt.discontinued_alerts > 0 ? `${cnt.discontinued_alerts} Peringatan` : "",
    metric: (authorData.metrics_v3?.rows || []).length,
    scopus: cnt.scopus || 0,
    google: (authorData.google || []).length,
    wos: cnt.wos || 0,
    garuda: (authorData.garuda || []).length,
    book: (authorData.books || []).length,
    ipr: (authorData.iprs || []).length,
  };

  const heroHtml = `
    <section class="author-hero">
      <div class="hero-top">
        <button type="button" class="btn btn-sm" id="btn-back-authors">← Kembali ke Direktori Dosen</button>
        <div class="hero-actions">
          ${
            isLoggedIn
              ? `
                <button type="button" class="btn btn-sm btn-gold" id="btn-hero-import">${iconSvg("upload", 14)} Impor JSON VEGA</button>
                <button type="button" class="btn btn-sm" id="btn-hero-export-xls">${iconSvg("download", 14)} Ekspor Excel</button>
                <button type="button" class="btn btn-sm" id="btn-hero-export-astra">${iconSvg("external", 14)} Ekspor JSON ASTRA</button>
                ${
                  state.hasOverlay
                    ? `<button type="button" class="btn btn-sm" id="btn-hero-export-snapshot">${iconSvg("save", 14)} Snapshot JSON</button>`
                    : ""
                }
              `
              : `<span class="badge badge-slate">${iconSvg("lock", 13)} Login Dosen untuk Sunting &amp; Ekspor</span>`
          }
        </div>
      </div>
      <div class="hero-main">
        <img class="hero-avatar" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(p.display_name)}" onerror="this.onerror=null;this.src='${escapeHtml(fallbackUri)}'" />
        <div class="hero-identity">
          <h1 class="hero-name">${escapeHtml(p.display_name || p.name)}</h1>
          <div class="hero-sub">
            <span>${escapeHtml(p.prodi)} · ${escapeHtml(p.fakultas)} · ${escapeHtml(p.jabfung)} (${escapeHtml(p.pendidikan || "-")})</span>
            <span class="hero-sub-ids">
              SINTA ID: <strong>${escapeHtml(p.sinta_id || "-")}</strong> · NIDN: <strong>${escapeHtml(p.nidn || "-")}</strong>
              ${!p.active || (p.status_dosen && p.status_dosen !== "Aktif") ? ` · <span class="badge badge-slate">${escapeHtml(p.status_dosen || "Non-Aktif")}</span>` : ` · <span class="hero-status-active">Aktif</span>`}
              ${state.hasOverlay ? ` · <span class="badge badge-gold">Overlay Impor Lokal Aktif</span>` : ""}
            </span>
          </div>
          ${
            (p.subjects || []).length > 0
              ? `<div class="subject-pills">
                   ${(p.subjects || []).map((s) => `<span class="subject-pill">${escapeHtml(s)}</span>`).join("")}
                 </div>`
              : ""
          }
        </div>
        <div class="hero-kpis">
          <div class="hero-kpi"><strong class="hero-kpi-primary">${formatNum(sc.sinta_score_3yr)}</strong><span>Skor SINTA 3Th</span></div>
          <div class="hero-kpi"><strong>${formatNum(sc.sinta_score_overall)}</strong><span>Skor Total</span></div>
          <div class="hero-kpi"><strong>#${Number(p.affil_rank_3yr || 0)}</strong><span>Peringkat 3Th</span></div>
        </div>
      </div>
    </section>
  `;

  const tabsHtml = `
    <nav class="tabs-bar" aria-label="Tab Profil Peneliti">
      ${AUTHOR_TABS.map(
        (t) => `
          <button type="button" class="tab-btn ${activeTab === t.id ? "active" : ""}" data-author-tab="${escapeHtml(t.id)}" aria-pressed="${activeTab === t.id ? "true" : "false"}">
            <span>${escapeHtml(t.label)}</span>
            ${tabCounts[t.id] !== "" ? `<span class="tab-cnt">${escapeHtml(tabCounts[t.id])}</span>` : ""}
          </button>
        `
      ).join("")}
    </nav>
  `;

  let bodyHtml = "";

  if (activeTab === "dashboard") {
    const qPie = ec.quartile_pie || {};
    const trendInfo = buildYearlyTrendFallback(authorData);
    const indexDefs = [
      { id: "scopus", title: "Scopus", tab: "scopus", data: st.scopus || {}, color: "#b45309" },
      { id: "wos", title: "Web of Science", tab: "wos", data: st.wos || {}, color: "#1b3b6f" },
      { id: "garuda", title: "Garuda", tab: "garuda", data: { article: (authorData.garuda || []).length, citation: 0, cited_document: 0, h_index: "-", i10_index: "-", g_index: "-" }, color: "#0f766e" },
      { id: "gscholar", title: "Google Scholar", tab: "google", data: st.gscholar || {}, color: "#64748b" },
    ];

    const discCnt = Number(cnt.discontinued_alerts || 0);
    bodyHtml = `
      <div class="dash-two-col">
        <div class="card">
          <div class="card-title"><span class="card-title-text">${iconSvg("award", 16)} Peringkat SINTA &amp; Audit LYRA</span></div>
          <div class="index-stat-row"><span>Peringkat Afiliasi (3Th)</span><strong>#${Number(p.affil_rank_3yr || 0)} / 84</strong></div>
          <div class="index-stat-row"><span>Skor SINTA 3Th</span><strong>${formatNum(sc.sinta_score_3yr)}</strong></div>
          <div class="index-stat-row"><span>Skor SINTA Total</span><strong>${formatNum(sc.sinta_score_overall)}</strong></div>
          <div class="index-stat-row"><span>Skor Afiliasi (Total / 3Th)</span><strong>${formatNum(sc.affil_score)} / ${formatNum(sc.affil_score_3yr)}</strong></div>
          <div class="index-stat-row"><span>Publikasi Terdeduplikasi</span><strong>${Number(cnt.merged_publications || 0)}</strong></div>
          ${
            canViewDiscontinued
              ? `<div class="index-stat-row">
                   <span>Audit Scopus Discontinued</span>
                   <strong style="color:${discCnt > 0 ? "var(--crimson)" : "var(--emerald)"}">${discCnt > 0 ? `${discCnt} Peringatan` : "Bersih"}</strong>
                 </div>`
              : ""
          }
          <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px;">
            ${
              p.sinta_profile_url && safeHref(p.sinta_profile_url)
                ? `<a class="btn btn-sm" href="${escapeHtml(safeHref(p.sinta_profile_url))}" target="_blank" rel="noopener noreferrer">${iconSvg("globe", 14)} Buka Profil Resmi SINTA</a>`
                : ""
            }
            <button type="button" class="btn btn-sm btn-primary" data-author-tab="metric">${iconSvg("calc", 14)} Lihat Metrik Skor V3</button>
          </div>
        </div>

        <div class="index-cards-grid">
          ${indexDefs
            .map(
              (idx) => `
              <div class="index-card">
                <div class="index-card-head">
                  <span class="index-card-title"><span class="index-dot" style="background:${idx.color}" aria-hidden="true"></span>${escapeHtml(idx.title)}</span>
                  <button type="button" class="btn btn-sm" data-author-tab="${idx.tab}">Lihat Daftar</button>
                </div>
                <div class="index-stat-row"><span>Total Dokumen</span><strong>${escapeHtml(idx.data.article ?? 0)}</strong></div>
                <div class="index-stat-row"><span>Sitasi</span><strong>${escapeHtml(idx.data.citation ?? 0)}</strong></div>
                <div class="index-stat-row"><span>Dokumen Tersitasi</span><strong>${escapeHtml(idx.data.cited_document ?? 0)}</strong></div>
                <div class="index-stat-row"><span>H-Index</span><strong>${escapeHtml(idx.data.h_index ?? 0)}</strong></div>
                <div class="index-stat-row"><span>i10-Index</span><strong>${escapeHtml(idx.data.i10_index ?? 0)}</strong></div>
                <div class="index-stat-row"><span>G-Index</span><strong>${escapeHtml(idx.data.g_index ?? 0)}</strong></div>
              </div>
            `
            )
            .join("")}
        </div>
      </div>

      <div class="charts-two-col">
        <div class="card">
          <div class="card-title"><span class="card-title-text">${iconSvg("trend", 16)} ${escapeHtml(trendInfo.title)}</span></div>
          ${renderYearlyTrendChart(trendInfo.map)}
        </div>
        <div class="card">
          <div class="card-title"><span class="card-title-text">${iconSvg("chart", 16)} Tren Sitasi per Tahun (LP2M DB &amp; OpenAlex)</span></div>
          ${renderBarChartSvg(authorData.dashboard?.citations_by_year || {}, { width: 420, height: 165, unitLabel: "sitasi" })}
        </div>
      </div>

      <div class="card" style="margin-bottom:20px;">
        <div class="card-title"><span class="card-title-text">${iconSvg("chart", 16)} Distribusi Kuartil Scopus (SINTA)</span></div>
        ${renderDonutChart(
          [
            { label: "Q1", value: qPie.Q1 || 0, color: "#0f766e" },
            { label: "Q2", value: qPie.Q2 || 0, color: "#1b3b6f" },
            { label: "Q3", value: qPie.Q3 || 0, color: "#b45309" },
            { label: "Q4", value: qPie.Q4 || 0, color: "#b91c1c" },
            { label: "No-Q", value: qPie["No-Q"] || 0, color: "#64748b" },
          ],
          { centerLabel: "Scopus" }
        )}
      </div>

      <div class="card">
        <div class="card-title">
          <span class="card-title-text">${iconSvg("file", 16)} Ringkasan Penelitian (${(authorData.researches || []).length}) &amp; Pengabdian Masyarakat (${(authorData.services || []).length}) — LP2M &amp; SINTA</span>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-sm ${state.showProjectsPanel === "researches" ? "btn-primary" : ""}" data-toggle-proj="researches" aria-pressed="${state.showProjectsPanel === "researches" ? "true" : "false"}">Penelitian (${(authorData.researches || []).length})</button>
            <button type="button" class="btn btn-sm ${state.showProjectsPanel === "services" ? "btn-primary" : ""}" data-toggle-proj="services" aria-pressed="${state.showProjectsPanel === "services" ? "true" : "false"}">PkM (${(authorData.services || []).length})</button>
          </div>
        </div>
        ${
          state.showProjectsPanel === "researches"
            ? renderProjectsBlock(authorData.researches, "Penelitian")
            : state.showProjectsPanel === "services"
              ? renderProjectsBlock(authorData.services, "Pengabdian Masyarakat (PkM)")
              : `<div class="summary-metrics-strip">
                   <div class="summary-metric-cell"><span class="summary-metric-lbl">Penelitian Tercatat</span><strong class="summary-metric-val">${(authorData.researches || []).length}</strong><span class="summary-metric-sub">Klik tombol Penelitian untuk daftar</span></div>
                   <div class="summary-metric-cell"><span class="summary-metric-lbl">Pengabdian (PkM)</span><strong class="summary-metric-val">${(authorData.services || []).length}</strong><span class="summary-metric-sub">Klik tombol PkM untuk daftar</span></div>
                   <div class="summary-metric-cell"><span class="summary-metric-lbl">Buku &amp; Monograf</span><strong class="summary-metric-val">${(authorData.books || []).length}</strong><span class="summary-metric-sub">Lihat tab Buku</span></div>
                   <div class="summary-metric-cell"><span class="summary-metric-lbl">HKI &amp; Rekognisi</span><strong class="summary-metric-val">${(authorData.iprs || []).length} / ${(authorData.recognitions || []).length}</strong><span class="summary-metric-sub">Lihat tab HKI &amp; Mutasi</span></div>
                 </div>`
        }
      </div>
    `;
  } else if (activeTab === "profile") {
    const sintaHref = safeHref(p.sinta_profile_url || (p.sinta_id ? `https://sinta.kemdiktisaintek.go.id/authors/profile/${p.sinta_id}` : ""));
    const pddiktiHref = safeHref(`https://pddikti.kemdiktisaintek.go.id/search/${encodeURIComponent(p.nidn || p.name || "")}`);
    const edus = authorData.educations || [];
    const canViewEducationProofs = Boolean(state.isAuthenticated && (state.isAdmin || state.canEdit));
    const statusSrc = p.status_source || "Master LP2M";
    const isPddiktiVerified = /pddikti|disetujui/i.test(statusSrc);

    const localBanner = state.hasLocalEdits
      ? `<div class="alert-box warn" role="status" style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
           <span>${iconSvg("edit", 14)} <b>Perubahan lokal tersimpan di browser ini.</b> ${state.isAdmin ? "Gunakan Panel Admin LP2M untuk mengekspor admin_overrides.json." : "Kirim berkas pengajuan ke LP2M agar dipermanenkan."}</span>
           <div style="display:flex;gap:8px;flex-wrap:wrap;">
             ${!state.isAdmin ? `<button type="button" class="btn btn-sm btn-gold" id="btn-download-submission">${iconSvg("upload", 14)} Unduh Pengajuan Pembaruan (.json)</button>` : ""}
             <button type="button" class="btn btn-sm" id="btn-reset-local-edits">${iconSvg("reset", 14)} Reset Perubahan Lokal</button>
           </div>
         </div>`
      : "";

    bodyHtml = `
      ${localBanner}
      <div class="charts-two-col">
        <div class="card">
          <div class="card-title">
            <span class="card-title-text">${iconSvg("user", 16)} Identitas Akademik (Publik &amp; Aman Privasi)</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${pddiktiHref ? `<a class="btn btn-sm" href="${escapeHtml(pddiktiHref)}" target="_blank" rel="noopener noreferrer">${iconSvg("link", 14)} Cek di Portal PDDikti</a>` : ""}
              ${state.canEdit ? `<button type="button" class="btn btn-sm btn-primary" id="btn-edit-profile">${iconSvg("edit", 14)} Sunting Identitas Akademik</button>` : ""}
            </div>
          </div>
          <div class="table-wrap">
            <table class="vega-table">
              <tbody>
                <tr><th>Nama Lengkap &amp; Gelar</th><td>${escapeHtml(p.display_name || p.name)}</td></tr>
                <tr><th>Nama di SINTA</th><td>${escapeHtml(p.sinta_name || "-")}</td></tr>
                <tr><th>Homebase Prodi / Fakultas</th><td>${escapeHtml(p.prodi)} — ${escapeHtml(p.fakultas)}</td></tr>
                <tr><th>Jabatan Fungsional</th><td>${escapeHtml(p.jabfung)}</td></tr>
                <tr><th>Pendidikan Terakhir</th><td><b>${escapeHtml(p.pendidikan || "-")}</b></td></tr>
                <tr>
                  <th>Status Keaktifan (PDDikti)</th>
                  <td>
                    <span class="badge ${p.active ? "badge-green" : "badge-slate"}">${escapeHtml(p.status_dosen || "Aktif")}</span>
                    <span class="badge ${isPddiktiVerified ? "badge-teal" : "badge-slate"}">${isPddiktiVerified ? "Terverifikasi: " : "Sumber: "}${escapeHtml(statusSrc)}</span>
                  </td>
                </tr>
                <tr><th>Email Institusi</th><td>${escapeHtml(p.email_institusi || "-")}</td></tr>
                <tr><th>SINTA ID</th><td>${sintaHref ? `<a href="${escapeHtml(sintaHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.sinta_id)} <span aria-hidden="true">↗</span></a>` : escapeHtml(p.sinta_id || "-")}</td></tr>
                <tr><th>NIDN</th><td>${escapeHtml(p.nidn || "-")}</td></tr>
                <tr><th>Scopus Author ID</th><td>${escapeHtml(p.scopus_id || "-")}</td></tr>
                <tr><th>Google Scholar ID</th><td>${escapeHtml(p.gscholar_id || "-")}</td></tr>
                <tr><th>Garuda Author ID</th><td>${escapeHtml(p.garuda_id || "-")}</td></tr>
                <tr><th>WoS Researcher ID</th><td>${escapeHtml(p.wos_id || "-")}</td></tr>
                <tr><th>ORCID</th><td>${escapeHtml(p.orcid || "-")}</td></tr>
              </tbody>
            </table>
          </div>
          <div style="margin-top:10px;font-size:12px;color:#475569;">
            ${iconSvg("info", 14)} <i>Catatan PDDikti:</i> API publik PDDikti membatasi akses langsung dari browser (HTTP 403). Sinkronisasi otomatis melalui server-side <b>Neo Feeder / Laravel LP2M</b>; Admin LP2M juga dapat mengimpor ekspor CSV/XLSX Neo Feeder resmi.
          </div>
        </div>
        <div class="card">
          <div class="card-title"><span class="card-title-text">${iconSvg("award", 16)} ${canViewEducationProofs ? "Riwayat Pendidikan &amp; Bukti Ijazah (LP2M)" : "Riwayat Pendidikan (LP2M)"}</span></div>
          ${
            edus.length === 0
              ? `<div class="empty-mini">Belum ada riwayat pendidikan tercatat pada basis data LP2M untuk dosen ini.</div>`
              : `<div class="pub-list">${edus
                  .map((ed) => {
                    const links = canViewEducationProofs
                      ? (ed.proof_links || [])
                          .map((l) => {
                            const href = safeHref(l.url);
                            if (!href) return "";
                            const rawLabel = String(l.label || "").trim();
                            const linkLabel = rawLabel && !/^https?:\/\//i.test(rawLabel) ? rawLabel : "Bukti Ijazah";
                            return `<a class="btn btn-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${iconSvg("link", 13)} ${escapeHtml(linkLabel)}</a>`;
                          })
                          .filter(Boolean)
                          .join(" ")
                      : "";
                    return `<div class="pub-item">
                      <div class="pub-title">${escapeHtml(ed.degree_level || "-")} — ${escapeHtml(ed.institution || "-")}</div>
                      <div class="pub-meta"><span>Program Studi: ${escapeHtml(ed.study_program || "-")}</span>${ed.graduation_year ? `<span>Lulus: ${escapeHtml(ed.graduation_year)}</span>` : ""}</div>
                      ${links ? `<div class="pub-badges">${links}</div>` : ""}
                    </div>`;
                  })
                  .join("")}</div>`
          }
        </div>
      </div>
    `;
  } else if (activeTab === "mutation") {
    const mut = authorData.mutation || {};
    const discAlerts = mut.discontinued_alerts || [];
    const extImports = mut.extension_imports || [];
    const recs = authorData.recognitions || [];
    bodyHtml = `
      <div class="${canViewDiscontinued ? "charts-two-col" : ""}" style="${canViewDiscontinued ? "" : "margin-bottom:20px;"}">
        <div class="card">
          <div class="card-title"><span class="card-title-text">${iconSvg("refresh", 16)} Riwayat Sinkronisasi &amp; Verifikasi</span></div>
          <div class="index-stat-row"><span>Status SINTA Live</span><strong>${mut.sinta_harvested ? `Tersinkron (${escapeHtml(mut.sinta_harvested_at)})` : "Tidak tersedia / Tanpa SINTA ID"}</strong></div>
          <div class="index-stat-row"><span>Sumber Basis Data LP2M</span><strong>${escapeHtml(mut.lppm_source || "-")}</strong></div>
          <div class="index-stat-row"><span>Referensi LYRA</span><strong>${escapeHtml(mut.lyra_source || "-")}</strong></div>
          <div class="index-stat-row"><span>Status Dosen / Akreditasi</span><strong>${escapeHtml(p.status_dosen || "-")} / ${escapeHtml(p.akre_2025 || "-")}</strong></div>
          <div class="index-stat-row"><span>Homebase Terverifikasi</span><strong>${escapeHtml(p.prodi)} (${escapeHtml(p.fakultas)})</strong></div>
          ${
            !canViewDiscontinued
              ? `<div class="alert-box info" role="note" style="margin-top:12px;">
                   ${iconSvg("lock", 14)} Rincian audit kepatuhan jurnal internal bersifat privat dan hanya ditampilkan kepada dosen pemilik profil serta Admin LP2M.
                 </div>`
              : ""
          }
          ${
            state.hasOverlay
              ? `<div class="alert-box ok" role="status" style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                   <span>Overlay Impor VEGA Extension aktif di browser ini (${extImports.length} sesi impor).</span>
                   <button type="button" class="btn btn-sm" id="btn-clear-overlay">${iconSvg("reset", 14)} Reset Overlay Lokal</button>
                 </div>`
              : ""
          }
        </div>
        ${
          canViewDiscontinued
            ? `<div class="card">
                 <div class="card-title"><span class="card-title-text">${iconSvg("alert", 16)} Temuan Jurnal Discontinued (${discAlerts.length})</span></div>
                 ${
                   discAlerts.length === 0
                     ? `<div class="alert-box ok">${iconSvg("check", 14)} Tidak ada publikasi pada jurnal berstatus Discontinued.</div>`
                     : `<div class="pub-list">${discAlerts
                         .map(
                           (d) => `<div class="pub-item disc">
                             <div class="pub-title">${escapeHtml(d.title)}</div>
                             <div class="pub-meta"><span>${escapeHtml(d.venue)}</span><span>ISSN: ${escapeHtml(d.lyra_issn || "-")}</span><span>Tahun: ${escapeHtml(d.year || "-")}</span></div>
                           </div>`
                         )
                         .join("")}</div>`
                 }
               </div>`
            : ""
        }
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="card-title">
          <span class="card-title-text">${iconSvg("award", 16)} Rekognisi Dosen &amp; Bukti LP2M (${recs.length})</span>
          ${isLoggedIn ? `<button type="button" class="btn btn-sm btn-gold" id="btn-goto-pengajuan-rec">${iconSvg("plus", 14)} Lapor Rekognisi</button>` : ""}
        </div>
        ${
          recs.length === 0
            ? `<div class="empty-mini">
                 <div>Belum ada catatan rekognisi dosen di LP2M.</div>
                 ${isLoggedIn ? `<button type="button" class="btn btn-sm btn-primary" id="btn-goto-pengajuan-rec-empty">${iconSvg("plus", 14)} Lapor Rekognisi Baru</button>` : ""}
               </div>`
            : `<div class="pub-list">${recs
                .map((r) => {
                  const links = (r.proof_links || [])
                    .map((l) => (safeHref(l.url) ? `<a class="btn btn-sm" href="${escapeHtml(safeHref(l.url))}" target="_blank" rel="noopener noreferrer">${iconSvg("link", 13)} ${escapeHtml(l.label || "Bukti Drive")}</a>` : ""))
                    .join(" ");
                  return `<div class="pub-item">
                    <div class="pub-title">${escapeHtml(r.description || r.hki_title || "-")}</div>
                    <div class="pub-meta"><span>Kategori: ${escapeHtml(r.category || "-")}</span>${r.start_year ? `<span>Tahun: ${escapeHtml(r.start_year)}</span>` : ""}</div>
                    ${links ? `<div class="pub-badges">${links}</div>` : ""}
                  </div>`;
                })
                .join("")}</div>`
        }
      </div>

      ${
        extImports.length > 0
          ? `<div class="card"><div class="card-title"><span class="card-title-text">${iconSvg("download", 16)} Riwayat Impor VEGA Extension Lokal</span></div>
               <div class="table-wrap">
                 <table class="vega-table"><thead><tr><th>Waktu Impor</th><th>Sumber</th><th>Baru Ditambah</th><th>Diperbarui</th><th>Total Payload</th></tr></thead><tbody>
                 ${extImports.map((im) => `<tr><td>${escapeHtml(im.imported_at)}</td><td>${escapeHtml(im.source)}</td><td>${im.added}</td><td>${im.updated}</td><td>${im.total_payload}</td></tr>`).join("")}
                 </tbody></table>
               </div>
             </div>`
          : ""
      }
    `;
  } else if (activeTab === "metric") {
    const mv3 = authorData.metrics_v3 || { source: "unavailable", rows: [], totals: {} };
    const tot = mv3.totals?.["TOTAL ALL SCORE"] || {};
    const sim = simulateMetricsV3(mv3.rows || [], tot, state.simDeltas || {});
    const simActive = state.simMode && isLoggedIn;

    bodyHtml = `
      <div class="card">
        <div class="card-title">
          <span class="card-title-text">${iconSvg("chart", 16)} Rincian Skor Metrik SINTA V3
            ${
              mv3.source === "sinta_official"
                ? `<span class="badge badge-green">Resmi SINTA</span>`
                : `<span class="badge badge-gold">Estimasi Terhitung</span>`
            }
          </span>
          <div style="display:flex;gap:8px;align-items:center;">
            ${
              isLoggedIn
                ? `<button type="button" class="btn btn-sm ${simActive ? "btn-gold" : "btn-primary"}" id="btn-toggle-sim">${simActive ? `${iconSvg("x", 14)} Tutup Simulator` : `${iconSvg("calc", 14)} Simulator What-If Skor SINTA`}</button>
                   ${simActive ? `<button type="button" class="btn btn-sm" id="btn-reset-sim">${iconSvg("reset", 14)} Reset</button>` : ""}`
                : `<span class="badge badge-slate">${iconSvg("lock", 13)} Login untuk Simulator What-If</span>`
            }
          </div>
        </div>

        ${
          simActive
            ? `<div class="sim-banner">
                 <div>
                   <strong>Mode Simulator What-If Aktif</strong> — Masukkan tambahan dokumen (+N) pada kolom Simulasi tanpa mengubah data asli.
                 </div>
                 <div style="display:flex;gap:14px;font-size:13px;flex-wrap:wrap;">
                   <span>Skor Total: <b>${formatNum(sim.baseOverall, 2)}</b> → <b style="color:#166534;">${formatNum(sim.projectedOverall, 2)}</b> (+${formatNum(sim.addedScore, 2)})</span>
                   <span>Skor 3Th: <b>${formatNum(sim.base3Yr, 2)}</b> → <b style="color:#166534;">${formatNum(sim.projected3Yr, 2)}</b></span>
                 </div>
               </div>`
            : `<div style="margin-bottom:10px;font-size:13px;color:#475569;">
                 Total Skor Keseluruhan: <b>${formatNum(tot.overall_sinta ?? sc.sinta_score_overall, 2)}</b> •
                 Total Skor 3 Tahun: <b>${formatNum(tot.sinta_3yr ?? sc.sinta_score_3yr, 2)}</b>
               </div>`
        }

        <div class="table-wrap">
          <table class="vega-table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Indikator</th>
                <th>Bobot</th>
                <th class="col-overall">Nilai Total</th>
                <th class="col-overall">Skor Total</th>
                <th class="col-3yr">Nilai 3Th</th>
                <th class="col-3yr">Skor 3Th</th>
                ${simActive ? `<th>+Simulasi</th><th>Proyeksi Total</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${sim.rows
                .map(
                  (r) => `
                  <tr>
                    <td><b>${escapeHtml(r.code)}</b></td>
                    <td>${escapeHtml(r.name)}</td>
                    <td>${escapeHtml(r.weight)}</td>
                    <td class="col-overall">${escapeHtml(r.overall_sinta_val)}</td>
                    <td class="col-overall"><b>${formatNum(r.overall_sinta_total, 2)}</b></td>
                    <td class="col-3yr">${escapeHtml(r.sinta_3yr_val)}</td>
                    <td class="col-3yr"><b>${formatNum(r.sinta_3yr_total, 2)}</b></td>
                    ${
                      simActive
                        ? `<td><input type="number" min="0" step="1" class="sim-input" data-sim-code="${escapeHtml(r.code)}" aria-label="Tambahan simulasi untuk ${escapeHtml(r.name)}" value="${Number(r.sim_delta || 0)}" /></td>
                           <td style="color:${r.sim_added_score > 0 ? "#166534" : "inherit"};font-weight:700;">${formatNum(r.sim_overall_total, 2)}</td>`
                        : ""
                    }
                  </tr>
                `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (activeTab === "scopus") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title"><span class="card-title-text">${iconSvg("file", 16)} Dokumen Scopus (${(authorData.scopus || []).length} ditampilkan • ${cnt.scopus || 0} total SINTA)</span></div>${renderPubList(authorData.scopus, { emptyMsg: "Belum ada dokumen Scopus untuk dosen ini.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit), showDiscontinued: canViewDiscontinued })}</div>`;
  } else if (activeTab === "google") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title"><span class="card-title-text">${iconSvg("book", 16)} Google Scholar &amp; Publikasi Terpadu (${(authorData.google || []).length})</span></div>${renderPubList(authorData.google, { showSearch: true, query: state.authorTabSearch || "", emptyMsg: "Tidak ada publikasi cocok pada tab Google Scholar.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit), showDiscontinued: canViewDiscontinued })}</div>`;
  } else if (activeTab === "wos") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title"><span class="card-title-text">${iconSvg("globe", 16)} Dokumen Web of Science (${(authorData.wos || []).length})</span></div>${renderPubList(authorData.wos, { emptyMsg: "Belum ada dokumen Web of Science untuk dosen ini.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit), showDiscontinued: canViewDiscontinued })}</div>`;
  } else if (activeTab === "garuda") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title"><span class="card-title-text">${iconSvg("book", 16)} Artikel Garuda (${(authorData.garuda || []).length})</span></div>${renderPubList(authorData.garuda, { showSearch: true, query: state.authorTabSearch || "", emptyMsg: "Belum ada artikel Garuda tercatat.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit), showDiscontinued: canViewDiscontinued })}</div>`;
  } else if (activeTab === "book") {
    const books = authorData.books || [];
    const localBanner = state.hasLocalEdits && !state.isAdmin
      ? `<div class="alert-box warn" role="status" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
           <span>${iconSvg("edit", 14)} Perubahan buku tersimpan di browser ini. Unduh pengajuan untuk dikirim ke Admin LP2M.</span>
           <div style="display:flex;gap:6px;"><button type="button" class="btn btn-sm btn-gold" id="btn-download-submission">${iconSvg("upload", 14)} Unduh Pengajuan Pembaruan (.json)</button><button type="button" class="btn btn-sm" id="btn-reset-local-edits">${iconSvg("reset", 14)} Reset</button></div>
         </div>`
      : "";
    bodyHtml = `${localBanner}<div class="card"><div class="card-title">
      <span class="card-title-text">${iconSvg("book", 16)} Daftar Buku &amp; Monograf (${books.length})</span>
      ${state.canEdit ? `<button type="button" class="btn btn-sm btn-primary" id="btn-add-book">${iconSvg("plus", 14)} Tambah Buku</button>` : ""}
    </div>${
      books.length === 0
        ? `<div class="empty-mini">
             <div>Belum ada data buku tercatat untuk dosen ini.</div>
             ${state.canEdit ? `<button type="button" class="btn btn-sm btn-primary" data-action-add-book="1">${iconSvg("plus", 14)} Tambah Buku Pertama</button>` : ""}
           </div>`
        : `<div class="pub-list">${books
            .map((b, idx) => {
              const bid = String(b.id || `books_${idx + 1}`);
              const link = safeHref(b.url);
              return `<div class="pub-item">
                <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap;">
                  <div class="pub-title">${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)}</a>` : escapeHtml(b.title)}</div>
                  ${
                    state.canEdit
                      ? `<div style="display:flex;gap:5px;flex-shrink:0;">
                           <button type="button" class="btn btn-sm" data-edit-book="${escapeHtml(bid)}">${iconSvg("edit", 14)} Sunting</button>
                           <button type="button" class="btn btn-sm btn-danger" data-del-book="${escapeHtml(bid)}" data-del-title="${escapeHtml(b.title)}">${iconSvg("trash", 14)} Hapus</button>
                         </div>`
                      : ""
                  }
                </div>
                <div class="pub-meta">
                  ${b.category ? `<span>Kategori: ${escapeHtml(b.category)}</span>` : ""}
                  ${b.publisher ? `<span>${iconSvg("building", 13)} ${escapeHtml(b.publisher)}</span>` : ""}
                  ${b.year ? `<span>${iconSvg("calendar", 13)} ${escapeHtml(b.year)}</span>` : ""}
                  ${b.isbn ? `<span>ISBN: ${escapeHtml(b.isbn)}</span>` : ""}
                  ${b.authors ? `<span>Penulis: ${escapeHtml(b.authors)}</span>` : ""}
                </div>
              </div>`;
            })
            .join("")}</div>`
    }</div>`;
  } else if (activeTab === "ipr") {
    const iprs = authorData.iprs || [];
    const localBanner = state.hasLocalEdits && !state.isAdmin
      ? `<div class="alert-box warn" role="status" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
           <span>${iconSvg("edit", 14)} Perubahan HKI / data tersimpan di browser ini. Unduh pengajuan untuk dikirim ke Admin LP2M.</span>
           <div style="display:flex;gap:6px;"><button type="button" class="btn btn-sm btn-gold" id="btn-download-submission">${iconSvg("upload", 14)} Unduh Pengajuan Pembaruan (.json)</button><button type="button" class="btn btn-sm" id="btn-reset-local-edits">${iconSvg("reset", 14)} Reset</button></div>
         </div>`
      : "";
    bodyHtml = `${localBanner}<div class="card"><div class="card-title">
      <span class="card-title-text">${iconSvg("shield", 16)} Daftar HKI / Paten / Hak Cipta (${iprs.length})</span>
      ${state.canEdit ? `<button type="button" class="btn btn-sm btn-primary" id="btn-add-ipr">${iconSvg("plus", 14)} Tambah HKI</button>` : ""}
    </div>${
      iprs.length === 0
        ? `<div class="empty-mini">
             <div>Belum ada data HKI tercatat untuk dosen ini.</div>
             ${state.canEdit ? `<button type="button" class="btn btn-sm btn-primary" data-action-add-ipr="1">${iconSvg("plus", 14)} Tambah HKI Pertama</button>` : ""}
           </div>`
        : `<div class="pub-list">${iprs
            .map((ip, idx) => {
              const ipid = String(ip.id || `iprs_${idx + 1}`);
              const link = safeHref(ip.url);
              return `<div class="pub-item">
                <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap;">
                  <div class="pub-title">${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ip.title)}</a>` : escapeHtml(ip.title)}</div>
                  ${
                    state.canEdit
                      ? `<div style="display:flex;gap:5px;flex-shrink:0;">
                           <button type="button" class="btn btn-sm" data-edit-ipr="${escapeHtml(ipid)}">${iconSvg("edit", 14)} Sunting</button>
                           <button type="button" class="btn btn-sm btn-danger" data-del-ipr="${escapeHtml(ipid)}" data-del-title="${escapeHtml(ip.title)}">${iconSvg("trash", 14)} Hapus</button>
                         </div>`
                      : ""
                  }
                </div>
                <div class="pub-meta">
                  ${ip.ip_type ? `<span class="badge badge-blue">${escapeHtml(ip.ip_type)}</span>` : ""}
                  ${ip.application_number ? `<span>No. Permohonan: <b>${escapeHtml(ip.application_number)}</b></span>` : ""}
                  ${ip.year ? `<span>${iconSvg("calendar", 13)} ${escapeHtml(ip.year)}</span>` : ""}
                  ${ip.status ? `<span>Status: ${escapeHtml(ip.status)}</span>` : ""}
                  ${ip.institution ? `<span>${iconSvg("building", 13)} ${escapeHtml(ip.institution)}</span>` : ""}
                  ${ip.inventor ? `<span>${iconSvg("user", 13)} ${escapeHtml(ip.inventor)}</span>` : ""}
                </div>
              </div>`;
            })
            .join("")}</div>`
    }</div>`;
  }

  return heroHtml + tabsHtml + bodyHtml;
}
