import { mkdir, readFile, writeFile } from 'node:fs/promises';

const APP_ID = process.env.BANDSINTOWN_APP_ID?.trim();
const ARTIST_ID = '15497266';
const API = `https://rest.bandsintown.com/artists/id_${ARTIST_ID}/events`;
const OUTPUT = 'artifacts';

if (!APP_ID) throw new Error('Falta el secreto BANDSINTOWN_APP_ID.');

const response = await fetch(
  `${API}?app_id=${encodeURIComponent(APP_ID)}&date=all`,
  { signal: AbortSignal.timeout(20000) },
);

if (!response.ok) {
  throw new Error(`Bandsintown respondió HTTP ${response.status}.`);
}

const apiEvents = await response.json();
if (!Array.isArray(apiEvents)) {
  throw new Error('Bandsintown no devolvió una lista de eventos. No se generará una comparación incompleta.');
}

const localData = JSON.parse(await readFile('src/data/events.json', 'utf8'));
const localEvents = [...(localData.upcoming ?? []), ...(localData.past ?? [])];
const validApiEvents = apiEvents.filter((event) =>
  event && event.id != null && typeof event.datetime === 'string',
);

const byId = new Map();
for (const event of validApiEvents) byId.set(String(event.id), event);

const localById = new Map();
for (const event of localEvents) {
  if (event?.id != null) localById.set(String(event.id), event);
}

const fields = ['datetime', 'title', 'venue', 'city', 'region', 'country'];
const changes = [];
const newEvents = [];
const unchangedEvents = [];
const apiIds = new Set(byId.keys());

for (const [id, event] of byId) {
  const local = localById.get(id);
  if (!local) {
    newEvents.push(event);
    continue;
  }

  const differences = {};
  const apiValues = {
    datetime: event.datetime,
    title: event.title || event.venue?.name || '',
    venue: event.venue?.name || '',
    city: event.venue?.city || '',
    region: event.venue?.region || '',
    country: event.venue?.country || '',
  };
  const localValues = {
    datetime: local.date,
    title: local.title,
    venue: local.venue,
    city: local.city,
    region: local.region,
    country: local.country,
  };

  for (const field of fields) {
    const before = localValues[field] ?? '';
    const after = apiValues[field] ?? '';
    if (String(before) !== String(after)) differences[field] = { local: before, bandsintown: after };
  }

  if (Object.keys(differences).length) {
    changes.push({ id, date: event.datetime, changes: differences, event });
  } else {
    unchangedEvents.push(event);
  }
}

const notReturnedByApi = [...localById]
  .filter(([id]) => !apiIds.has(id))
  .map(([id, event]) => ({ id, event, note: 'No aparece en la respuesta actual; no se elimina automáticamente del histórico.' }));

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
const normalized = validApiEvents.map((event) => {
  const city = event.venue?.city || '';
  const isPendingLocation = !city.trim() || /^(tba|por confirmar|pendiente)$/i.test(city.trim());
  return {
    id: String(event.id),
    date: event.datetime,
    status: event.datetime.slice(0, 10) < today ? 'past' : 'upcoming',
    title: event.title || event.venue?.name || '',
    venue: event.venue?.name || '',
    city,
    region: event.venue?.region || '',
    country: event.venue?.country || '',
    locationStatus: isPendingLocation ? 'pending' : 'resolved',
    url: event.url ? String(event.url).split('?')[0] : '',
  };
});

const seen = new Set();
const uniqueEvents = normalized.filter((event) => {
  if (seen.has(event.id)) return false;
  seen.add(event.id);
  return true;
});

const past = uniqueEvents.filter((event) => event.status === 'past');
const upcoming = uniqueEvents.filter((event) => event.status === 'upcoming');
const pendingLocation = uniqueEvents.filter((event) => event.locationStatus === 'pending');

const report = {
  generatedAt: new Date().toISOString(),
  artistId: ARTIST_ID,
  source: 'Bandsintown API date=all',
  localBaseline: {
    fetchedAt: localData.fetchedAt ?? null,
    uniqueEvents: localById.size,
  },
  bandsintown: {
    received: apiEvents.length,
    valid: validApiEvents.length,
    unique: uniqueEvents.length,
    past: past.length,
    upcoming: upcoming.length,
    pendingLocation: pendingLocation.length,
  },
  comparison: {
    new: newEvents.length,
    changed: changes.length,
    unchanged: unchangedEvents.length,
    notReturnedByApi: notReturnedByApi.length,
  },
  newEvents: newEvents.map((event) => ({ id: String(event.id), date: event.datetime, title: event.title || event.venue?.name || '', city: event.venue?.city || '', venue: event.venue?.name || '' })),
  changedEvents: changes.map(({ id, date, changes: changedFields }) => ({ id, date, changes: changedFields })),
  notReturnedByApi: notReturnedByApi.map(({ id, event }) => ({ id, date: event.date, title: event.title, city: event.city, venue: event.venue })),
};

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const columns = ['id', 'date', 'status', 'title', 'venue', 'city', 'region', 'country', 'locationStatus', 'url'];
const csv = [
  columns.join(','),
  ...uniqueEvents.map((event) => columns.map((column) => csvCell(event[column])).join(',')),
].join('\n');

await mkdir(OUTPUT, { recursive: true });
await writeFile(`${OUTPUT}/bandsintown-events.json`, JSON.stringify({ generatedAt: report.generatedAt, events: uniqueEvents }, null, 2));
await writeFile(`${OUTPUT}/bandsintown-events.csv`, csv);
await writeFile(`${OUTPUT}/bandsintown-comparison.json`, JSON.stringify(report, null, 2));

console.log(`Bandsintown: ${uniqueEvents.length} eventos únicos (${past.length} pasados, ${upcoming.length} próximos).`);
console.log(`Comparación con GitHub: ${newEvents.length} nuevos, ${changes.length} modificados, ${unchangedEvents.length} sin cambios, ${notReturnedByApi.length} no devueltos por la API.`);
console.log(`Ubicación pendiente: ${pendingLocation.length}. No se ha eliminado ningún evento del histórico local.`);
