/**
 * Filtro automático del chat y de los nombres: no deja pasar insultos fuertes, contenido sexual, amenazas ni datos personales
 * (teléfonos, direcciones, correos, redes, links). Corre en el servidor y no guarda lo que frena.
 * Es por reglas: algo se le va a escapar, y para eso están denunciar y bloquear. Las malas palabras livianas («qué viento de mierda») pasan.
 */
export type Freno = 'telefono' | 'direccion' | 'correo' | 'red' | 'link' | 'inadecuado';

export const DICHO: Record<Freno, string> = {
  telefono: 'No se mandó: parece tener un teléfono, documento u otro número personal.',
  direccion: 'No se mandó: parece tener una dirección o una ubicación exacta.',
  correo: 'No se mandó: acá no se pueden pasar correos.',
  red: 'No se mandó: acá no se pueden pasar redes sociales ni usuarios.',
  link: 'No se mandó: acá no se pueden pasar links.',
  inadecuado: 'No se mandó: tiene palabras que no van en esta comunidad.',
};

const sinTildes = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
/** «p.u.t.o», «p u t o», «put0» y «putooo» se leen igual que «puto». */
function letras(s: string): string {
  return s
    .replace(/[a-z0-9@$!]+/g, (w) => (/[a-z]/.test(w) ? w.replace(/!+$/, '').replace(/[013457@$!]/g, (c) => LEET[c]) : w))
    .replace(/(?<![a-z])(?:[a-z][\s.*_-]+){3,}[a-z](?![a-z])/g, (w) => w.replace(/[^a-z]/g, ''))
    .replace(/([a-z])\1{2,}/g, '$1')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

const FEO = new RegExp(
  `\\b(?:${[
    // Insultos y discriminación
    'put[oa]s?(?! madre| que)', 'putit[oa]s?', 'hij[oa]s? de (?:re )?(?:mil )?puta', 'hdps?', 'pelotud[oa]s?', 'forr[oa]s?', 'sorete', 'conchud[oa]s?', '(?:la )?concha (?:de )?(?:tu|su|la|de la) \\w+', 'mogolic[oa]s?', 'subnormal(?:es)?',
    'trol[oa]s?', 'maricon(?:es)?', 'marica', 'tortiller[oa]s?', 'travuco', 'travesti de mierda', 'culiad[oa]s?', 'malparid[oa]s?', 'gonorrea', 'weon culiao', 'culia[o]s?',
    '(?:negr[oa]|judi[oa]|bolivian[oa]|paraguay[oa]|chilen[oa]|argentin[oa]|uruguay[oa]|peruan[oa]|venezolan[oa]|brasiler[oa]|villr?er[oa]|gord[oa]|viej[oa]|gay|indi[oa])s? (?:de mierda|cabezas?|asqueros[oa]s?)',
    '(?:sos|eres|son) (?:un|una|unos|unas)? ?(?:retrasad[oa]s?|zorras?|mierda|basura|enferm[oa]s? mental(?:es)?|imbecil|idiota)', 'heil hitler', 'viva hitler',
    // Sexual
    'pij[ao]s?', 'porong[ao]s?', 'verga', 'chot[ao]', 'tetas?', 'tetona', '(?:por|en) el orto', '(?:tu|el|ese|buen|lindo) culo', 'porno\\w*', 'nudes?', 'pasa(?:me)? (?:el |tu )?pack', 'onlyfans', 'sexo', 'sexting', 'cog(?:er|erte|emos|iendo|ida)', 'cojer(?:te)?', 'garchar(?:te)?', 'chupame(?:la)?', 'chupala', 'mamada', 'pete(?:ra|ro)', '(?:hacer|haces|haceme|hago) (?:la |una )?paja', 'pajer[oa]s?', 'masturb\\w*', 'foto(?:s)? (?:hot|desnud[oa]s?|intimas?)', 'desnud[oa] para', 'pedofil\\w*', 'violarte',
    // Amenazas
    'te voy a (?:matar|cagar|romper|hacer mierda|violar|reventar|pegar)', 'te (?:mato|reviento|hago mierda)', 'voy a matarte', 'matate', 'suicidate', 'ojala te mueras', 'se donde vivis',
    // Portugués
    'filh[oa] da puta', 'viad[oa]s?', 'buceta', 'caralho', 'foder', 'foda se', 'arrombad[oa]', 'vagabunda', 'cuzao',
  ].join('|')})\\b`,
);

const UNIDAD = '(?:km ?\\/? ?h|kmh|kms?|kt|kts|nudos|m\\/s|mts?|metros|kilometros|hpa|mb|mm|milimetros|cm|centimetros|m|°c?|º|grados|%|por ciento|hs?|horas?|min|minutos?|seg|segundos|dias?|anos?|rayos|j\\/kg|dbz|pies|ft)';
const CIFRA = '[-+]?\\d+(?:[.,]\\d+)?';
/** Lo que en este chat es de todos los días: medidas, horas y fechas. Se saca antes de buscar teléfonos y direcciones. */
const sinMedidas = (s: string) =>
  s
    .replace(new RegExp(`(?<![\\d.,])${CIFRA}(?:(?:\\s*(?:,|\\/|-|a|o|y|e)\\s*|\\s+)${CIFRA}){0,6}\\s*${UNIDAD}(?![a-z0-9])`, 'g'), ' # ')
    .replace(/\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b/g, ' # ')
    .replace(/\b\d{1,2}[:.]\d{2}\b(?!\.?\d)/g, ' # ');

const NUM = '(?:cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)';
const PALABRAS_NUM = new RegExp(`(?:\\b${NUM}\\b[\\s,.-]*){7,}`);
function telefono(s: string): boolean {
  if (PALABRAS_NUM.test(s)) return true;
  for (const [t] of s.matchAll(/\+?\(?\d[\d\s().+/-]*\d/g)) {
    const g = t.match(/\d+/g)!, n = g.join('').length;
    // Con todos los grupos de 1 o 2 cifras puede ser una lista («20 25 30 28»), salvo que venga cifra por cifra.
    if (n >= 8 && (g.some((x) => x.length >= 3) || g.every((x) => x.length === 1) || /[-+]/.test(t))) return true;
  }
  return /\b(?:mi|tu) (?:numero|celu|celular|cel|telefono|tel|dni)\b[^\d]{0,12}\d{4,}/.test(s);
}
const VERBO = /\b(?:hay|habia|cayo|cayeron|caen|cae|llovio|llueve|tiene|tienen|con|hace|son|fue|fueron|midio|marca|marco|a las|desde|hasta|casi|unos|unas|mas de|ruta|autopista)\b/;
function direccion(s: string): boolean {
  // Coordenadas con precisión de cuadra.
  if (/-?\d{1,2}[.,]\d{3,}\s*[,; ]\s*-?\d{1,3}[.,]\d{3,}/.test(s)) return true;
  for (const m of s.matchAll(/\b(?:calle|av|avda|avenida|bv|bvar|boulevard|bulevar|pasaje|pje|diagonal|rua|avenida)\b\.?\s+((?:[a-zñ0-9.]+\s+){0,5}?)(?:n[°ºro.]*\s*|al\s+)?(\d{2,5})\b/g)) if (!VERBO.test(m[1])) return true;
  if (/\bcalle \d{1,3}\b.{0,12}\b(?:y|entre|esquina)\b.{0,6}\d{1,3}\b/.test(s)) return true;
  if (/\b(?:manzana|mza|mz)\b\.? ?\w{1,3}\b.{0,8}\b(?:casa|lote|lt)\b/.test(s) || /\bpiso \d{1,2}\b.{0,10}\b(?:depto|dpto|departamento)\b/.test(s)) return true;
  const v = /\b(?:vivo en|vivimos en|mi casa (?:es|esta|queda)(?: en)?|mi direccion(?: es)?|(?:veni|vengan) a|direccion:)\s+((?:[a-zñ.]+\s+){1,5}?)(?:al\s+)?\d{2,5}\b/.exec(s);
  return !!v && !VERBO.test(v[1]);
}
const RED = '(?:instagram|insta|ig|facebook|face|fb|whatsapp|whatsap|wasap|wassap|wsp|wpp|zap|telegram|tiktok|tik tok|snapchat|snap|discord|twitter|threads|messenger)';
const RED_RE = new RegExp(`\\b(?:mi|tu|su|pasame|pasa|paso|dame|agregame|agrega|seguime|sigueme|buscame|hablame|escribime|escribeme|mandame|me (?:encontras|buscas))\\b(?:\\s+\\w+){0,3}?\\s+${RED}\\b|\\b${RED}\\s*(?::|=|\\bes\\b)\\s*\\S|\\b(?:ig|insta|instagram|fb|tiktok|telegram|discord|snap)\\s+[a-z._]*[\\d_][\\w.]*`);
const CORREO_RE = /[\w.+-]+\s*(?:@|\(at\)|\[at\]|\sarroba\s)\s*[\w-]+\s*(?:\.|\spunto\s)\s*[a-z]{2,}|\b(?:gmail|hotmail|outlook|yahoo)\b\s*(?:\.|punto)\s*com/;
const LINK_RE = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|info|app|online|link|xyz|gg|ly|site|store|shop)\b|\b(?:wa|t|m)\.me\/|\b[a-z0-9-]+\.(?:gob|gov|com|edu)\.[a-z]{2}\b/;
/** Los únicos links que pasan. */
const PERMITIDOS = /(?:https?:\/\/)?(?:www\.)?(?:nubento\.online|smn\.gob\.ar)(?![\w.@-])(?:\/[^\s]*)?/g;

export function revisar(txt: string): Freno | null {
  const s = sinTildes(txt).replace(/\s+/g, ' ').replace(PERMITIDOS, ' ');
  if (CORREO_RE.test(s)) return 'correo';
  if (LINK_RE.test(s)) return 'link';
  if (/(?:^|[\s(:,])@[a-z0-9_.]{3,}/.test(s) || RED_RE.test(s)) return 'red';
  const m = sinMedidas(s);
  // Las coordenadas se miran primero: también parecen un número largo.
  if (direccion(m)) return 'direccion';
  if (telefono(m)) return 'telefono';
  return FEO.test(letras(s)) ? 'inadecuado' : null;
}
