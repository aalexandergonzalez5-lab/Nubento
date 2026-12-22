/**
 * Entiende una pregunta escrita: qué (tema), cuándo (días) y dónde (lugar). Son reglas de Nubento, no una IA.
 * Sin DOM ni red: el buscador de lugares se recibe de afuera.
 */
export type Tema =
  | 'ropa' | 'ponerme' | 'lluvia' | 'tormenta' | 'granizo' | 'viento' | 'temp' | 'medido' | 'rayos' | 'rio' | 'aviso'
  | 'severo' | 'tornado' | 'potencial' | 'sol' | 'luna' | 'plan' | 'nieve' | 'tiempo' | 'ruta' | 'saludo';
export interface LugarHallado {
  nombre: string;
  lat: number;
  lon: number;
}
export interface Entendido {
  temas: Tema[];
  /** Fechas locales AAAA-MM-DD. Vacío: no dijo cuándo. */
  fechas: string[];
  /** Habla de este momento. */
  ahora: boolean;
  /** Pregunta en qué día va a pasar algo. */
  cual: boolean;
  /** Pidió una parte del día o una hora. */
  parte: string | null;
  pasado: boolean;
  lugar: LugarHallado | null;
  /** Nombró un lugar que no está en la lista. */
  sinLugar: string | null;
  /** «¿Qué es…?», «¿cómo se forma…?». */
  concepto: boolean;
  /** Quedaron varias palabras sin entender. */
  dudosa: boolean;
  /** Suena a tiempo y no lo es («tormenta solar», «¿quién ganó?»). */
  ajena: boolean;
  /** La pregunta sin acentos ni signos. */
  n: string;
}

export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const DIA = 86_400_000, AR = 3 * 3600_000;
export const fechaLocal = (t: number) => new Date(t - AR).toISOString().slice(0, 10);
const SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

/** En este orden se muestran; los primeros mandan. */
const TEMAS: [Tema, RegExp][] = [
  ['ruta', /\b(trafico|transito|rutas?|autopistas?|cortes? de ruta)\b/g],
  ['ropa', /\b(colg\w*|cuelg\w*|tend\w*|tiend\w*|sec\w*|lav\w*)\b.*\bropa\b|\bropa\b.*\b(sec\w*|colg\w*|tend\w*)\b/g],
  ['ponerme', /\b(me pongo|ponerme|abrig\w*|camper\w*|buzo|que ropa|llevo ropa)\b/g],
  ['potencial', /\b(mas potencial|(sigo|seguir|persigo|perseguir|cazar|cazo)( una| la| cual)? tormentas?|(cual|que) tormentas? (sigo|persigo|conviene))\b/g],
  ['tornado', /\btornados?\b/g],
  ['severo', /\b(parametros?|severos?|severas?|severidad|superceldas?|cape|cortantes?|ship|windex|inestabilidad|cizalladura)\b/g],
  ['granizo', /\b(granizo|granizar|granizada|graniza|piedras?|pedrada)\b/g],
  ['rayos', /\b(rayos?|relampagos?)\b/g],
  ['tormenta', /\b(tormentas?|truenos?|temporal(es)?|tormenton)\b/g],
  ['nieve', /\b(nieve|nevar|neva|nieva|nevadas?|aguanieve)\b/g],
  ['lluvia', /\b(lluvias?|llueve|llovio|llovido|llover|regar|riego|lavar (el |la |mi )?(auto|moto|camioneta)|llovera|lloviendo|lloviznas?|lloviznar|chaparron(es)?|precipitacion(es)?|paraguas|mojar\w*|mojo|milimetros|mm)\b/g],
  ['viento', /\b(vientos?|rafagas?|ventoso|ventarron|sopla\w*)\b/g],
  ['rio', /\b(rios?|arroyos?|crecidas?|crecientes?|inundaci\w*|inunda\w*|sudestadas?|mareas?)\b/g],
  ['aviso', /\b(alertas?|avisos?|acp)\b/g],
  ['temp', /\b(temperaturas?|calor|frio|fria|grados|maximas?|minimas?|heladas?|helar|hela|fresco|cuanto hace|calur\w*|refresca\w*)\b/g],
  ['medido', /\b(humedad|presion|sensacion( termica)?)\b/g],
  ['luna', /\bluna\b/g],
  ['sol', /\b(amanece\w*|atardece\w*|anochece\w*|sale el sol|se (pone|va) el sol|puesta( de| del)? sol|salida( de| del)? sol)\b/g],
  ['plan', /\b(asado|pileta|playa|cancha|partido|futbol|salir|salgo|correr|bici\w*|caminar|picnic|evento|fiesta|casamiento|cumple\w*|pintar|pinto|camping|acampar|pescar|pesca|plaza|viajar|viaje|navegar|fumigar|cosechar|sembrar|al aire libre|afuera)\b/g],
  ['tiempo', /\b(clima|tiempo|pronostico|va a estar|va a hacer|viene (el|la|hoy|manana)|como (esta|estara|viene|pinta|sigue)|que onda)\b/g],
  ['saludo', /^(hola|buen dia|buenas|buenas tardes|buenas noches|gracias|muchas gracias|chau|quien sos|que sos|que sabes( hacer)?|ayuda)\b.*$/g],
];
const CONCEPTO = /^(y )?(que (es|son|significan?|quiere decir)|como (se )?(forman?|miden?|producen?|funcionan?|nacen?|lee|leo|interpreta)|por ?que (hay|se|cae|caen|truena|llueve|graniza|es|son|suena)|explica\w*|definicion|(cual es la )?diferencias?( hay)? entre|para que sirven?|contame (que es|sobre)|que diferencia)\b/;
const VACIAS = new Set(
  'a al algo alguna alguno algun alla aca aqui alto ante asi aun aunque bien bueno buena cae caer cada casa casi che como con conviene cosa creo cual cuando cuanta cuanto cuantos da dale dame dar de debo decime del desde despues dia dias dice dicen donde dos e el ella en entonces entre era es esa ese eso esta estan estar estara este esto estos estoy fuerte fuertes ganas grande grandes ha haber habra hacer hace haces hacia hago hay hasta haya hora horas igual ir jaja jajaja la las le les linda lindo llega llegan llegar lo los malo mas me mi mis mucha mucho muchas muchos muy nada necesito ni no nos nubi o oficial oficiales otra otro para pasa pasar pasara peor pero poco podes podria por porfa porque posible posibilidad posibilidades probabilidad probabilidades puede pueden puedo que queda quiero saber sabes se segun ser sera si sin sobre solo son su sus suele tal tan te tenes tener tengo ti tiene tipo toca todo toda todos traer trae tu u un una unas uno unos va vamos van vas ver veo verdad vez vienen viene venir vos voy y ya yo zona barrio ciudad pueblo provincia lugar momento chance chances favorecidos favorables favorable cerca cercano ultimo ultimos parte llevar llevo hacen ojo miedo auto peligro peligroso'.split(' '),
);
/** Después de «en» o «para», pero no son lugares. */
const NO_LUGAR = /^(mi|casa|la zona|la ciudad|el barrio|esta|este|un|una|general|todo|toda|el pais|argentina|la calle|el cielo|altura|la noche|la tarde|algun|que|cuanto|cuantos|total|vivo|bici|auto|moto|el sur|el norte|el campo)\b/;

