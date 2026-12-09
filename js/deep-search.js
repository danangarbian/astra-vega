/**
 * Deep Search Publikasi & Live OpenAlex Deep Citation Inspector.
 */

import { renderBarChartSvg, renderCitationSparklineSvg } from "./charts.js";
import {
  escapeHtml,
  formatNum,
  formatSourceLabel,
  iconSvg,
  renderCitationsByYearBlock,
  renderLyraBadges,
  safeHref,
} from "./utils.js";

const OA_LIVE_PREFIX = "vega_oa_live_v1_";

function normTitle(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normDoi(s) {
  const clean = String(s ?? "")
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/[.,;)]+$/, "")
    .toLowerCase();
  return clean.startsWith("10.") ? clean : "";
}

export function getLiveCacheKey(pub) {
  const d = normDoi(pub?.doi);
  if (d) return `doi:${d}`;
  const tn = normTitle(pub?.title);
  return `ty:${tn}::${pub?.year || ""}`;
}

export function loadLiveOpenAlexCache(pub) {
  try {
    const raw = globalThis.localStorage?.getItem(`${OA_LIVE_PREFIX}${getLiveCacheKey(pub)}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLiveOpenAlexCache(pub, payload) {
  try {
    globalThis.localStorage?.setItem(`${OA_LIVE_PREFIX}${getLiveCacheKey(pub)}`, JSON.stringify(payload));
  } catch {
    // ignore quota/restricted storage
  }
}

export function applyLiveCacheToPub(pub) {
  const cached = loadLiveOpenAlexCache(pub);
  if (!cached) return pub;
  const mergedCby = { ...(pub.citations_by_year || {}) };
  let added = false;
  for (const [yr, cnt] of Object.entries(cached.counts_by_year || {})) {
    const n = Number(cnt || 0);
    if (n > 0 && (!mergedCby[yr] || Number(yr) >= 2025)) {
      if (n > Number(mergedCby[yr] || 0)) {
        mergedCby[yr] = n;
        added = true;
      }
    }
  }
  return {
    ...pub,
    citations_by_year: mergedCby,
    citations_by_year_source:
      pub.citations_by_year_source && added
        ? `${pub.citations_by_year_source}+openalex_live`
        : pub.citations_by_year_source || (Object.keys(mergedCby).length > 0 ? "openalex_live" : ""),
    openalex_id: pub.openalex_id || cached.openalex_id || "",
    cited_by_api_url: pub.cited_by_api_url || cached.cited_by_api_url || "",
    citations: Math.max(Number(pub.citations || 0), Number(cached.cited_by_count || 0)),
  };
}

export function sumRecentCitations(pub, years = ["2024", "2025", "2026"]) {
  const cby = pub?.citations_by_year || {};
  return years.reduce((acc, y) => acc + Number(cby[y] || 0), 0);
}

const NON_JOURNAL_PROCEEDING_RE =
  /\b(prosidings?|proceedings?|conferences?|konferensi|seminars?|symposiums?|symposia|workshops?|kongres|colloquium|icobits|isitia|iceeie|icodsa|icet|ambec)\b/i;
const NON_JOURNAL_BOOK_HKI_RE =
  /\b(buku|book|monograf|chapter|penerbit|publisher|press|pustaka|aksara|yayasan|kbm\s+indonesia|cipta\s+digital|hki|hak\s+cipta|paten|patent|kekayaan\s+intelektual|disertasi|thesis|skripsi|zenodo)\b/i;
const JOURNAL_VENUE_RE =
  /\b(jurnal|journal|transactions|letters|bulletin|magazine|annals|archives|review|reviews|riset|studies|informatics|computing|akuntansi|ekonomi|manajemen|pendidikan|fasilkom|pseudocode|specta|el\s+mal|ijsoc|veredas|cakrawala|ekuilnomi|progresif|jatisi|jutisi|jupeis|ristansi)\b/i;
const PERIODICAL_ISSUE_RE = /\d+\s*\(\d+\)|\bvol\.?\s*\d+|\bno\.?\s*\d+|\b\d+\/\d+\b/i;

export function getEffectiveSortYear(pub) {
  const raw = Number(pub?.year || 0);
  const maxValidYear = new Date().getFullYear() + 1;
  if (raw > 0 && raw <= maxValidYear) return raw;
  if (raw > maxValidYear) {
    const venue = String(pub?.venue || "");
    const parenMatch = venue.match(/\((\d{4})\)\s*$/);
    if (parenMatch) {
      const vy = Number(parenMatch[1]);
      if (vy >= 1980 && vy <= maxValidYear) return vy;
    }
    const allYears = [...venue.matchAll(/\b(19\d{2}|20\d{2})\b/g)]
      .map((m) => Number(m[1]))
      .filter((y) => y >= 1980 && y <= maxValidYear);
    if (allYears.length > 0) return allYears[allYears.length - 1];
    return 0;
  }
  return 0;
}

/**
 * Prioritas tipe publikasi untuk urutan default: 0 = Jurnal, 1 = Prosiding/Konferensi, 2 = Buku/HKI/Lainnya.
 */
export function getPublicationTypeRank(pub) {
  const explicitType = String(pub?.pub_type || pub?.type || pub?.kind || "").toLowerCase();
  if (explicitType) {
    if (/journal|jurnal/i.test(explicitType)) return 0;
    if (/proceeding|prosiding|conference|seminar/i.test(explicitType)) return 1;
    if (/book|buku|hki|patent|paten|ipr/i.test(explicitType)) return 2;
  }
  const venue = String(pub?.venue || "").trim();
  if (NON_JOURNAL_PROCEEDING_RE.test(venue)) return 1;
  if (NON_JOURNAL_BOOK_HKI_RE.test(venue)) return 2;
  const hasJournalMeta =
    Boolean(pub?.issn) ||
    /^Q[1-4]$/i.test(pub?.lyra_quartile || "") ||
    /^S(?:inta\s*)?[1-6]$/i.test(pub?.lyra_sinta_rank || "") ||
    Boolean(pub?.lyra_doaj) ||
    Boolean(pub?.lyra_diamond_oa);
  if (hasJournalMeta) return 0;
  if (venue && (JOURNAL_VENUE_RE.test(venue) || PERIODICAL_ISSUE_RE.test(venue))) return 0;
  return 2;
}

export function filterDeepPublications(pubs, filters = {}) {
  const q = String(filters.q || "").trim().toLowerCase();
  const quality = filters.quality || "all";
  const prodi = filters.prodi || "";
  const fakultas = filters.fakultas || "";
  const pubYear = filters.pubYear ? String(filters.pubYear) : "";
  const citedInYear = filters.citedInYear || "all";
  const minCites = Number(filters.minCitations || 0);
  const sort = filters.sort || "year_desc";
  const allowDiscontinued = filters.allowDiscontinued !== false;
  const discScopeKey = String(filters.discontinuedScopeAuthorKey || "");

  const filtered = (pubs || []).filter((rawPub) => {
    const p = rawPub;
    if (prodi && !(p.prodi_list || []).includes(prodi)) return false;
    if (fakultas && !(p.fakultas_list || []).includes(fakultas)) return false;
    if (pubYear && String(p.year || "") !== pubYear) return false;
    if (minCites > 0 && Number(p.citations || 0) < minCites) return false;

    if (quality === "scopus_q" && !/^Q[1-4]$/i.test(p.lyra_quartile || "")) return false;
    if (quality === "discontinued") {
      if (!allowDiscontinued || !p.lyra_discontinued_alert) return false;
      if (discScopeKey && !(p.author_keys || []).includes(discScopeKey)) return false;
    }
    if (quality === "sinta_s" && !/^S[1-6]$/i.test(p.lyra_sinta_rank || "")) return false;
    if (quality === "oa" && !p.lyra_doaj && !p.lyra_diamond_oa) return false;
    if (quality === "has_cby" && Object.keys(p.citations_by_year || {}).length === 0) return false;

    if (citedInYear !== "all") {
      const cby = p.citations_by_year || {};
      if (citedInYear === "le_2021") {
        const hasOld = Object.entries(cby).some(([y, v]) => Number(y) <= 2021 && Number(v || 0) > 0);
        if (!hasOld) return false;
      } else if (Number(cby[citedInYear] || 0) <= 0) {
        return false;
      }
    }

    if (q) {
      const hay = `${p.title || ""} ${(p.author_names || []).join(" ")} ${p.venue || ""} ${p.issn || ""} ${p.doi || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "cites_2024_2026") {
      return sumRecentCitations(b) - sumRecentCitations(a) || Number(b.citations || 0) - Number(a.citations || 0);
    }
    if (sort === "cites_desc") {
      return Number(b.citations || 0) - Number(a.citations || 0) || Number(b.year || 0) - Number(a.year || 0);
    }
    if (sort === "title_az") {
      return String(a.title || "").localeCompare(String(b.title || ""), "id");
    }
    // Default ("year_desc"): Tahun terbit terbaru -> Jurnal di atas Prosiding/Buku/HKI -> Sitasi tertinggi
    return (
      getEffectiveSortYear(b) - getEffectiveSortYear(a) ||
      getPublicationTypeRank(a) - getPublicationTypeRank(b) ||
      Number(b.citations || 0) - Number(a.citations || 0) ||
      String(a.title || "").localeCompare(String(b.title || ""), "id")
    );
  });

  return filtered;
}

