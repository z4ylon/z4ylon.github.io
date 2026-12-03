import fs from 'node:fs/promises';

const API = 'https://rest.bandsintown.com/artists/id_15497266/events';
const APP_ID = process.env.BANDSINTOWN_APP_ID?.trim();
if (!APP_ID) throw new Error('Falta el secreto BANDSINTOWN_APP_ID');

const fallback = JSON.parse(await fs.readFile('src/data/events.json', 'utf8'));
const baseline = [...(fallback.past ?? []), ...(fallback.upcoming ?? [])];

async function fetchEvents(date) {
  const url = new URL(API);
  url.searchParams.set('app_id', APP_ID);
  url.searchParams.set('date', date);

  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Bandsintown HTTP ${response.status} al consultar date=${date}`);

  const data = await response.json();
  if (!Array.isArray(data)) throw new Error(`Respuesta no válida para date=${date}: se esperaba un array`);
  return data;
}

function csvCell(value) {
  const serialized = value == null
    ? ''
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);
  return '"' + serialized.replaceAll('"', '""') + '"';
}

function toCsv(events) {
  const fields = [
    'id', 'datetime', 'title', 'venue_name', 'city', 'region',
    'country', 'url', 'description', 'lineup',
  ];
  const rows = events.map(event => [
    event.id,
    event.datetime,
    event.title,
    event.venue?.name,
    event.venue?.city,
    event.venue?.region,
    event.venue?.country,
    event.url,
    event.description,
    event.lineup,
  ]);
  return [fields, ...rows].map(row => row.map(csvCell).join(',')).join('\n') + '\n';
}

function summarize(date, result) {
  if (!result.ok) {
    return { date, ok: false, error: result.error, rawCount: null, uniqueCount: null };
  }

  const events = result.events;
  const valid = events.filter(event => event?.id != null && event.datetime);
  const ids = valid.map(event => String(event.id));
  const uniqueIds = [...new Set(ids)];
  const dates = valid.map(event => event.datetime).sort();

  return {
    date,
    ok: true,
    rawCount: events.length,
    validCount: valid.length,
    uniqueCount: uniqueIds.length,
    duplicateCount: valid.length - uniqueIds.length,
    invalidCount: events.length - valid.length,
    minDate: dates[0] ?? null,
    maxDate: dates.at(-1) ?? null,
    ids: uniqueIds,
  };
}

// Las dos respuestas se descargan y exportan por separado.
// No se usa "all" ni rangos históricos: queremos medir exactamente
// qué puede recuperar la API con sus consultas de pasados y futuros.
const [pastResult, upcomingResult] = await Promise.all(
  ['past', 'upcoming'].map(async date => {
    try {
      return { date, ok: true, events: await fetchEvents(date) };
    } catch (error) {
      return { date, ok: false, error: String(error) };
    }
  }),
);

const results = [pastResult, upcomingResult];
for (const result of results) {
  if (!result.ok) continue;
  const suffix = result.date;
  await fs.writeFile(`events-${suffix}.json`, JSON.stringify(result.events, null, 2) + '\n');
  await fs.writeFile(`events-${suffix}.csv`, toCsv(result.events));
}

const summaries = results.map(result => summarize(result.date, result));
const successful = results.filter(result => result.ok);
const allValidEvents = successful.flatMap(result =>
  result.events.filter(event => event?.id != null && event.datetime),
);
const apiIds = new Set(allValidEvents.map(event => String(event.id)));
const localIds = new Set(baseline.filter(event => event.id != null).map(event => String(event.id)));
const missingLocal = [...localIds].filter(id => !apiIds.has(id));

const report = {
  generatedAt: new Date().toISOString(),
  artistId: '15497266',
  source: 'Bandsintown API',
  mode: 'separate past and upcoming exports',
  baselineLocalCount: baseline.length,
  apiRawCount: successful.reduce((sum, result) => sum + result.events.length, 0),
  apiUniqueCount: apiIds.size,
  localIdsNotReturnedByApi: missingLocal.length,
  localIdsNotReturned: missingLocal,
  successfulQueryCount: successful.length,
  failedQueryCount: results.length - successful.length,
  queries: summaries,
  exports: results.filter(result => result.ok).map(result => ({
    date: result.date,
    json: `events-${result.date}.json`,
    csv: `events-${result.date}.csv`,
  })),
  note: 'Este diagnóstico no modifica src/data/events.json ni publica la web. La ausencia de un ID en la API no significa que el evento haya sido eliminado de Bandsintown.',
};

await fs.writeFile('bandsintown-audit.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));

if (results.some(result => !result.ok)) {
  process.exitCode = 1;
}
