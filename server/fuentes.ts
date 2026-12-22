/**
 * De dónde saca Nubi lo que no sabe: una lista cerrada de organismos de ciencia, siempre con el link.
 *  - Con texto: AEMET (MeteoGlosario Visual; permite reproducir las definiciones citándola) y NASA Ciencia en español.
 *  - Solo el link, para leer más: OMM, NOAA y su Servicio Meteorológico, SMN y NASA Space Place.
 * Se mandan nada más que las palabras del tema: ni el lugar, ni la IP, ni la pregunta entera.
 */
import { esAstro, norm } from '../src/asistente/entender.ts';
import { AEMET } from './aemet-terminos.ts';
import { palabrasClave, recortar } from './enciclopedia.ts';

export interface Link { texto: string; url: string }
export interface Hallado { titulo: string; texto: string; org: string; link: Link }

/** Sin acentos: en un encabezado no son válidos y hay sitios que rechazan el pedido. */
const UA = 'Nubento/0.1 (visor del tiempo)';
const NASA = 'https://ciencia.nasa.gov';
const URL_AEMET = 'https://meteoglosario.aemet.es/es/termino/';

/** Singular y plural iguales. */
const raiz = (w: string) => w.replace(/s$/, '').replace(/e$/, '');
const raices = (s: string) => palabrasClave(s).map(raiz);
const limpio = (h: string) =>
  h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').replace(/ ([.,;:)])/g, '$1').replace(/\( /g, '(').trim();

const INDICE = AEMET.map((s) => ({ s, w: raices(s.slice(s.indexOf('_') + 1).replace(/-/g, ' ')) })).filter((x) => x.w.length);
/** El término de AEMET que cubre todo lo que se pregunta: «viento zonda» no es «viento». */
export function terminoAemet(pregunta: string): string | null {
  const k = raices(pregunta);
  if (!k.length) return null;
  const c = INDICE.filter((x) => x.w[0] === k[0] && k.every((w) => x.w.includes(w)) && x.w.length - k.length <= 2);
  return c.sort((a, b) => a.w.length - b.w.length)[0]?.s ?? null;
}

const nws = (w: string) => `https://forecast.weather.gov/glossary.php?word=${encodeURIComponent(w)}`;
const SP = 'https://spaceplace.nasa.gov', ATLAS = 'https://cloudatlas.wmo.int/es';
const ES_NOAA = 'NOAA, Servicio Meteorológico de EE. UU. (en inglés)';
/** Páginas revisadas a mano. */
const LECTURAS: [RegExp, string, string][] = [
  [/\b(mammatus|mamma|arcus|virga|cumulonimb\w*|yunque)\b/, 'Atlas de Nubes de la OMM', `${ATLAS}/supplementary-features-and-accessory-clouds-cumulonimbus.html`],
  [/\b(nubes?|cirros?|cirrus|cumulos?|estratos?|stratus|altocumulos?|lenticular(es)?)\b/, 'Atlas de Nubes de la OMM', `${ATLAS}/cloud-classification-summary.html`],
  [/\b(el nino|la nina|enso|enos|oscilacion del sur)\b/, 'Organización Meteorológica Mundial', 'https://wmo.int/files/preguntas-frecuentes-sobre-el-fenomeno-de-el-ninooscilacion-del-sur'],
  [/\b(el nino|la nina|enso|enos)\b/, 'NOAA (en inglés)', 'https://oceanservice.noaa.gov/facts/ninonina.html'],
  [/\bla nina\b/, 'NASA Space Place', `${SP}/la-nina/sp/`],
  [/\b(huracan(es)?|tifon(es)?|ciclon(es)? tropical(es)?)\b/, 'NOAA (en inglés)', 'https://oceanservice.noaa.gov/facts/how-hurricanes-form.html'],
  [/\b(huracan(es)?|tifon(es)?|ciclon(es)? tropical(es)?)\b/, 'NASA Space Place', `${SP}/hurricanes/sp/`],
  [/\b(corriente en chorro|jet stream)\b/, 'NOAA (en inglés)', 'https://oceanservice.noaa.gov/facts/jetstream.html'],
  [/\bpampero\b/, 'Servicio Meteorológico Nacional', 'https://www.smn.gob.ar/noticias/cuando-acecha-el-pampero'],
  [/\b(granizo|tornados?|tormentas? severas?|nube embudo|nube pared|observador(es)?)\b/, 'NOAA, guía SKYWARN en español', 'https://www.weather.gov/crp/skywarnSPA'],
  [/\bsuperceldas?\b/, ES_NOAA, nws('supercell')],
  [/\bgranizo\b/, ES_NOAA, nws('hail')],
  [/\bcape\b/, ES_NOAA, nws('cape')],
  [/\bvirga\b/, ES_NOAA, nws('virga')],
  [/\b(cortante|cizalladura)\b/, ES_NOAA, nws('wind shear')],
  [/\blinea de (inestabilidad|turbonada|tormentas)\b/, ES_NOAA, nws('squall line')],
  [/\bpunto de rocio\b/, ES_NOAA, nws('dew point')],
  [/\bderechos?\b/, ES_NOAA, nws('derecho')],
  [/\b(reventon(es)?|downburst|microrrafagas?)\b/, ES_NOAA, nws('downburst')],
  [/\b(eco en arco|bow echo)\b/, ES_NOAA, nws('bow echo')],
  [/\bgradiente termico\b/, ES_NOAA, nws('lapse rate')],
  [/\b(radio)?sondeos?\b/, ES_NOAA, nws('radiosonde')],
  [/\bmanchas? solares?\b/, ES_NOAA, nws('sunspot')],
  [/\beclipses?\b/, 'NASA Space Place', `${SP}/eclipses/sp/`],
  [/\bauroras?\b/, 'NASA Space Place', `${SP}/aurora/sp/`],
  [/\b(lluvias? de (estrellas|meteor\w*)|meteoros?|meteoritos?|estrellas? fuga(z|ces)|geminidas|perseidas)\b/, 'NASA Space Place', `${SP}/meteor-shower/sp/`],
  [/\b(clima|tiempo|frio|calor|llueve|viento|temperatura)\b.*\b(planetas?|marte|venus|jupiter|saturno|urano|neptuno|mercurio)\b/, 'NASA Space Place', `${SP}/weather-on-other-planets/sp/`],
];
/** Para leer más, sin pedir nada a nadie: hasta `max`, una por organismo. */
export function lecturas(pregunta: string, max = 3): Link[] {
  const n = norm(pregunta), t = esAstro(n) ? null : terminoAemet(pregunta), r: Link[] = [];
  if (t) r.push({ texto: 'AEMET, MeteoGlosario', url: URL_AEMET + t });
  for (const [re, texto, url] of LECTURAS) if (re.test(n) && !r.some((x) => x.texto === texto)) r.push({ texto, url });
  return r.slice(0, max);
}
/** Las de `a` primero, sin repetir página. */
export const juntar = (a: Link[], b: Link[], max = 4) => [...a, ...b].filter((x, i, l) => l.findIndex((y) => y.url === x.url) === i).slice(0, max);

interface Resultado { id: number; title: string; url: string; subtype: string }
/** La página de NASA que trata justo de eso. Ni noticias, ni pósteres, ni eventos con fecha. */
export function elegirNasa(l: Resultado[], claves: string[]): Resultado | null {
  if (!claves.length) return null;
  const c = l.flatMap((x) => {
    const t = norm(limpio(x.title)), w = raices(t);
    const guia = x.subtype === 'topic' || (x.subtype === 'post' && /necesitas saber|preguntas|que (es|son)\b|como fotografiar/.test(t));
    if (!guia || !x.url.startsWith(`${NASA}/`) || /\d{4}|poster|calendario|serie|multimedia/.test(`${t} ${x.url}`) || w.length - claves.length > 3 || !claves.every((k) => w.includes(k))) return [];
    return [{ x, p: w.length - claves.length - (/^datos|que es/.test(t) ? 1.5 : 0) + (x.subtype === 'post' ? 0.5 : 0) }];
  });
  return c.sort((a, b) => a.p - b.p)[0]?.x ?? null;
}
export function parrafos(html: string): string {
  const ps = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => limpio(m[1])).filter((p) => p.length > 80 && /[.!?»”"]$/.test(p) && !/^(credito|imagen|foto|por )|haz clic|nasa\/|leer mas/.test(p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
  return recortar(ps.slice(0, 2).join(' '));
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Lo que falta del mes según la guía de NASA. Lo que es solo para el hemisferio norte no va. */
export function eventos(html: string, dia: number): string[] {
  const i = html.search(/<h\d[^>]*>\s*(<[^>]+>)*\s*Eventos/i), ul = i < 0 ? null : /<ul[^>]*>([\s\S]*?)<\/ul>/.exec(html.slice(i));
  return [...(ul?.[1] ?? '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => limpio(m[1])).filter((t) => {
    if (/hemisferio norte/i.test(t) && !/hemisferio sur/i.test(t)) return false;
    const d = /^(\d{1,2})(?:\s*(?:-|–|al?|y)\s*(\d{1,2}))?/.exec(t);
    return !d || Number(d[2] ?? d[1]) >= dia;
  }).slice(0, 5);
}

/** Sin `pedir` no sale nada del servidor. */
export function createFuentes(pedir: typeof fetch | null, now: () => number = Date.now) {
  const guardado = new Map<string, { hasta: number; v: unknown }>();
  const sitio = new Map<string, { minuto: number; n: number; pausa: number }>();
  /** Un pedido cuidado: como mucho 20 por minuto a cada sitio, y si uno frena o rechaza no se insiste por un rato. */
  async function bajar(url: string): Promise<Response | null> {
    const h = new URL(url).host, m = Math.floor(now() / 60_000);
    const s = sitio.get(h) ?? { minuto: m, n: 0, pausa: 0 };
    sitio.set(h, s);
    if (!pedir || now() < s.pausa) return null;
    if (s.minuto !== m) [s.minuto, s.n] = [m, 0];
    if (++s.n > 20) return null;
    try {
      const r = await pedir(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(5000) });
      if (r.ok) return r;
      if (r.status === 429 || r.status === 503 || r.status === 403) s.pausa = now() + Math.max(30 * 60_000, (Number(r.headers.get('retry-after')) || 0) * 1000);
    } catch { /* sin red o tardó: se sigue con otra fuente */ }
    return null;
  }
  /** Un «no está» también se guarda; una falla no. */
  async function una<T>(k: string, dias: number, f: () => Promise<T | null | undefined>): Promise<T | null> {
    const g = guardado.get(k);
    if (g && now() < g.hasta) return g.v as T | null;
    const v = await f().catch(() => undefined);
    if (v === undefined) return null;
    if (guardado.size > 1000) guardado.clear();
    guardado.set(k, { hasta: now() + dias * 86_400_000, v });
    return v;
  }

  const aemet = async (pregunta: string): Promise<Hallado | null> => {
    const t = terminoAemet(pregunta);
    return t === null ? null : una(t, 7, async () => {
      const r = await bajar(URL_AEMET + t);
      if (!r) return undefined;
      const h = await r.text();
      // Su filtro contesta 200 con «Request Rejected»: es un no, y no se insiste.
      if (/<title>Request Rejected/i.test(h)) {
        sitio.get(new URL(URL_AEMET).host)!.pausa = now() + 6 * 3600_000;
        return undefined;
      }
      const ti = /<h1 class="ter-nombre">([\s\S]*?)(?:<span|<\/h1>)/.exec(h), d = /<h2 class="ter-definicion">([\s\S]*?)<\/h2>/.exec(h);
      const texto = d ? recortar(limpio(d[1])) : '';
      return ti && texto.length > 30 ? { titulo: limpio(ti[1]), texto, org: 'AEMET, la agencia meteorológica de España (© AEMET)', link: { texto: 'AEMET, MeteoGlosario', url: URL_AEMET + t } } : null;
    });
  };

  const nasa = async (pregunta: string): Promise<Hallado | null> => {
    const todas = palabrasClave(pregunta), astro = todas.filter((w) => esAstro(w) || w === 'luna' || w === 'lunas' || w === 'sol');
    const de = (k: string[]) => una(`nasa ${k.join(' ')}`, 1, async () => {
      const q = new URLSearchParams({ search: k.map((w) => w.replace(/s$/, '')).join(' '), per_page: '50', _fields: 'id,title,url,subtype' });
      const r = await bajar(`${NASA}/wp-json/wp/v2/search?${q}`);
      if (!r) return undefined;
      const x = elegirNasa((await r.json()) as Resultado[], k.map(raiz));
      if (!x) return null;
      const c = await bajar(`${NASA}/wp-json/wp/v2/${x.subtype === 'post' ? 'posts' : 'topic'}/${x.id}?_fields=content`);
      if (!c) return undefined;
      const texto = parrafos(((await c.json()) as { content?: { rendered?: string } }).content?.rendered ?? '');
      return texto.length > 80 ? { titulo: limpio(x.title), texto, org: 'NASA Ciencia', link: { texto: 'NASA Ciencia', url: x.url } } : null;
    });
    if (!todas.length) return null;
    return (await de(todas)) ?? (astro.length && astro.length < todas.length ? de(astro) : null);
  };

  return {
    /** Una explicación, del organismo que corresponde al tema. */
    explicar: (pregunta: string): Promise<Hallado | null> => (esAstro(norm(pregunta)) ? nasa(pregunta) : aemet(pregunta)),
    /** Qué mirar en el cielo en lo que queda del mes. `fecha`: AAAA-MM-DD. */
    async cielo(fecha: string): Promise<{ eventos: string[]; link: Link } | null> {
      const [a, m, d] = fecha.split('-').map(Number), mes = MESES[m - 1];
      const g = await una(`cielo ${a} ${m}`, 0.5, async () => {
        const q = new URLSearchParams({ search: `observar el cielo ${mes} ${a}`, per_page: '5', _fields: 'title,link,content' });
        const r = await bajar(`${NASA}/wp-json/wp/v2/posts?${q}`);
        if (!r) return undefined;
        const p = ((await r.json()) as { title: { rendered: string }; link: string; content: { rendered: string } }[]).find((x) => {
          const t = norm(limpio(x.title.rendered));
          return /observar el cielo/.test(t) && t.includes(`${mes} de ${a}`) && x.link.startsWith(`${NASA}/`);
        });
        return p ? { html: p.content.rendered, url: p.link } : null;
      });
      return g && { eventos: eventos(g.html, d), link: { texto: `NASA Ciencia: el cielo de ${mes}`, url: g.url } };
    },
  };
}
