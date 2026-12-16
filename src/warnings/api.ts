import type { WarningsResponse } from '../../shared/warnings.ts';

const POLL_MS = 60_000;

/**
 * Consulta /api/warnings cada minuto mientras la pestaña está visible.
 * El navegador revalida con ETag (304 sin cuerpo si no hubo cambios).
 */
export function pollWarnings(onData: (d: WarningsResponse) => void, onError: (e: Error) => void) {
  let timer: number | undefined;
  let last = '';

  async function tick() {
    clearTimeout(timer);
    try {
      const r = await fetch('/api/warnings', { cache: 'no-cache' });
      if (r.status === 503) {
        timer = window.setTimeout(tick, 3000);
        return;
      }
      if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
      const etag = r.headers.get('etag') ?? '';
      const data = (await r.json()) as WarningsResponse;
      if (etag !== last || !etag) {
        last = etag;
        onData(data);
      }
    } catch (e) {
      onError(e as Error);
    }
    if (!document.hidden) timer = window.setTimeout(tick, POLL_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void tick();
    else clearTimeout(timer);
  });
  void tick();
  return { refresh: tick };
}
