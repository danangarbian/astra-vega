/**
 * SINTA Metrics V3 What-If Score Simulator (Pure functions, zero side effects on source data).
 */

/**
 * Simulate projected SINTA Overall and 3Yr scores given non-negative additional item counts per code.
 * @param {Array<Object>} rows - metrics_v3.rows
 * @param {Object} baseTotals - metrics_v3.totals["TOTAL ALL SCORE"]
 * @param {Record<string, number>} deltasMap - map of code -> extra integer/float units
 */
export function simulateMetricsV3(rows, baseTotals = {}, deltasMap = {}) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const baseOverall = Number(baseTotals?.overall_sinta ?? 0);
  const base3Yr = Number(baseTotals?.sinta_3yr ?? 0);

  let totalAddedScore = 0;
  const simulatedRows = safeRows.map((r) => {
    const code = String(r.code || "");
    const weight = Number(r.weight || 0);
    const rawDelta = Number(deltasMap[code] || 0);
    const delta = Number.isFinite(rawDelta) && rawDelta > 0 ? rawDelta : 0;
    const addedScore = Math.round(delta * weight * 100) / 100;
    totalAddedScore += addedScore;

    const origOverallTotal = Number(r.overall_sinta_total || 0);
    const orig3YrTotal = Number(r.sinta_3yr_total || 0);
    const origOverallVal = parseFloat(String(r.overall_sinta_val || "0").replace(/[^0-9.-]/g, "")) || 0;
    const orig3YrVal = parseFloat(String(r.sinta_3yr_val || "0").replace(/[^0-9.-]/g, "")) || 0;

    return {
      ...r,
      sim_delta: delta,
      sim_added_score: addedScore,
      sim_overall_val: origOverallVal + delta,
      sim_overall_total: Math.round((origOverallTotal + addedScore) * 100) / 100,
      sim_3yr_val: orig3YrVal + delta,
      sim_3yr_total: Math.round((orig3YrTotal + addedScore) * 100) / 100,
    };
  });

  const roundedAdd = Math.round(totalAddedScore * 100) / 100;
  return {
    baseOverall: Math.round(baseOverall * 100) / 100,
    base3Yr: Math.round(base3Yr * 100) / 100,
    addedScore: roundedAdd,
    projectedOverall: Math.round((baseOverall + roundedAdd) * 100) / 100,
    projected3Yr: Math.round((base3Yr + roundedAdd) * 100) / 100,
    rows: simulatedRows,
  };
}
