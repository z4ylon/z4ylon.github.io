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

// Diagnóstico: consulta cada modalidad documentada de forma independiente.
// Así sabremos si el recorte aparece en "all", "past", "upcoming" o en los rangos.
const queryDates = ['all', 'past', 'upcoming', ...ranges];
const settled = await Promise.allSettled(queryDates.map(fetchEvents));
const queryResults = settled.map((result, index) => {
  const date = queryDates[index];
  if (result.status === 'rejected') {
    return { date, ok: false, error: String(result.reason) };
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

const allResult = queryResults.find(result => result.date === 'all' && result.ok);
const upcomingResult = queryResults.find(result => result.date === 'upcoming' && result.ok);
const rangeResults = queryResults.filter(result => ranges.includes(result.date) && result.ok);
const preferredEvents = allResult?.events
  ?? [...new Map([
    ...(upcomingResult?.events ?? []),
    ...rangeResults.flatMap(result => result.events),
  ].map(e => [e.id, e])).values()];
const apiEvents = [...new Map(preferredEvents.map(e => [e.id, e])).values()];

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

const report = {
  generatedAt: new Date().toISOString(),
  artistId: '15497266',
  source: 'Bandsintown for Artists API',
  selectedQuery: allResult ? 'all' : 'upcoming + successful date ranges (fallback diagnostic)',
  baselineLocalCount: baseline.length,
  apiUniqueCount: apiEvents.length,
  addedCount: added.length,
  changedCount: changed.length,
  unchangedCount: unchanged.length,
  notReturnedCount: missing.length,
  tbaVenueCount: apiEvents.filter(e => /tba/i.test(`${e.title} ${e.venue}`)).length,
  noCityCount: apiEvents.filter(e => !e.city).length,
  queries: queryResults.map(({ events, ...summary }) => summary),
  added,
  changed,
  unchangedIds: unchanged.map(e => e.id),
  notReturned: missing.map(event => ({ id: String(event.id), date: event.date, title: event.title, city: event.city })),
  events: apiEvents,
};
await fs.writeFile('bandsintown-audit.json', JSON.stringify(report, null, 2) + '\n');

const csvFields = ['id','date','end','title','venue','city','region','country','url','status'];
const csvCell = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';
const rows = apiEvents.map(e => [
  e.id,e.date,e.end,e.title,e.venue,e.city,e.region,e.country,e.url,
  /tba/i.test(`${e.title} ${e.venue}`) ? 'TBA venue' : (!e.city ? 'no city' : 'located')
]);
const csv = [csvFields, ...rows].map(row => row.map(csvCell).join(',')).join('\n') + '\n';
await fs.writeFile('bandsintown-events.csv', csv);
console.log(JSON.stringify({
  baselineLocalCount: baseline.length,
  selectedQuery: report.selectedQuery,
  apiUniqueCount: apiEvents.length,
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
