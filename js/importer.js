/**
 * VEGA Extension JSON Importer & LocalStorage Overlay Merger.
 * Compatible with VEGA Extension v3.0.0 buildAstraIngestPayload schema.
 */

const OVERLAY_PREFIX = "vega_web_overlay_v1_";

export function normalizeTitleStr(val) {
  return String(val ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDoiStr(val) {
  const s = String(val ?? "")
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/[.,;)]+$/, "")
    .toLowerCase();
  return s.startsWith("10.") ? s : "";
}

export function validateVegaExtensionPayload(payload) {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "File JSON tidak valid atau kosong." };
  }
  if (!Array.isArray(payload.publications) || payload.publications.length === 0) {
    return { ok: false, error: "Payload tidak memiliki array 'publications' yang berisi dokumen." };
  }
  const hasTitles = payload.publications.some((p) => p && String(p.title || "").trim().length > 0);
  if (!hasTitles) {
    return { ok: false, error: "Tidak ditemukan judul publikasi yang valid dalam payload." };
  }
  return { ok: true };
}

export function matchPayloadToAuthor(payload, authorsIndex) {
  if (!payload || !Array.isArray(authorsIndex)) return null;
  const auth = payload.author || {};
  const sid = String(auth.sinta_id || "").trim();
  if (sid) {
    const bySinta = authorsIndex.find((a) => String(a.sinta_id || "").trim() === sid);
    if (bySinta) return bySinta;
  }
  const gsid = String(auth.scholar_id || auth.gscholar_id || "").trim();
  if (gsid) {
    const byScholar = authorsIndex.find((a) => String(a.gscholar_id || "").trim() === gsid);
    if (byScholar) return byScholar;
  }
  const aKey = String(auth.author_key || "").trim();
  if (aKey) {
    const byKey = authorsIndex.find((a) => a.key === aKey);
    if (byKey) return byKey;
  }
  const rawName = normalizeTitleStr(auth.name || "");
  if (rawName) {
    const exact =
      authorsIndex.find((a) => normalizeTitleStr(a.display_name) === rawName) ||
      authorsIndex.find((a) => normalizeTitleStr(a.name) === rawName);
    if (exact) return exact;
    const partial = authorsIndex.find((a) => {
      const n = normalizeTitleStr(a.name);
      return n.length >= 5 && (rawName.includes(n) || n.includes(rawName));
    });
    if (partial) return partial;
  }
  return null;
}

