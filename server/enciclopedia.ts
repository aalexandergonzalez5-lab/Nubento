/**
 * Búsqueda en internet para Nubi, solo en sitios elegidos: Wikipedia en español (API pública, CC BY-SA 4.0), y solo
 * artículos de meteorología o astronomía. Se manda nada más que las palabras del tema: ni el lugar, ni la IP, ni la pregunta entera.
 */
import { norm } from '../src/asistente/entender.ts';

export interface Hallazgo {
  titulo: string;
  texto: string;
  url: string;
}
const API = 'https://es.wikipedia.org/w/api.php';
const UA = 'Nubento/0.1 (visor del tiempo; caché propia, pocos pedidos)';
/** El artículo tiene que hablar del tiempo o del clima. */
const METEO = /meteorol|climat|atmosf|tormenta|precipitacion|ciclon|huracan|nubes?\b|viento/g;
const CAT_ASTRO = /astronom|astrofisic|planetas?\b|estrellas?\b|galaxia|cosmolog|sistema solar|eclipse|constelacion|satelites de|satelites naturales|meteoroides|lluvias de meteoros|cometas\b|asteroides|luna\b|\bsol\b|estaciones del ano|telescopio/;
/** Mitología, horóscopo y ficción comparten nombres con los planetas. */
const NO_CIENCIA = /mitolog|diose?s\b|diosas|astrolog|zodiac|pelicul|album|cancion|novela|personajes|ficcion|banda|grupos de musica|videojuego|empresa/;
const COMUNES = new Set('que como cual cuando donde por para con sin los las del una uno unos unas son esta este hay fue mas muy sobre entre explicame explica contame significa forma forman funciona funcionan quiere decir diferencia sirve mide hizo paso argentina historia famosa famoso peor mejor cuanto cuanta cuantos cuantas tiene tienen proximo proxima ven ver cambia contame hablame noche hoy distancia lejos'.split(' '));
export const palabrasClave = (q: string) => norm(q).split(' ').filter((w) => w.length > 2 && !COMUNES.has(w)).slice(0, 6);

/** Hasta la última oración entera que entra. */
export function recortar(s: string, max = 520): string {
  const t = s.replace(/\s*\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const c = t.slice(0, max), i = c.lastIndexOf('. ');
  return i > 120 ? c.slice(0, i + 1) : `${c.slice(0, c.lastIndexOf(' '))}…`;
}

interface Pagina {
  title: string;
  index: number;
  extract?: string;
  fullurl?: string;
  pageprops?: { disambiguation?: string };
  categories?: { title: string }[];
}
export function elegir(paginas: Pagina[], claves: string[]): Hallazgo | null {
  for (const p of [...paginas].sort((a, b) => a.index - b.index)) {
    if (!p.extract || !p.fullurl?.startsWith('https://es.wikipedia.org/') || p.pageprops?.disambiguation !== undefined) continue;
    const ti = norm(p.title), tx = norm(p.extract), cat = norm((p.categories ?? []).map((c) => c.title).join(' '));
    const sirve = !NO_CIENCIA.test(cat) && (CAT_ASTRO.test(cat) || /meteorol|climat|tormenta|ciclon|huracan|tornado|nubes|vientos|precipitacion|atmosf/.test(cat) || (tx.match(METEO) ?? []).length >= 3);
    // Alguna palabra buscada en el título, para no contestar con un artículo que solo la nombra de paso.
    if (sirve && claves.some((c) => ti.includes(c.slice(0, Math.max(4, c.length - 2))))) return { titulo: p.title, texto: recortar(p.extract), url: p.fullurl };
  }
  return null;
}

/** Sin `pedir`, la búsqueda está apagada. */
export function createEnciclopedia(pedir: typeof fetch | null, now: () => number = Date.now) {
  const hechas = new Map<string, { at: number; r: Hallazgo | null }>();
  let minuto = 0, n = 0, pausa = 0;
  return async (pregunta: string): Promise<Hallazgo | null> => {
    if (!pedir) return null;
    const claves = palabrasClave(pregunta);
    if (!claves.length) return null;
    const k = claves.join(' ');
    const ya = hechas.get(k);
    if (ya && now() - ya.at < 24 * 3600_000) return ya.r;
    // Si Wikipedia pidió frenar, no se insiste. Y pocos pedidos: como mucho 5 por minuto entre todos.
    if (now() < pausa) return null;
    const m = Math.floor(now() / 60_000);
    if (m !== minuto) [minuto, n] = [m, 0];
    if (++n > 5) return null;
    const q = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: k, gsrlimit: '5', prop: 'extracts|info|pageprops|categories',
      exintro: '1', explaintext: '1', exlimit: '5', inprop: 'url', ppprop: 'disambiguation', cllimit: '100', clshow: '!hidden',
    });
    try {
      const r = await pedir(`${API}?${q}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(6000) });
      if (r.status === 429 || r.status === 503) {
        const s = Number(r.headers.get('retry-after'));
        pausa = now() + Math.max(10 * 60_000, Number.isFinite(s) ? s * 1000 : 0);
      }
      if (!r.ok) return null;
      const j = (await r.json()) as { query?: { pages?: Pagina[] } };
      const h = elegir(j.query?.pages ?? [], claves);
      if (hechas.size > 1000) hechas.clear();
      hechas.set(k, { at: now(), r: h });
      return h;
    } catch {
      return null;
    }
  };
}
