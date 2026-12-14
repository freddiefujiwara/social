// --- Report shaping helpers (pure, unit-tested) ---

export function rowsOf(response) {
  if (!response || !response.ok || !response.data) {
    return [];
  }
  // Only genuine row objects pass: a deformed payload (rows of
  // the wrong type, stray nulls inside it) must not reach the
  // shapers below, which index into each row's value arrays.
  const rows = response.data.rows;
  return Array.isArray(rows)
    ? rows.filter((row) => row && typeof row === "object")
    : [];
}

export function totalsOf(response) {
  const row = rowsOf(response)[0];
  if (!row) {
    return { views: 0, users: 0, sessions: 0 };
  }
  const metricValues = Array.isArray(row.metricValues) ? row.metricValues : [];
  const values = metricValues.map((m) => Number(m?.value) || 0);
  return { views: values[0] || 0, users: values[1] || 0, sessions: values[2] || 0 };
}

// The first dimension value of a report row (a date, a page
// path, a channel name), or null when the row does not carry
// one in the shape GA sends — such rows cannot be shaped and
// the rankings / series below drop them.
export const dimensionValueOf = (row) => {
  const value = row.dimensionValues?.[0]?.value;
  return typeof value === "string" ? value : null;
};

// Daily rows come back as YYYYMMDD dimension values; sort ascending
// and shape them for the chart.
export function dailySeries(response) {
  return rowsOf(response)
    .filter((row) => dimensionValueOf(row) !== null)
    .map((row) => ({
      date: row.dimensionValues[0].value,
      views: Number(row.metricValues?.[0]?.value) || 0,
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function dimensionRanking(response, limit = 10) {
  return rowsOf(response)
    .filter((row) => dimensionValueOf(row) !== null)
    .slice(0, limit)
    .map((row) => ({
      name: row.dimensionValues[0].value,
      views: Number(row.metricValues?.[0]?.value) || 0,
    }));
}
