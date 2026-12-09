/**
 * Shared XSS-safe rendering utilities and badge builders for VEGA Web.
 */

export function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHref(url) {
  const s = String(url ?? "").trim();
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function initialsFromName(name) {
  const parts = String(name || "DA")
    .replace(/^(?:prof\.?|dr\.?|ir\.?|drs\.?|dra\.?)\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "VA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function avatarFallbackDataUri(name) {
  const init = initialsFromName(name).replace(/[^A-Z0-9]/g, "") || "VA";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#edf2fa"/><circle cx="48" cy="48" r="46" fill="none" stroke="#c9d8ee" stroke-width="2"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#1b3b6f" font-family="Plus Jakarta Sans,Segoe UI,Arial,sans-serif" font-weight="700" font-size="32">${init}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function formatNum(val, decimals = 0) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return "0";
  return num.toLocaleString("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function iconSvg(name, size = 16) {
  const s = Number(size) || 16;
  const map = {
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    award: '<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><line x1="8" y1="6" x2="8" y2="6.01"/><line x1="16" y1="6" x2="16" y2="6.01"/><line x1="8" y1="10" x2="8" y2="10.01"/><line x1="16" y1="10" x2="16" y2="10.01"/><line x1="8" y1="14" x2="8" y2="14.01"/><line x1="16" y1="14" x2="16" y2="14.01"/>',
    calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="10" y2="10"/><line x1="14" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="10" y2="14"/><line x1="14" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    chart: '<rect x="3" y="12" width="4" height="9"/><rect x="10" y="7" width="4" height="14"/><rect x="17" y="3" width="4" height="18"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>',
    cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    puzzle: '<path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    reset: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.04 1.4 1.15H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    trend: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    wallet: '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  };
  const body = map[name] || map.info;
  return `<svg class="vega-ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function formatIdr(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return "-";
  return "Rp" + Math.round(num).toLocaleString("id-ID");
}

export function renderLyraBadges(pub, { showDiscontinued = true } = {}) {
  const badges = [];
  const isDisc = Boolean(pub.lyra_discontinued_alert || String(pub.lyra_scopus_status).toLowerCase() === "discontinued");
  if (showDiscontinued && isDisc) {
    badges.push(`<span class="badge badge-red">${iconSvg("alert", 13)} Discontinued</span>`);
  } else if (!isDisc && String(pub.lyra_scopus_status).toLowerCase() === "active") {
    badges.push(`<span class="badge badge-green">${iconSvg("check", 13)} Scopus Aktif</span>`);
  }
  const q = pub.lyra_quartile || pub.quartile_sinta || "";
  if (q && q !== "-") {
    const cls = q === "Q1" ? "badge-green" : q === "Q2" ? "badge-blue" : q === "Q3" ? "badge-gold" : "badge-slate";
    badges.push(`<span class="badge ${cls}">${escapeHtml(q)}</span>`);
  }
  const sr = pub.lyra_sinta_rank || pub.sinta_accred || "";
  if (sr && badges.length < 3) {
    badges.push(`<span class="badge badge-teal">${escapeHtml(sr)}</span>`);
  }
  if (pub.lyra_diamond_oa && badges.length < 4) {
    badges.push(`<span class="badge badge-purple">Diamond OA</span>`);
  } else if (pub.lyra_doaj && badges.length < 4) {
    badges.push(`<span class="badge badge-blue">DOAJ</span>`);
  }
  if ((pub.sources || []).includes("vega_extension") && badges.length < 4) {
    badges.push(`<span class="badge badge-gold">VEGA Extension</span>`);
  }
  return badges.slice(0, 4).join(" ");
}

export function formatSourceLabel(src) {
  if (src === "lppm_db+openalex") return "LP2M + OpenAlex";
  if (src === "lppm_db") return "LP2M DB";
  if (src === "openalex") return "OpenAlex";
  if (src === "openalex_live") return "OpenAlex Live";
  return "";
}

export function renderCitationsByYearBlock(pub, sparklineHtml = "", pubLookupKey = "", opts = {}) {
  const cby = pub?.citations_by_year || {};
  const entries = Object.entries(cby)
    .filter(([y, v]) => /^\d{4}$/.test(String(y)) && Number(v || 0) > 0)
    .sort((a, b) => Number(a[0]) - Number(b[0]));

  const srcLbl = formatSourceLabel(pub?.citations_by_year_source || "");
  const pillsHtml = entries
    .slice(-8)
    .map(([y, v]) => `<span class="cby-pill">${escapeHtml(y)}: <b>${Number(v)}</b></span>`)
    .join("");

  const checkPayload = escapeHtml(
    JSON.stringify({
      id: pub?.id || pubLookupKey || "",
      title: pub?.title || "",
      doi: pub?.doi || "",
      year: pub?.year || "",
      venue: pub?.venue || "",
      citations: Number(pub?.citations || 0),
      citations_by_year: cby,
      citations_by_year_source: pub?.citations_by_year_source || "",
      openalex_id: pub?.openalex_id || "",
      cited_by_api_url: pub?.cited_by_api_url || "",
    })
  );

  const citePayload = escapeHtml(
    JSON.stringify({
      id: pub?.id || pubLookupKey || "",
      title: pub?.title || "",
      authors: pub?.authors || "",
      author_names: Array.isArray(pub?.author_names) ? pub.author_names : [],
      author_context: opts?.authorContext || null,
      venue: pub?.venue || "",
      lyra_journal_title: pub?.lyra_journal_title || "",
      year: pub?.year || "",
      doi: pub?.doi || "",
      url: pub?.url || "",
      scholar_url: pub?.scholar_url || "",
      google_scholar_url: pub?.google_scholar_url || "",
      lyra_url: pub?.lyra_url || "",
    })
  );

  const articleHref = safeHref(opts?.articleHref || pub?.url || pub?.scholar_url || pub?.google_scholar_url || pub?.lyra_url);
  const doiHref = opts?.doiHref ? safeHref(opts.doiHref) : (pub?.doi ? safeHref(`https://doi.org/${pub.doi}`) : null);
  const directHref = doiHref || articleHref;

  const reimbursePayload = opts?.canReimburse
    ? escapeHtml(
        JSON.stringify({
          title: pub?.title || "",
          year: pub?.year || "",
          venue: pub?.venue || "",
          lyra_journal_title: pub?.lyra_journal_title || "",
          doi: pub?.doi || "",
          url: pub?.url || "",
          google_scholar_url: pub?.google_scholar_url || "",
          publisher: pub?.publisher || "",
          open_access: pub?.open_access,
          type_label: pub?.type_label || "",
          rank_label: pub?.rank_label || "",
          lyra_matched: Boolean(pub?.lyra_matched),
          lyra_quartile: pub?.lyra_quartile || "",
          quartile_sinta: pub?.quartile_sinta || "",
          lyra_sinta_rank: pub?.lyra_sinta_rank || "",
          sinta_accred: pub?.sinta_accred || "",
          lyra_scopus_status: pub?.lyra_scopus_status || "",
          lyra_discontinued_alert: Boolean(pub?.lyra_discontinued_alert),
          lyra_issn: pub?.lyra_issn || pub?.issn || "",
        })
      )
    : "";

  return `
    <div class="cby-row">
      ${
        entries.length > 0
          ? `<div class="cby-strip">
               ${sparklineHtml}
               <div class="cby-pills">${pillsHtml}</div>
               ${srcLbl ? `<span class="badge badge-teal">${escapeHtml(srcLbl)}</span>` : ""}
             </div>`
          : `<span class="cby-none">Rincian sitasi/tahun belum tersedia</span>`
      }
      <div class="cby-actions">
        <button type="button" class="btn btn-sm btn-gold" data-cite-pub='${citePayload}'>${iconSvg("clipboard", 14)} Sitasi</button>
        <button type="button" class="btn btn-sm" data-deep-check='${checkPayload}'>${iconSvg("search", 14)} Cek Sitasi Live</button>
        ${opts?.canReimburse ? `<button type="button" class="btn btn-sm btn-primary" data-reimburse-pub='${reimbursePayload}'>${iconSvg("wallet", 14)} Ajukan Reimburse</button>` : ""}
        ${directHref ? `<a class="btn btn-sm" href="${escapeHtml(directHref)}" target="_blank" rel="noopener noreferrer">${iconSvg("link", 14)} ${doiHref ? "Buka DOI" : "Buka Artikel"}</a>` : ""}
      </div>
    </div>
  `;
}
