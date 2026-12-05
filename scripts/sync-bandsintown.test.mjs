import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const syncScript = path.join(here, 'sync-bandsintown.mjs');
const mockFetch = path.join(here, 'test-support', 'mock-bandsintown-fetch.mjs');

const day = (offset) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10) + 'T20:00:00';
};

function event(id, date, overrides = {}) {
  return {
    id: String(id),
    date,
    end: null,
    title: 'Evento ' + id,
    venue: 'Sala ' + id,
    city: 'Córdoba',
    region: 'Andalucía',
    country: 'Spain',
    description: 'Descripción editorial',
    lineup: ['Z4YLON'],
    url: 'https://www.bandsintown.com/e/' + id,
    soldOut: true,
    ...overrides,
  };
}

async function runScenario({ localPast = [], localUpcoming = [], stateEvents, retiredEvents = [], responses }) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'z4ylon-bandsintown-test-'));
  const originalEvents = {
    fetchedAt: '2026-01-01T00:00:00.000Z',
    past: localPast,
    upcoming: localUpcoming,
  };
  const originalState = {
    schemaVersion: 1,
    source: 'test fixture',
    lastSuccessfulAt: '2026-01-01T00:00:00.000Z',
    pastCount: localPast.length,
    upcomingCount: localUpcoming.length,
    events: stateEvents,
    missingEvents: [],
    retiredEvents,
  };

  await fs.mkdir(path.join(cwd, 'src', 'data'), { recursive: true });
  await fs.mkdir(path.join(cwd, '.github'), { recursive: true });
  await fs.writeFile(path.join(cwd, 'src', 'data', 'events.json'), JSON.stringify(originalEvents, null, 2));
  await fs.writeFile(path.join(cwd, '.github', 'bandsintown-api-state.json'), JSON.stringify(originalState, null, 2));

  const result = spawnSync(process.execPath, ['--import', mockFetch, syncScript], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      BANDSINTOWN_APP_ID: 'test-app-id',
      BIT_TEST_RESPONSES: JSON.stringify(responses),
      GITHUB_STEP_SUMMARY: path.join(cwd, 'summary.md'),
    },
  });

  const eventsAfter = JSON.parse(await fs.readFile(path.join(cwd, 'src', 'data', 'events.json'), 'utf8'));
  const stateAfter = JSON.parse(await fs.readFile(path.join(cwd, '.github', 'bandsintown-api-state.json'), 'utf8'));
  let report = null;
  try {
    report = JSON.parse(await fs.readFile(path.join(cwd, 'bandsintown-audit.json'), 'utf8'));
  } catch {}

  return {
    cwd,
    result,
    eventsBefore: originalEvents,
    stateBefore: originalState,
    eventsAfter,
    stateAfter,
    report,
  };
}

const response = (body) => ({ body });
const emptyResponses = { past: response([]), upcoming: response([]) };

