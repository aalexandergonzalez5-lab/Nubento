/**
 * Caja de comentarios: la gente manda errores e ideas desde la app y el administrador los lee en PRIV.
 *
 *   POST   /api/comentarios            { tipo, texto, contacto? } → { ok }   (público, con freno por IP)
 *   GET    /api/priv/comentarios       → { comentarios }                   (con la sesión de PRIV)
 *   DELETE /api/priv/comentarios?id=   → { ok }                            (con la sesión de PRIV)
 *
 * No se guarda la IP (solo se usa en memoria para el freno) ni la ubicación. Se guardan los últimos 2000.
 * El archivo va cifrado (AES-256-GCM, clave derivada del secreto del servidor): la rama de datos del repositorio es
 * pública y un comentario puede traer un contacto.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { motivo, traerViejo, type TextFile } from './github-file.ts';

export const TIPOS = ['error', 'idea', 'otro'] as const;
export type Tipo = (typeof TIPOS)[number];
export interface Comentario {
  id: string;
  t: string;
  tipo: Tipo;
  texto: string;
  contacto: string | null;
  /** Celu o compu, y la sección donde estaba (lo manda la app; ayuda a reproducir el error). */
  donde: string | null;
}

const MAX_TEXTO = 2000;
const MAX_GUARDADOS = 2000;
/** Freno: hasta 5 por IP cada 10 min. */
const FRENO_N = 5;
const FRENO_MS = 10 * 60_000;

export function validarComentario(x: unknown): { ok: true; c: Omit<Comentario, 'id' | 't'> } | { ok: false; error: string } {
  const o = (x ?? {}) as Record<string, unknown>;
  const tipo = TIPOS.includes(o.tipo as Tipo) ? (o.tipo as Tipo) : 'otro';
  const texto = String(o.texto ?? '').trim();
  if (texto.length < 3) return { ok: false, error: 'Escribí un poco más.' };
  if (texto.length > MAX_TEXTO) return { ok: false, error: `Máximo ${MAX_TEXTO} letras.` };
  const contacto = String(o.contacto ?? '').trim().slice(0, 120) || null;
  const donde = String(o.donde ?? '').trim().slice(0, 80) || null;
  return { ok: true, c: { tipo, texto, contacto, donde } };
}

export function createComentarios(opts: { file: TextFile; secret: string; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const key = Buffer.from(hkdfSync('sha256', opts.secret, 'nubento-comentarios', 'v1', 32));
  const seal = (text: string) => {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
  };
  const open = (s: string) => {
    const b = Buffer.from(s.slice(3), 'base64');
    const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  };
  let lista: Comentario[] = [];
  const ready = opts.file
    .read()
    .then((t) => {
      if (t) lista = (JSON.parse(open(t.trim())) as { comentarios: Comentario[] }).comentarios ?? [];
    })
    .catch((e) => console.log(`comentarios: no se pudieron leer (${motivo(e)})`));
  const intentos = new Map<string, number[]>();
  let saving: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      saving = saving
        .then(() => opts.file.write(seal(JSON.stringify({ comentarios: lista })), `comentarios: ${lista.length}`))
        .catch((e) => console.log(`comentarios: no se pudieron guardar (${motivo(e)})`));
    }, 2000);
  };

  // Lo que se borre mientras falta traer lo viejo no tiene que volver.
  const borrados = new Set<string>();
  void ready.then(() => traerViejo(opts.file, async (t) => {
    const antes = (JSON.parse(open(t.trim())) as { comentarios: Comentario[] }).comentarios ?? [];
    const hay = new Set(lista.map((c) => c.id));
    lista = [...lista, ...antes.filter((c) => !hay.has(c.id) && !borrados.has(c.id))].sort((a, b) => b.t.localeCompare(a.t)).slice(0, MAX_GUARDADOS);
    await opts.file.write(seal(JSON.stringify({ comentarios: lista })), `comentarios: ${lista.length}`);
  }, console.log, 'comentarios'));

  return {
    ready,
    async publicar(body: unknown, ip: string): Promise<{ status: number; body: unknown }> {
      const t = now();
      const prev = (intentos.get(ip) ?? []).filter((x) => t - x < FRENO_MS);
      if (prev.length >= FRENO_N) return { status: 429, body: { error: 'Mandaste varios seguidos: probá de nuevo en unos minutos.' } };
      const v = validarComentario(body);
      if (!v.ok) return { status: 400, body: { error: v.error } };
      prev.push(t);
      intentos.set(ip, prev);
      if (intentos.size > 5000) intentos.clear();
      await ready;
      lista.unshift({ id: `${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`, t: new Date(t).toISOString(), ...v.c });
      if (lista.length > MAX_GUARDADOS) lista.length = MAX_GUARDADOS;
      save();
      return { status: 200, body: { ok: true } };
    },
    async listar() {
      await ready;
      return lista;
    },
    async borrar(id: string) {
      await ready;
      const n = lista.length;
      borrados.add(id);
      lista = lista.filter((c) => c.id !== id);
      if (lista.length !== n) save();
      return lista.length !== n;
    },
  };
}
