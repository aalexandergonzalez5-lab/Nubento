/** Avisa al servidor que hay alguien, para contar cuánta gente usa Nubento. No manda ningún dato de la persona: ver shared/estadisticas.ts. */
import { diaAr, primeraVez, type Visita } from '../shared/estadisticas.ts';
import { tokenPriv } from './acceso.ts';

const DIA_KEY = 'nb.visita', USOS_KEY = 'nb.usos', CADA = 2 * 60_000;
/** El número de esta pestaña: dura hasta que se cierra, así recargar no cuenta como otra visita. */
let t = '';
/** Quien ya usaba Nubento antes de que hubiera estadísticas no es gente nueva. */
let conocida = false;
let abre = false, prendida = false, mandando = false, ultimo = Date.now(), timer: number | undefined;
const pendientes = new Set<string>();

const leer = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const pais = () => {
  const z = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  return /^America\/(Argentina|Buenos_Aires|Cordoba|Rosario|Mendoza|Jujuy|Catamarca)/.test(z) ? 'AR' : /Santiago|Punta_Arenas|Coyhaique|Easter/.test(z) ? 'CL' : /Montevideo/.test(z) ? 'UY' : /Asuncion/.test(z) ? 'PY'
    : /Sao_Paulo|Bahia|Fortaleza|Recife|Manaus|Campo_Grande|Cuiaba|Belem|Maceio|Porto_Velho|Araguaina|Boa_Vista|Rio_Branco|Santarem|Noronha/.test(z) ? 'BR' : 'otro';
};
const origen = () => {
  let h = '';
  try { h = new URL(document.referrer).hostname; } catch { /* sin referencia */ }
  if (!h || h === location.hostname) return 'directo';
  const x: [RegExp, string][] = [[/(^|\.)(google|bing|duckduckgo|yahoo|ecosia)\./, 'buscador'], [/instagram\.com$/, 'instagram'], [/(facebook|fb)\.com$/, 'facebook'], [/whatsapp\.com$/, 'whatsapp'], [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'x'], [/tiktok\.com$/, 'tiktok'], [/(youtube\.com|youtu\.be)$/, 'youtube']];
  return x.find(([r]) => r.test(h))?.[1] ?? 'otra';
};

async function mandar() {
  // Quien administra no se cuenta, y los programas que recorren la web, tampoco.
  if (mandando || document.hidden || tokenPriv()) return;
  mandando = true;
  ultimo = Date.now();
  const hoy = diaAr(Date.now()), antes = leer<string>(DIA_KEY), guardados = leer<{ d: string; ya: string[] }>(USOS_KEY), ya = guardados?.d === hoy ? guardados.ya : [];
  const v: Visita = { t }, p = primeraVez(antes, hoy), usos = [...pendientes].filter((u) => !ya.includes(u)), abria = abre;
  if (abria) v.abre = true;
  if (p.dia) Object.assign(v, p, { nueva: !antes && !conocida, pais: pais(), equipo: matchMedia('(display-mode: standalone)').matches ? 'app' : matchMedia('(pointer: coarse)').matches ? 'celu' : 'compu', origen: origen() });
  if (usos.length) v.usos = usos;
  try {
    const r = await fetch('/api/visita', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v), signal: AbortSignal.timeout(10_000) });
    if (r.ok) {
      if (abria) abre = false;
      localStorage.setItem(DIA_KEY, JSON.stringify(hoy));
      localStorage.setItem(USOS_KEY, JSON.stringify({ d: hoy, ya: [...ya, ...usos] }));
    }
  } catch { /* se prueba en la próxima */ }
  mandando = false;
}

/** Anota que se abrió una sección (nombres en SECCIONES). */
export const uso = (seccion: string) => void pendientes.add(seccion);

export function contarVisitas() {
  if (prendida || navigator.webdriver) return;
  prendida = true;
  t = sessionStorage.getItem('nb.pestana') ?? '';
  if (!t) {
    abre = true;
    t = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(36).padStart(2, '0')).join('');
    sessionStorage.setItem('nb.pestana', t);
  }
  conocida = localStorage.getItem('nb.bienvenida') !== null;
  // Que no le saque lugar a la carga de la página.
  setTimeout(() => void mandar(), 5000);
  timer ??= window.setInterval(() => void mandar(), CADA);
  document.addEventListener('visibilitychange', () => void (!document.hidden && Date.now() - ultimo > 60_000 && mandar()));
}
