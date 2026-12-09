/**
 * VEGA Web Exporters:
 * 1. Anti-formula-injection Excel XML (.xls) for Author Publications, 84-Lecturer Campus Recap, & Discontinued Audit
 * 2. JSON ASTRA Ingest (POST /api/v1/publications/ingest schema)
 * 3. Snapshot Author JSON (for updating repository data after VEGA Extension import)
 */

export function sanitizeExcelCell(val) {
  const str = String(val ?? "");
  return /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
}

export function escapeXml(val) {
  return String(val ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function safeExportUrl(url) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

function wrapExcelHtml(title, subtitle, summaryRowsHtml, headers, bodyRowsHtml) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"
      xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <title>${escapeXml(title)}</title>
  <style type="text/css">
    body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; color: #0f172a; margin: 18px; }
    h1 { font-size: 14.5pt; color: #0b132b; margin: 0 0 4px 0; }
    .subtitle { font-size: 10pt; color: #475569; margin-bottom: 12px; }
    table.summary { margin-bottom: 14px; border-collapse: collapse; }
    table.summary td { padding: 3px 12px 3px 0; font-size: 10pt; }
    table.data { border-collapse: collapse; width: 100%; border: 1px solid #cbd5e1; }
    table.data th { background-color: #0b132b; color: #e5b84b; font-weight: bold; font-size: 9.5pt; border: 1px solid #334155; padding: 7px 9px; text-align: left; }
    table.data td { border: 1px solid #cbd5e1; padding: 5px 8px; font-size: 9.5pt; vertical-align: top; }
  </style>
</head>
<body>
  <h1>${escapeXml(title)}</h1>
  <div class="subtitle">${escapeXml(subtitle)}</div>
  ${summaryRowsHtml ? `<table class="summary">${summaryRowsHtml}</table>` : ""}
  <table class="data">
    <thead><tr>${headers.map((h) => `<th>${escapeXml(h)}</th>`).join("")}</tr></thead>
    <tbody>${bodyRowsHtml}</tbody>
  </table>
</body>
</html>`;
}

export function buildAuthorExcelXml(authorData, { showDiscontinued = true } = {}) {
  const p = authorData?.profile || {};
  const pubs = Array.isArray(authorData?.publications_merged) ? authorData.publications_merged : [];
  const sc = authorData?.dashboard?.scores || {};
  const headers = [
    "No", "Judul Artikel", "Penulis", "Nama Jurnal / Venue", "DOI",
    "Tahun Terbit", "Sitasi", "Peringkat SINTA", "Kuartil Scopus",
    "Status DOAJ", "Diamond OA", "URL Sumber", "URL Google Scholar",
    "ISSN / E-ISSN", "Status Scopus (LYRA)", "Sumber Data",
  ];

  const bodyRows = pubs
    .map((pub, idx) => {
      const sintaRank = pub.lyra_sinta_rank || pub.sinta_accred || "-";
      const quartile = pub.lyra_quartile || pub.quartile_sinta || "-";
      const isActuallyDisc = Boolean(pub.lyra_discontinued_alert || String(pub.lyra_scopus_status).toLowerCase() === "discontinued");
      const disc = Boolean(showDiscontinued && isActuallyDisc);
      const scStatus = disc
        ? "Discontinued"
        : isActuallyDisc
          ? "-"
          : pub.lyra_scopus_status || (quartile && quartile !== "-" ? "Active" : "-");
      const stStyle = disc
        ? 'style="background-color:#dc2626;color:#ffffff;font-weight:bold;"'
        : scStatus === "Active"
          ? 'style="background-color:#dcfce7;color:#166534;font-weight:bold;"'
          : "";
      const srcUrl = safeExportUrl(pub.url || pub.lyra_url);
      const gsUrl = safeExportUrl(pub.google_scholar_url);

      return `<tr>
        <td align="center">${idx + 1}</td>
        <td><b>${escapeXml(sanitizeExcelCell(pub.title))}</b></td>
        <td>${escapeXml(sanitizeExcelCell(pub.authors || p.display_name || ""))}</td>
        <td>${escapeXml(sanitizeExcelCell(pub.venue || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(pub.doi || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(pub.year || "-"))}</td>
        <td align="right">${Number(pub.citations || 0)}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(sintaRank))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(quartile))}</td>
        <td align="center">${pub.lyra_doaj ? "Ya" : "Tidak"}</td>
        <td align="center">${pub.lyra_diamond_oa ? "Ya" : "Tidak"}</td>
        <td>${srcUrl ? `<a href="${escapeXml(srcUrl)}">${escapeXml(srcUrl)}</a>` : "-"}</td>
        <td>${gsUrl ? `<a href="${escapeXml(gsUrl)}">${escapeXml(gsUrl)}</a>` : "-"}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(pub.lyra_issn || "-"))}</td>
        <td align="center" ${stStyle}>${escapeXml(sanitizeExcelCell(scStatus))}</td>
        <td>${escapeXml(sanitizeExcelCell((pub.sources || []).join(", ")))}</td>
      </tr>`;
    })
    .join("\n");

  const summary = `
    <tr><td><b>Nama Dosen:</b></td><td>${escapeXml(sanitizeExcelCell(p.display_name || p.name))}</td><td><b>SINTA ID / NIDN:</b></td><td>${escapeXml(sanitizeExcelCell(`${p.sinta_id || "-"} / ${p.nidn || "-"}`))}</td></tr>
    <tr><td><b>Prodi / Fakultas:</b></td><td>${escapeXml(sanitizeExcelCell(`${p.prodi || "-"} (${p.fakultas || "-"})`))}</td><td><b>SINTA Score (3Yr / Overall):</b></td><td>${Number(sc.sinta_score_3yr || 0)} / ${Number(sc.sinta_score_overall || 0)}</td></tr>
  `;

  return wrapExcelHtml(
    "VEGA WEB — LAPORAN VERIFIKASI PUBLIKASI DOSEN (ASTRA ECOSYSTEM)",
    `Diekspor pada ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
    summary,
    headers,
    bodyRows
  );
}

export function buildCampusExcelXml(authorsIndex, campusSummary = {}, { isAdmin = true, ownAuthorKey = "" } = {}) {
  const list = Array.isArray(authorsIndex) ? authorsIndex : [];
  const headers = [
    "Rank 3Yr", "Nama & Gelar", "Prodi", "Fakultas", "Jabatan Fungsional",
    "Pendidikan", "SINTA ID", "NIDN", "SINTA Score 3Yr", "SINTA Score Overall",
    "Scopus Docs", "H-Index Scopus", "Garuda Docs", "GS Docs", "H-Index GS",
    "Buku", "HKI", "Penelitian", "PkM", "Discontinued Alerts",
  ];
  let ownDiscVal = 0;
  const bodyRows = list
    .map((a) => {
      const c = a.counts || {};
      const rawDisc = Number(c.discontinued_alerts || 0);
      const canSeeRow = Boolean(isAdmin || (ownAuthorKey && (a.key === ownAuthorKey || (a.sinta_id && a.sinta_id === ownAuthorKey))));
      if (canSeeRow && !isAdmin) ownDiscVal = rawDisc;
      const discCell = canSeeRow ? String(rawDisc) : "-";
      const discStyle = canSeeRow && rawDisc > 0 ? 'style="background-color:#fee2e2;color:#b91c1c;font-weight:bold;"' : "";
      return `<tr>
        <td align="center">${Number(a.affil_rank_3yr || 0)}</td>
        <td><b>${escapeXml(sanitizeExcelCell(a.display_name || a.name))}</b></td>
        <td>${escapeXml(sanitizeExcelCell(a.prodi))}</td>
        <td>${escapeXml(sanitizeExcelCell(a.fakultas))}</td>
        <td>${escapeXml(sanitizeExcelCell(a.jabfung))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(a.pendidikan))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(a.sinta_id || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(a.nidn || "-"))}</td>
        <td align="right">${Number(a.sinta_score_3yr || 0)}</td>
        <td align="right">${Number(a.sinta_score_overall || 0)}</td>
        <td align="right">${Number(c.scopus || 0)}</td>
        <td align="right">${Number(a.h_index_scopus || 0)}</td>
        <td align="right">${Number(c.garuda || 0)}</td>
        <td align="right">${Number(c.gs || 0)}</td>
        <td align="right">${Number(a.h_index_gs || 0)}</td>
        <td align="right">${Number(c.books || 0)}</td>
        <td align="right">${Number(c.iprs || 0)}</td>
        <td align="right">${Number(c.researches || 0)}</td>
        <td align="right">${Number(c.services || 0)}</td>
        <td align="right" ${discStyle}>${discCell}</td>
      </tr>`;
    })
    .join("\n");

  const totals = campusSummary?.totals || {};
  const summaryDiscLabel = isAdmin ? "Peringatan Discontinued:" : "Discontinued Saya:";
  const summaryDiscValue = isAdmin ? String(Number(totals.discontinued_alerts || 0)) : (ownAuthorKey ? String(ownDiscVal) : "-");
  const summary = `
    <tr><td><b>Institusi:</b></td><td>Institut Teknologi dan Bisnis Asia Malang (072023)</td><td><b>Total Dosen:</b></td><td>${list.length} Dosen</td></tr>
    <tr><td><b>Publikasi Terdeduplikasi:</b></td><td>${Number(totals.merged_publications || 0)}</td><td><b>${summaryDiscLabel}</b></td><td>${summaryDiscValue}</td></tr>
  `;
  return wrapExcelHtml(
    "VEGA WEB — REKAPITULASI PUBLIKASI & SKOR SINTA DOSEN ITB ASIA MALANG",
    `Diekspor pada ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
    summary,
    headers,
    bodyRows
  );
}

export function buildDiscontinuedExcelXml(alerts) {
  const list = Array.isArray(alerts) ? alerts : [];
  const headers = ["No", "Nama Dosen", "Prodi", "SINTA ID", "Judul Publikasi", "Nama Jurnal / Venue", "ISSN", "Tahun", "Tautan LYRA"];
  const bodyRows = list
    .map((item, idx) => {
      const lUrl = safeExportUrl(item.lyra_url);
      return `<tr>
        <td align="center">${idx + 1}</td>
        <td><b>${escapeXml(sanitizeExcelCell(item.author_name))}</b></td>
        <td>${escapeXml(sanitizeExcelCell(item.prodi))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(item.sinta_id || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(item.title))}</td>
        <td>${escapeXml(sanitizeExcelCell(item.venue))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(item.lyra_issn || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(item.year || "-"))}</td>
        <td>${lUrl ? `<a href="${escapeXml(lUrl)}">${escapeXml(lUrl)}</a>` : "-"}</td>
      </tr>`;
    })
    .join("\n");
  return wrapExcelHtml(
    "VEGA WEB — AUDIT JURNAL SCOPUS DISCONTINUED (LYRA CROSS-CHECK)",
    `Total Temuan: ${list.length} publikasi | Diekspor ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
    "",
    headers,
    bodyRows
  );
}

export function buildDeepSearchExcelXml(pubs, { isAdmin = true, ownAuthorKey = "" } = {}) {
  const list = Array.isArray(pubs) ? pubs : [];
  const headers = [
    "No", "Judul Publikasi", "Penulis (ITB Asia)", "Prodi", "Jurnal / Venue",
    "Tahun Terbit", "DOI", "ISSN", "Total Sitasi",
    "Sitasi 2022", "Sitasi 2023", "Sitasi 2024", "Sitasi 2025", "Sitasi 2026",
    "Sumber Sitasi/Thn", "Kuartil Scopus", "SINTA Rank", "Status Scopus (LYRA)",
  ];
  const bodyRows = list
    .map((p, idx) => {
      const cby = p.citations_by_year || {};
      const canSeeDisc = Boolean(isAdmin || (ownAuthorKey && (p.author_keys || []).includes(ownAuthorKey)));
      const isActuallyDisc = Boolean(p.lyra_discontinued_alert);
      const disc = Boolean(canSeeDisc && isActuallyDisc);
      const scStatus = disc
        ? "Discontinued"
        : isActuallyDisc
          ? "-"
          : p.lyra_scopus_status || (p.lyra_quartile ? "Active" : "-");
      return `<tr>
        <td align="center">${idx + 1}</td>
        <td><b>${escapeXml(sanitizeExcelCell(p.title))}</b></td>
        <td>${escapeXml(sanitizeExcelCell((p.author_names || []).join("; ")))}</td>
        <td>${escapeXml(sanitizeExcelCell((p.prodi_list || []).join(", ")))}</td>
        <td>${escapeXml(sanitizeExcelCell(p.venue || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(p.year || "-"))}</td>
        <td>${escapeXml(sanitizeExcelCell(p.doi || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(p.issn || "-"))}</td>
        <td align="right">${Number(p.citations || 0)}</td>
        <td align="right">${Number(cby["2022"] || 0)}</td>
        <td align="right">${Number(cby["2023"] || 0)}</td>
        <td align="right">${Number(cby["2024"] || 0)}</td>
        <td align="right">${Number(cby["2025"] || 0)}</td>
        <td align="right">${Number(cby["2026"] || 0)}</td>
        <td>${escapeXml(sanitizeExcelCell(p.citations_by_year_source || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(p.lyra_quartile || "-"))}</td>
        <td align="center">${escapeXml(sanitizeExcelCell(p.lyra_sinta_rank || "-"))}</td>
        <td align="center" ${disc ? 'style="background-color:#dc2626;color:#ffffff;font-weight:bold;"' : ""}>${escapeXml(sanitizeExcelCell(scStatus))}</td>
      </tr>`;
    })
    .join("\n");

  return wrapExcelHtml(
    "VEGA WEB — DEEP SEARCH PUBLIKASI & SITASI PER TAHUN",
    `Total Karya: ${list.length} | Diekspor ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
    "",
    headers,
    bodyRows
  );
}

export function buildAstraIngestPayload(authorData, lyraVersion = null, { showDiscontinued = true } = {}) {
  const p = authorData?.profile || {};
  const pubs = Array.isArray(authorData?.publications_merged) ? authorData.publications_merged : [];
  let sintaTotal = 0;
  let scopusTotal = 0;
  let discTotal = 0;
  let doajTotal = 0;
  let diamondTotal = 0;

  const formatted = pubs.map((pub, idx) => {
    const q = pub.lyra_quartile || pub.quartile_sinta || null;
    const s = pub.lyra_sinta_rank || pub.sinta_accred || null;
    const isActuallyDisc = Boolean(pub.lyra_discontinued_alert);
    const isDisc = Boolean(showDiscontinued && isActuallyDisc);
    if (s) sintaTotal += 1;
    if (q) scopusTotal += 1;
    if (isDisc) discTotal += 1;
    if (pub.lyra_doaj) doajTotal += 1;
    if (pub.lyra_diamond_oa) diamondTotal += 1;

    return {
      index: idx + 1,
      title: pub.title || "",
      authors: pub.authors || p.display_name || "",
      venue: pub.venue || "",
      year: pub.year ? Number(pub.year) : null,
      publisher: pub.publisher || null,
      citations: Number(pub.citations || 0),
      doi: pub.doi || null,
      issn: pub.lyra_issn || null,
      issns: pub.lyra_issn ? [pub.lyra_issn] : [],
      scopus_quartile: q,
      scopus_status: isDisc
        ? "Discontinued"
        : isActuallyDisc
          ? null
          : pub.lyra_scopus_status || (q ? "Active" : null),
      scopus_discontinued: isDisc,
      sinta_rank: s,
      doaj: Boolean(pub.lyra_doaj),
      diamond_oa: Boolean(pub.lyra_diamond_oa),
      verification_source: (pub.sources || []).join("+") || "VEGA_WEB",
      journal_url: safeExportUrl(pub.url || pub.lyra_url) || null,
      google_scholar_url: safeExportUrl(pub.google_scholar_url) || null,
    };
  });

  return {
    schema_version: "3.0.0",
    source: "vega_web",
    exported_at: new Date().toISOString(),
    lyra_cache_version: lyraVersion || authorData?.generated_at || null,
    author: {
      author_key: p.author_key || "",
      name: p.display_name || p.name || "",
      nidn: p.nidn || "",
      scholar_id: p.gscholar_id || "",
      sinta_id: p.sinta_id || "",
    },
    summary: {
      total_papers: formatted.length,
      sinta_total: sintaTotal,
      scopus_total: scopusTotal,
      scopus_discontinued_total: discTotal,
      doaj_total: doajTotal,
      diamond_oa_total: diamondTotal,
    },
    publications: formatted,
  };
}

export function buildAuthorSnapshotJson(authorData) {
  return JSON.stringify(
    {
      ...authorData,
      snapshot_exported_at: new Date().toISOString(),
    },
    null,
    2
  );
}

export function triggerDownload(content, mimeType, filename) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
