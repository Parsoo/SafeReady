// Conservative retrieval from SafeReady's existing public update feeds.
// These are source records/headlines, not full documents or verified active alerts.

const issuers = Object.freeze({
  cwa: 'Taiwan Central Weather Administration (CWA)',
  usgs: 'US Geological Survey (USGS) earthquake catalog'
});

const cwaTerms = Object.freeze({
  earthquake: /地震|震度|earthquake|quake/i,
  tsunami: /海嘯|tsunami/i,
  typhoon: /颱風|熱帶低氣壓|typhoon/i,
  flood: /豪雨|大雨|淹水|水災|洪水|rain|flood/i,
  landslide: /土石流|崩塌|落石|landslide/i
});

const cwaHazards = new Set(Object.keys(cwaTerms));
const acceptedHosts = Object.freeze({
  cwa: new Set(['cwa.gov.tw', 'www.cwa.gov.tw']),
  usgs: new Set(['earthquake.usgs.gov'])
});
const MAX_FETCH_AGE_MS = 3 * 60 * 1000;
const MAX_CWA_RECORD_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_USGS_RECORD_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function isoTime(value) {
  if (typeof value !== 'string') return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value;
}

function relevantCwaRecord(title, hazards) {
  return [...hazards].some(hazard => cwaTerms[hazard]?.test(title));
}

export function mayRetrieveEvidence(assessment) {
  const hazards = new Set(assessment?.hazards || []);
  return [...hazards].some(hazard => cwaHazards.has(hazard));
}

export function retrieveEvidence(assessment, snapshot, now = Date.now()) {
  if (!mayRetrieveEvidence(assessment) || !Array.isArray(snapshot?.sources)) return [];
  const hazards = new Set(assessment.hazards);
  const results = [];

  for (const source of snapshot.sources) {
    if (!['cwa', 'usgs'].includes(source?.id) || source.state !== 'ok' ||
        !isoTime(source.fetchedAt) || !Array.isArray(source.items)) continue;
    const fetchedMs = Date.parse(source.fetchedAt);
    const fetchAge = now - fetchedMs;
    if (fetchAge < 0 || fetchAge > MAX_FETCH_AGE_MS) continue;
    if (source.id === 'usgs' && !hazards.has('earthquake')) continue;

    for (const item of source.items) {
      if (!item || typeof item.title !== 'string' || !item.title.trim() ||
          !isoTime(item.issuedAt) || typeof item.url !== 'string') continue;
      const issuedMs = Date.parse(item.issuedAt);
      const recordAge = now - issuedMs;
      const maxAge = source.id === 'usgs' ? MAX_USGS_RECORD_AGE_MS : MAX_CWA_RECORD_AGE_MS;
      if (recordAge < -5 * 60 * 1000 || recordAge > maxAge) continue;
      if (source.id === 'cwa' && !relevantCwaRecord(item.title, hazards)) continue;

      let url;
      try { url = new URL(item.url); } catch { continue; }
      if (url.protocol !== 'https:' || !acceptedHosts[source.id].has(url.hostname)) continue;

      // The feeds do not expose a reliable active/cancelled status or a
      // normalized affected area, so preserve both as unknown rather than guess.
      results.push({
        id: `${source.id}-${issuedMs}`,
        issuer: issuers[source.id],
        headline: item.title.slice(0, 360),
        url: url.href,
        area: null,
        issuedAt: item.issuedAt,
        fetchedAt: source.fetchedAt,
        expiresAt: null,
        state: 'unknown'
      });
    }
  }

  return results
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index)
    .slice(0, 3);
}
