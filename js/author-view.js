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
  renderCitationsByYearBlock,
  renderLyraBadges,
  safeHref,
} from "./utils.js";

export const AUTHOR_TABS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "profile", label: "Profile" },
  { id: "mutation", label: "Mutation" },
  { id: "metric", label: "Metric" },
  { id: "scopus", label: "Scopus" },
  { id: "google", label: "Google" },
  { id: "wos", label: "WoS" },
  { id: "garuda", label: "Garuda" },
  { id: "book", label: "Book" },
  { id: "ipr", label: "IPR" },
];

function renderPubList(items, { emptyMsg = "Belum ada dokumen tercatat pada sumber ini.", showSearch = false, query = "", authorContext = null, canReimburse = false } = {}) {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? (items || []).filter((it) =>
        `${it.title || ""} ${it.venue || ""} ${it.authors || ""} ${it.doi || ""} ${it.year || ""}`
          .toLowerCase()
          .includes(q)
      )
    : items || [];

  const searchBar = showSearch
    ? `<div style="margin-bottom:12px;"><input id="author-tab-search" class="input" type="search" placeholder="Cari judul, jurnal/venue, penulis, DOI, atau tahun..." value="${escapeHtml(query)}" /></div>`
    : "";

  if (filtered.length === 0) {
    return `${searchBar}<div class="empty-mini">${escapeHtml(emptyMsg)}</div>`;
  }

  return (
    searchBar +
    `<div class="pub-list">` +
    filtered
      .map((rawPub, idx) => {
        const p = applyLiveCacheToPub(rawPub);
        const disc = Boolean(p.lyra_discontinued_alert);
        const linkHref = safeHref(p.url) || safeHref(p.lyra_url) || safeHref(p.google_scholar_url);
        const gsHref = safeHref(p.google_scholar_url);
        const doiHref = p.doi ? safeHref(`https://doi.org/${p.doi}`) : null;
        const spark = renderCitationSparklineSvg(p.citations_by_year);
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
              ${p.venue ? `<span>📘 ${escapeHtml(p.venue)}</span>` : ""}
              ${p.year ? `<span>📅 ${escapeHtml(p.year)}</span>` : ""}
              <span>💬 <b>${Number(p.citations || 0)}</b> sitasi</span>
              ${p.author_order ? `<span>👤 Urutan ${escapeHtml(p.author_order)}</span>` : ""}
              ${p.authors ? `<span>✍️ ${escapeHtml(p.authors)}</span>` : ""}
              ${doiHref ? `<a href="${escapeHtml(doiHref)}" target="_blank" rel="noopener noreferrer">DOI: ${escapeHtml(p.doi)}</a>` : ""}
              ${gsHref && gsHref !== linkHref ? `<a href="${escapeHtml(gsHref)}" target="_blank" rel="noopener noreferrer">Google Scholar</a>` : ""}
            </div>
            <div class="pub-badges" style="margin-bottom:6px;">
              ${renderLyraBadges(p)}
              ${(p.sources || []).map((s) => `<span class="badge badge-slate">${escapeHtml(s)}</span>`).join("")}
            </div>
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
    return `<div class="empty-mini">Belum ada catatan ${escapeHtml(kindLabel)} untuk dosen ini.</div>`;
  }
  return `<div class="pub-list">` +
    items
      .map((it) => {
        const proofs = (it.proof_links || [])
          .map((pr) => {
            const href = safeHref(pr.url);
            return href
              ? `<a class="btn btn-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">🔗 ${escapeHtml(pr.label || "Bukti Drive")}</a>`
              : "";
          })
          .filter(Boolean)
          .join(" ");
        return `
          <div class="pub-item">
            <div class="pub-title">${escapeHtml(it.title)}</div>
            <div class="pub-meta">
              ${it.leader ? `<span>👤 Ketua: ${escapeHtml(it.leader)}</span>` : ""}
              ${it.scheme ? `<span>🏷️ ${escapeHtml(it.scheme)}</span>` : ""}
              ${it.year ? `<span>📅 ${escapeHtml(it.year)}</span>` : ""}
              ${it.funding_idr ? `<span>💰 ${escapeHtml(formatIdr(it.funding_idr))}</span>` : ""}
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

  const avatarSrc = safeHref(p.avatar_url) || avatarFallbackDataUri(p.name);
  const fallbackUri = avatarFallbackDataUri(p.name);

  const tabCounts = {
    dashboard: "",
    profile: "",
    mutation: cnt.discontinued_alerts > 0 ? `${cnt.discontinued_alerts} ⚠️` : "",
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
        <button class="btn btn-sm" id="btn-back-authors">← Kembali ke All Authors</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${
            isLoggedIn
              ? `
                <button class="btn btn-sm btn-gold" id="btn-hero-import">📥 Impor JSON VEGA</button>
                <button class="btn btn-sm" id="btn-hero-export-xls">📊 Export Excel</button>
                <button class="btn btn-sm" id="btn-hero-export-astra">🚀 Export JSON ASTRA</button>
                ${
                  state.hasOverlay
                    ? `<button class="btn btn-sm" id="btn-hero-export-snapshot">💾 Snapshot JSON</button>`
                    : ""
                }
              `
              : `<span class="badge badge-gold">🔒 Login Dosen untuk Edit &amp; Export</span>`
          }
        </div>
      </div>
      <div class="hero-main">
        <img class="hero-avatar" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(p.display_name)}" onerror="this.onerror=null;this.src='${escapeHtml(fallbackUri)}'" />
        <div>
          <h1 class="hero-name">${escapeHtml(p.display_name || p.name)}</h1>
          <div class="hero-sub">
            ${escapeHtml(p.prodi)} • ${escapeHtml(p.fakultas)} • ${escapeHtml(p.jabfung)} (${escapeHtml(p.pendidikan || "-")})<br/>
            SINTA ID: <b>${escapeHtml(p.sinta_id || "-")}</b> • NIDN: <b>${escapeHtml(p.nidn || "-")}</b> •
            Status: <span class="badge ${p.active ? "badge-green" : "badge-slate"}">${escapeHtml(p.status_dosen || (p.active ? "Aktif" : "Non-Aktif"))}</span>
            ${state.hasOverlay ? ` • <span class="badge badge-gold">Overlay Impor Lokal Aktif</span>` : ""}
          </div>
          <div class="subject-pills">
            ${(p.subjects || []).map((s) => `<span class="subject-pill">${escapeHtml(s)}</span>`).join("")}
          </div>
        </div>
        <div class="hero-kpis">
          <div class="hero-kpi"><strong>${formatNum(sc.sinta_score_3yr)}</strong><span>SINTA Score 3Yr</span></div>
          <div class="hero-kpi"><strong>${formatNum(sc.sinta_score_overall)}</strong><span>Score Overall</span></div>
          <div class="hero-kpi"><strong>#${Number(p.affil_rank_3yr || 0)}</strong><span>Affil Rank 3Yr</span></div>
        </div>
      </div>
    </section>
  `;

  const tabsHtml = `
    <nav class="tabs-bar" aria-label="Tab Profil Author">
      ${AUTHOR_TABS.map(
        (t) => `
          <button class="tab-btn ${activeTab === t.id ? "active" : ""}" data-author-tab="${escapeHtml(t.id)}">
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
      { id: "scopus", title: "Scopus", tab: "scopus", data: st.scopus || {}, color: "#f59e0b" },
      { id: "wos", title: "Web of Science", tab: "wos", data: st.wos || {}, color: "#38bdf8" },
      { id: "garuda", title: "Garuda", tab: "garuda", data: { article: (authorData.garuda || []).length, citation: 0, cited_document: 0, h_index: "-", i10_index: "-", g_index: "-" }, color: "#14b8a6" },
      { id: "gscholar", title: "Google Scholar", tab: "google", data: st.gscholar || {}, color: "#a78bfa" },
    ];

    const discCnt = Number(cnt.discontinued_alerts || 0);
    bodyHtml = `
      <div class="dash-two-col">
        <div class="card">
          <div class="card-title">🏅 SINTA Rank & Audit LYRA</div>
          <div class="index-stat-row"><span>Affiliation Rank (3Yr)</span><strong>#${Number(p.affil_rank_3yr || 0)} / 84</strong></div>
          <div class="index-stat-row"><span>SINTA Score 3Yr</span><strong>${formatNum(sc.sinta_score_3yr)}</strong></div>
          <div class="index-stat-row"><span>SINTA Score Overall</span><strong>${formatNum(sc.sinta_score_overall)}</strong></div>
          <div class="index-stat-row"><span>Affil Score (Overall / 3Yr)</span><strong>${formatNum(sc.affil_score)} / ${formatNum(sc.affil_score_3yr)}</strong></div>
          <div class="index-stat-row"><span>Publikasi Terdeduplikasi</span><strong>${Number(cnt.merged_publications || 0)}</strong></div>
          <div class="index-stat-row">
            <span>Audit Scopus Discontinued</span>
            <strong style="color:${discCnt > 0 ? "#b91c1c" : "#15803d"}">${discCnt > 0 ? `⚠️ ${discCnt} Alert` : "✓ Bersih"}</strong>
          </div>
          <div style="margin-top:12px;display:flex;flex-direction:column;gap:6px;">
            ${
              p.sinta_profile_url && safeHref(p.sinta_profile_url)
                ? `<a class="btn btn-sm" href="${escapeHtml(safeHref(p.sinta_profile_url))}" target="_blank" rel="noopener noreferrer">🌐 Buka Profil Resmi SINTA</a>`
                : ""
            }
            <button class="btn btn-sm btn-primary" data-author-tab="metric">🧮 Lihat Metrics Score V3</button>
          </div>
        </div>

        <div class="index-cards-grid">
          ${indexDefs
            .map(
              (idx) => `
              <div class="index-card" style="border-top:3px solid ${idx.color}">
                <div class="index-card-head">
                  <span>${escapeHtml(idx.title)}</span>
                  <button class="btn btn-sm" data-author-tab="${idx.tab}">Lihat Daftar →</button>
                </div>
                <div class="index-stat-row"><span>Total Dokumen</span><strong>${escapeHtml(idx.data.article ?? 0)}</strong></div>
                <div class="index-stat-row"><span>Sitasi</span><strong>${escapeHtml(idx.data.citation ?? 0)}</strong></div>
                <div class="index-stat-row"><span>Cited Docs</span><strong>${escapeHtml(idx.data.cited_document ?? 0)}</strong></div>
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
          <div class="card-title">📈 ${escapeHtml(trendInfo.title)}</div>
          ${renderYearlyTrendChart(trendInfo.map)}
        </div>
        <div class="card">
          <div class="card-title">📊 Tren Sitasi per Tahun (LP2M DB &amp; OpenAlex)</div>
          ${renderBarChartSvg(authorData.dashboard?.citations_by_year || {}, { width: 420, height: 165, unitLabel: "sitasi" })}
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="card-title">🍩 Distribusi Kuartil Scopus (SINTA)</div>
        ${renderDonutChart(
          [
            { label: "Q1", value: qPie.Q1 || 0, color: "#34d399" },
            { label: "Q2", value: qPie.Q2 || 0, color: "#38bdf8" },
            { label: "Q3", value: qPie.Q3 || 0, color: "#f59e0b" },
            { label: "Q4", value: qPie.Q4 || 0, color: "#fb7185" },
            { label: "No-Q", value: qPie["No-Q"] || 0, color: "#a78bfa" },
          ],
          { centerLabel: "Scopus" }
        )}
      </div>

      <div class="card">
        <div class="card-title">
          <span>🔬 Ringkasan Penelitian (${(authorData.researches || []).length}) & Pengabdian Masyarakat (${(authorData.services || []).length}) — LP2M & SINTA</span>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm ${state.showProjectsPanel === "researches" ? "btn-primary" : ""}" data-toggle-proj="researches">Penelitian (${(authorData.researches || []).length})</button>
            <button class="btn btn-sm ${state.showProjectsPanel === "services" ? "btn-primary" : ""}" data-toggle-proj="services">PkM (${(authorData.services || []).length})</button>
          </div>
        </div>
        ${
          state.showProjectsPanel === "researches"
            ? renderProjectsBlock(authorData.researches, "Penelitian")
            : state.showProjectsPanel === "services"
              ? renderProjectsBlock(authorData.services, "Pengabdian Masyarakat (PkM)")
              : `<div class="kpi-grid" style="margin-bottom:0;">
                   <div class="kpi-card"><div class="kpi-lbl">Penelitian Tercatat</div><div class="kpi-val">${(authorData.researches || []).length}</div><div class="kpi-sub">Klik tombol Penelitian untuk daftar & bukti Drive</div></div>
                   <div class="kpi-card"><div class="kpi-lbl">Pengabdian (PkM)</div><div class="kpi-val">${(authorData.services || []).length}</div><div class="kpi-sub">Klik tombol PkM untuk daftar & bukti Drive</div></div>
                   <div class="kpi-card"><div class="kpi-lbl">Buku & Monograf</div><div class="kpi-val">${(authorData.books || []).length}</div><div class="kpi-sub">Tab Book</div></div>
                   <div class="kpi-card"><div class="kpi-lbl">HKI & Rekognisi</div><div class="kpi-val">${(authorData.iprs || []).length} / ${(authorData.recognitions || []).length}</div><div class="kpi-sub">Tab IPR & Mutation</div></div>
                 </div>`
        }
      </div>
    `;
  } else if (activeTab === "profile") {
    const sintaHref = safeHref(p.sinta_profile_url || (p.sinta_id ? `https://sinta.kemdiktisaintek.go.id/authors/profile/${p.sinta_id}` : ""));
    const pddiktiHref = safeHref(`https://pddikti.kemdiktisaintek.go.id/search/${encodeURIComponent(p.nidn || p.name || "")}`);
    const edus = authorData.educations || [];
    const statusSrc = p.status_source || "Master LP2M";
    const isPddiktiVerified = /pddikti|disetujui/i.test(statusSrc);

    const localBanner = state.hasLocalEdits
      ? `<div class="alert-box warn" style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
           <span>✏️ <b>Perubahan lokal tersimpan di browser ini.</b> ${state.isAdmin ? "Gunakan Panel Admin LP2M untuk mengekspor admin_overrides.json." : "Kirim file pengajuan ke LP2M agar dipermanenkan."}</span>
           <div style="display:flex;gap:8px;flex-wrap:wrap;">
             ${!state.isAdmin ? `<button class="btn btn-sm btn-gold" id="btn-download-submission">📤 Unduh Pengajuan Update (.json)</button>` : ""}
             <button class="btn btn-sm" id="btn-reset-local-edits">↩ Reset Perubahan Lokal</button>
           </div>
         </div>`
      : "";

    bodyHtml = `
      ${localBanner}
      <div class="charts-two-col">
        <div class="card">
          <div class="card-title">
            <span>🪪 Identitas Akademik (Publik &amp; Aman Privasi)</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${pddiktiHref ? `<a class="btn btn-sm" href="${escapeHtml(pddiktiHref)}" target="_blank" rel="noopener noreferrer">🔗 Cek Langsung di Portal PDDikti</a>` : ""}
              ${state.canEdit ? `<button class="btn btn-sm btn-primary" id="btn-edit-profile">✏️ Edit Identitas Akademik</button>` : ""}
            </div>
          </div>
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
                  <span class="badge ${isPddiktiVerified ? "badge-teal" : "badge-slate"}">${isPddiktiVerified ? "✓ " : "Sumber: "}${escapeHtml(statusSrc)}</span>
                </td>
              </tr>
              <tr><th>Email Institusi</th><td>${escapeHtml(p.email_institusi || "-")}</td></tr>
              <tr><th>SINTA ID</th><td>${sintaHref ? `<a href="${escapeHtml(sintaHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.sinta_id)} ↗</a>` : escapeHtml(p.sinta_id || "-")}</td></tr>
              <tr><th>NIDN</th><td>${escapeHtml(p.nidn || "-")}</td></tr>
              <tr><th>Scopus Author ID</th><td>${escapeHtml(p.scopus_id || "-")}</td></tr>
              <tr><th>Google Scholar ID</th><td>${escapeHtml(p.gscholar_id || "-")}</td></tr>
              <tr><th>Garuda Author ID</th><td>${escapeHtml(p.garuda_id || "-")}</td></tr>
              <tr><th>WoS Researcher ID</th><td>${escapeHtml(p.wos_id || "-")}</td></tr>
              <tr><th>ORCID</th><td>${escapeHtml(p.orcid || "-")}</td></tr>
            </tbody>
          </table>
          <div style="margin-top:10px;font-size:11.5px;color:#64748b;">
            ℹ️ <i>Catatan PDDikti:</i> API publik PDDikti membatasi akses langsung dari browser (HTTP 403). Sinkronisasi otomatis real-time akan dihubungkan melalui server-side <b>Neo Feeder / Laravel LP2M</b>; sementara ini Admin LP2M dapat mengimpor ekspor CSV/XLSX Neo Feeder resmi.
          </div>
        </div>
        <div class="card">
          <div class="card-title">🎓 Riwayat Pendidikan & Bukti Ijazah (LP2M)</div>
          ${
            edus.length === 0
              ? `<div class="empty-mini">Belum ada riwayat pendidikan tercatat di LP2M.</div>`
              : `<div class="pub-list">${edus
                  .map((ed) => {
                    const links = (ed.proof_links || [])
                      .map((l) => (safeHref(l.url) ? `<a class="btn btn-sm" href="${escapeHtml(safeHref(l.url))}" target="_blank" rel="noopener noreferrer">🔗 ${escapeHtml(l.label || "Ijazah Drive")}</a>` : ""))
                      .join(" ");
                    return `<div class="pub-item">
                      <div class="pub-title">${escapeHtml(ed.degree_level)} — ${escapeHtml(ed.institution || "-")}</div>
                      <div class="pub-meta"><span>Prodi: ${escapeHtml(ed.study_program || "-")}</span>${ed.graduation_year ? `<span>Lulus: ${escapeHtml(ed.graduation_year)}</span>` : ""}</div>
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
      <div class="charts-two-col">
        <div class="card">
          <div class="card-title">🔄 Riwayat Sinkronisasi & Verifikasi</div>
          <div class="index-stat-row"><span>Status SINTA Live</span><strong>${mut.sinta_harvested ? `✓ Tersinkron (${escapeHtml(mut.sinta_harvested_at)})` : "Tidak tersedia / Tanpa SINTA ID"}</strong></div>
          <div class="index-stat-row"><span>Sumber Database LP2M</span><strong>${escapeHtml(mut.lppm_source || "-")}</strong></div>
          <div class="index-stat-row"><span>Referensi LYRA</span><strong>${escapeHtml(mut.lyra_source || "-")}</strong></div>
          <div class="index-stat-row"><span>Status Dosen / Akreditasi</span><strong>${escapeHtml(p.status_dosen || "-")} / ${escapeHtml(p.akre_2025 || "-")}</strong></div>
          <div class="index-stat-row"><span>Homebase Terverifikasi</span><strong>${escapeHtml(p.prodi)} (${escapeHtml(p.fakultas)})</strong></div>
          ${
            state.hasOverlay
              ? `<div class="alert-box ok" style="margin-top:12px;">
                   Overlay Impor VEGA Extension aktif di browser ini (${extImports.length} sesi impor).
                   <button class="btn btn-sm" id="btn-clear-overlay" style="margin-left:8px;">Reset Overlay Lokal</button>
                 </div>`
              : ""
          }
        </div>
        <div class="card">
          <div class="card-title">⚠️ Temuan Jurnal Discontinued (${discAlerts.length})</div>
          ${
            discAlerts.length === 0
              ? `<div class="alert-box ok">✓ Tidak ada publikasi pada jurnal berstatus Discontinued.</div>`
              : `<div class="pub-list">${discAlerts
                  .map(
                    (d) => `<div class="pub-item disc">
                      <div class="pub-title">${escapeHtml(d.title)}</div>
                      <div class="pub-meta"><span>${escapeHtml(d.venue)}</span><span>ISSN: ${escapeHtml(d.lyra_issn || "-")}</span><span>Tahun: ${escapeHtml(d.year || "-")}</span></div>
                    </div>`
                  )
                  .join("")}</div>`
          }
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="card-title">🏆 Rekognisi Dosen & Bukti LP2M (${recs.length})</div>
        ${
          recs.length === 0
            ? `<div class="empty-mini">Belum ada catatan rekognisi di LP2M.</div>`
            : `<div class="pub-list">${recs
                .map((r) => {
                  const links = (r.proof_links || [])
                    .map((l) => (safeHref(l.url) ? `<a class="btn btn-sm" href="${escapeHtml(safeHref(l.url))}" target="_blank" rel="noopener noreferrer">🔗 ${escapeHtml(l.label || "Bukti Drive")}</a>` : ""))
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
          ? `<div class="card"><div class="card-title">📥 Riwayat Impor VEGA Extension Lokal</div>
               <table class="vega-table"><thead><tr><th>Waktu Impor</th><th>Sumber</th><th>Baru Ditambah</th><th>Diperbarui</th><th>Total Payload</th></tr></thead><tbody>
               ${extImports.map((im) => `<tr><td>${escapeHtml(im.imported_at)}</td><td>${escapeHtml(im.source)}</td><td>${im.added}</td><td>${im.updated}</td><td>${im.total_payload}</td></tr>`).join("")}
               </tbody></table></div>`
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
          <span>📊 SINTA Metrics Score V3 Breakdown
            ${
              mv3.source === "sinta_official"
                ? `<span class="badge badge-green">✓ Resmi SINTA</span>`
                : `<span class="badge badge-gold">⚙ Estimasi Terhitung</span>`
            }
          </span>
          <div style="display:flex;gap:8px;align-items:center;">
            ${
              isLoggedIn
                ? `<button class="btn btn-sm ${simActive ? "btn-gold" : "btn-primary"}" id="btn-toggle-sim">${simActive ? "✕ Tutup Simulator" : "🧮 Simulator What-If Skor SINTA"}</button>
                   ${simActive ? `<button class="btn btn-sm" id="btn-reset-sim">↺ Reset</button>` : ""}`
                : `<span class="badge badge-slate">🔒 Login untuk Simulator What-If</span>`
            }
          </div>
        </div>

        ${
          simActive
            ? `<div class="sim-banner">
                 <div>
                   <strong>🧮 Mode Simulator What-If Aktif</strong> — Masukkan tambahan dokumen (+N) pada kolom Simulasi tanpa mengubah data asli.
                 </div>
                 <div style="display:flex;gap:14px;font-size:13px;">
                   <span>Score Overall: <b>${formatNum(sim.baseOverall, 2)}</b> → <b style="color:#15803d;">${formatNum(sim.projectedOverall, 2)}</b> (+${formatNum(sim.addedScore, 2)})</span>
                   <span>Score 3Yr: <b>${formatNum(sim.base3Yr, 2)}</b> → <b style="color:#15803d;">${formatNum(sim.projected3Yr, 2)}</b></span>
                 </div>
               </div>`
            : `<div style="margin-bottom:10px;font-size:13px;color:#475569;">
                 Total Score Overall: <b>${formatNum(tot.overall_sinta ?? sc.sinta_score_overall, 2)}</b> •
                 Total Score 3Yr: <b>${formatNum(tot.sinta_3yr ?? sc.sinta_score_3yr, 2)}</b>
               </div>`
        }

        <div class="table-wrap">
          <table class="vega-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Weight</th>
                <th class="col-overall">Value Overall</th>
                <th class="col-overall">Total Overall</th>
                <th class="col-3yr">Value 3Yr</th>
                <th class="col-3yr">Total 3Yr</th>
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
                        ? `<td><input type="number" min="0" step="1" class="sim-input" data-sim-code="${escapeHtml(r.code)}" value="${Number(r.sim_delta || 0)}" /></td>
                           <td style="color:${r.sim_added_score > 0 ? "#15803d" : "inherit"};font-weight:700;">${formatNum(r.sim_overall_total, 2)}</td>`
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
    bodyHtml = `<div class="card"><div class="card-title">📑 Dokumen Scopus (${(authorData.scopus || []).length} ditampilkan • ${cnt.scopus || 0} total SINTA)</div>${renderPubList(authorData.scopus, { emptyMsg: "Belum ada dokumen Scopus untuk dosen ini.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit) })}</div>`;
  } else if (activeTab === "google") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title">🎓 Google Scholar & Publikasi Terpadu (${(authorData.google || []).length})</div>${renderPubList(authorData.google, { showSearch: true, query: state.authorTabSearch || "", emptyMsg: "Tidak ada publikasi cocok pada tab Google Scholar.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit) })}</div>`;
  } else if (activeTab === "wos") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title">🌐 Dokumen Web of Science (${(authorData.wos || []).length})</div>${renderPubList(authorData.wos, { emptyMsg: "Belum ada dokumen Web of Science untuk dosen ini.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit) })}</div>`;
  } else if (activeTab === "garuda") {
    const authorCtx = { name: p.name || "", display_name: p.display_name || p.name || "" };
    bodyHtml = `<div class="card"><div class="card-title">🦅 Artikel Garuda (${(authorData.garuda || []).length})</div>${renderPubList(authorData.garuda, { showSearch: true, query: state.authorTabSearch || "", emptyMsg: "Belum ada artikel Garuda tercatat.", authorContext: authorCtx, canReimburse: Boolean(state.canEdit) })}</div>`;
  } else if (activeTab === "book") {
    const books = authorData.books || [];
    const localBanner = state.hasLocalEdits && !state.isAdmin
      ? `<div class="alert-box warn" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
           <span>✏️ Perubahan buku tersimpan di browser ini. Unduh pengajuan untuk dikirim ke Admin LP2M.</span>
           <div style="display:flex;gap:6px;"><button class="btn btn-sm btn-gold" id="btn-download-submission">📤 Unduh Pengajuan Update (.json)</button><button class="btn btn-sm" id="btn-reset-local-edits">↩ Reset</button></div>
         </div>`
      : "";
    bodyHtml = `${localBanner}<div class="card"><div class="card-title">
      <span>📚 Daftar Buku &amp; Monograf (${books.length})</span>
      ${state.canEdit ? `<button class="btn btn-sm btn-primary" id="btn-add-book">➕ Tambah Buku</button>` : ""}
    </div>${
      books.length === 0
        ? `<div class="empty-mini">Belum ada data buku tercatat.</div>`
        : `<div class="pub-list">${books
            .map((b, idx) => {
              const bid = String(b.id || `books_${idx + 1}`);
              const link = safeHref(b.url);
              return `<div class="pub-item">
                <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
                  <div class="pub-title">${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)}</a>` : escapeHtml(b.title)}</div>
                  ${
                    state.canEdit
                      ? `<div style="display:flex;gap:5px;flex-shrink:0;">
                           <button class="btn btn-sm" data-edit-book="${escapeHtml(bid)}">✏️ Edit</button>
                           <button class="btn btn-sm btn-danger" data-del-book="${escapeHtml(bid)}">🗑️ Hapus</button>
                         </div>`
                      : ""
                  }
                </div>
                <div class="pub-meta">
                  ${b.category ? `<span>🏷️ ${escapeHtml(b.category)}</span>` : ""}
                  ${b.publisher ? `<span>🏢 ${escapeHtml(b.publisher)}</span>` : ""}
                  ${b.year ? `<span>📅 ${escapeHtml(b.year)}</span>` : ""}
                  ${b.isbn ? `<span>ISBN: ${escapeHtml(b.isbn)}</span>` : ""}
                  ${b.authors ? `<span>✍️ ${escapeHtml(b.authors)}</span>` : ""}
                </div>
              </div>`;
            })
            .join("")}</div>`
    }</div>`;
  } else if (activeTab === "ipr") {
    const iprs = authorData.iprs || [];
    const localBanner = state.hasLocalEdits && !state.isAdmin
      ? `<div class="alert-box warn" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
           <span>✏️ Perubahan HKI / data tersimpan di browser ini. Unduh pengajuan untuk dikirim ke Admin LP2M.</span>
           <div style="display:flex;gap:6px;"><button class="btn btn-sm btn-gold" id="btn-download-submission">📤 Unduh Pengajuan Update (.json)</button><button class="btn btn-sm" id="btn-reset-local-edits">↩ Reset</button></div>
         </div>`
      : "";
    bodyHtml = `${localBanner}<div class="card"><div class="card-title">
      <span>🛡️ Daftar HKI / Paten / Hak Cipta (${iprs.length})</span>
      ${state.canEdit ? `<button class="btn btn-sm btn-primary" id="btn-add-ipr">➕ Tambah HKI</button>` : ""}
    </div>${
      iprs.length === 0
        ? `<div class="empty-mini">Belum ada data HKI tercatat.</div>`
        : `<div class="pub-list">${iprs
            .map((ip, idx) => {
              const ipid = String(ip.id || `iprs_${idx + 1}`);
              const link = safeHref(ip.url);
              return `<div class="pub-item">
                <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
                  <div class="pub-title">${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ip.title)}</a>` : escapeHtml(ip.title)}</div>
                  ${
                    state.canEdit
                      ? `<div style="display:flex;gap:5px;flex-shrink:0;">
                           <button class="btn btn-sm" data-edit-ipr="${escapeHtml(ipid)}">✏️ Edit</button>
                           <button class="btn btn-sm btn-danger" data-del-ipr="${escapeHtml(ipid)}">🗑️ Hapus</button>
                         </div>`
                      : ""
                  }
                </div>
                <div class="pub-meta">
                  ${ip.ip_type ? `<span class="badge badge-blue">${escapeHtml(ip.ip_type)}</span>` : ""}
                  ${ip.application_number ? `<span>No. Permohonan: <b>${escapeHtml(ip.application_number)}</b></span>` : ""}
                  ${ip.year ? `<span>📅 ${escapeHtml(ip.year)}</span>` : ""}
                  ${ip.status ? `<span>Status: ${escapeHtml(ip.status)}</span>` : ""}
                  ${ip.institution ? `<span>🏛️ ${escapeHtml(ip.institution)}</span>` : ""}
                  ${ip.inventor ? `<span>👤 ${escapeHtml(ip.inventor)}</span>` : ""}
                </div>
              </div>`;
            })
            .join("")}</div>`
    }</div>`;
  }

  return heroHtml + tabsHtml + bodyHtml;
}
