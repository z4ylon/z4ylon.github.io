import fs from 'node:fs/promises';

const ARTIST_ID = '15497266';
const API = 'https://rest.bandsintown.com/artists/id_' + ARTIST_ID + '/events';
const APP_ID = process.env.BANDSINTOWN_APP_ID?.trim();
const EVENTS_PATH = 'src/data/events.json';
const STATE_PATH = '.github/bandsintown-api-state.json';
const REPORT_PATH = 'bandsintown-audit.json';
const now = new Date();
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);
const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - 365 * 86400000).toISOString().slice(0, 10);

if (!APP_ID) throw new Error('Falta el secreto BANDSINTOWN_APP_ID.');

const report = {
  generatedAt: now.toISOString(),
  artistId: ARTIST_ID,
  source: 'Bandsintown for Artists API',
  mode: 'safe cumulative sync',
  status: 'running',
  anomalies: [],
  warnings: [],
  queries: [],
};

function addAnomaly(message) {
  report.anomalies.push(message);
}

function addWarning(message) {
  report.warnings.push(message);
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
  const fields = ['id', 'datetime', 'title', 'venue_name', 'city', 'region', 'country', 'url', 'description', 'lineup'];
  const rows = events.map(event => [
    event?.id, event?.datetime, event?.title, event?.venue?.name, event?.venue?.city,
    event?.venue?.region, event?.venue?.country, event?.url, event?.description, event?.lineup,
  ]);
  return [fields, ...rows].map(row => row.map(csvCell).join(',')).join('\n') + '\n';
}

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
    soldOut: Array.isArray(raw.offers) && raw.offers.length > 0
      ? raw.offers.some(offer => offer?.status === 'sold out')
      : undefined,
  };
}

async function fetchEvents(date) {
  const url = new URL(API);
  url.searchParams.set('app_id', APP_ID);
  url.searchParams.set('date', date);

  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);

  const payload = await response.json();
  if (!Array.isArray(payload)) throw new Error('La respuesta no es una lista de eventos.');

  const invalid = payload.filter(event =>
    !event || event.id == null || typeof event.datetime !== 'string' ||
    Number.isNaN(Date.parse(event.datetime)),
  );
  const valid = payload.filter(event =>
    event && event.id != null && typeof event.datetime === 'string' &&
    !Number.isNaN(Date.parse(event.datetime)),
  );

  const ids = valid.map(event => String(event.id));
  const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];

  return {
    date,
    raw: payload,
    events: valid.map(normalize),
    rawCount: payload.length,
    invalidCount: invalid.length,
    duplicateIds,
  };
}

function mergeEvent(local, remote) {
  const merged = { ...local, ...remote };
  for (const field of ['title', 'venue', 'city', 'region', 'country', 'description', 'url']) {
    if (!remote[field]) merged[field] = local[field] || '';
  }
  if (!remote.end) merged.end = local.end ?? null;
  if (!remote.lineup?.length) merged.lineup = local.lineup ?? [];
  if (remote.soldOut === undefined) merged.soldOut = local.soldOut ?? false;
  return merged;
}

function changedFields(before, after) {
  const fields = ['date', 'end', 'title', 'venue', 'city', 'region', 'country', 'description', 'lineup', 'url', 'soldOut'];
  return fields.filter(field => JSON.stringify(before[field] ?? null) !== JSON.stringify(after[field] ?? null));
}

function checkCountAnomaly(label, previous, current) {
  if (!Number.isInteger(previous) || previous < 0) return;
  if (previous > 0 && current === 0) {
    addAnomaly('La consulta ' + label + ' ha pasado de ' + previous + ' eventos a cero.');
    return;
  }
  if (previous === 0) return;

  const drop = previous - current;
  const dropRatio = drop / previous;
  const minimumDrop = Math.max(3, Math.ceil(previous * 0.4));
  if (drop >= minimumDrop && dropRatio >= 0.5) {
    addAnomaly('Caída anormal en ' + label + ': ' + previous + ' → ' + current + ' eventos (' + Math.round(dropRatio * 100) + ' %).');
    return;
  }

  const growthLimit = Math.max(previous * 3, previous + 8);
  if (current >= growthLimit) {
    addAnomaly('Aumento anormal en ' + label + ': ' + previous + ' → ' + current + ' eventos.');
  }
}

