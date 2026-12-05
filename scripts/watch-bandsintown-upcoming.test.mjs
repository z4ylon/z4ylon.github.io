import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const watcher = path.join(here, 'watch-bandsintown-upcoming.mjs');
const mockFetch = path.join(here, 'test-support', 'mock-bandsintown-fetch.mjs');

function futureDay(offset) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10) + 'T20:00:00';
}

function localEvent(id, date, overrides = {}) {
  return {
    id: String(id), date, end: null, title: 'Evento ' + id,
    venue: 'Sala ' + id, city: 'Córdoba', region: 'Andalucía',
    country: 'Spain', description: 'Descripción', lineup: ['Z4YLON'],
    url: 'https://www.bandsintown.com/e/' + id, soldOut: false, ...overrides,
  };
}

function remoteEvent(event, overrides = {}) {
  return {
    id: event.id, datetime: event.date, title: event.title,
    ends_at: event.end, description: event.description,
    lineup: event.lineup, url: event.url,
    venue: {
      name: event.venue, city: event.city,
      region: event.region, country: event.country,
    },
    ...overrides,
  };
}

async function runWatch({ localUpcoming = [], stateEvents, response }) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'z4ylon-bandsintown-watch-'));
  await fs.mkdir(path.join(cwd, '.github'), { recursive: true });
  await fs.mkdir(path.join(cwd, 'src', 'data'), { recursive: true });
  await fs.writeFile(path.join(cwd, '.github', 'bandsintown-api-state.json'), JSON.stringify({
    events: stateEvents,
  }));
  await fs.writeFile(path.join(cwd, 'src', 'data', 'events.json'), JSON.stringify({
    past: [], upcoming: localUpcoming,
  }));
  const output = path.join(cwd, 'github-output.txt');
  const result = spawnSync(process.execPath, ['--import', mockFetch, watcher], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      BANDSINTOWN_APP_ID: 'test-app-id',
      BIT_TEST_RESPONSES: JSON.stringify({ upcoming: response }),
      GITHUB_OUTPUT: output,
    },
  });
  const report = await fs.readFile(path.join(cwd, 'bandsintown-watch.json'), 'utf8').then(JSON.parse).catch(() => null);
  const githubOutput = await fs.readFile(output, 'utf8').catch(() => '');
  return { result, report, githubOutput };
}

test('no solicita auditoría general cuando los próximos eventos no han cambiado', async () => {
  const event = localEvent('watch-1', futureDay(4));
  const result = await runWatch({
    localUpcoming: [event],
    stateEvents: [{ id: event.id, date: event.date }],
    response: { body: [remoteEvent(event)] },
  });
  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.report.changed, false);
  assert.match(result.githubOutput, /needs_audit=false/);
});

test('detecta un evento nuevo y solicita auditoría general', async () => {
  const event = localEvent('watch-new', futureDay(5));
  const result = await runWatch({
    localUpcoming: [],
    stateEvents: [],
    response: { body: [remoteEvent(event)] },
  });
  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.report.changed, true);
  assert.equal(result.report.differences[0].type, 'new');
  assert.match(result.githubOutput, /needs_audit=true/);
});

test('detecta la desaparición de un evento futuro y solicita auditoría general', async () => {
  const event = localEvent('watch-missing', futureDay(3));
  const result = await runWatch({
    localUpcoming: [event],
    stateEvents: [{ id: event.id, date: event.date }],
    response: { body: [] },
  });
  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.report.changed, true);
  assert.equal(result.report.differences[0].type, 'missing');
  assert.match(result.githubOutput, /needs_audit=true/);
});

test('detecta cambios en los datos del evento y solicita auditoría general', async () => {
  const event = localEvent('watch-changed', futureDay(6));
  const result = await runWatch({
    localUpcoming: [event],
    stateEvents: [{ id: event.id, date: event.date }],
    response: { body: [remoteEvent(event, { title: 'Título cambiado' })] },
  });
  assert.equal(result.result.status, 0, result.result.stderr);
  assert.equal(result.report.changed, true);
  assert.equal(result.report.differences[0].type, 'changed');
  assert.ok(result.report.differences[0].fields.includes('title'));
});

test('un error de consulta falla de forma segura y no genera una solicitud de auditoría', async () => {
  const event = localEvent('watch-error', futureDay(2));
  const result = await runWatch({
    localUpcoming: [event],
    stateEvents: [{ id: event.id, date: event.date }],
    response: { status: 503, body: { error: 'service unavailable' } },
  });
  assert.notEqual(result.result.status, 0);
  assert.equal(result.githubOutput, '');
});
