/**
 * Pure ESM Citation Formatter (APA 7th, IEEE, BibTeX) for VEGA Web.
 * Zero external dependencies. Safe for students & public use without login.
 */

import { escapeHtml, iconSvg, safeHref } from "./utils.js";

const LEADING_TITLE_RE = /^(?:prof\.?|dr\.?|ir\.?|drs\.?|dra\.?|h\.?|hj\.?)\s+/i;
const DEGREE_SEG_RE = /^(?:[A-Z]\.(?:[A-Za-z]+\.?)+|S\.[A-Za-z.]+|M\.[A-Za-z.]+|Ph\.?D\.?|Dr\.?|A\.?Md\.?|Dipl\.?[A-Za-z.]*|SE|MM|MT|ST|SH|MH|AK|CA|CPA|CTA|CPAI|BKP|Akt|B\.?Sc\.?|M\.?Sc\.?|B\.?A\.?|M\.?A\.?|B\.?Eng\.?|M\.?Eng\.?)$/i;

export function normalizeDoi(rawDoi) {
  const clean = String(rawDoi ?? "")
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/[.,;)\s]+$/, "");
  return /^10\.\d{4,9}\/\S+/i.test(clean) ? clean : "";
}

function cleanSingleAuthorName(rawName) {
  let s = String(rawName ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";

  let hadTitle = false;
  while (LEADING_TITLE_RE.test(s)) {
    hadTitle = true;
    s = s.replace(LEADING_TITLE_RE, "").trim();
  }

  if (s.includes(",")) {
    const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
    const first = parts[0] || "";
    const rest = parts.slice(1);
    const firstWords = first.split(/\s+/).filter(Boolean);
    const allRestLookLikeDegrees =
      rest.length > 0 &&
      rest.every((seg) => DEGREE_SEG_RE.test(seg.replace(/\s+/g, "")) || seg.includes(".."));

    if (allRestLookLikeDegrees || (hadTitle && firstWords.length >= 2) || (firstWords.length >= 2 && rest.length >= 2)) {
      s = first;
    } else if (rest.length > 1) {
      // Keep "Last, First" and drop trailing degree segments
      const kept = [first];
      for (const seg of rest) {
        if (DEGREE_SEG_RE.test(seg.replace(/\s+/g, "")) || seg.includes("..")) break;
        kept.push(seg);
      }
      s = kept.join(", ");
    }
  }

  return s.replace(/\s+/g, " ").trim();
}

function expandInitialTokens(str) {
  const cleaned = String(str || "").trim();
  if (!cleaned) return [];
  const out = [];
  for (const tok of cleaned.split(/\s+/).filter(Boolean)) {
    if (/^(?:[A-Za-z]\.){1,5}$/.test(tok)) {
      for (const ch of tok.replace(/\./g, "")) {
        out.push(`${ch.toUpperCase()}.`);
      }
    } else if (/^[A-Z]{2,3}$/.test(tok)) {
      for (const ch of tok) {
        out.push(`${ch}.`);
      }
    } else {
      const m = tok.match(/[A-Za-z\p{L}]/u);
      if (m) out.push(`${m[0].toUpperCase()}.`);
    }
  }
  return out;
}

export function parseSingleAuthor(rawName) {
  const s = cleanSingleAuthorName(rawName);
  if (!s) return null;

  if (s.includes(",")) {
    const [famPart, ...restParts] = s.split(",").map((p) => p.trim()).filter(Boolean);
    const givenPart = restParts.join(" ").trim();
    const initials = expandInitialTokens(givenPart).join(" ");
    return {
      family: famPart,
      given: givenPart,
      initials,
    };
  }

  const tokens = s.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) {
    return { family: tokens[0], given: "", initials: "" };
  }

  const lastTok = tokens[tokens.length - 1];
  // Handle Scopus style "Ahda F.A." or "Ahda FA"
  if (/^(?:[A-Z]\.){1,5}$/.test(lastTok) || (tokens.length === 2 && /^[A-Z]{2,3}$/.test(lastTok))) {
    const family = tokens.slice(0, -1).join(" ");
    const initials = expandInitialTokens(lastTok).join(" ");
    return { family, given: lastTok, initials };
  }

  const family = tokens[tokens.length - 1];
  const givenTokens = tokens.slice(0, -1);
  const given = givenTokens.join(" ");
  const initials = expandInitialTokens(given).join(" ");
  return { family, given, initials };
}

