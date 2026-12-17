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

// Convierte una respuesta cruda de Bandsintown al formato utilizado por la web.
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

/**
 * La web utiliza exclusivamente el histórico local validado.
 * La API se consulta en el workflow de sincronización, que actualiza events.json
 * solo después de superar las comprobaciones de seguridad.
 */
export function getEvents(): Promise<EventsData> {
  const fallbackData = fallback as EventsData;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  const byId = new Map<string, ShowEvent>();
  const withoutId: ShowEvent[] = [];

  for (const event of [...(fallbackData.past ?? []), ...(fallbackData.upcoming ?? [])]) {
    if (event.id) byId.set(String(event.id), event);
    else withoutId.push(event);
  }

  const all = [...byId.values(), ...withoutId];
  const past = all
    .filter(event => event.date.slice(0, 10) < today)
    .sort((a, b) => b.date.localeCompare(a.date));
  const upcoming = all
    .filter(event => event.date.slice(0, 10) >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  return Promise.resolve({
    upcoming,
    past,
    fetchedAt: fallbackData.fetchedAt,
  });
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
    { value: cities.length, prefix: '', label: 'municipios con actuaciones' },
    { value: venues.size, prefix: '', label: 'espacios registrados' },
  ];
}
