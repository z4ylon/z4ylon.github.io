import fs from 'node:fs/promises';

const ARTIST_ID = '15497266';
const API = 'https://rest.bandsintown.com/artists/id_' + ARTIST_ID + '/events';
const APP_ID = process.env.BANDSINTOWN_APP_ID?.trim();
const STATE_PATH = '.github/bandsintown-api-state.json';
const EVENTS_PATH = 'src/data/events.json';
const now = new Date();
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);

if (!APP_ID) throw new Error('Falta el secreto BANDSINTOWN_APP_ID.');

function normalize(raw) {
  return {
    id: String(raw.id),
    date: String(raw.datetime),
    end: raw.ends_at ? String(raw.ends_at) : null,
    title: String(raw.title || '').trim(),
    venue: String(raw.venue?.name || '').trim(),
    city: String(raw.venue?.city || '').trim(),
    region: String(raw.venue?.region || '').trim(),
    country: String(raw.venue?.country || '').trim(),
    description: String(raw.description || '').trim(),
    lineup: Array.isArray(raw.lineup) ? raw.lineup : [],
    url: raw.url ? String(raw.url).split('?')[0] : null,
    ...(Array.isArray(raw.offers) && raw.offers.length > 0
      ? { soldOut: raw.offers.some(offer => offer?.status === 'sold out') }
      : {}),
  };
}

function comparable(event) {
  return {
    id: String(event.id),
    date: String(event.date),
    end: event.end ?? null,
    title: String(event.title || '').trim(),
    venue: String(event.venue || '').trim(),
    city: String(event.city || '').trim(),
    region: String(event.region || '').trim(),
    country: String(event.country || '').trim(),
    description: String(event.description || '').trim(),
    lineup: Array.isArray(event.lineup) ? event.lineup : [],
    url: event.url ? String(event.url).split('?')[0] : null,
    ...(event.soldOut === undefined ? {} : { soldOut: Boolean(event.soldOut) }),
  };
}

async function main() {
  const [state, localData] = await Promise.all([
    fs.readFile(STATE_PATH, 'utf8').then(JSON.parse),
    fs.readFile(EVENTS_PATH, 'utf8').then(JSON.parse),
  ]);

  if (!Array.isArray(state.events) || !Array.isArray(localData.upcoming)) {
    throw new Error('El histórico o el estado no contienen las listas esperadas.');
  }

  const url = new URL(API);
  url.searchParams.set('app_id', APP_ID);
  url.searchParams.set('date', 'upcoming');
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);

  const payload = await response.json();
  if (!Array.isArray(payload)) throw new Error('La respuesta no es una lista de eventos.');

  const invalid = payload.filter(event =>
    !event || event.id == null || typeof event.datetime !== 'string' ||
    Number.isNaN(Date.parse(event.datetime)),
  );
  if (invalid.length) throw new Error('La respuesta contiene ' + invalid.length + ' registros inválidos.');

  const remote = payload.map(normalize);
  const ids = remote.map(event => event.id);
  if (new Set(ids).size !== ids.length) throw new Error('La respuesta contiene IDs duplicados.');

  // El estado de auditoría conserva una fotografía compacta (ID y fecha).
  // Para comparar los campos editables usamos el calendario local publicado.
  const expectedIds = new Set(state.events
    .filter(event => event?.id && String(event.date || '').slice(0, 10) >= today)
    .map(event => String(event.id)));
  const localById = new Map(localData.upcoming
    .filter(event => event?.id != null)
    .map(event => [String(event.id), event]));

  const differences = [];
  const remoteIds = new Set(remote.map(event => event.id));
  for (const event of remote) {
    const local = localById.get(event.id);
    if (!expectedIds.has(event.id) || !local) {
      differences.push({ id: event.id, type: 'new' });
      continue;
    }
    const before = comparable(local);
    const after = comparable(event);
    const changed = Object.keys(after).filter(key =>
      JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null),
    );
    if (changed.length) differences.push({ id: event.id, type: 'changed', fields: changed });
  }
  for (const id of expectedIds) {
    if (!remoteIds.has(id)) differences.push({ id, type: 'missing' });
  }

  const report = {
    generatedAt: now.toISOString(),
    status: 'checked',
    apiUpcomingCount: remote.length,
    localUpcomingCount: expectedIds.size,
    changed: differences.length > 0,
    differences,
    note: differences.length
      ? 'Se solicita la auditoría general. La vigilancia rápida no modifica datos.'
      : 'Sin diferencias. No se solicita auditoría general.',
  };
  await fs.writeFile('bandsintown-watch.json', JSON.stringify(report, null, 2) + '\n');

  if (process.env.GITHUB_OUTPUT) {
    await fs.appendFile(process.env.GITHUB_OUTPUT, 'needs_audit=' + String(report.changed) + '\n');
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, [
      '# Vigilancia rápida Bandsintown',
      '',
      '- Resultado: ' + (report.changed ? 'cambios detectados' : 'sin cambios'),
      '- Eventos futuros en API: ' + report.apiUpcomingCount,
      '- Eventos futuros locales: ' + report.localUpcomingCount,
      '- Diferencias: ' + differences.length,
      '',
      report.note,
    ].join('\n') + '\n');
  }
  console.log(JSON.stringify(report, null, 2));
}

main().catch(error => {
  console.error('La vigilancia no pudo validar la consulta: ' + String(error));
  process.exitCode = 1;
});