async function writeReport() {
  await fs.writeFile(REPORT_PATH, JSON.stringify(report, null, 2) + '\n');
}

let localData;
let state;
try {
  localData = JSON.parse(await fs.readFile(EVENTS_PATH, 'utf8'));
  state = JSON.parse(await fs.readFile(STATE_PATH, 'utf8'));
} catch (error) {
  throw new Error('No se pudo leer el histórico o el estado de auditoría: ' + String(error));
}

if (!Array.isArray(localData.past) || !Array.isArray(localData.upcoming)) {
  throw new Error('events.json no contiene las listas past y upcoming esperadas.');
}
if (!Array.isArray(state.events)) {
  throw new Error('El estado de auditoría no contiene una lista events válida.');
}

const localEvents = [...localData.past, ...localData.upcoming];
const localIds = localEvents.map(event => String(event?.id ?? ''));
if (localIds.some(id => !id)) addAnomaly('El histórico local contiene eventos sin identificador.');
if (new Set(localIds).size !== localIds.length) addAnomaly('El histórico local contiene identificadores duplicados.');

const results = await Promise.all(['past', 'upcoming'].map(async date => {
  try {
    return { ok: true, ...(await fetchEvents(date)) };
  } catch (error) {
    return { ok: false, date, error: String(error) };
  }
}));

for (const result of results) {
  if (!result.ok) {
    addAnomaly('Falló la consulta date=' + result.date + ': ' + result.error);
    report.queries.push({ date: result.date, ok: false, error: result.error });
    continue;
  }

  if (result.invalidCount > 0) {
    addAnomaly('La consulta ' + result.date + ' contiene ' + result.invalidCount + ' registros inválidos.');
  }
  if (result.duplicateIds.length > 0) {
    addAnomaly('La consulta ' + result.date + ' contiene IDs duplicados: ' + result.duplicateIds.join(', '));
  }

  await fs.writeFile('events-' + result.date + '.json', JSON.stringify(result.raw, null, 2) + '\n');
  await fs.writeFile('events-' + result.date + '.csv', toCsv(result.raw));

  report.queries.push({
    date: result.date,
    ok: true,
    rawCount: result.rawCount,
    validCount: result.events.length,
    invalidCount: result.invalidCount,
    duplicateCount: result.duplicateIds.length,
    minDate: result.events.map(event => event.date).sort()[0] ?? null,
    maxDate: result.events.map(event => event.date).sort().at(-1) ?? null,
  });
}

const successful = results.filter(result => result.ok);
report.successfulQueryCount = successful.length;
report.failedQueryCount = results.length - successful.length;

