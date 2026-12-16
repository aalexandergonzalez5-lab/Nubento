/**
 * Fetcher de desarrollo: reemplaza feeds del SMN por fixtures locales.
 * Las fechas {{NOW}} y {{NOW+3H}} se completan al momento de la consulta para
 * que el aviso simulado esté vigente. Todo el contenido lleva "[SIMULACIÓN]".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Fetcher } from '../providers/smn/index.ts';

const DIR = join(import.meta.dirname, 'fixtures');
const FIXTURE_HOST = 'https://fixture.nubento.local/';

const MAP: Record<string, Record<string, string>> = {
  acp: { 'https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml': 'acp-rss.xml' },
};

function isoArt(d: Date) {
  const t = new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 19);
  return `${t}-03:00`;
}

export function fixtureFetcher(set: string, fallback: Fetcher): Fetcher {
  const map = MAP[set] ?? {};
  return async (url) => {
    const file = map[url] ?? (url.startsWith(FIXTURE_HOST) ? url.slice(FIXTURE_HOST.length) : null);
    if (!file) return fallback(url);
    const now = new Date();
    return readFileSync(join(DIR, file), 'utf8')
      .replaceAll('{{NOW}}', isoArt(now))
      .replaceAll('{{NOW+3H}}', isoArt(new Date(now.getTime() + 3 * 3600_000)));
  };
}