export function mergeExtensionPublications(authorData, payload) {
  const clone = structuredClone(authorData);
  const existing = Array.isArray(clone.publications_merged) ? clone.publications_merged : [];
  const gsExisting = Array.isArray(clone.google) ? clone.google : [];

  const doiMap = new Map();
  const tyMap = new Map();
  existing.forEach((p, idx) => {
    const d = normalizeDoiStr(p.doi);
    if (d) doiMap.set(d, idx);
    const tn = normalizeTitleStr(p.title);
    if (tn) tyMap.set(`${tn}::${p.year || ""}`, idx);
  });

  let addedCount = 0;
  let updatedCount = 0;

  for (const inc of payload.publications || []) {
    const title = String(inc?.title || "").trim();
    if (!title) continue;
    const doi = normalizeDoiStr(inc.doi);
    const year = inc.year ? Number(inc.year) : null;
    const tnorm = normalizeTitleStr(title);
    const tyKey = `${tnorm}::${year || ""}`;

    let idx = doi && doiMap.has(doi) ? doiMap.get(doi) : undefined;
    if (idx === undefined && tnorm) {
      idx = tyMap.get(tyKey);
    }

    const isDisc = Boolean(
      inc.scopus_discontinued || String(inc.scopus_status || "").toLowerCase() === "discontinued"
    );
    const issnVal = String(inc.issn || (Array.isArray(inc.issns) && inc.issns[0]) || "").trim();

    if (idx === undefined) {
      const newRec = {
        title,
        title_norm: tnorm,
        doi,
        year,
        venue: String(inc.venue || "").trim(),
        venue_url: "",
        url: String(inc.journal_url || inc.google_scholar_url || "").trim(),
        google_scholar_url: String(inc.google_scholar_url || "").trim(),
        citations: Number(inc.citations || 0),
        citations_by_year: {},
        quartile_sinta: String(inc.scopus_quartile || "").trim(),
        sinta_accred: String(inc.sinta_rank || "").trim(),
        rank_label: "",
        type_label: "Jurnal",
        scopus_source_id: "",
        eid: "",
        authors: String(inc.authors || "").trim(),
        author_order: "",
        publisher: String(inc.publisher || "").trim(),
        open_access: Boolean(inc.doaj || inc.diamond_oa),
        with_students: false,
        lppm_id: "",
        primary_source: "vega_extension",
        sources: ["vega_extension"],
        lyra_matched: Boolean(inc.scopus_quartile || inc.sinta_rank || inc.doaj || isDisc || issnVal),
        lyra_match_method: String(inc.verification_source || "vega_extension"),
        lyra_journal_title: String(inc.venue || "").trim(),
        lyra_quartile: String(inc.scopus_quartile || "").trim(),
        lyra_sinta_rank: String(inc.sinta_rank || "").trim(),
        lyra_scopus_status: isDisc ? "Discontinued" : String(inc.scopus_status || "").trim(),
        lyra_discontinued_alert: isDisc,
        lyra_doaj: Boolean(inc.doaj),
        lyra_diamond_oa: Boolean(inc.diamond_oa),
        lyra_issn: issnVal,
        lyra_url: String(inc.journal_url || "").trim(),
      };
      const newIdx = existing.length;
      existing.push(newRec);
      gsExisting.push(newRec);
      if (doi) doiMap.set(doi, newIdx);
      if (tnorm) tyMap.set(tyKey, newIdx);
      addedCount += 1;
    } else {
      const cur = existing[idx];
      if (!cur.sources.includes("vega_extension")) cur.sources.push("vega_extension");
      cur.citations = Math.max(Number(cur.citations || 0), Number(inc.citations || 0));
      if (!cur.doi && doi) cur.doi = doi;
      if (!cur.google_scholar_url && inc.google_scholar_url) cur.google_scholar_url = String(inc.google_scholar_url);
      if (!cur.lyra_quartile && inc.scopus_quartile) cur.lyra_quartile = String(inc.scopus_quartile);
      if (!cur.lyra_sinta_rank && inc.sinta_rank) cur.lyra_sinta_rank = String(inc.sinta_rank);
      if (isDisc) {
        cur.lyra_discontinued_alert = true;
        cur.lyra_scopus_status = "Discontinued";
      }
      if (inc.doaj) cur.lyra_doaj = true;
      if (inc.diamond_oa) cur.lyra_diamond_oa = true;
      if (!cur.lyra_issn && issnVal) cur.lyra_issn = issnVal;
      updatedCount += 1;
    }
  }

  existing.sort((a, b) => (Number(b.year || 0) - Number(a.year || 0)) || (Number(b.citations || 0) - Number(a.citations || 0)));
  clone.publications_merged = existing;
  clone.google = gsExisting;
  clone.dashboard.counts.merged_publications = existing.length;
  clone.dashboard.counts.gs = Math.max(Number(clone.dashboard.counts.gs || 0), gsExisting.length);
  clone.dashboard.counts.discontinued_alerts = existing.filter((p) => p.lyra_discontinued_alert).length;

  const logEntry = {
    imported_at: new Date().toISOString(),
    source: payload.source || "vega_extension",
    added: addedCount,
    updated: updatedCount,
    total_payload: (payload.publications || []).length,
  };
  clone.mutation = clone.mutation || {};
  clone.mutation.extension_imports = [logEntry, ...(clone.mutation.extension_imports || [])];

  return { mergedAuthor: clone, summary: logEntry };
}

export function saveAuthorOverlay(authorKey, authorData) {
  try {
    globalThis.localStorage?.setItem(`${OVERLAY_PREFIX}${authorKey}`, JSON.stringify(authorData));
    return true;
  } catch {
    return false;
  }
}

export function loadAuthorOverlay(authorKey) {
  try {
    const raw = globalThis.localStorage?.getItem(`${OVERLAY_PREFIX}${authorKey}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearAuthorOverlay(authorKey) {
  try {
    globalThis.localStorage?.removeItem(`${OVERLAY_PREFIX}${authorKey}`);
  } catch {
    // ignore
  }
}