test('actualiza la fecha y mueve el evento entre upcoming y past sin cambiar su ID', async () => {
  const moved = event('event-1', day(1));
  const result = await runScenario({
    localUpcoming: [moved],
    stateEvents: [{ id: moved.id, date: moved.date }],
    responses: {
      past: response([{ id: moved.id, datetime: day(-1), title: 'Evento 1', venue: { name: 'Sala 1', city: 'Córdoba', region: 'Andalucía', country: 'Spain' }, lineup: ['Z4YLON'] }]),
      upcoming: response([]),
    },
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.eventsAfter.upcoming.length, 0);
  assert.equal(result.eventsAfter.past.length, 1);
  assert.equal(result.eventsAfter.past[0].id, moved.id);
  assert.equal(result.eventsAfter.past[0].date, day(-1));
});

test('conserva un evento local ausente en ambas respuestas de la API', async () => {
  const local = event('event-2', day(-2));
  const result = await runScenario({
    localPast: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: emptyResponses,
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.eventsAfter.past.length, 1);
  assert.equal(result.eventsAfter.past[0].id, local.id);
  assert.equal(result.report.pendingMissingCount, 1);
});

test('retira del calendario un único evento futuro ausente y conserva su ficha archivada', async () => {
  const local = event('future-cancelled', day(2), {
    editorial: { featured: true, notes: 'Conservar datos internos' },
    media: [{ id: 'photo-1', type: 'photo' }],
  });
  const result = await runScenario({
    localUpcoming: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: emptyResponses,
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.eventsAfter.upcoming.some(item => item.id === local.id), false);
  assert.equal(result.eventsAfter.past.some(item => item.id === local.id), false);
  assert.equal(result.stateAfter.retiredEvents.length, 1);
  assert.equal(result.stateAfter.retiredEvents[0].id, local.id);
  assert.deepEqual(result.stateAfter.retiredEvents[0].editorial, local.editorial);
  assert.deepEqual(result.stateAfter.retiredEvents[0].media, local.media);
  assert.equal(result.report.retiredFutureCount, 1);
  assert.equal(result.report.status, 'synced');
});

test('si un evento futuro retirado vuelve a Bandsintown, se reactiva y recupera sus metadatos', async () => {
  const archived = event('future-restored', day(3), {
    editorial: { featured: true },
    retiredAt: '2026-12-01T10:00:00.000Z',
    retirementReason: 'missing_from_bandsintown',
  });
  const remote = {
    id: archived.id,
    datetime: archived.date,
    title: 'Evento reactivado',
    venue: { name: archived.venue, city: archived.city, region: archived.region, country: archived.country },
    lineup: ['Z4YLON'],
  };
  const result = await runScenario({
    stateEvents: [],
    retiredEvents: [archived],
    responses: { past: response([]), upcoming: response([remote]) },
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.eventsAfter.upcoming.length, 1);
  assert.equal(result.eventsAfter.upcoming[0].id, archived.id);
  assert.equal(result.eventsAfter.upcoming[0].title, 'Evento reactivado');
  assert.deepEqual(result.eventsAfter.upcoming[0].editorial, archived.editorial);
  assert.equal('retiredAt' in result.eventsAfter.upcoming[0], false);
  assert.equal(result.stateAfter.retiredEvents.length, 0);
  assert.equal(result.report.reactivatedCount, 1);
});

test('un fallo de consulta impide retirar un evento futuro', async () => {
  const local = event('future-api-error', day(2));
  const result = await runScenario({
    localUpcoming: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: {
      past: { status: 503, body: { error: 'service unavailable' } },
      upcoming: response([]),
    },
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
  assert.deepEqual(result.stateAfter, result.stateBefore);
});

test('conserva los eventos no devueltos ante una respuesta parcial', async () => {
  const first = event('event-3', day(-2));
  const second = event('event-4', day(-1));
  const result = await runScenario({
    localPast: [first, second],
    stateEvents: [
      { id: first.id, date: first.date },
      { id: second.id, date: second.date },
    ],
    responses: {
      past: response([{ id: first.id, datetime: first.date, title: first.title, venue: { name: first.venue, city: first.city, country: first.country }, lineup: first.lineup }]),
      upcoming: response([]),
    },
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.eventsAfter.past.length, 2);
  assert.deepEqual(result.eventsAfter.past.map(item => item.id).sort(), [first.id, second.id].sort());
  assert.equal(result.report.pendingMissingCount, 1);
});

test('bloquea una respuesta vacía que hace desaparecer varios eventos recientes', async () => {
  const first = event('event-5', day(-2));
  const second = event('event-6', day(-1));
  const result = await runScenario({
    localPast: [first, second],
    stateEvents: [
      { id: first.id, date: first.date },
      { id: second.id, date: second.date },
    ],
    responses: emptyResponses,
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
  assert.deepEqual(result.stateAfter, result.stateBefore);
});

test('bloquea JSON inválido y no toca los archivos persistentes', async () => {
  const local = event('event-7', day(-1));
  const result = await runScenario({
    localPast: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: {
      past: { rawText: '{json roto' },
      upcoming: response([]),
    },
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
  assert.deepEqual(result.stateAfter, result.stateBefore);
});

test('bloquea IDs duplicados en la respuesta', async () => {
  const duplicate = { id: 'duplicate', datetime: day(-1), title: 'Duplicado', venue: { name: 'Sala' } };
  const result = await runScenario({
    stateEvents: [],
    responses: {
      past: response([duplicate, duplicate]),
      upcoming: response([]),
    },
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
});

test('bloquea registros inválidos dentro de una respuesta', async () => {
  const result = await runScenario({
    stateEvents: [],
    responses: {
      past: response([{ id: 'bad-date', datetime: 'no-es-fecha' }]),
      upcoming: response([]),
    },
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
});

test('bloquea errores HTTP y mantiene intactos los datos', async () => {
  const local = event('event-8', day(-1));
  const result = await runScenario({
    localPast: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: {
      past: { status: 503, body: { error: 'service unavailable' } },
      upcoming: response([]),
    },
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
  assert.deepEqual(result.stateAfter, result.stateBefore);
});

test('preserva metadatos locales cuando la API devuelve campos vacíos', async () => {
  const local = event('event-9', day(-1));
  const result = await runScenario({
    localPast: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: {
      past: response([{
        id: local.id,
        datetime: local.date,
        title: '',
        description: '',
        lineup: [],
        offers: [],
        venue: { name: '', city: '', region: '', country: '' },
      }]),
      upcoming: response([]),
    },
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.eventsAfter.past[0].title, local.title);
  assert.equal(result.eventsAfter.past[0].venue, local.venue);
  assert.equal(result.eventsAfter.past[0].city, local.city);
  assert.equal(result.eventsAfter.past[0].description, local.description);
  assert.deepEqual(result.eventsAfter.past[0].lineup, local.lineup);
  assert.equal(result.eventsAfter.past[0].soldOut, true);
});

test('rechaza una respuesta que no sea una lista', async () => {
  const result = await runScenario({
    stateEvents: [],
    responses: {
      past: response({ error: 'unexpected response' }),
      upcoming: response([]),
    },
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.deepEqual(result.eventsAfter, result.eventsBefore);
});

test('preserva metadatos editoriales locales cuando la API actualiza los datos del evento', async () => {
  const local = event('event-editorial-1', day(-1), {
    editorial: {
      category: 'festival',
      tags: ['macrofiesta', 'open-format'],
      featured: true,
      notes: 'Crónica pendiente de redactar',
    },
    media: [
      { id: 'media-001', type: 'photo', role: 'gallery', order: 1 },
      { id: 'media-002', type: 'video', role: 'highlight', order: 2 },
    ],
    galleryOrder: 3,
    featured: true,
  });
  const result = await runScenario({
    localPast: [local],
    stateEvents: [{ id: local.id, date: local.date }],
    responses: {
      past: response([{
        id: local.id,
        datetime: day(-1),
        title: 'Título actualizado por Bandsintown',
        description: 'Descripción actualizada por Bandsintown',
        venue: {
          name: 'Nuevo recinto',
          city: 'Madrid',
          region: 'Comunidad de Madrid',
          country: 'Spain',
        },
        lineup: ['Z4YLON'],
      }]),
      upcoming: response([]),
    },
  });

  assert.equal(result.result.status, 0, result.result.stderr);
  const updated = result.eventsAfter.past.find(item => item.id === local.id);
  assert.ok(updated, 'el evento debe seguir en el histórico');
  assert.equal(updated.title, 'Título actualizado por Bandsintown');
  assert.equal(updated.venue, 'Nuevo recinto');
  assert.equal(updated.city, 'Madrid');
  assert.deepEqual(updated.editorial, local.editorial);
  assert.deepEqual(updated.media, local.media);
  assert.equal(updated.galleryOrder, 3);
  assert.equal(updated.featured, true);
});


test('bloquea una caída masiva de próximos para evitar retirar eventos por una respuesta anómala', async () => {
  const upcoming = Array.from({ length: 10 }, (_, index) =>
    event('future-bulk-' + index, day(index + 2)),
  );
  const result = await runScenario({
    localUpcoming: upcoming,
    stateEvents: upcoming.map(item => ({ id: item.id, date: item.date })),
    responses: emptyResponses,
  });

  assert.notEqual(result.result.status, 0);
  assert.equal(result.report.status, 'blocked');
  assert.match(result.report.anomalies.join(' '), /Caída anormal en upcoming/);
  assert.deepEqual(result.eventsAfter.upcoming, upcoming);
  assert.deepEqual(result.stateAfter.events, result.stateBefore.events);
});
