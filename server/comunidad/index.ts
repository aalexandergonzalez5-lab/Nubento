/**
 * Comunidad: cuentas con el correo, gente en el mapa en tiempo real y chat (un grupo por región y privados).
 *
 * Qué se guarda, y qué no:
 *  - El correo no se guarda: solo una huella (HMAC) para reconocer la cuenta cuando vuelve a entrar.
 *  - La ubicación vive en memoria mientras la persona la tiene prendida y está conectada. Nunca va al disco ni a los registros.
 *  - Los mensajes, del grupo y privados, duran 24 horas.
 *  - Todo queda en un SQLite en el servidor. Nunca va a la rama de datos de GitHub, que es pública.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { FALTAS_MAX, MOTIVOS, NOMBRE_MAX, NOMBRE_MIN, TERMINOS_CUENTA, TERMINOS_VERSION, TEXTO_MAX, regionDe, regionOk, type Charla, type Denuncia, type Limitada, type EnMapa, type EstadoComunidad, type Mensaje, type Persona, type Yo } from '../../shared/comunidad.ts';
import { placeAt } from '../geo/zonas.ts';
import type { Correo } from './correo.ts';
import { DICHO, revisar } from './filtro.ts';

const DIA = 86_400_000, MIN = 60_000;
const SESION_DIAS = 60;
/** Sin noticias en este tiempo, deja de estar en el mapa. */
export const UBIC_VENCE = 75_000;
const CORTE_GRACIA = 10_000;
/** El plan gratis de correo da 300 por día. */
const CORREOS_DIA = 290;
const FOTO_MAX = 120_000;
const COOKIE = 'nb_com';

const ESQUEMA = `
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS usuarios(id TEXT PRIMARY KEY, mail TEXT UNIQUE NOT NULL, nombre TEXT, clave TEXT UNIQUE, foto BLOB, fotov INTEGER NOT NULL DEFAULT 0, region TEXT, creado INTEGER NOT NULL, terminos INTEGER NOT NULL, acepto INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sesiones(h TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, vence INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS faltas(mail TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS vetados(mail TEXT PRIMARY KEY, t INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mensajes(id INTEGER PRIMARY KEY AUTOINCREMENT, sala TEXT NOT NULL, uid TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, txt TEXT NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS i_sala ON mensajes(sala, id);
CREATE TABLE IF NOT EXISTS charlas(sala TEXT PRIMARY KEY, a TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, b TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, estado TEXT NOT NULL, t INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS leidos(uid TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, sala TEXT NOT NULL, hasta INTEGER NOT NULL, PRIMARY KEY(uid, sala));
CREATE TABLE IF NOT EXISTS bloqueos(uid TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, otro TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, PRIMARY KEY(uid, otro));
CREATE TABLE IF NOT EXISTS denuncias(id INTEGER PRIMARY KEY AUTOINCREMENT, de TEXT NOT NULL, contra TEXT NOT NULL, cmail TEXT NOT NULL, cnombre TEXT, mid INTEGER, txt TEXT, motivo TEXT NOT NULL, t INTEGER NOT NULL);
`;

