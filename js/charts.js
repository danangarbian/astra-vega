/**
 * Pure SVG Chart Renderers for VEGA Web (Zero external CDN dependencies).
 */

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Render an SVG Donut chart with legend.
 * @param {Array<{label:string, value:number, color:string}>} segments
 */
export function renderDonutChart(segments, { size = 156, thickness = 26, centerLabel = "Total", centerValue = null } = {}) {
  const clean = (segments || []).filter((s) => Number(s.value) > 0);
  const total = clean.reduce((acc, s) => acc + Number(s.value), 0);
  const displayCenter = centerValue !== null ? centerValue : total;

  if (total <= 0) {
    return `
      <div class="vega-chart-empty">
        <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
          <circle cx="${size / 2}" cy="${size / 2}" r="${(size - thickness) / 2}" fill="none" stroke="#e2e8f0" stroke-width="${thickness}" />
          <text x="50%" y="48%" text-anchor="middle" font-size="18" font-weight="700" fill="#475569">0</text>
          <text x="50%" y="62%" text-anchor="middle" font-size="10" fill="#475569">${esc(centerLabel)}</text>
        </svg>
      </div>
    `;
  }

  const r = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const arcs = clean
    .map((s) => {
      const val = Number(s.value);
      const frac = val / total;
      const dash = frac * circ;
      const gap = circ - dash;
      const dashOffset = -offset;
      offset += dash;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${esc(s.color)}" stroke-width="${thickness}" stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"><title>${esc(s.label)}: ${val}</title></circle>`;
    })
    .join("");

  const legend = (segments || [])
    .map((s) => {
      const val = Number(s.value || 0);
      const pct = total > 0 ? Math.round((val / total) * 100) : 0;
      return `
        <div class="chart-legend-row">
          <span class="chart-dot" style="background:${esc(s.color)}"></span>
          <span class="chart-legend-lbl">${esc(s.label)}</span>
          <span class="chart-legend-val">${val} <small>(${pct}%)</small></span>
        </div>
      `;
    })
    .join("");

  return `
    <div class="donut-wrap">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="donut-svg" role="img" aria-label="${esc(centerLabel)}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#eef2f6" stroke-width="${thickness}" />
        ${arcs}
        <text x="50%" y="48%" text-anchor="middle" font-size="18" font-weight="800" fill="#0f172a">${esc(displayCenter)}</text>
        <text x="50%" y="62%" text-anchor="middle" font-size="10" font-weight="600" fill="#475569">${esc(centerLabel)}</text>
      </svg>
      <div class="chart-legend">${legend}</div>
    </div>
  `;
}

/**
 * Render an SVG Area/Line chart for yearly publication counts.
 * @param {Record<string, number>} yearlyMap
 */
export function renderYearlyTrendChart(yearlyMap, { width = 420, height = 165, accent = "#1b3b6f", stroke = "#1b3b6f" } = {}) {
  const entries = Object.entries(yearlyMap || {})
    .filter(([y]) => /^\d{4}$/.test(String(y)))
    .sort((a, b) => Number(a[0]) - Number(b[0]));

  if (entries.length === 0) {
    return `<div class="empty-mini">Belum ada data tren tahunan pada sumber ini.</div>`;
  }

  const padL = 28;
  const padR = 16;
  const padT = 22;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(1, ...entries.map(([, v]) => Number(v || 0)));

  const pts = entries.map(([yr, v], idx) => {
    const x = entries.length === 1 ? padL + plotW / 2 : padL + (idx / (entries.length - 1)) * plotW;
    const y = padT + plotH - (Number(v || 0) / maxVal) * plotH;
    return { yr, val: Number(v || 0), x, y };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath =
    pts.length > 1
      ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : "";

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const gy = padT + plotH - frac * plotH;
      const gVal = Math.round(frac * maxVal);
      return `
        <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />
        <text x="${padL - 5}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#475569">${gVal}</text>
      `;
    })
    .join("");

  const dots = pts
    .map(
      (p) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#ffffff" stroke="${esc(stroke)}" stroke-width="2">
        <title>${esc(p.yr)}: ${p.val} dokumen</title>
      </circle>
      <text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0f172a">${p.val}</text>
      <text x="${p.x.toFixed(1)}" y="${height - 7}" text-anchor="middle" font-size="9" fill="#475569">${entries.length > 12 ? esc(String(p.yr).slice(-2)) : esc(p.yr)}</text>
    `
    )
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" class="trend-svg" role="img" aria-label="Grafik Tren Publikasi Tahunan">
      ${gridLines}
      ${areaPath ? `<path d="${areaPath}" fill="${esc(accent)}" fill-opacity="0.1" />` : ""}
      ${pts.length > 1 ? `<path d="${linePath}" fill="none" stroke="${esc(stroke)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />` : ""}
      ${dots}
    </svg>
  `;
}

/**
 * Render clean horizontal bars for Prodi / Fakultas distribution.
 * @param {Record<string, number>} distMap
 */
export function renderHorizontalBarChart(distMap, { color = "#1b3b6f" } = {}) {
  const entries = Object.entries(distMap || {});
  if (entries.length === 0) return `<div class="empty-mini">Data distribusi tidak tersedia.</div>`;
  const maxVal = Math.max(1, ...entries.map(([, v]) => Number(v || 0)));

  return `
    <div class="hbar-list">
      ${entries
        .map(([label, val]) => {
          const pct = Math.round((Number(val || 0) / maxVal) * 100);
          return `
            <div class="hbar-row">
              <div class="hbar-meta">
                <span class="hbar-lbl">${esc(label)}</span>
                <span class="hbar-val">${Number(val || 0)} dosen</span>
              </div>
              <div class="hbar-track">
                <div class="hbar-fill" style="width:${pct}%;background:${esc(color)}"></div>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

/**
 * Render an SVG Vertical Bar Chart for yearly citations or counts.
 * @param {Record<string, number>} yearlyMap
 */
export function renderBarChartSvg(yearlyMap, { width = 460, height = 175, barColor = "#1b3b6f", accentColor = "#b45309", unitLabel = "sitasi" } = {}) {
  const entries = Object.entries(yearlyMap || {})
    .filter(([y]) => /^\d{4}$/.test(String(y)))
    .sort((a, b) => Number(a[0]) - Number(b[0]));

  if (entries.length === 0) {
    return `<div class="empty-mini">Belum ada rincian ${esc(unitLabel)} per tahun.</div>`;
  }

  const padL = 34;
  const padR = 12;
  const padT = 22;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(1, ...entries.map(([, v]) => Number(v || 0)));
  const slotW = plotW / entries.length;
  const barW = Math.max(8, Math.min(34, slotW * 0.64));

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const gy = padT + plotH - frac * plotH;
      const gVal = Math.round(frac * maxVal);
      return `
        <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />
        <text x="${padL - 5}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#475569">${gVal}</text>
      `;
    })
    .join("");

  const bars = entries
    .map(([yr, v], idx) => {
      const val = Number(v || 0);
      const bh = Math.max(val > 0 ? 3 : 0, (val / maxVal) * plotH);
      const bx = padL + idx * slotW + (slotW - barW) / 2;
      const by = padT + plotH - bh;
      const fill = Number(yr) >= 2024 ? accentColor : barColor;
      return `
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${esc(fill)}">
          <title>${esc(yr)}: ${val} ${esc(unitLabel)}</title>
        </rect>
        ${val > 0 ? `<text x="${(bx + barW / 2).toFixed(1)}" y="${(by - 4).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="700" fill="#0f172a">${val}</text>` : ""}
        <text x="${(bx + barW / 2).toFixed(1)}" y="${height - 7}" text-anchor="middle" font-size="9" fill="#475569">${entries.length > 12 ? esc(String(yr).slice(-2)) : esc(yr)}</text>
      `;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" class="trend-svg" role="img" aria-label="Grafik Batang ${esc(unitLabel)} per Tahun">
      ${gridLines}
      ${bars}
    </svg>
  `;
}

/**
 * Render compact inline SVG bar sparkline for per-article yearly citations.
 * @param {Record<string, number>} yearlyMap
 */
export function renderCitationSparklineSvg(yearlyMap, { width = 96, height = 26 } = {}) {
  const entries = Object.entries(yearlyMap || {})
    .filter(([y, v]) => /^\d{4}$/.test(String(y)) && Number(v || 0) > 0)
    .sort((a, b) => Number(a[0]) - Number(b[0]));

  if (entries.length === 0) return "";
  const maxVal = Math.max(1, ...entries.map(([, v]) => Number(v || 0)));
  const slotW = width / entries.length;
  const barW = Math.max(3, Math.min(10, slotW * 0.72));

  const rects = entries
    .map(([yr, v], idx) => {
      const val = Number(v || 0);
      const bh = Math.max(3, (val / maxVal) * (height - 4));
      const bx = idx * slotW + (slotW - barW) / 2;
      const by = height - 2 - bh;
      const fill = Number(yr) >= 2024 ? "#b45309" : "#1b3b6f";
      return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${fill}"><title>${esc(yr)}: ${val}</title></rect>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="cby-sparkline" aria-hidden="true">${rects}</svg>`;
}