if (successful.length === 2) {
  const pastResult = results.find(result => result.date === 'past');
  const upcomingResult = results.find(result => result.date === 'upcoming');
  report.apiPastCount = pastResult.events.length;
  report.apiUpcomingCount = upcomingResult.events.length;

  // Los recuentos iniciales solo se usan durante el primer arranque.
  if (state.events.length === 0) {
    checkCountAnomaly('past', state.pastCount, pastResult.events.length);
    checkCountAnomaly('upcoming', state.upcomingCount, upcomingResult.events.length);
  } else {
    // Una ausencia futura individual es válida y se retira automáticamente.
    // Una caída masiva del conjunto upcoming puede ser un fallo de API:
    // se bloquea para evitar archivar muchos eventos por una respuesta anómala.
    const previousUpcoming = Number.isInteger(state.upcomingCount)
      ? state.upcomingCount
      : state.events.filter(event => String(event?.date || '').slice(0, 10) >= today).length;
    const currentUpcoming = upcomingResult.events.length;
    const upcomingDrop = previousUpcoming - currentUpcoming;
    const minimumUpcomingDrop = Math.max(3, Math.ceil(previousUpcoming * 0.4));
    if (
      previousUpcoming > 0 &&
      upcomingDrop >= minimumUpcomingDrop &&
      upcomingDrop / previousUpcoming >= 0.5
    ) {
      addAnomaly(
        'Caída anormal en upcoming: ' + previousUpcoming + ' → ' + currentUpcoming +
        ' eventos (' + Math.round(upcomingDrop / previousUpcoming * 100) + ' %).',
      );
    }
  }

  const apiById = new Map();
  for (const result of successful) {
    for (const event of result.events) {
      const previous = apiById.get(event.id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(event)) {
        addAnomaly('El mismo ID aparece con datos contradictorios entre past y upcoming: ' + event.id);
      } else {
        apiById.set(event.id, event);
      }
    }
  }

  // En el primer arranque, el histórico local actual sirve como referencia
  // únicamente para los eventos dentro de la ventana reciente. Después se usa
  // la última fotografía válida de la propia API.
  const referenceEvents = state.events.length > 0
    ? state.events.filter(event => event?.id && event?.date)
    : localEvents.filter(event => event?.id && event?.date);
  const referenceSource = state.events.length > 0 ? 'previous-api-snapshot' : 'current-local-history';
  const activePrevious = referenceEvents.filter(event => String(event.date).slice(0, 10) >= cutoff);
  const missingActive = activePrevious.filter(event => !apiById.has(String(event.id)));
  // La ventana de 365 días solo limita la revisión de eventos pasados.
  // Cualquier evento futuro, aunque sea de dentro de más de un año, debe
  // desaparecer del calendario si ya no está en ninguna de las dos consultas.
  const missingFuture = referenceEvents.filter(event =>
    String(event.date).slice(0, 10) >= today && !apiById.has(String(event.id)),
  );
  const missingPast = activePrevious.filter(event =>
    String(event.date).slice(0, 10) < today && !apiById.has(String(event.id)),
  );
  const missingLimit = Math.max(2, Math.ceil(activePrevious.length * 0.35));
  const previousMissing = Array.isArray(state.missingEvents) ? state.missingEvents : [];
  const pendingMissing = new Map();

  // Solo los eventos pasados ausentes requieren aprobación manual. Los futuros
  // se retiran del calendario público tras dos consultas correctas y se archivan.
  for (const event of previousMissing) {
    const id = String(event?.id ?? '');
    if (id && !apiById.has(id)) {
      const knownDate = String(event.date ?? '');
      if (knownDate && knownDate.slice(0, 10) < today) pendingMissing.set(id, {
        ...event,
        firstSeenAt: event.firstSeenAt ?? now.toISOString(),
      });
    }
  }
  for (const event of missingPast) {
    const id = String(event.id);
    const previous = pendingMissing.get(id);
    pendingMissing.set(id, {
      id,
      date: event.date,
      title: event.title || event.venue || '',
      firstSeenAt: previous?.firstSeenAt ?? now.toISOString(),
    });
  }
  const pendingMissingEvents = [...pendingMissing.values()]
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));

  // Las ausencias de eventos futuros son cancelaciones/retiros confirmados por
  // la ausencia simultánea en las dos consultas válidas de Bandsintown.
  const retiredEvents = new Map(
    (Array.isArray(state.retiredEvents) ? state.retiredEvents : [])
      .filter(item => item?.id != null)
      .map(item => [String(item.id), item]),
  );
  const localForRetirement = new Map(localEvents.filter(event => event?.id != null).map(event => [String(event.id), event]));
  const retiredNow = [];
  for (const event of missingFuture) {
    const id = String(event.id);
    const previous = retiredEvents.get(id);
    const archivedEvent = localForRetirement.get(id) ?? {
      id,
      date: event.date,
      title: event.title || '',
    };
    retiredEvents.set(id, {
      ...archivedEvent,
      id,
      retiredAt: previous?.retiredAt ?? now.toISOString(),
      retirementReason: 'missing_from_bandsintown',
    });
    retiredNow.push(id);
  }

  const reactivatedEvents = [];
  for (const [id, remote] of apiById) {
    const archived = retiredEvents.get(id);
    if (archived) {
      // Si el evento vuelve a publicarse en Bandsintown, recuperamos también
      // los metadatos locales y lo sacamos del archivo de retirados.
      const { retiredAt: _retiredAt, retirementReason: _retirementReason, ...archivedData } = archived;
      const restored = mergeEvent(archivedData, remote);
      apiById.set(id, restored);
      retiredEvents.delete(id);
      reactivatedEvents.push(id);
    }
  }

  if (missingPast.length >= missingLimit && missingPast.length > 0) {
    addAnomaly('Han desaparecido de la API ' + missingPast.length + ' eventos pasados dentro de la ventana esperada (límite smart: ' + missingLimit + ').');
  } else if (pendingMissingEvents.length > 0) {
    addWarning('Hay ' + pendingMissingEvents.length + ' evento(s) pasados pendientes de aprobación manual por ausencia en la API. Se conservarán en el histórico.');
  }

  if (activePrevious.length > 0) {
    const growthLimit = Math.max(activePrevious.length * 3, activePrevious.length + 8);
    if (apiById.size >= growthLimit) {
      addAnomaly('Aumento anormal del conjunto de eventos activos: ' + activePrevious.length + ' → ' + apiById.size + '.');
    }
  }

  report.apiUniqueCount = apiById.size;
  report.referenceSource = referenceSource;
  report.activePreviousCount = activePrevious.length;
  report.activeMissingCount = missingActive.length;
  report.activeMissingIds = missingActive.map(event => String(event.id));
  report.missingFutureCount = missingFuture.length;
  report.missingFutureIds = missingFuture.map(event => String(event.id));
  report.missingPastCount = missingPast.length;
  report.missingPastIds = missingPast.map(event => String(event.id));
  report.retiredFutureCount = retiredNow.length;
  report.retiredFutureIds = retiredNow;
  report.reactivatedCount = reactivatedEvents.length;
  report.reactivatedIds = reactivatedEvents;
  report.pendingMissingCount = pendingMissingEvents.length;
  report.pendingMissingIds = pendingMissingEvents.map(event => String(event.id));

  const localById = new Map(localEvents.filter(event => event?.id != null).map(event => [String(event.id), event]));
  const mergedById = new Map(localById);
  // Los futuros ausentes salen del calendario, pero su ficha completa queda
  // preservada en retiredEvents para auditoría y posible reactivación.
  for (const event of missingFuture) mergedById.delete(String(event.id));
  const added = [];
  const changed = [];
  const unchanged = [];

  for (const [id, remote] of apiById) {
    const archivedForRestore = reactivatedEvents.includes(id)
      ? (Array.isArray(state.retiredEvents) ? state.retiredEvents.find(item => String(item?.id) === id) : null)
      : null;
    const local = localById.get(id) ?? (archivedForRestore
      ? (({ retiredAt: _retiredAt, retirementReason: _retirementReason, ...archivedData }) => archivedData)(archivedForRestore)
      : null);
    if (!local) {
      added.push(remote);
      mergedById.set(id, {
        ...remote,
        title: remote.title || remote.venue || '',
        end: remote.end ?? null,
        lineup: remote.lineup ?? [],
        soldOut: remote.soldOut ?? false,
      });
      continue;
    }

    const merged = mergeEvent(local, remote);
    const fields = changedFields(local, merged);
    if (fields.length) changed.push({ id, fields, before: local, after: merged });
    else unchanged.push(id);
    mergedById.set(id, merged);
  }

  report.localBaselineCount = localEvents.length;
  report.addedCount = added.length;
  report.changedCount = changed.length;
  report.unchangedCount = unchanged.length;
  const notReturnedLocal = localEvents.filter(event => !apiById.has(String(event.id)));
  report.notReturnedCount = notReturnedLocal.length;
  report.notReturnedWithinWindowCount = notReturnedLocal.filter(event => String(event.date).slice(0, 10) >= cutoff).length;
  report.notReturnedOutsideWindowCount = report.notReturnedCount - report.notReturnedWithinWindowCount;
  report.notReturnedIds = notReturnedLocal
    .map(event => ({ id: String(event.id), date: event.date, title: event.title }));

  if (report.anomalies.length === 0) {
    const merged = [...mergedById.values()];
    const past = merged
      .filter(event => String(event.date).slice(0, 10) < today)
      .sort((a, b) => b.date.localeCompare(a.date));
    const upcoming = merged
      .filter(event => String(event.date).slice(0, 10) >= today)
      .sort((a, b) => a.date.localeCompare(b.date));

    // El estado de la API se ordena de forma estable para evitar diferencias
    // artificiales entre ejecuciones idénticas.
    const nextEvents = [...apiById.values()]
      .map(event => ({ id: event.id, date: event.date }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

    const eventDataChanged =
      JSON.stringify(past) !== JSON.stringify(localData.past) ||
      JSON.stringify(upcoming) !== JSON.stringify(localData.upcoming);
    const nextEventsData = {
      // fetchedAt representa la última modificación real de los datos publicados,
      // no la hora de cada auditoría.
      fetchedAt: eventDataChanged ? now.toISOString() : (localData.fetchedAt ?? now.toISOString()),
      upcoming,
      past,
    };

    const apiSnapshotChanged =
      JSON.stringify(nextEvents) !== JSON.stringify(state.events) ||
      JSON.stringify(pendingMissingEvents) !== JSON.stringify(state.missingEvents ?? []) ||
      pastResult.events.length !== state.pastCount ||
      upcomingResult.events.length !== state.upcomingCount;
    const dataChanged = apiSnapshotChanged || eventDataChanged;

    const nextState = {
      schemaVersion: 1,
      source: 'Bandsintown API date=past + date=upcoming',
      // Marca del último cambio de datos validado; no cambia en auditorías sin novedades.
      lastSuccessfulAt: dataChanged
        ? now.toISOString()
        : (state.lastSuccessfulAt ?? now.toISOString()),
      pastCount: pastResult.events.length,
      upcomingCount: upcomingResult.events.length,
      events: nextEvents,
      missingEvents: pendingMissingEvents,
      retiredEvents: [...retiredEvents.values()]
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id))),
    };

    await fs.writeFile(EVENTS_PATH, JSON.stringify(nextEventsData, null, 2) + '\n');
    await fs.writeFile(STATE_PATH, JSON.stringify(nextState, null, 2) + '\n');

    report.status = 'synced';
    report.finalLocalCount = merged.length;
    report.pastCount = past.length;
    report.upcomingCount = upcoming.length;
    report.changedFields = changed.map(item => ({ id: item.id, fields: item.fields }));
  }
}