const MARCA = ' | ';

/** Días que nombra, y el texto sin esas palabras. */
function cuando(s: string, now: number) {
  const hoy = new Date(now - AR).getUTCDay();
  const f = new Set<number>();
  let ahora = false, parte: string | null = null, pasado = false;
  const quitar = (re: RegExp, g: (m: RegExpMatchArray) => void) => {
    s = s.replace(re, (...a) => {
      g(a as unknown as RegExpMatchArray);
      return MARCA;
    });
  };
  quitar(/\b(ayer|anteayer|anoche|la semana pasada|el mes pasado|el ano pasado)\b/g, () => (pasado = true));
  quitar(/\b(a|en|por|de|para) la (manana|tarde|noche|madrugada|tardecita|siesta)\b|\bal mediodia\b|\bde (tarde|noche|madrugada)\b/g, (m) => (parte = m[0].split(' ').pop()!));
  quitar(/\ba (que hora|las? \d{1,2}( \d\d)?)\b/g, () => (parte = 'hora'));
  quitar(/\besta (tarde|noche|madrugada|tardecita)\b/g, (m) => {
    parte = m[1];
    f.add(0);
  });
  quitar(/\bpasado( manana)?\b/g, () => f.add(2));
  quitar(/\bmanana\b/g, () => f.add(1));
  quitar(/\bhoy\b/g, () => f.add(0));
  quitar(/\b(ahora( mismo)?|en este momento|actual(mente)?)\b/g, () => (ahora = true));
  quitar(/\ben (los proximos |las proximas )?(\d|un|dos|tres|cuatro|cinco) (dias?)\b/g, (m) => {
    const n = ({ un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 } as Record<string, number>)[m[2]] ?? Number(m[2]);
    if (m[1]) for (let i = 0; i <= n; i++) f.add(i);
    else f.add(n);
  });
  quitar(/\b((este|el|para el) )?(fin de semana|finde)\b/g, () => {
    if (hoy === 0) f.add(0);
    else for (const d of [6, 7]) f.add(d - hoy);
  });
  quitar(/\b(esta |la |toda la )?(proxima )?semana\b|\b(los )?proximos dias\b|\blos dias que vienen\b/g, () => {
    for (let i = 0; i < 7; i++) f.add(i);
  });
  quitar(new RegExp(`\\b((este|el|proximo) )?(${SEMANA.join('|')})( que viene| proximo)?\\b`, 'g'), (m) => {
    const d = (SEMANA.indexOf(m[3]) - hoy + 7) % 7;
    f.add(d === 0 && m[4] ? 7 : d);
  });
  quitar(/\bel (dia )?(\d{1,2})( de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre))?\b/g, (m) => {
    // El próximo día con ese número.
    for (let i = 0; i < 32; i++) if (new Date(now - AR + i * DIA).getUTCDate() === Number(m[2])) return void f.add(i);
  });
  return { s, ahora, parte, pasado, fechas: [...f].sort((a, b) => a - b).map((i) => fechaLocal(now + i * DIA)) };
}

