import fs from 'node:fs/promises';

const API = 'https://rest.bandsintown.com/artists/id_15497266/events';
const APP_ID = process.env.BANDSINTOWN_APP_ID?.trim();
if (!APP_ID) throw new Error('Falta el secreto BANDSINTOWN_APP_ID');

const fallback = JSON.parse(await fs.readFile('src/data/events.json', 'utf8'));
const baseline = [...(fallback.past ?? []), ...(fallback.upcoming ?? [])];

function normalize(e) {
  return {
    id: String(e.id),
    date: String(e.datetime),
    end: e.ends_at || null,
    title: (e.title || e.venue?.name || '').trim(),
    venue: (e.venue?.name || '').trim(),
    city: e.venue?.city || '',
    region: e.venue?.region || '',
    country: e.venue?.country || '',
    description: (e.description || '').trim(),
    lineup: Array.isArray(e.lineup) ? e.lineup : [],
    url: e.url ? String(e.url).split('?')[0] : null,
    soldOut: Array.isArray(e.offers) && e.offers.some(o => o.status === 'sold out'),
  };
}

async function fetchEvents(date) {
  const url = new URL(API);
  url.searchParams.set('app_id', APP_ID);
  url.searchParams.set('date', date);
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Bandsintown HTTP ${response.status} al consultar ${date}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error(`Respuesta no válida para ${date}`);
  return data.filter(e => e?.id != null && e.datetime).map(normalize);
}

const year = new Date().getUTCFullYear();
const ranges = [];
for (let start = 2015; start <= year; start += 3) {
  ranges.push(`${start}-01-01,${Math.min(start + 2, year)}-12-31`);
}

// Cada modalidad se consulta por separado. No damos prioridad exclusiva a "all":
// algunas respuestas pueden estar recortadas aunque otras consultas sí devuelvan
// el histórico. El conjunto final es la unión de todas las respuestas válidas.
const queryDates = ['past', 'upcoming', 'all', ...ranges];
const settled = await Promise.allSettled(queryDates.map(fetchEvents));
const queryResults = settled.map((result, index) => {
  const date = queryDates[index];
  if (result.status === 'rejected') {
    return { date, ok: false, error: String(result.reason), events: [] };
  }
  const events = result.value;
  const unique = [...new Map(events.map(e => [e.id, e])).values()];
  const dates = unique.map(e => e.date).sort();
  return {
    date,
    ok: true,
    rawCount: events.length,
    uniqueCount: unique.length,
    duplicateCount: events.length - unique.length,
    minDate: dates[0] ?? null,
    maxDate: dates.at(-1) ?? null,
    ids: unique.map(e => e.id),
    events: unique,
  };
});

// Consolida todos los eventos devueltos por Bandsintown, conservando las consultas
// que devolvieron cada ID. En caso de diferencias, prioriza past y después rangos.
const priority = date => date === 'past' ? 0
  : ranges.includes(date) ? 1
  : date === 'all' ? 2
  : 3;
const consolidated = new Map();
for (const result of [...queryResults].sort((a, b) => priority(a.date) - priority(b.date))) {
  if (!result.ok) continue;
  for (const event of result.events) {
    const existing = consolidated.get(event.id);
    if (!existing) {
      consolidated.set(event.id, { ...event, sources: [result.date] });
    } else {
      existing.sources.push(result.date);
    }
  }
}
const apiEvents = [...consolidated.values()]
  .map(event => ({ ...event, sources: [...new Set(event.sources)] }))
  .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

const localById = new Map(baseline.filter(e => e.id).map(e => [String(e.id), e]));
const apiById = new Map(apiEvents.map(e => [e.id, e]));

const comparable = ['date', 'end', 'title', 'venue', 'city', 'region', 'country', 'description'];
const added = [];
const changed = [];
const unchanged = [];
for (const event of apiEvents) {
  const previous = localById.get(event.id);
  if (!previous) {
    added.push({ status: /tba/i.test(`${event.title} ${event.venue}`) ? 'new_tba_venue' : (!event.city ? 'new_without_city' : 'new'), event });
    continue;
  }
  const differences = comparable
    .filter(field => String(previous[field] ?? '') !== String(event[field] ?? ''))
    .map(field => ({ field, before: previous[field] ?? null, after: event[field] ?? null }));
  if (differences.length) changed.push({ id: event.id, differences, event });
  else unchanged.push(event);
}
const missing = baseline.filter(e => e.id && !apiById.has(String(e.id)));

const successfulQueries = queryResults.filter(result => result.ok);
const report = {
  generatedAt: new Date().toISOString(),
  artistId: '15497266',
  source: 'Bandsintown for Artists API',
  selectedQuery: 'union of all successful queries',
  baselineLocalCount: baseline.length,
  apiUniqueCount: apiEvents.length,
  addedCount: added.length,
  changedCount: changed.length,
  unchangedCount: unchanged.length,
  notReturnedCount: missing.length,
  tbaVenueCount: apiEvents.filter(e => /tba/i.test(`${e.title} ${e.venue}`)).length,
  noCityCount: apiEvents.filter(e => !e.city).length,
  successfulQueryCount: successfulQueries.length,
  failedQueryCount: queryResults.length - successfulQueries.length,
  queries: queryResults.map(({ events, ...summary }) => summary),
  // Respuestas completas por consulta, además del consolidado sin duplicados.
  queryEvents: Object.fromEntries(queryResults.map(result => [result.date, result.events])),
  added,
  changed,
  unchangedIds: unchanged.map(e => e.id),
  notReturned: missing.map(event => ({ id: String(event.id), date: event.date, title: event.title, city: event.city })),
  events: apiEvents,
};
await fs.writeFile('bandsintown-audit.json', JSON.stringify(report, null, 2) + '\n');

const csvFields = ['id','date','end','title','venue','city','region','country','url','sources','status'];
const csvCell = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';
const rows = apiEvents.map(e => [
  e.id,e.date,e.end,e.title,e.venue,e.city,e.region,e.country,e.url,e.sources.join(';'),
  /tba/i.test(`${e.title} ${e.venue}`) ? 'TBA venue' : (!e.city ? 'no city' : 'located')
]);
const csv = [csvFields, ...rows].map(row => row.map(csvCell).join(',')).join('\n') + '\n';
await fs.writeFile('bandsintown-events.csv', csv);

console.log(JSON.stringify({
  baselineLocalCount: baseline.length,
  selectedQuery: report.selectedQuery,
  apiUniqueCount: apiEvents.length,
  successfulQueryCount: report.successfulQueryCount,
  failedQueryCount: report.failedQueryCount,
  queries: queryResults.map(({ date, ok, rawCount, uniqueCount, minDate, maxDate, error }) => ({
    date, ok, rawCount, uniqueCount, minDate, maxDate, error,
  })),
  added: added.length,
  changed: changed.length,
  unchanged: unchanged.length,
  notReturned: missing.length,
  tbaVenueCount: report.tbaVenueCount,
  noCityCount: report.noCityCount,
}, null, 2));