export function aggregateYearlyCitations(pubs) {
  const agg = {};
  for (const p of pubs || []) {
    for (const [yr, cnt] of Object.entries(p.citations_by_year || {})) {
      const n = Number(cnt || 0);
      if (n > 0) {
        agg[yr] = (agg[yr] || 0) + n;
      }
    }
  }
  return Object.fromEntries(Object.entries(agg).sort((a, b) => Number(a[0]) - Number(b[0])));
}

export async function fetchLiveOpenAlexDetail(pub) {
  const cached = loadLiveOpenAlexCache(pub);
  if (cached && Array.isArray(cached.citing_works)) {
    return cached;
  }

  const select = "id,doi,title,publication_year,cited_by_count,counts_by_year,cited_by_api_url,open_access";
  const doi = normDoi(pub?.doi);
  let work = null;

  if (doi) {
    const resp = await fetch(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?select=${select}`
    );
    if (resp.ok) {
      work = await resp.json();
    }
  }

  if (!work) {
    const qTitle = String(pub?.title || "").trim().slice(0, 220);
    if (qTitle) {
      const resp = await fetch(
        `https://api.openalex.org/works?search=${encodeURIComponent(qTitle)}&per-page=3&select=${select}`
      );
      if (resp.ok) {
        const data = await resp.json();
        const targetNorm = normTitle(qTitle);
        const targetYr = pub?.year ? Number(pub.year) : null;
        work = (data.results || []).find((w) => {
          const wn = normTitle(w.title);
          const wy = w.publication_year ? Number(w.publication_year) : null;
          return wn === targetNorm && (!targetYr || !wy || Math.abs(targetYr - wy) <= 1);
        }) || null;
      }
    }
  }

  if (!work) {
    return {
      found: false,
      counts_by_year: pub?.citations_by_year || {},
      citing_works: [],
      message: "Artikel belum ditemukan di indeks OpenAlex (sering terjadi pada artikel lokal tanpa DOI).",
    };
  }

  const cby = {};
  for (const row of work.counts_by_year || []) {
    if (row.year && Number(row.cited_by_count || 0) > 0) {
      cby[String(row.year)] = Number(row.cited_by_count);
    }
  }

  let citingWorks = [];
  if (work.cited_by_api_url) {
    try {
      const cResp = await fetch(
        `${work.cited_by_api_url}&per-page=10&sort=publication_year:desc&select=id,doi,title,publication_year,authorships,primary_location`
      );
      if (cResp.ok) {
        const cJson = await cResp.json();
        citingWorks = (cJson.results || []).map((cw) => ({
          title: cw.title || "(Tanpa Judul)",
          year: cw.publication_year || "-",
          doi: normDoi(cw.doi),
          openalex_id: cw.id || "",
          first_author: cw.authorships?.[0]?.author?.display_name || "-",
          venue: cw.primary_location?.source?.display_name || "-",
        }));
      }
    } catch {
      citingWorks = [];
    }
  }

  const result = {
    found: true,
    openalex_id: work.id || "",
    doi: normDoi(work.doi) || doi,
    title: work.title || pub.title,
    publication_year: work.publication_year || pub.year,
    cited_by_count: Number(work.cited_by_count || 0),
    is_oa: Boolean(work.open_access?.is_oa),
    oa_status: work.open_access?.oa_status || "",
    counts_by_year: cby,
    cited_by_api_url: work.cited_by_api_url || "",
    citing_works: citingWorks,
    fetched_at: new Date().toISOString(),
  };
  saveLiveOpenAlexCache(pub, result);
  return result;
}

