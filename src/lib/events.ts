import fallback from '@/data/events.json';

export type ShowEvent = {
  id: string;
  date: string;
  end: string | null;
  title: string;
  venue: string;
  city: string;
  region: string;
  country: string;
  description: string;
  lineup: string[];
  url: string | null;
  soldOut: boolean;
};

export type EventsData = { upcoming: ShowEvent[]; past: ShowEvent[]; fetchedAt: string };

const API = 'https://rest.bandsintown.com/artists/id_15497266/events';
const APP_ID = import.meta.env.BANDSINTOWN_APP_ID?.trim();

// Convierte la respuesta cruda de Bandsintown al formato de la web.
export function normalizeEvent(e: any): ShowEvent {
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
    soldOut: Array.isArray(e.offers) && e.offers.some((o: any) => o.status === 'sold out'),
  };
}

function parseEventList(data: unknown): ShowEvent[] {
  if (!Array.isArray(data)) throw new Error('Respuesta de eventos no válida');

  return data
    .filter((e: any) => e && e.id != null && typeof e.datetime === 'string' && !Number.isNaN(Date.parse(e.datetime)))
    .map(normalizeEvent);
}

async function fetchEvents(date: string): Promise<ShowEvent[]> {
  if (!APP_ID) throw new Error('Falta el secreto BANDSINTOWN_APP_ID');

  const url = `${API}?app_id=${encodeURIComponent(APP_ID)}&date=${encodeURIComponent(date)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Bandsintown HTTP ${response.status} (${date})`);

  return parseEventList(await response.json());
}

/**
 * Fusiona el respaldo local con la respuesta actual de Bandsintown por ID.
 * La API prevalece cuando trae un dato; el respaldo completa campos vacíos.
 * Esto permite actualizar un TBA sin duplicarlo cuando se concreta su ubicación.
 */
function mergeEvents(localEvents: ShowEvent[], apiEvents: ShowEvent[]): ShowEvent[] {
  const merged = new Map<string, ShowEvent>();

  for (const event of localEvents) {
    if (event.id) merged.set(event.id, event);
  }

  for (const event of apiEvents) {
    if (!event.id) continue;
    const local = merged.get(event.id);
    if (!local) {
      merged.set(event.id, event);
      continue;
    }

    merged.set(event.id, {
      ...local,
      ...event,
      title: event.title || local.title,
      venue: event.venue || local.venue,
      city: event.city || local.city,
      region: event.region || local.region,
      country: event.country || local.country,
      description: event.description || local.description,
      lineup: event.lineup.length ? event.lineup : local.lineup,
      url: event.url || local.url,
    });
  }

  return [...merged.values()];
}

/**
 * Recupera el histórico por bloques de tres años y lo combina con el respaldo local.
 * Así una respuesta parcial de Bandsintown nunca elimina actuaciones ya archivadas.
 */
let cache: Promise<EventsData> | undefined;

export function getEvents(): Promise<EventsData> {
  const fallbackData = fallback as EventsData;
  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);
  const localEvents = [...(fallbackData.upcoming ?? []), ...(fallbackData.past ?? [])];

  const fallbackPast = localEvents.filter((e) => e.date.slice(0, 10) < today);
  const fallbackUpcoming = localEvents.filter((e) => e.date.slice(0, 10) >= today);

  if (!APP_ID) {
    return Promise.resolve({
      upcoming: fallbackUpcoming.sort((a, b) => a.date.localeCompare(b.date)),
      past: fallbackPast.sort((a, b) => b.date.localeCompare(a.date)),
      fetchedAt: fallbackData.fetchedAt,
    });
  }

  const currentYear = Number(today.slice(0, 4));
  const ranges: string[] = [];
  for (let start = 2015; start <= currentYear; start += 3) {
    const end = Math.min(start + 2, currentYear);
    ranges.push(`${start}-01-01,${end}-12-31`);
  }

  cache ??= (async () => {
    const [upcomingResult, ...pastResults] = await Promise.allSettled([
      fetchEvents('upcoming'),
      ...ranges.map(fetchEvents),
    ]);

    const apiPast = pastResults.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    const apiFullyWorked = upcomingResult.status === 'fulfilled' && pastResults.every((result) => result.status === 'fulfilled');

    // Fusiona primero todo el histórico por ID y después vuelve a separar por fecha.
    // Así, si un evento cambia de día y pasa de pasado a próximo (o al revés),
    // no permanece en la lista antigua ni aparece duplicado.
    const merged = mergeEvents(
      localEvents,
      [...apiPast, ...(upcomingResult.status === 'fulfilled' ? upcomingResult.value : [])],
    );

    const past = merged
      .filter((e) => e.date.slice(0, 10) < today)
      .sort((a, b) => b.date.localeCompare(a.date));

    const upcoming = (upcomingResult.status === 'fulfilled'
      ? merged.filter((e) => e.date.slice(0, 10) >= today)
      : fallbackUpcoming)
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      upcoming: upcoming.sort((a, b) => a.date.localeCompare(b.date)),
      past,
      fetchedAt: apiFullyWorked ? now.toISOString() : fallbackData.fetchedAt,
    };
  })();

  return cache;
}

/** Los eventos privados se muestran sin datos personales, igual que en Bandsintown. */
export const isPrivate = (e: ShowEvent) => /evento privado/i.test(e.title) || /evento privado/i.test(e.venue);

/** Extrae la línea de géneros de la descripción (p. ej. "COMERCIAL - LATINO - TECH HOUSE"). */
export function genresOf(e: ShowEvent): string[] {
  const line = e.description.split('\n').find((l) => /^[A-ZÁÉÍÓÚÑ&' ]+( ?[-–] ?[A-ZÁÉÍÓÚÑ&' ]+){1,}$/.test(l.trim()));
  return line ? line.split(/ ?[-–] ?/).map((g) => g.trim()).filter(Boolean) : [];
}

export function cityStats(events: ShowEvent[]) {
  const map = new Map<string, number>();
  for (const e of events) {
    const c = e.city || 'Online';
    map.set(c, (map.get(c) ?? 0) + 1);
  }
  return [...map.entries()].map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count);
}

/** Indicadores de trayectoria calculados a partir del archivo de eventos. */
export function careerStats(events: EventsData) {
  const past = events.past;

  const yearsRecorded = past
    .map((e) => Number(e.date.slice(0, 4)))
    .filter((year) => Number.isFinite(year) && year > 0);

  const firstYear = yearsRecorded.length ? Math.min(...yearsRecorded) : null;
  const years = firstYear === null ? 0 : new Date().getFullYear() - firstYear;

  const cities = cityStats(past).filter((c) => c.city !== 'Online');

  const venues = new Set(
    past
      .filter((e) => !/evento privado/i.test(`${e.title} ${e.venue}`))
      .map((e) => e.venue.trim().toLowerCase())
      .filter(Boolean),
  );

  return [
    { value: years, prefix: '+', label: 'años entre cabinas' },
    { value: 4000, prefix: '+', label: 'asistentes en un solo show' },
    { value: past.length, prefix: '', label: 'shows realizados' },
    { value: cities.length, prefix: '', label: 'ciudades con actuaciones' },
    { value: venues.size, prefix: '', label: 'espacios registrados' },
  ];
}