export function parseAuthorList(pub, authorContext = null) {
  const rawList = [];
  const rawAuthors = String(pub?.authors || "").trim();
  if (rawAuthors) {
    if (rawAuthors.includes(";")) {
      rawList.push(...rawAuthors.split(";"));
    } else {
      rawList.push(rawAuthors);
    }
  } else if (Array.isArray(pub?.author_names) && pub.author_names.length > 0) {
    rawList.push(...pub.author_names);
  } else if (authorContext) {
    const ctxName = authorContext.display_name || authorContext.name || "";
    if (ctxName) rawList.push(ctxName);
  }

  const parsed = rawList.map(parseSingleAuthor).filter(Boolean);
  if (parsed.length === 0) {
    return [{ family: "Anonim", given: "", initials: "" }];
  }
  return parsed;
}

function cleanTextField(val) {
  return String(val ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
}

function resolvePublicationUrl(pub) {
  const doi = normalizeDoi(pub?.doi);
  if (doi) return { doi, href: `https://doi.org/${doi}`, isDoi: true };
  const candidate =
    safeHref(pub?.url) ||
    safeHref(pub?.scholar_url) ||
    safeHref(pub?.google_scholar_url) ||
    safeHref(pub?.lyra_url) ||
    "";
  return { doi: "", href: candidate, isDoi: false };
}

function formatApaAuthors(authors) {
  const formatted = authors.map((a) => (a.initials ? `${a.family}, ${a.initials}` : a.family));
  if (formatted.length === 1) return formatted[0];
  if (formatted.length === 2) return `${formatted[0]}, & ${formatted[1]}`;
  if (formatted.length <= 20) {
    return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  }
  return `${formatted.slice(0, 19).join(", ")}, ... ${formatted[formatted.length - 1]}`;
}

function formatIeeeAuthors(authors) {
  const formatted = authors.map((a) => (a.initials ? `${a.initials} ${a.family}` : a.family));
  if (formatted.length === 1) return formatted[0];
  if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
  if (formatted.length <= 6) {
    return `${formatted.slice(0, -1).join(", ")}, and ${formatted[formatted.length - 1]}`;
  }
  return `${formatted[0]} et al.`;
}

function endsWithPunct(str) {
  return /[.!?]$/.test(str);
}

export function formatCitationAPA7(pub, authorContext = null) {
  const authors = parseAuthorList(pub, authorContext);
  const authorStr = formatApaAuthors(authors);
  const year = cleanTextField(pub?.year) || "n.d.";
  const title = cleanTextField(pub?.title) || "Tanpa Judul";
  const venue = cleanTextField(pub?.venue || pub?.lyra_journal_title || "");
  const { href } = resolvePublicationUrl(pub);

  const parts = [`${authorStr} (${year}).`, endsWithPunct(title) ? title : `${title}.`];
  if (venue) {
    parts.push(`*${venue.replace(/\*+/g, "").replace(/\.+$/, "")}*.`);
  }
  if (href) {
    parts.push(href);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function formatCitationIEEE(pub, authorContext = null) {
  const authors = parseAuthorList(pub, authorContext);
  const authorStr = formatIeeeAuthors(authors);
  const year = cleanTextField(pub?.year) || "n.d.";
  const title = cleanTextField(pub?.title) || "Tanpa Judul";
  const venue = cleanTextField(pub?.venue || pub?.lyra_journal_title || "");
  const { doi, href } = resolvePublicationUrl(pub);

  const titleInner = title.replace(/\.+$/, "");
  let out = `${authorStr}, "${titleInner},"`;
  if (venue) {
    out += ` *${venue.replace(/\*+/g, "").replace(/[,.\s]+$/, "")}*,`;
  }
  out += ` ${year}.`;
  if (doi) {
    out += ` doi: ${doi}.`;
  } else if (href) {
    out += ` [Online]. Available: ${href}`;
  }
  return out.replace(/\s+/g, " ").trim();
}

export function escapeBibtexValue(val, { isUrl = false } = {}) {
  const cleaned = cleanTextField(val);
  if (!cleaned) return "";
  if (isUrl) {
    return cleaned.replace(/[{}]/g, "");
  }
  return cleaned
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/&/g, "\\&")
    .replace(/%/g, "\\%")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$");
}

export function getBibtexKey(pub, authorContext = null) {
  const authors = parseAuthorList(pub, authorContext);
  const firstFam = String(authors[0]?.family || "vega")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "") || "vega";
  const yr = String(pub?.year || "").replace(/[^0-9]/g, "") || "nd";
  const titleWords = cleanTextField(pub?.title)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !["the", "and", "for", "with", "dan", "yang", "pada", "dari", "untuk"].includes(w));
  const word = titleWords[0] || "article";
  return `${firstFam}${yr}${word}`;
}

