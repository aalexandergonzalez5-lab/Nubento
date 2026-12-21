/** Textos del menú del radar: categorías, y qué es cada cosa en una frase que entienda cualquiera. */
import type { RadarOptions } from './options.ts';

export type Categoria = 'radar' | 'satelite' | 'rayos' | 'tormentas' | 'mas';

export const CATEGORIAS: { id: Categoria; nombre: string; titulo: string; bajada: string }[] = [
  { id: 'radar', nombre: 'Radar', titulo: 'Radar', bajada: 'Lo que ven los radares adentro de la tormenta. Se ve uno a la vez.' },
  { id: 'satelite', nombre: 'Satélite', titulo: 'Satélite', bajada: 'Las nubes desde el espacio. Llega adonde no hay radares.' },
  { id: 'rayos', nombre: 'Rayos', titulo: 'Rayos', bajada: 'Los detecta el satélite, casi en vivo.' },
  { id: 'tormentas', nombre: 'Tormentas', titulo: 'Seguir las tormentas', bajada: 'Dónde están, hacia dónde van y qué avisó el SMN. Se pueden sumar.' },
  { id: 'mas', nombre: 'Más', titulo: 'Pantalla', bajada: 'Comparar productos lado a lado y ver hasta dónde llega cada radar.' },
];

export const FRASE: Record<string, string> = {
  colmax: 'Qué tan fuerte es la tormenta, a cualquier altura. Para empezar, este.',
  dbzh: 'Qué tan fuerte es cerca del suelo. Donde mejor se ve el gancho de una supercelda.',
  vrad: 'Viento que se acerca al radar o se aleja. Los dos colores pegados: algo gira.',
  zdr: 'La forma de lo que cae: gotas grandes, o granizo si da casi cero con eco fuerte.',
  lluvia: 'Cuánto está lloviendo ahora, en milímetros por hora.',
  granizo: 'En qué parte de la tormenta hay señal de granizo.',
  rotacion: 'Dónde está girando la tormenta. No detecta tornados.',
  srv: 'El viento sin contar el avance de la tormenta: el giro se ve más claro.',
  divergencia: 'Dónde el aire baja y se abre: indicio de ráfagas.',
  acumulado: 'Cuánta lluvia dejó en 1, 3 o 24 horas.',
};

export const CAPAS: Record<Exclude<Categoria, 'radar'>, { q: string; esc: string; nombre: string; frase: string; calc?: boolean }[]> = {
  satelite: [
    { q: 'estilo:foto', esc: 'foto', nombre: 'Nubes', frase: 'La foto del satélite. De noche, según la temperatura.' },
    { q: 'estilo:color', esc: 'color', nombre: 'Temperatura', frase: 'Qué tan fría y alta es la nube. Lo violeta es lo más alto.' },
    { q: 'estilo:vapor', esc: 'vapor', nombre: 'Vapor', frase: 'Humedad en altura, aunque no haya nubes. Lo marrón es aire seco.' },
    { q: 'lluviaSat', esc: 'lluviaSat', nombre: 'Lluvia', frase: 'Lluvia estimada donde no llega el radar.', calc: true },
    { q: 'capeSat', esc: 'capeSat', nombre: 'Inestabilidad', frase: 'La energía disponible para tormentas (CAPE). Solo con cielo despejado.' },
  ],
  rayos: [
    { q: 'rayos', esc: 'rayos', nombre: 'Rayos', frase: 'Cada rayo, con el color de hace cuánto cayó.' },
    { q: 'rayosDensidad', esc: 'rayosDensidad', nombre: 'Densidad', frase: 'Dónde caen más: cuántos hubo en cada cuadro de 10 km.' },
    { q: 'megarrayos', esc: 'megarrayos', nombre: 'Megarrayos', frase: 'Los de 100 km o más. Tocá uno y mirá su recorrido.' },
  ],
  tormentas: [
    { q: 'tormentasSat', esc: 'tormentasSat', nombre: 'En vivo', frase: 'Cada tormenta marcada por satélite. Tocá una para ver su ficha.' },
    { q: 'nowcast', esc: 'nowcast', nombre: 'Hacia dónde va', frase: 'Por dónde pasaría en la próxima hora si sigue igual.', calc: true },
    { q: 'topes', esc: 'topes', nombre: 'Altura', frase: 'Hasta cuántos km sube cada tormenta. Más alta suele ser más fuerte.' },
    { q: 'alertas', esc: 'alertas', nombre: 'Alertas', frase: 'Las zonas con alerta oficial.' },
  ],
  mas: [
    { q: 'split:2', esc: 'split2', nombre: 'Dividir en 2', frase: 'Dos productos de la misma tormenta, sincronizados.' },
    { q: 'split:4', esc: 'split4', nombre: 'Dividir en 4', frase: 'Cuatro a la vez. Mejor en la compu.' },
    { q: 'coverage', esc: 'coverage', nombre: 'Alcance', frase: 'Hasta dónde ve cada radar. Afuera no hay dato.' },
  ],
};

/** Bajada de cada interruptor: qué cambia al tocarlo (la explicación larga queda en su (i)). */
export const SUB: Partial<Record<keyof RadarOptions, string>> = {
  enabled: 'Prende o apaga la imagen del radar',
  hiRes: 'Se ve más fino, sin más datos',
  smooth: 'Sin cuadraditos; apagalo para ver cada celda',
  keepPeaks: 'Los núcleos fuertes no desaparecen al alejar',
  coverage: 'Dibuja hasta dónde ve cada radar',
  rotacionFondo: 'Para ubicar dónde está la tormenta',
  granizoFondo: 'Para ubicar dónde está la tormenta',
  rotacionEco: 'Menos falsas alarmas',
  granizoEco: 'Menos falsas alarmas',
  granizoPoh: 'Probabilidad y tamaño aproximado',
  lluviaTope: 'Que el granizo no infle la lluvia',
  nowcast: 'El camino estimado de cada tormenta',
  nowcastEtiqueta: 'Escritos debajo de cada tormenta',
  nowcastQc: 'No sigue ecos que parecen falsos',
  nowcastCeldas: 'Al tocar una: rayos, altura, granizo',
  topes: 'Hasta cuántos km sube cada una',
  rayos: 'Lo que ve el satélite GOES-19',
  rayosDestello: 'Un anillo en los que recién cayeron',
};