/** Busca un lugar después de «en», «para», «de»… y devuelve el texto sin él. `cruda` sirve para saber si iba con mayúscula. */
function donde(s: string, cruda: string, buscar: (q: string, seguro: boolean) => LugarHallado | null) {
  let lugar: LugarHallado | null = null, sinLugar: string | null = null;
  const re = /\b(en|para|por|de|hacia|a|sobre) (?=([a-z0-9 ]+))/g;
  for (const m of [...s.matchAll(re)]) {
    if (NO_LUGAR.test(m[2])) continue;
    const ws = m[2].trim().split(' ').slice(0, 5);
    for (let n = ws.length; n > 0 && !lugar; n--) {
      const q = ws.slice(0, n).join(' ');
      if (VACIAS.has(q) || q.length < 3) continue;
      lugar = buscar(q, m[1] === 'en');
      if (lugar) s = s.slice(0, m.index) + MARCA + s.slice(m.index! + m[1].length + 1 + q.length);
    }
    if (lugar) break;
    // Con mayúscula y después de «en»: era un lugar y no está.
    const c = m[1] === 'en' ? cruda.match(/\ben ((?:(?:la|el|las|los) )?[A-ZÁÉÍÓÚÑ][\p{L}]+(?: (?:de |del |la )*[A-ZÁÉÍÓÚÑ][\p{L}]+)*)/u) : null;
    if (c && norm(c[1]) !== 'argentina') sinLugar ??= c[1];
  }
  if (!lugar) {
    // «clima rosario mañana»: sin preposición, solo ciudades grandes.
    const ws = s.split(' ');
    for (let i = 0; i < ws.length && !lugar; i++)
      for (let n = Math.min(4, ws.length - i); n > 0 && !lugar; n--) {
        const q = ws.slice(i, i + n).join(' ');
        if (q.includes('|') || VACIAS.has(q) || q.length < 4) continue;
        lugar = buscar(q, false);
        if (lugar) s = [...ws.slice(0, i), '|', ...ws.slice(i + n)].join(' ');
      }
  }
  return { s, lugar, sinLugar: lugar ? null : sinLugar };
}

/** `buscar(q, seguro)`: con `seguro` acepta cualquier localidad con ese nombre exacto; si no, solo ciudades conocidas. */
export function entender(cruda: string, now: number, buscar: (q: string, seguro: boolean) => LugarHallado | null = () => null): Entendido {
  const n = norm(cruda);
  const concepto = CONCEPTO.test(n) && !/^que es lo que|^como se viene/.test(n);
  const c = cuando(n, now);
  // En «¿qué es una sudestada?» no hay lugar que buscar.
  const d = concepto ? { s: c.s, lugar: null, sinLugar: null } : donde(c.s, cruda, buscar);
  let resto = d.s;
  // Cosas que suenan parecido y no son el tiempo.
  const ajena = /\b(tormentas? (solar|geomagnetica)(es|s)?|auroras?|(quien|como) (gano|salio)|resultado)\b/.test(n);
  const temas: Tema[] = [];
  for (const [t, re] of TEMAS) {
    re.lastIndex = 0;
    if (ajena || !re.test(d.s)) continue;
    temas.push(t);
    re.lastIndex = 0;
    resto = resto.replace(re, MARCA);
  }
  // «Clima» o un plan acompañan a lo concreto: «¿llueve para el asado?» es lluvia.
  const fuertes = temas.filter((t) => t !== 'tiempo' && t !== 'plan' && t !== 'saludo');
  const quedan = fuertes.length ? fuertes : temas.includes('plan') ? (['plan'] as Tema[]) : temas.includes('tiempo') ? (['tiempo'] as Tema[]) : temas;
  const sueltas = resto.split(' ').filter((w) => w.length > 2 && w !== '|' && !VACIAS.has(w) && !/^\d+$/.test(w));
  return {
    temas: quedan.slice(0, 3), fechas: c.fechas, ahora: c.ahora, parte: c.parte, pasado: c.pasado || /\b(llovio|ha llovido|nevo|helo|hubo|cayeron)\b/.test(n),
    cual: /^(y )?(cuando|que dias?|en que dia)\b/.test(n), lugar: d.lugar, sinLugar: d.sinLugar, concepto, dudosa: sueltas.length >= 3, ajena, n,
  };
}
