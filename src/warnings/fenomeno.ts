/** Agrupa las alertas por fenómeno según el nombre que les pone cada organismo (español o portugués). */
export type Fenomeno = 'tormenta' | 'lluvia' | 'viento' | 'temperatura' | 'nieve' | 'otros';

export const FENOMENOS: Record<Fenomeno, { nombre: string; icono: string }> = {
  tormenta: { nombre: 'Tormenta', icono: '⛈️' },
  lluvia: { nombre: 'Lluvia', icono: '🌧️' },
  viento: { nombre: 'Viento', icono: '💨' },
  temperatura: { nombre: 'Temperatura', icono: '🌡️' },
  nieve: { nombre: 'Nieve', icono: '❄️' },
  otros: { nombre: 'Otras', icono: '⚠️' },
};

/** El orden importa: "Lluvias y viento" va en lluvia; "Nevoeiro" es niebla, no nieve. */
const REGLAS: [RegExp, Fenomeno][] = [
  [/nevoeiro|niebla|neblina|polvo|arena|poeira|humo|fumaca|ceniza/, 'otros'],
  [/nieve|nevad|nevazon|neve\b/, 'nieve'],
  [/torment|tempestade|electric|convectiv|tornad|granizo|\braios?\b|trovoada/, 'tormenta'],
  [/temperatura|calor|\bfrio\b|helada|geada|ola polar/, 'temperatura'],
  [/lluvia|precipitac|chuva|chubasco/, 'lluvia'],
  [/viento|vento|vendaval|rafaga|zonda/, 'viento'],
];

export function fenomenoDe(event: string): Fenomeno {
  const e = event.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return REGLAS.find(([re]) => re.test(e))?.[1] ?? 'otros';
}