export function formatCitationBibTeX(pub, authorContext = null) {
  const authors = parseAuthorList(pub, authorContext);
  const bibAuthors = authors
    .map((a) => {
      const g = a.given || a.initials;
      return g ? `${a.family}, ${g}` : a.family;
    })
    .join(" and ");
  const key = getBibtexKey(pub, authorContext);
  const title = escapeBibtexValue(pub?.title || "Tanpa Judul");
  const journal = escapeBibtexValue(pub?.venue || pub?.lyra_journal_title || "");
  const year = cleanTextField(pub?.year).replace(/[^0-9]/g, "");
  const { doi, href } = resolvePublicationUrl(pub);

  const fields = [
    `  author  = {${escapeBibtexValue(bibAuthors)}}`,
    `  title   = {${title}}`,
  ];
  if (journal) fields.push(`  journal = {${journal}}`);
  if (year) fields.push(`  year    = {${year}}`);
  if (doi) fields.push(`  doi     = {${escapeBibtexValue(doi, { isUrl: true })}}`);
  if (href) fields.push(`  url     = {${escapeBibtexValue(href, { isUrl: true })}}`);

  return `@article{${key},\n${fields.join(",\n")}\n}`;
}

export function renderCitationModalContent(pub, authorContext = null) {
  const apa7 = formatCitationAPA7(pub, authorContext);
  const ieee = formatCitationIEEE(pub, authorContext);
  const bibtex = formatCitationBibTeX(pub, authorContext);
  const bibKey = getBibtexKey(pub, authorContext);
  const { href, isDoi, doi } = resolvePublicationUrl(pub);

  return `
    <div style="margin-bottom:12px;">
      <div style="font-weight:800;font-size:14.5px;color:#0f172a;margin-bottom:4px;">${escapeHtml(pub?.title || "Tanpa Judul")}</div>
      <div style="font-size:12.5px;color:#475569;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
        ${pub?.venue ? `<span>${iconSvg("book", 14)} ${escapeHtml(pub.venue)}</span>` : ""}
        ${pub?.year ? `<span>${iconSvg("calendar", 14)} ${escapeHtml(pub.year)}</span>` : ""}
        ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${iconSvg("link", 14)} ${isDoi ? `DOI: ${escapeHtml(doi)}` : "Buka Artikel"} <span aria-hidden="true">↗</span></a>` : ""}
      </div>
    </div>

    <div class="cite-blocks">
      <div class="cite-block">
        <div class="cite-block-head">
          <span class="badge badge-blue">APA Edisi ke-7</span>
          <button type="button" class="btn btn-sm btn-primary" data-copy-cite="apa7">${iconSvg("clipboard", 14)} Salin</button>
        </div>
        <pre class="cite-pre" id="cite-text-apa7">${escapeHtml(apa7)}</pre>
      </div>

      <div class="cite-block">
        <div class="cite-block-head">
          <span class="badge badge-teal">Gaya IEEE</span>
          <button type="button" class="btn btn-sm btn-primary" data-copy-cite="ieee">${iconSvg("clipboard", 14)} Salin</button>
        </div>
        <pre class="cite-pre" id="cite-text-ieee">${escapeHtml(ieee)}</pre>
      </div>

      <div class="cite-block">
        <div class="cite-block-head">
          <span class="badge badge-gold">BibTeX</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-primary" data-copy-cite="bibtex">${iconSvg("clipboard", 14)} Salin</button>
            <button type="button" class="btn btn-sm btn-gold" id="btn-download-bib" data-bib-key="${escapeHtml(bibKey)}">${iconSvg("download", 14)} Unduh .bib</button>
          </div>
        </div>
        <pre class="cite-pre cite-pre-code" id="cite-text-bibtex">${escapeHtml(bibtex)}</pre>
      </div>
    </div>
    <div id="cite-copy-toast" class="alert-box ok hidden" role="status" aria-live="polite" style="margin-top:10px;margin-bottom:0;">${iconSvg("check", 14)} Tersalin ke papan klip!</div>
  `;
}