const RESERVADOS = /nubento|nubi$|^nubi|admin|moderador|oficial|soporte|\bsmn\b|servicio meteorologico|defensa civil|bomberos|policia/;
const plano = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
export function nombreOk(x: unknown): string | null {
  const s = typeof x === 'string' ? x.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  return s.length >= NOMBRE_MIN && s.length <= NOMBRE_MAX && /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(s) && /\p{L}/u.test(s) ? s : null;
}
/** Sin caracteres invisibles ni de control, que sirven para disfrazar texto. */
const textoOk = (x: unknown) => (typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\n{3,}/g, '\n\n').trim() : '');
const esMail = (s: string) => s.length <= 120 && /^[^\s@<>",;:()[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s);
const tipoFoto = (b: Buffer) => (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null);
const salaDe = (a: string, b: string) => `p:${a < b ? `${a}:${b}` : `${b}:${a}`}`;
const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const json = (x: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const mal = (error: string, status = 400) => json({ error }, status);

interface Fila { id: string; mail: string; nombre: string | null; fotov: number; region: string | null }
interface Cable { id: string; uid: string; sesion: string; manda(tipo: string, x: unknown): void; corta(): void }

export interface OpcionesComunidad {
  /** Carpeta de los datos; ':memory:' en las pruebas. */
  dir: string;
  correo: Correo | null;
  /** La web va por https: la cookie también. */
  segura: boolean;
  /** Chat, privados y gente en el mapa. Sin esto hay solo cuentas: el servidor no atiende nada de lo demás. */
  social?: boolean;
  now?: () => number;
}

export function createComunidad(o: OpcionesComunidad) {
  const now = o.now ?? Date.now, social = !!o.social;
  /** Quien aceptó los de la comunidad aceptó de más para tener solo cuenta; al revés no alcanza. */
  const aceptado = (b: Record<string, unknown>) => (b.acepto !== true ? 0 : b.terminos === TERMINOS_VERSION ? TERMINOS_VERSION : !social && b.terminos === TERMINOS_CUENTA ? TERMINOS_CUENTA : 0);
  let db: DatabaseSync, secreto: Buffer;
  try {
    // Con require: si esta versión de Node no lo trae, se apaga la comunidad y no todo Nubento.
    const { DatabaseSync: DB } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
    if (o.dir === ':memory:') {
      db = new DB(':memory:');
      secreto = randomBytes(32);
    } else {
      mkdirSync(o.dir, { recursive: true, mode: 0o700 });
      chmodSync(o.dir, 0o700);
      const f = join(o.dir, 'secreto');
      if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
      secreto = Buffer.from(readFileSync(f, 'utf8').trim(), 'hex');
      db = new DB(join(o.dir, 'comunidad.db'));
    }
    db.exec(ESQUEMA);
  } catch (e) {
    console.log(`comunidad: apagada (${(e as Error).message})`);
    return null;
  }
  const uno = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).get(...a) as T | undefined;
  const todos = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).all(...a) as T[];
  const hacer = (sql: string, ...a: (string | number | null | Buffer)[]) => db.prepare(sql).run(...a);
  const huella = (s: string) => createHmac('sha256', secreto).update(s).digest('hex');
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');

  // ---------- frenos ----------
  const frenos = new Map<string, number[]>();
  /** true si todavía puede; cuenta el intento. */
  const deja = (k: string, n: number, ms: number) => {
    const t = now(), l = (frenos.get(k) ?? []).filter((x) => t - x < ms);
    if (l.length >= n) return false;
    l.push(t);
    frenos.set(k, l);
    return true;
  };

  // ---------- gente conectada ----------
  const cables = new Set<Cable>();
  const ubic = new Map<string, { lat: number; lon: number; t: number; cable: string }>();
  let cambio = false;
  const persona = (u: { id: string; nombre: string | null; fotov: number }): Persona => ({ id: u.id, nombre: u.nombre ?? 'Sin nombre', foto: u.fotov });
  const FILA = 'id, mail, nombre, fotov, region';
  const usuario = (id: string) => uno<Fila>(`SELECT ${FILA} FROM usuarios WHERE id=?`, id);
  const bloqueo = (a: string, b: string) => !!uno('SELECT 1 FROM bloqueos WHERE (uid=? AND otro=?) OR (uid=? AND otro=?)', a, b, b, a);
  const ocultos = (uid: string) => new Set(todos<{ x: string }>('SELECT otro x FROM bloqueos WHERE uid=? UNION SELECT uid x FROM bloqueos WHERE otro=?', uid, uid).map((r) => r.x));
  const avisar = (uid: string, tipo: string, x: unknown) => {
    for (const c of cables) if (c.uid === uid) c.manda(tipo, x);
  };
  const vetado = (mail: string) => !!uno('SELECT 1 FROM vetados WHERE mail=?', mail);

  /** Mensajes frenados que juntó. Va con la huella del correo: borrar la cuenta no lo vuelve a cero. */
  const faltas = (mail: string) => uno<{ n: number }>('SELECT n FROM faltas WHERE mail=?', mail)?.n ?? 0;
  const limitado = (u: Fila) => faltas(u.mail) >= FALTAS_MAX;
  const LIMITADO = `Te frenamos ${FALTAS_MAX} mensajes que no cumplían las reglas: ya no podés escribir ni usar la ubicación. Si creés que es un error, escribinos desde Comentarios.`;

  function gente(): EnMapa[] {
    const t = now(), l: EnMapa[] = [];
    for (const [id, u] of ubic) {
      const f = t - u.t < UBIC_VENCE ? usuario(id) : null;
      if (!f?.nombre) {
        ubic.delete(id);
        cambio = true;
      } else l.push({ ...persona(f), lat: u.lat, lon: u.lon, t: u.t });
    }
    return l;
  }
  function repartir(solo?: Cable) {
    const l = gente();
    for (const c of solo ? [solo] : cables) {
      const u = usuario(c.uid), no = ocultos(c.uid);
      c.manda('gente', !u || limitado(u) ? [] : l.filter((p) => !no.has(p.id)));
    }
  }
  const apagar = (uid: string) => {
    if (ubic.delete(uid)) repartir();
  };
  const cortar = (f: (c: Cable) => boolean) => {
    for (const c of [...cables]) if (f(c)) c.corta();
  };

  function vivo(u: Fila, sesion: string): Response {
    const mios = [...cables].filter((c) => c.uid === u.id);
    if (mios.length >= 5) mios[0].corta();
    const enc = new TextEncoder(), id = randomBytes(9).toString('base64url');
    let cable: Cable;
    const soltar = () => {
      if (!cables.delete(cable)) return;
      // Se corta y vuelve al toque (cambio de antena): no parpadea. Si no vuelve, sale del mapa.
      setTimeout(() => {
        if (ubic.get(u.id)?.cable === id) apagar(u.id);
      }, CORTE_GRACIA).unref();
    };
    const body = new ReadableStream<Uint8Array>({
      start(k) {
        const escribir = (s: string) => {
          try {
            // Si el otro lado no lee, no se acumula para siempre.
            if ((k.desiredSize ?? 0) < -500) return cable.corta();
            k.enqueue(enc.encode(s));
          } catch {
            soltar();
          }
        };
        cable = {
          id, uid: u.id, sesion,
          manda: (tipo, x) => escribir(tipo ? `event: ${tipo}\ndata: ${JSON.stringify(x)}\n\n` : ':\n\n'),
          corta: () => {
            soltar();
            try { k.close(); } catch { /* ya estaba cerrado */ }
          },
        };
        cables.add(cable);
        escribir('retry: 4000\n\n');
        cable.manda('hola', { cable: id });
        repartir(cable);
      },
      cancel: () => soltar(),
    });
    // no-transform: que nadie en el camino lo junte para comprimirlo.
    return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
  }

  // ---------- chat ----------
  interface FilaMsg { id: number; sala: string; txt: string; t: number; uid: string; nombre: string | null; fotov: number }
  const msg = (m: FilaMsg): Mensaje => ({ id: m.id, sala: m.sala, txt: m.txt, t: m.t, de: persona({ id: m.uid, nombre: m.nombre, fotov: m.fotov }) });
  const MSG = 'SELECT m.id, m.sala, m.txt, m.t, m.uid, u.nombre, u.fotov FROM mensajes m JOIN usuarios u ON u.id=m.uid';
  interface FilaCharla { sala: string; a: string; b: string; estado: string; t: number }
  const charla = (sala: string) => uno<FilaCharla>('SELECT * FROM charlas WHERE sala=?', sala);
  const otroDe = (c: FilaCharla, uid: string) => (c.a === uid ? c.b : c.a);
  /** Solo su grupo y sus privados. */
  const puedeVer = (u: Fila, sala: string) => {
    if (sala.startsWith('r:')) return sala === `r:${u.region}`;
    const c = charla(sala);
    return !!c && (c.a === u.id || c.b === u.id) && !bloqueo(c.a, c.b);
  };
  function charlas(u: Fila): Charla[] {
    const no = ocultos(u.id), r: Charla[] = [];
    const resumen = (sala: string) => {
      const l = todos<FilaMsg>(`${MSG} WHERE m.sala=? AND m.t>? ORDER BY m.id DESC LIMIT 60`, sala, now() - DIA).filter((m) => !no.has(m.uid));
      const hasta = uno<{ hasta: number }>('SELECT hasta FROM leidos WHERE uid=? AND sala=?', u.id, sala)?.hasta ?? 0;
      return { ultimo: l[0] ? { txt: l[0].txt.slice(0, 90), t: l[0].t, mio: l[0].uid === u.id } : null, sinLeer: l.filter((m) => m.id > hasta && m.uid !== u.id).length };
    };
    if (u.region) r.push({ sala: `r:${u.region}`, con: null, estado: 'ok', ...resumen(`r:${u.region}`) });
    const ps: Charla[] = [];
    for (const c of todos<FilaCharla>('SELECT * FROM charlas WHERE a=? OR b=?', u.id, u.id)) {
      const otro = usuario(otroDe(c, u.id));
      // `a` es quien escribió primero. A quien rechazó no se le muestra más; a quien pidió le sigue diciendo «esperando».
      if (!otro || no.has(otro.id) || (c.estado === 'no' && c.b === u.id)) continue;
      ps.push({ sala: c.sala, con: persona(otro), estado: c.estado === 'ok' ? 'ok' : c.a === u.id ? 'esperando' : 'pedido', ...resumen(c.sala) });
    }
    return [...r, ...ps.sort((a, b) => (b.ultimo?.t ?? 0) - (a.ultimo?.t ?? 0))];
  }
  /** Hasta cuándo no puede escribir quien insistió con mensajes frenados. */
  const silencio = new Map<string, number>();
  function mandar(u: Fila, b: Record<string, unknown>): Response {
    const txt = textoOk(b.txt);
    if (!txt) return mal('Escribí algo.');
    if (limitado(u)) return mal(LIMITADO, 403);
    if (txt.length > TEXTO_MAX) return mal(`Máximo ${TEXTO_MAX} letras.`);
    if ((silencio.get(u.id) ?? 0) > now()) return mal('Varios mensajes tuyos no cumplían las reglas. Podés volver a escribir en unos minutos.', 429);
    const f = revisar(txt);
    if (f) {
      // Insistir hace esperar. Lo que no salió no se guarda.
      if (!deja(`filtro ${u.id}`, 5, 10 * MIN)) silencio.set(u.id, now() + 10 * MIN);
      hacer('INSERT INTO faltas(mail, n, t) VALUES(?,1,?) ON CONFLICT(mail) DO UPDATE SET n=n+1, t=excluded.t', u.mail, now());
      const n = faltas(u.mail);
      if (n < FALTAS_MAX) return mal(`${DICHO[f]} Ya te frenamos ${n} de ${FALTAS_MAX}: al llegar a ${FALTAS_MAX} no vas a poder escribir ni usar la ubicación.`, 422);
      ubic.delete(u.id);
      repartir();
      avisar(u.id, 'limitado', true);
      return mal(LIMITADO, 403);
    }
    if (!deja(`msg ${u.id}`, 8, 20_000)) return mal('Vas muy rápido: esperá unos segundos.', 429);
    let sala: string, para: string[] | null = null;
    if (typeof b.con === 'string') {
      const otro = usuario(b.con);
      if (!otro?.nombre || otro.id === u.id) return mal('Esa cuenta ya no existe.', 404);
      if (bloqueo(u.id, otro.id)) return mal('No se le puede escribir a esa persona.', 403);
      sala = salaDe(u.id, otro.id);
      const c = charla(sala);
      if (!c) {
        if (!deja(`pide ${u.id}`, 10, DIA)) return mal('Ya escribiste a mucha gente nueva hoy. Probá mañana.', 429);
        hacer('INSERT INTO charlas(sala, a, b, estado, t) VALUES(?,?,?,?,?)', sala, u.id, otro.id, 'pedido', now());
      } else if (c.estado !== 'ok') {
        // Contestar es aceptar; insistir antes de que acepten, no.
        if (c.b !== u.id) return mal('Esperá a que acepte tu mensaje para seguir escribiendo.', 403);
        hacer("UPDATE charlas SET estado='ok' WHERE sala=?", sala);
      }
      para = [u.id, otro.id];
    } else {
      if (!u.region) return mal('Elegí tu región en tu perfil.');
      sala = `r:${u.region}`;
    }
    const id = Number(hacer('INSERT INTO mensajes(sala, uid, txt, t) VALUES(?,?,?,?)', sala, u.id, txt, now()).lastInsertRowid);
    hacer('INSERT INTO leidos(uid, sala, hasta) VALUES(?,?,?) ON CONFLICT(uid, sala) DO UPDATE SET hasta=excluded.hasta', u.id, sala, id);
    const m: Mensaje = { id, sala, txt, t: now(), de: persona(u) };
    const no = ocultos(u.id);
    for (const c of cables) if (para ? para.includes(c.uid) : !no.has(c.uid) && usuario(c.uid)?.region === u.region) c.manda('msg', m);
    return json({ m });
  }

  // ---------- entrar ----------
  const codigos = new Map<string, { h: string; vence: number; fallas: number }>();
  async function pedirCodigo(b: Record<string, unknown>, ip: string): Promise<Response> {
    if (!aceptado(b)) return mal(social ? 'Para crear la cuenta hay que tener 18 años o más y aceptar los términos.' : 'Para crear la cuenta hay que aceptar los términos.', 403);
    const mail = typeof b.mail === 'string' ? b.mail.trim().toLowerCase() : '';
    if (!esMail(mail)) return mal('Ese correo no parece estar bien escrito.');
    const m = huella(mail);
    if (vetado(m)) return mal('Esta cuenta está suspendida por no respetar las reglas.', 403);
    if (!deja(`cod1 ${m}`, 1, MIN)) return mal('Recién te mandamos uno. Esperá un minuto y fijate en el correo no deseado.', 429);
    if (!deja(`cod ${m}`, 5, 60 * MIN) || !deja(`codip ${ip}`, 40, 60 * MIN)) return mal('Pediste muchos códigos. Probá de nuevo en una hora.', 429);
    if (!deja('correos', CORREOS_DIA, DIA)) return mal('Hoy se mandaron todos los correos que podemos. Probá mañana.', 503);
    const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
    codigos.set(m, { h: huella(`${m} ${codigo}`), vence: now() + 10 * MIN, fallas: 0 });
    try {
      await o.correo!(mail, codigo);
    } catch (e) {
      codigos.delete(m);
      console.log(`comunidad: ${(e as Error).message}`);
      return mal('No pudimos mandar el correo. Probá en un rato.', 502);
    }
    return json({ ok: true });
  }
  const cookie = (v: string, seg: number) => `${COOKIE}=${v}; Path=/api/; Max-Age=${seg}; HttpOnly; SameSite=Lax${o.segura ? '; Secure' : ''}`;
  function entrar(b: Record<string, unknown>, ip: string): Response {
    const m = huella(typeof b.mail === 'string' ? b.mail.trim().toLowerCase() : ''), cod = typeof b.codigo === 'string' ? b.codigo.replace(/\D/g, '') : '';
    if (!deja(`ent ${ip}`, 150, 60 * MIN)) return mal('Muchos intentos. Probá más tarde.', 429);
    const acepta = aceptado(b);
    if (!acepta) return mal('Falta aceptar los términos.', 403);
    const c = codigos.get(m);
    if (!c || c.vence < now()) return mal('El código venció. Pedí otro.');
    if (!igual(c.h, huella(`${m} ${cod}`))) {
      if (++c.fallas >= 5) codigos.delete(m);
      return mal(c.fallas >= 5 ? 'Muchos intentos con ese código. Pedí otro.' : 'Ese código no es. Fijate bien los 6 números.');
    }
    codigos.delete(m);
    if (vetado(m)) return mal('Esta cuenta está suspendida por no respetar las reglas.', 403);
    let u = uno<Fila>(`SELECT ${FILA} FROM usuarios WHERE mail=?`, m);
    if (u) hacer('UPDATE usuarios SET terminos=?, acepto=? WHERE id=?', acepta, now(), u.id);
    else {
      const id = randomBytes(9).toString('base64url');
      hacer('INSERT INTO usuarios(id, mail, creado, terminos, acepto) VALUES(?,?,?,?,?)', id, m, now(), acepta, now());
      u = usuario(id)!;
    }
    const token = randomBytes(32).toString('base64url');
    hacer('INSERT INTO sesiones(h, uid, vence) VALUES(?,?,?)', hash(token), u.id, now() + SESION_DIAS * DIA);
    return json({ yo: yo(u) }, 200, { 'set-cookie': cookie(token, SESION_DIAS * 86_400) });
  }
  const aceptados = (id: string) => uno<{ terminos: number }>('SELECT terminos FROM usuarios WHERE id=?', id)?.terminos;
  const yo = (u: Fila): Yo => ({ ...persona(u), ...(!social && aceptados(u.id) !== TERMINOS_CUENTA ? { nuevos: true as const } : {}), nombre: u.nombre ?? '', region: u.region, limitado: limitado(u), bloqueados: todos<{ id: string; nombre: string; fotov: number }>('SELECT u.id, u.nombre, u.fotov FROM bloqueos b JOIN usuarios u ON u.id=b.otro WHERE b.uid=?', u.id).map(persona) });
  function sesion(req: Request): { u: Fila; h: string } | null {
    const v = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{20,})`).exec(req.headers.get('cookie') ?? '')?.[1];
    if (!v) return null;
    const h = hash(v), s = uno<{ uid: string }>('SELECT uid FROM sesiones WHERE h=? AND vence>?', h, now());
    const u = s && usuario(s.uid);
    // Con la comunidad prendida, quien solo aceptó tener cuenta vuelve a entrar y acepta el resto.
    if (u && social && aceptados(u.id) !== TERMINOS_VERSION) return null;
    return u && !vetado(u.mail) ? { u, h } : null;
  }

  function borrarCuenta(uid: string) {
    apagar(uid);
    const otros = todos<{ x: string }>('SELECT b x FROM charlas WHERE a=? UNION SELECT a x FROM charlas WHERE b=?', uid, uid);
    // Las charlas privadas se van enteras, con lo que escribió el otro.
    hacer("DELETE FROM mensajes WHERE sala IN (SELECT sala FROM charlas WHERE a=? OR b=?)", uid, uid);
    hacer('DELETE FROM denuncias WHERE de=?', uid);
    hacer('DELETE FROM usuarios WHERE id=?', uid);
    cortar((c) => c.uid === uid);
    for (const { x } of otros) avisar(x, 'charlas', 1);
  }

  function limpiar() {
    const t = now();
    hacer('DELETE FROM mensajes WHERE t<?', t - DIA);
    // Un pedido que nadie contestó vence con su mensaje.
    hacer("DELETE FROM charlas WHERE estado='pedido' AND t<?", t - DIA);
    hacer('DELETE FROM denuncias WHERE t<?', t - 180 * DIA);
    hacer('DELETE FROM sesiones WHERE vence<?', t);
    // Quien nunca puso nombre no terminó de registrarse.
    hacer('DELETE FROM usuarios WHERE nombre IS NULL AND creado<?', t - 7 * DIA);
    for (const [k, v] of silencio) if (v < t) silencio.delete(k);
    for (const [k, v] of codigos) if (v.vence < t) codigos.delete(k);
    for (const [k, l] of frenos) if (!l.length || t - l[l.length - 1] > DIA) frenos.delete(k);
  }
  limpiar();
  const relojes = [
    setInterval(limpiar, 10 * MIN),
    // Las posiciones se reparten juntas, cada 3 segundos y solo si algo cambió.
    setInterval(() => {
      gente();
      if (!cambio) return;
      cambio = false;
      repartir();
    }, 3000),
    setInterval(() => { for (const c of cables) c.manda('', 0); }, 25_000),
  ];
  for (const r of relojes) r.unref();

  /** Solo pedidos de la propia página: otra web no puede actuar por la persona. */
  const propio = (req: Request) => {
    const de = req.headers.get('sec-fetch-site');
    return (!de || de === 'same-origin') && (req.headers.get('content-type') ?? '').startsWith('application/json');
  };

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url), que = url.pathname.slice('/api/comunidad/'.length), get = req.method === 'GET';
    if (que === 'estado' && get) {
      const s = o.correo ? sesion(req) : null;
      return json({ prendida: !!o.correo, social, yo: s && yo(s.u) } satisfies EstadoComunidad);
    }
    if (!o.correo) return mal('La comunidad todavía no está prendida.', 503);
    // La última la pone Caddy; las anteriores las puede inventar cualquiera. Los topes son altos porque en el celu mucha gente sale por la misma.
    const ip = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'x';
    if (!get && !propio(req)) return mal('Pedido inválido', 403);
    const b = get ? {} : (((await req.json().catch(() => null)) as Record<string, unknown> | null) ?? {});
    if (req.method === 'POST' && que === 'codigo') return pedirCodigo(b, ip);
    if (req.method === 'POST' && que === 'entrar') return entrar(b, ip);

    const s = sesion(req);
    if (!s) return mal('Entrá con tu cuenta.', 401);
    const { u } = s;
    if (req.method === 'POST' && que === 'salir') {
      hacer('DELETE FROM sesiones WHERE h=?', s.h);
      apagar(u.id);
      cortar((c) => c.sesion === s.h);
      return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    }
    if (req.method === 'POST' && que === 'aceptar-terminos') {
      const v = aceptado(b);
      if (!v) return mal('Para seguir hay que aceptar los términos.', 403);
      hacer('UPDATE usuarios SET terminos=?, acepto=? WHERE id=?', v, now(), u.id);
      return json({ yo: yo(usuario(u.id)!) });
    }
    if (req.method === 'POST' && que === 'borrar-cuenta') {
      borrarCuenta(u.id);
      return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    }
    if (que === 'region' && get) {
      const lon = Number(url.searchParams.get('lon') ?? NaN), lat = Number(url.searchParams.get('lat') ?? NaN);
      return json({ region: Number.isFinite(lon) && Number.isFinite(lat) ? regionDe(lon, lat, placeAt(lon, lat)?.provincia ?? null) : null });
    }
    if (req.method === 'POST' && que === 'perfil') {
      const nombre = nombreOk(b.nombre);
      if (!nombre) return mal(`El nombre va de ${NOMBRE_MIN} a ${NOMBRE_MAX} letras, sin símbolos raros.`);
      const clave = plano(nombre);
      if (revisar(nombre)) return mal('Ese nombre no va en esta comunidad: elegí otro, sin datos de contacto.');
      if (RESERVADOS.test(clave)) return mal('Ese nombre está reservado: elegí otro.');
      if (social && !regionOk(b.region)) return mal('Elegí tu región.');
      const region = regionOk(b.region) ? b.region : u.region;
      if (uno('SELECT 1 FROM usuarios WHERE clave=? AND id<>?', clave, u.id)) return mal('Ese nombre ya lo usa otra persona.', 409);
      if (nombre !== u.nombre && !deja(`nom ${u.id}`, 5, DIA)) return mal('Cambiaste el nombre muchas veces hoy.', 429);
      hacer('UPDATE usuarios SET nombre=?, clave=?, region=? WHERE id=?', nombre, clave, region, u.id);
      cambio = true;
      return json({ yo: yo(usuario(u.id)!) });
    }
    if (req.method === 'POST' && que === 'foto') {
      if (b.foto === null) hacer('UPDATE usuarios SET foto=NULL, fotov=0 WHERE id=?', u.id);
      else {
        if (!deja(`foto ${u.id}`, 10, 60 * MIN)) return mal('Cambiaste la foto muchas veces. Probá más tarde.', 429);
        const f = Buffer.from(typeof b.foto === 'string' ? b.foto.replace(/^data:[^,]*,/, '') : '', 'base64');
        if (f.length > FOTO_MAX || !tipoFoto(f)) return mal('Esa foto no sirve: probá con otra.');
        hacer('UPDATE usuarios SET foto=?, fotov=? WHERE id=?', f, now(), u.id);
      }
      cambio = true;
      return json({ yo: yo(usuario(u.id)!) });
    }
    const fid = /^foto\/([\w-]{6,20})$/.exec(que)?.[1];
    if (fid && get) {
      const f = bloqueo(u.id, fid) || (!social && fid !== u.id) ? undefined : uno<{ foto: Uint8Array | null }>('SELECT foto FROM usuarios WHERE id=?', fid);
      if (!f?.foto) return new Response(null, { status: 404 });
      const x = Buffer.from(f.foto);
      return new Response(x, { headers: { 'content-type': tipoFoto(x) ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'private, max-age=86400' } });
    }

    if (!social) return mal('La comunidad todavía no está prendida.', 503);
    // De acá en adelante, con el perfil completo.
    if (!u.nombre) return mal('Primero completá tu perfil.', 403);
    if (que === 'vivo' && get) return vivo(u, s.h);
    if (que === 'charlas' && get) return json({ charlas: charlas(u) });
    if (que === 'mensajes' && get) {
      const sala = url.searchParams.get('sala') ?? '', antes = Number(url.searchParams.get('antes')) || Number.MAX_SAFE_INTEGER;
      if (!puedeVer(u, sala)) return mal('No podés ver esa charla.', 403);
      const no = ocultos(u.id);
      return json({ mensajes: todos<FilaMsg>(`${MSG} WHERE m.sala=? AND m.id<? AND m.t>? ORDER BY m.id DESC LIMIT 50`, sala, antes, now() - DIA).filter((m) => !no.has(m.uid)).reverse().map(msg) });
    }
    if (req.method !== 'POST') return mal('No existe', 404);
    if (que === 'mensaje') return mandar(u, b);
    if (que === 'leido') {
      const sala = String(b.sala ?? '');
      if (puedeVer(u, sala)) hacer('INSERT INTO leidos(uid, sala, hasta) SELECT ?, ?, COALESCE(MAX(id),0) FROM mensajes WHERE sala=? ON CONFLICT(uid, sala) DO UPDATE SET hasta=excluded.hasta', u.id, sala, sala);
      return json({ ok: true });
    }
    if (que === 'borrar-mensaje') {
      const m = uno<{ sala: string }>('SELECT sala FROM mensajes WHERE id=? AND uid=?', Number(b.id) || 0, u.id);
      if (m) quitar(Number(b.id), m.sala);
      return json({ ok: !!m });
    }
    if (que === 'ubicacion') {
      if (b.apagar === true) {
        apagar(u.id);
        return json({ ok: true });
      }
      if (limitado(u)) return mal(LIMITADO, 403);
      const lat = b.lat, lon = b.lon, c = [...cables].find((x) => x.id === b.cable && x.uid === u.id);
      if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return mal('Ubicación inválida');
      // Sin la página abierta y conectada no se aparece en el mapa.
      if (!c) return mal('Sin conexión en vivo', 409);
      ubic.set(u.id, { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, t: now(), cable: c.id });
      cambio = true;
      return json({ ok: true });
    }
    if (que === 'charla') {
      const c = charla(String(b.sala ?? ''));
      if (!c || c.b !== u.id || c.estado !== 'pedido') return mal('Esa charla no está esperando.', 404);
      hacer('UPDATE charlas SET estado=? WHERE sala=?', b.aceptar === true ? 'ok' : 'no', c.sala);
      if (b.aceptar === true) avisar(c.a, 'charlas', 1);
      return json({ ok: true });
    }
    const otro = typeof b.id === 'string' ? usuario(b.id) : undefined;
    if (que === 'bloquear') {
      if (!otro || otro.id === u.id) return mal('Esa cuenta ya no existe.', 404);
      if (b.si === false) hacer('DELETE FROM bloqueos WHERE uid=? AND otro=?', u.id, otro.id);
      else hacer('INSERT OR IGNORE INTO bloqueos(uid, otro) VALUES(?,?)', u.id, otro.id);
      repartir();
      avisar(otro.id, 'charlas', 1);
      return json({ yo: yo(u) });
    }
    if (que === 'denunciar') {
      if (!otro || otro.id === u.id) return mal('Esa cuenta ya no existe.', 404);
      if (!deja(`den ${u.id}`, 10, DIA)) return mal('Ya mandaste muchas denuncias hoy.', 429);
      const motivo = MOTIVOS.find((x) => x === b.motivo) ?? 'Otra cosa';
      // Se guarda una copia del mensaje solo si lo podía ver quien denuncia.
      const m = uno<{ txt: string; sala: string; id: number }>('SELECT id, txt, sala FROM mensajes WHERE id=? AND uid=?', Number(b.mid) || 0, otro.id);
      const vale = m && puedeVer(u, m.sala) ? m : null;
      hacer('INSERT INTO denuncias(de, contra, cmail, cnombre, mid, txt, motivo, t) VALUES(?,?,?,?,?,?,?,?)', u.id, otro.id, otro.mail, otro.nombre, vale?.id ?? null, vale?.txt ?? null, motivo, now());
      return json({ ok: true });
    }
    return mal('No existe', 404);
  }

  function quitar(id: number, sala: string) {
    hacer('DELETE FROM mensajes WHERE id=?', id);
    const c = sala.startsWith('p:') ? charla(sala) : null;
    for (const x of cables) if (c ? c.a === x.uid || c.b === x.uid : `r:${usuario(x.uid)?.region}` === sala) x.manda('quitar', { id, sala });
  }

  /** Para PRIV: denuncias y suspensiones. No muestra charlas privadas, solo el mensaje denunciado. */
  async function priv(req: Request): Promise<Response> {
    if (req.method === 'POST') {
      const b = ((await req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
      if (b.accion === 'habilitar') {
        const x = usuario(String(b.uid ?? ''));
        if (!x) return mal('Esa cuenta ya no existe.', 404);
        hacer('DELETE FROM faltas WHERE mail=?', x.mail);
        silencio.delete(x.id);
        avisar(x.id, 'limitado', false);
        repartir();
        return estado();
      }
      // Todo sale de la denuncia: así se puede suspender también a quien borró la cuenta para escaparse.
      const d = uno<{ contra: string; cmail: string; mid: number | null }>('SELECT contra, cmail, mid FROM denuncias WHERE id=?', Number(b.id) || 0), u = d && usuario(d.contra);
      if (!d) return mal('Esa denuncia ya no está.', 404);
      const m = d.mid ? uno<{ sala: string }>('SELECT sala FROM mensajes WHERE id=?', d.mid) : undefined;
      if (b.accion === 'cerrar') hacer('DELETE FROM denuncias WHERE id=?', Number(b.id) || 0);
      else if (b.accion === 'mensaje' && m) quitar(d.mid!, m.sala);
      else if (b.accion === 'foto' && u) {
        hacer('UPDATE usuarios SET foto=NULL, fotov=0 WHERE id=?', u.id);
        cambio = true;
      } else if (b.accion === 'suspender') {
        hacer('INSERT OR IGNORE INTO vetados(mail, t) VALUES(?,?)', d.cmail, now());
        if (u) {
          hacer('DELETE FROM sesiones WHERE uid=?', u.id);
          for (const x of todos<{ id: number; sala: string }>("SELECT id, sala FROM mensajes WHERE uid=? AND sala LIKE 'r:%'", u.id)) quitar(x.id, x.sala);
          apagar(u.id);
          cortar((c) => c.uid === u.id);
        }
      } else if (b.accion === 'perdonar') hacer('DELETE FROM vetados WHERE mail=?', d.cmail);
      else if (b.accion === 'mensaje' || b.accion === 'foto') return mal('Eso ya no está.', 404);
      else return mal('Nada para hacer');
    } else if (req.method !== 'GET') return mal('método', 405);
    return estado();
  }
  function estado(): Response {
    interface F { id: number; t: number; motivo: string; txt: string | null; mid: number | null; de: string | null; uid: string; nombre: string | null; fotov: number | null; vet: number; total: number }
    const l = todos<F>('SELECT d.id, d.t, d.motivo, d.txt, d.mid, q.nombre de, d.contra uid, COALESCE(u.nombre, d.cnombre) nombre, u.fotov, EXISTS(SELECT 1 FROM vetados v WHERE v.mail=d.cmail) vet, (SELECT COUNT(DISTINCT de) FROM denuncias x WHERE x.cmail=d.cmail) total FROM denuncias d LEFT JOIN usuarios u ON u.id=d.contra LEFT JOIN usuarios q ON q.id=d.de ORDER BY d.t DESC LIMIT 200');
    const foto = (id: string) => {
      const f = uno<{ foto: Uint8Array | null }>('SELECT foto FROM usuarios WHERE id=?', id)?.foto;
      return f ? `data:${tipoFoto(Buffer.from(f))};base64,${Buffer.from(f).toString('base64')}` : null;
    };
    return json({
      correos: { usados: (frenos.get('correos') ?? []).filter((x) => now() - x < DIA).length, tope: CORREOS_DIA },
      prendida: !!o.correo, social, cuentas: uno<{ n: number }>('SELECT COUNT(*) n FROM usuarios WHERE nombre IS NOT NULL')!.n, conectados: new Set([...cables].map((c) => c.uid)).size,
      limitadas: todos<{ id: string; nombre: string | null; t: number }>('SELECT u.id, u.nombre, f.t FROM faltas f JOIN usuarios u ON u.mail=f.mail WHERE f.n>=? ORDER BY f.t DESC LIMIT 200', FALTAS_MAX).map((x): Limitada => ({ id: x.id, nombre: x.nombre ?? 'Sin nombre', t: x.t })),
      denuncias: l.map((d, i): Denuncia => ({
        img: i < 40 ? foto(d.uid) : null, id: d.id, t: d.t, motivo: d.motivo, txt: d.txt, mid: d.mid, de: d.de ?? '', total: d.total, contra: { ...persona({ id: d.uid, nombre: d.nombre, fotov: d.fotov ?? 0 }), suspendido: !!d.vet, existe: d.fotov !== null } })),
    });
  }

  return { handle, priv, cerrar: () => (relojes.forEach(clearInterval), cortar(() => true), db.close()) };
}