export function renderDeepSearchPage(allPubs, campusSummary, state) {
  const rawF = state.deepFilters || {};
  const f = {
    q: "",
    quality: "all",
    prodi: "",
    fakultas: "",
    pubYear: "",
    citedInYear: "all",
    minCitations: 0,
    sort: "year_desc",
    ...rawF,
  };
  if (!f.sort || f.sort === "citations_desc") f.sort = "year_desc";
  if (!f.quality) f.quality = "all";
  if (!f.citedInYear) f.citedInYear = "all";
  const isAdmin = Boolean(state.isAdmin);
  const ownKey = String(state.ownAuthorKey || "");
  const canFilterDisc = Boolean(state.isAuthenticated && (isAdmin || ownKey));
  if (!canFilterDisc && f.quality === "discontinued") {
    f.quality = "all";
  }
  const dist = campusSummary?.distributions || {};
  const prodis = Object.keys(dist.prodi || {}).sort();
  const fakultas = Object.keys(dist.fakultas || {}).sort();
  const years = [...new Set((allPubs || []).map((p) => p.year).filter(Boolean))].sort((a, b) => Number(b) - Number(a));

  const enrichedPubs = (allPubs || []).map(applyLiveCacheToPub);
  const filtered = filterDeepPublications(enrichedPubs, {
    ...f,
    allowDiscontinued: canFilterDisc,
    discontinuedScopeAuthorKey: isAdmin ? "" : ownKey,
  });
  const aggCby = aggregateYearlyCitations(filtered);
  const totalCites = filtered.reduce((acc, p) => acc + Number(p.citations || 0), 0);
  const withCbyCount = filtered.filter((p) => Object.keys(p.citations_by_year || {}).length > 0).length;

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(Math.max(1, Number(state.deepPage || 1)), totalPages);
  const slice = filtered.slice((curPage - 1) * pageSize, curPage * pageSize);

  const hasAdvancedFilter = Boolean(f.fakultas || (f.citedInYear && f.citedInYear !== "all") || Number(f.minCitations || 0) > 0);
  const hasAnyFilter = Boolean(
    String(f.q || "").trim() ||
    (f.quality && f.quality !== "all") ||
    f.prodi ||
    f.pubYear ||
    hasAdvancedFilter ||
    (f.sort && f.sort !== "year_desc")
  );

  return `
    <section class="filter-panel" aria-label="Pencarian dan Filter Publikasi">
      <div class="section-head-row" style="margin-bottom:14px;">
        <div>
          <h2 class="section-heading">${iconSvg("search", 17)} Pencarian Publikasi &amp; Sitasi</h2>
          <p class="section-subheading result-count" aria-live="polite">Menampilkan <strong>${formatNum(filtered.length)}</strong> dari <strong>${formatNum(enrichedPubs.length)}</strong> karya unik dosen ITB Asia Malang</p>
        </div>
        ${
          state.isAuthenticated
            ? `<button type="button" class="btn btn-sm btn-primary" id="btn-export-deep-xls">${iconSvg("download", 14)} Ekspor Hasil Filter (.xls)</button>`
            : `<span class="badge badge-slate">${iconSvg("lock", 13)} Login Dosen untuk Ekspor Excel</span>`
        }
      </div>

      <div class="search-row">
        <label class="sr-only" for="deep-q">Cari judul artikel, nama dosen, jurnal, ISSN, atau DOI</label>
        <input id="deep-q" class="search-input" type="search" aria-label="Cari judul artikel, nama dosen, jurnal, ISSN, atau DOI" placeholder="Cari judul artikel, nama dosen, jurnal, ISSN, atau DOI..." value="${escapeHtml(f.q)}" />
        ${
          hasAnyFilter
            ? `<button type="button" class="btn btn-outline" id="btn-reset-deep-inline">Reset</button>`
            : ""
        }
      </div>

      <div class="filter-grid">
        <label class="filter-field" for="deep-quality">
          <span>Indeks / Mutu</span>
          <select id="deep-quality">
            <option value="all" ${f.quality === "all" ? "selected" : ""}>Semua Indeks / Mutu</option>
            <option value="scopus_q" ${f.quality === "scopus_q" ? "selected" : ""}>Scopus Q1–Q4</option>
            ${canFilterDisc ? `<option value="discontinued" ${f.quality === "discontinued" ? "selected" : ""}>${isAdmin ? "Discontinued Alert" : "Discontinued Saya"}</option>` : ""}
            <option value="sinta_s" ${f.quality === "sinta_s" ? "selected" : ""}>SINTA S1–S6</option>
            <option value="oa" ${f.quality === "oa" ? "selected" : ""}>DOAJ / Diamond OA</option>
            <option value="has_cby" ${f.quality === "has_cby" ? "selected" : ""}>Punya Rincian Sitasi/Tahun</option>
          </select>
        </label>
        <label class="filter-field" for="deep-prodi">
          <span>Program Studi</span>
          <select id="deep-prodi">
            <option value="">Semua Prodi</option>
            ${prodis.map((p) => `<option value="${escapeHtml(p)}" ${f.prodi === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
          </select>
        </label>
        <label class="filter-field" for="deep-pubyear">
          <span>Tahun Terbit</span>
          <select id="deep-pubyear">
            <option value="">Semua Tahun Terbit</option>
            ${years.map((y) => `<option value="${escapeHtml(y)}" ${String(f.pubYear) === String(y) ? "selected" : ""}>${escapeHtml(y)}</option>`).join("")}
          </select>
        </label>
        <label class="filter-field" for="deep-sort">
          <span>Urutkan</span>
          <select id="deep-sort">
            <option value="year_desc" ${f.sort === "year_desc" ? "selected" : ""}>Terbit Terbaru (Jurnal)</option>
            <option value="cites_desc" ${f.sort === "cites_desc" ? "selected" : ""}>Sitasi Tertinggi</option>
            <option value="cites_2024_2026" ${f.sort === "cites_2024_2026" ? "selected" : ""}>Sitasi 2024–2026</option>
            <option value="title_az" ${f.sort === "title_az" ? "selected" : ""}>Judul A–Z</option>
          </select>
        </label>
      </div>

      <details class="disclosure-panel filter-advanced" ${hasAdvancedFilter ? "open" : ""}>
        <summary>Filter Lanjutan (Fakultas, Tahun Disitasi, Min. Sitasi)</summary>
        <div class="filter-grid filter-grid-3">
          <label class="filter-field" for="deep-fakultas">
            <span>Fakultas</span>
            <select id="deep-fakultas">
              <option value="">Semua Fakultas</option>
              ${fakultas.map((fk) => `<option value="${escapeHtml(fk)}" ${f.fakultas === fk ? "selected" : ""}>${escapeHtml(fk)}</option>`).join("")}
            </select>
          </label>
          <label class="filter-field" for="deep-citedyear">
            <span>Tahun Disitasi</span>
            <select id="deep-citedyear">
              <option value="all" ${f.citedInYear === "all" ? "selected" : ""}>Semua Tahun</option>
              <option value="2026" ${f.citedInYear === "2026" ? "selected" : ""}>Disitasi di 2026</option>
              <option value="2025" ${f.citedInYear === "2025" ? "selected" : ""}>Disitasi di 2025</option>
              <option value="2024" ${f.citedInYear === "2024" ? "selected" : ""}>Disitasi di 2024</option>
              <option value="2023" ${f.citedInYear === "2023" ? "selected" : ""}>Disitasi di 2023</option>
              <option value="2022" ${f.citedInYear === "2022" ? "selected" : ""}>Disitasi di 2022</option>
              <option value="le_2021" ${f.citedInYear === "le_2021" ? "selected" : ""}>Disitasi &le; 2021</option>
            </select>
          </label>
          <label class="filter-field" for="deep-mincites">
            <span>Min. Sitasi</span>
            <input id="deep-mincites" class="input" type="number" min="0" placeholder="Contoh: 5" value="${Number(f.minCitations || 0) > 0 ? Number(f.minCitations) : ""}" />
          </label>
        </div>
      </details>
    </section>

    <div class="charts-two-col" style="margin-bottom:20px;">
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("chart", 16)} Ringkasan Hasil Pencarian Aktif</span></div>
        <div class="summary-metrics-strip summary-metrics-3">
          <div class="summary-metric-cell"><span class="summary-metric-lbl">Artikel Cocok</span><strong class="summary-metric-val">${formatNum(filtered.length)}</strong><span class="summary-metric-sub">Halaman ${curPage} / ${totalPages}</span></div>
          <div class="summary-metric-cell"><span class="summary-metric-lbl">Total Sitasi Agregat</span><strong class="summary-metric-val">${formatNum(totalCites)}</strong><span class="summary-metric-sub">Dari karya hasil filter</span></div>
          <div class="summary-metric-cell"><span class="summary-metric-lbl">Punya Sitasi/Tahun</span><strong class="summary-metric-val">${formatNum(withCbyCount)}</strong><span class="summary-metric-sub">LP2M DB &amp; OpenAlex</span></div>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><span class="card-title-text">${iconSvg("trend", 16)} Tren Sitasi per Tahun (Hasil Filter Aktif)</span></div>
        ${renderBarChartSvg(aggCby, { width: 460, height: 155, unitLabel: "sitasi" })}
      </div>
    </div>

    <div class="card">
      ${
        slice.length === 0
          ? `<div class="empty-mini">
               <div>Tidak ada publikasi yang cocok dengan kriteria pencarian saat ini. Ubah kata kunci atau setel ulang filter.</div>
               <button type="button" class="btn btn-sm btn-primary" id="btn-reset-deep-filter">${iconSvg("reset", 14)} Reset Filter Pencarian</button>
             </div>`
          : `<div class="pub-list">
              ${slice
                .map((p) => {
                  const link = safeHref(p.url) || safeHref(p.scholar_url);
                  const doiHref = p.doi ? safeHref(`https://doi.org/${p.doi}`) : null;
                  const authorsHtml = (p.author_keys || [])
                    .map((ak, i) => `<button type="button" class="link-chip" data-open-author="${escapeHtml(ak)}">${escapeHtml((p.author_names || [])[i] || ak)}</button>`)
                    .join(" ");
                  const spark = renderCitationSparklineSvg(p.citations_by_year);
                  const canSeePubDisc = Boolean(state.isAuthenticated && (isAdmin || (ownKey && (p.author_keys || []).includes(ownKey))));
                  const lyraBadgesHtml = renderLyraBadges(p, { showDiscontinued: canSeePubDisc });
                  return `
                    <article class="pub-item ${canSeePubDisc && p.lyra_discontinued_alert ? "disc" : ""}">
                      <div class="pub-title">
                        ${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.title)}</a>` : escapeHtml(p.title)}
                      </div>
                      <div class="pub-meta">
                        <span>${iconSvg("user", 13)} ${authorsHtml}</span>
                        ${p.venue ? `<span>${iconSvg("book", 13)} ${escapeHtml(p.venue)}</span>` : ""}
                        ${p.year ? `<span>${iconSvg("calendar", 13)} ${escapeHtml(p.year)}</span>` : ""}
                        <span><b>${Number(p.citations || 0)}</b> sitasi</span>
                        ${p.lyra_issn ? `<span>ISSN ${escapeHtml(p.lyra_issn)}</span>` : ""}
                        ${doiHref ? `<a href="${escapeHtml(doiHref)}" target="_blank" rel="noopener noreferrer">DOI: ${escapeHtml(p.doi)}</a>` : ""}
                      </div>
                      ${lyraBadgesHtml ? `<div class="pub-badges" style="margin-bottom:6px;">${lyraBadgesHtml}</div>` : ""}
                      ${renderCitationsByYearBlock(p, spark, p.id, { articleHref: link, doiHref })}
                    </article>
                  `;
                })
                .join("")}
            </div>`
      }
      <div class="pagination-row">
        <button type="button" class="btn btn-sm" id="btn-deep-prev" ${curPage <= 1 ? "disabled" : ""}>← Sebelumnya</button>
        <span>Halaman <b>${curPage}</b> dari <b>${totalPages}</b> (${filtered.length} artikel)</span>
        <button type="button" class="btn btn-sm" id="btn-deep-next" ${curPage >= totalPages ? "disabled" : ""}>Berikutnya →</button>
      </div>
    </div>
  `;
}

export function renderDeepModalContent(pub, detail) {
  const mergedCby = { ...(pub.citations_by_year || {}) };
  for (const [yr, cnt] of Object.entries(detail?.counts_by_year || {})) {
    const n = Number(cnt || 0);
    if (n > 0 && (!mergedCby[yr] || Number(yr) >= 2025)) {
      mergedCby[yr] = Math.max(Number(mergedCby[yr] || 0), n);
    }
  }
  const doi = detail?.doi || pub?.doi || "";
  const doiUrl = doi ? safeHref(`https://doi.org/${doi}`) : null;
  const oaUrl = safeHref(detail?.openalex_id || pub?.openalex_id || "");
  const citing = detail?.citing_works || [];
  const srcLabel = formatSourceLabel(pub?.citations_by_year_source || (detail?.found ? "openalex_live" : ""));

  return `
    <div style="margin-bottom:10px;">
      <div style="font-weight:800;font-size:15px;color:#0f172a;margin-bottom:4px;">${escapeHtml(pub.title)}</div>
      <div style="font-size:12.5px;color:#475569;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
        <span>${iconSvg("book", 14)} ${escapeHtml(pub.venue || "-")}</span>
        <span>${iconSvg("calendar", 14)} ${escapeHtml(pub.year || "-")}</span>
        <span>Total Sitasi: <b>${Math.max(Number(pub.citations || 0), Number(detail?.cited_by_count || 0))}</b></span>
        ${srcLabel ? `<span class="badge badge-teal">${escapeHtml(srcLabel)}</span>` : ""}
        ${detail?.is_oa ? `<span class="badge badge-green">Open Access (${escapeHtml(detail.oa_status || "OA")})</span>` : ""}
      </div>
      <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;font-size:12.5px;">
        ${doiUrl ? `<a class="btn btn-sm" href="${escapeHtml(doiUrl)}" target="_blank" rel="noopener noreferrer">DOI: ${escapeHtml(doi)} <span aria-hidden="true">↗</span></a>` : ""}
        ${oaUrl ? `<a class="btn btn-sm" href="${escapeHtml(oaUrl)}" target="_blank" rel="noopener noreferrer">OpenAlex Work <span aria-hidden="true">↗</span></a>` : ""}
      </div>
    </div>

    ${detail && detail.found === false ? `<div class="alert-box info" role="status">${escapeHtml(detail.message)}</div>` : ""}

    <div class="deep-modal-section">
      <div class="card-title" style="margin-bottom:8px;"><span class="card-title-text">${iconSvg("chart", 15)} Grafik Sitasi per Tahun</span></div>
      ${renderBarChartSvg(mergedCby, { width: 520, height: 175, unitLabel: "sitasi" })}
    </div>

    <div class="deep-modal-section" style="margin-bottom:0;border-bottom:none;padding-bottom:0;">
      <div class="card-title" style="margin-bottom:8px;"><span class="card-title-text">${iconSvg("book", 15)} Artikel Penyitasi Terbaru (Maks. 10)</span></div>
      ${
        citing.length === 0
          ? `<div class="empty-mini">Belum ada daftar artikel penyitasi dari OpenAlex untuk karya ini.</div>`
          : `<div class="pub-list">${citing
              .map((cw) => {
                const cLink = safeHref(cw.doi ? `https://doi.org/${cw.doi}` : cw.openalex_id);
                return `<div class="pub-item" style="padding:8px 10px;">
                  <div class="pub-title" style="font-size:13px;">${cLink ? `<a href="${escapeHtml(cLink)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cw.title)}</a>` : escapeHtml(cw.title)}</div>
                  <div class="pub-meta" style="margin-bottom:0;">
                    <span>${iconSvg("user", 13)} ${escapeHtml(cw.first_author)}</span>
                    <span>${iconSvg("book", 13)} ${escapeHtml(cw.venue)}</span>
                    <span>${iconSvg("calendar", 13)} ${escapeHtml(cw.year)}</span>
                  </div>
                </div>`;
              })
              .join("")}</div>`
      }
    </div>
  `;
}
