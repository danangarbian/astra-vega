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
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#0b132b"/><circle cx="48" cy="48" r="45" fill="none" stroke="#e5b84b" stroke-width="3"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#e5b84b" font-family="Segoe UI,Arial,sans-serif" font-weight="700" font-size="32">${init}</text></svg>`;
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

export function formatIdr(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return "-";
  return "Rp " + Math.round(num).toLocaleString("id-ID");
}

export function renderLyraBadges(pub) {
  const badges = [];
  const q = pub.lyra_quartile || pub.quartile_sinta || "";
  if (q && q !== "-") {
    const cls = q === "Q1" ? "badge-green" : q === "Q2" ? "badge-blue" : q === "Q3" ? "badge-gold" : "badge-slate";
    badges.push(`<span class="badge ${cls}">${escapeHtml(q)}</span>`);
  }
  const sr = pub.lyra_sinta_rank || pub.sinta_accred || "";
  if (sr) {
    badges.push(`<span class="badge badge-teal">${escapeHtml(sr)}</span>`);
  }
  if (pub.lyra_discontinued_alert || String(pub.lyra_scopus_status).toLowerCase() === "discontinued") {
    badges.push(`<span class="badge badge-red">⚠️ Discontinued</span>`);
  } else if (String(pub.lyra_scopus_status).toLowerCase() === "active") {
    badges.push(`<span class="badge badge-green">✓ Scopus Active</span>`);
  }
  if (pub.lyra_doaj) {
    badges.push(`<span class="badge badge-blue">DOAJ</span>`);
  }
  if (pub.lyra_diamond_oa) {
    badges.push(`<span class="badge badge-purple">💎 Diamond OA</span>`);
  }
  if (pub.lyra_issn) {
    badges.push(`<span class="badge badge-slate">ISSN ${escapeHtml(pub.lyra_issn)}</span>`);
  }
  for (const src of pub.sources || []) {
    if (src === "vega_extension") {
      badges.push(`<span class="badge badge-gold">✓ VEGA Extension</span>`);
    }
  }
  return badges.join(" ");
}

export function formatSourceLabel(src) {
  if (src === "lppm_db+openalex") return "✓ LP2M + OpenAlex";
  if (src === "lppm_db") return "✓ LP2M DB";
  if (src === "openalex") return "✓ OpenAlex";
  if (src === "openalex_live") return "✓ OpenAlex Live";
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
        <button type="button" class="btn btn-sm btn-gold" data-cite-pub='${citePayload}'>📋 Sitasi</button>
        <button type="button" class="btn btn-sm" data-deep-check='${checkPayload}'>🔍 Deep Check Live (OpenAlex)</button>
        ${opts?.canReimburse ? `<button type="button" class="btn btn-sm btn-primary" data-reimburse-pub='${reimbursePayload}'>💰 Ajukan Reimburse</button>` : ""}
        ${directHref ? `<a class="btn btn-sm" href="${escapeHtml(directHref)}" target="_blank" rel="noopener noreferrer">🔗 ${doiHref ? "Buka DOI" : "Buka Artikel"}</a>` : ""}
      </div>
    </div>
  `;
}