if (successful.length !== 2) report.status = 'blocked';
else if (report.anomalies.length > 0) report.status = 'blocked';
else report.status = 'synced';

if (report.status === 'blocked') {
  report.note = 'Sin cambios en events.json ni en el estado de auditoría. El histórico local permanece intacto.';
} else {
  report.note = 'Sincronización validada. Los eventos futuros ausentes se retiran del calendario y se archivan; los eventos pasados ausentes se conservan para aprobación manual.';
}

await writeReport();

if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = [
    '# Auditoría Bandsintown',
    '',
    '**Estado:** ' + (report.status === 'synced' ? 'Sincronización validada' : 'BLOQUEADA'),
    '- Consultas correctas: ' + report.successfulQueryCount + '/2',
    '- Eventos recibidos: ' + (report.apiUniqueCount ?? 'no disponible') +
      ' (past: ' + (report.apiPastCount ?? '—') + ', upcoming: ' + (report.apiUpcomingCount ?? '—') + ')',
    '- Histórico local: ' + (report.localBaselineCount ?? 'no actualizado') + ' → ' + (report.finalLocalCount ?? 'sin cambios'),
    '- Eventos nuevos: ' + (report.addedCount ?? 0),
    '- Eventos modificados: ' + (report.changedCount ?? 0),
    '- Eventos locales no devueltos por la API: ' + (report.notReturnedCount ?? 'no disponible'),
    '- Futuros retirados automáticamente: ' + (report.retiredFutureCount ?? 0),
    '- Pasados pendientes de aprobación: ' + (report.missingPastCount ?? 0),
    '- No devueltos dentro de la ventana reciente: ' + (report.notReturnedWithinWindowCount ?? 'no disponible'),
    '',
    report.note ?? '',
  ];

  if (report.warnings.length) {
    summary.push('', '## Avisos', ...report.warnings.map(item => '- ' + item));
  }
  if (report.anomalies.length) {
    summary.push('', '## Anomalías: sincronización bloqueada', ...report.anomalies.map(item => '- ' + item));
  }

  await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
}

console.log(JSON.stringify({
  status: report.status,
  successfulQueries: report.successfulQueryCount,
  failedQueries: report.failedQueryCount,
  anomalies: report.anomalies,
  warnings: report.warnings,
  localBefore: report.localBaselineCount,
  apiUnique: report.apiUniqueCount,
  added: report.addedCount,
  changed: report.changedCount,
  notReturned: report.notReturnedCount,
  finalLocalCount: report.finalLocalCount,
}, null, 2));

if (report.status === 'blocked') process.exitCode = 1;
