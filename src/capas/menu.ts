/** Textos del menú del mapa: categorías, y qué es cada cosa en una frase que entienda cualquiera. */
import type { Opciones } from './options.ts';

export type Categoria = 'satelite' | 'seguimiento' | 'rayos' | 'severo' | 'sinoptica' | 'mas';

export const CATEGORIAS: { id: Categoria; nombre: string; titulo: string; bajada: string }[] = [
  { id: 'satelite', nombre: 'Satélite', titulo: 'Satélite', bajada: 'Las nubes desde el espacio, cada 10 minutos. Se ve una a la vez.' },
  { id: 'seguimiento', nombre: 'Seguimiento', titulo: 'Seguimiento', bajada: 'Dónde llueve, dónde están las tormentas y hacia dónde van. La lluvia es una estimación con las nubes y los rayos del satélite.' },
  { id: 'rayos', nombre: 'Rayos', titulo: 'Rayos', bajada: 'Los detecta el satélite, casi en vivo. Podés prender uno, dos o los tres juntos.' },
  { id: 'severo', nombre: 'Severo', titulo: 'Tiempo severo', bajada: 'Qué puede traer cada tormenta, juntando el satélite con los modelos. Se ve una a la vez, y podés sumarle lluvia y rayos; para comparar dos, dividí la pantalla desde Más. Es información no oficial: el satélite no ve el granizo, el viento ni los tornados.' },
  { id: 'sinoptica', nombre: 'Sinóptica', titulo: 'Sinóptica', bajada: 'El tiempo a lo grande: los frentes y los centros de presión arriba del satélite, y mapas de viento, energía y humedad por altura. Sumale alertas, rayos o lluvia y mové la barra: todo va a la misma hora, hasta 24 horas para atrás. Para adelante sigue 48 horas. Es un análisis automático con el modelo europeo, no una carta oficial.' },
  { id: 'mas', nombre: 'Más', titulo: 'Pantalla', bajada: 'Comparar dos o cuatro mapas lado a lado.' },
];

export interface Boton {
  /** Qué hace al tocarlo (ver controller.ts, `elegir`). */
  q: string;
  /** Foto de ejemplo (escena.ts). */
  esc: string;
  nombre: string;
  frase: string;
  /** Lo calcula Nubento. */
  calc?: boolean;
}

export const CAPAS: Record<Categoria, Boton[]> = {
  satelite: [
    { q: 'estilo:color', esc: 'color', nombre: 'Infrarrojo', frase: 'La temperatura de las nubes, de día y de noche. Lo rojo y lo blanco es lo más alto y frío.' },
    { q: 'estilo:combo', esc: 'combo', nombre: 'Foto color', frase: 'El relieve de la foto con los colores del infrarrojo. De noche queda solo el infrarrojo.' },
    { q: 'estilo:foto', esc: 'foto', nombre: 'Foto', frase: 'Las nubes como en una foto. De noche, en grises según la temperatura.' },
    { q: 'estilo:vapor', esc: 'vapor', nombre: 'Vapor', frase: 'Humedad en altura, aunque no haya nubes. Lo marrón es aire seco.' },
    { q: 'capeSat', esc: 'capeSat', nombre: 'Inestabilidad', frase: 'La energía disponible para tormentas (CAPE). Solo con cielo despejado.' },
  ],
  seguimiento: [
    { q: 'lluvia:ahora', esc: 'lluvia', nombre: 'Lluvia', frase: 'Cuánto estaría lloviendo, en milímetros por hora.' },
    { q: 'tormentasSat', esc: 'tormentasSat', nombre: 'Tormentas', frase: 'Cada tormenta con rayos, y qué tan fuerte parece. Tocá una para ver todos sus datos.' },
    { q: 'nowcast', esc: 'nowcast', nombre: 'Adónde van', frase: 'Por dónde pasaría cada una en la próxima hora si sigue igual.', calc: true },
    { q: 'alertas', esc: 'alertas', nombre: 'Alertas', frase: 'Las zonas con alerta oficial.' },
    { q: 'lluvia:1', esc: 'acum1', nombre: 'Cayó en 1 h', frase: 'La lluvia que habría caído en la última hora.' },
    { q: 'lluvia:3', esc: 'acum3', nombre: 'Cayó en 3 h', frase: 'La que habría caído en las últimas 3 horas.' },
    { q: 'lluvia:24', esc: 'acum24', nombre: 'Cayó en 24 h', frase: 'La que habría caído en el último día.' },
  ],
  rayos: [
    { q: 'rayos', esc: 'rayos', nombre: 'Rayos', frase: 'Cada rayo, con el color de hace cuánto cayó.' },
    { q: 'rayosDensidad', esc: 'rayosDensidad', nombre: 'Densidad', frase: 'Dónde caen más: cuántos hubo en cada cuadro de 10 km.' },
    { q: 'megarrayos', esc: 'megarrayos', nombre: 'Megarrayos', frase: 'Los de 100 km o más. Tocá uno y mirá su recorrido.' },
  ],
  severo: [
    { q: 'peligro:granizo', esc: 'granizo', nombre: 'Granizo', frase: 'Dónde es más probable y de qué tamaño podría ser.', calc: true },
    { q: 'peligro:rafagas', esc: 'rafagas', nombre: 'Ráfagas', frase: 'Qué tormentas podrían dar viento fuerte, y hasta cuánto.', calc: true },
    { q: 'peligro:intensa', esc: 'intensa', nombre: 'Lluvia intensa', frase: 'Las que podrían anegar: cuánto llueve y qué tan lento van.', calc: true },
    { q: 'peligro:supercelda', esc: 'supercelda', nombre: 'Supercelda', frase: 'Las que podrían rotar, por su ambiente y sus señales.', calc: true },
    { q: 'peligro:tornado', esc: 'tornado', nombre: 'Tornado', frase: 'Dónde el ambiente ayuda a que una supercelda dé uno. No dice que lo haya: desde el satélite no se ve.', calc: true },
    { q: 'peligro:altura', esc: 'altura', nombre: 'Altura', frase: 'Hasta cuántos kilómetros llega el tope de cada una.', calc: true },
  ],
  sinoptica: [
    { q: 'sinoptica', esc: 'sinoptica', nombre: 'Frentes', frase: 'Dónde chocan el aire frío y el cálido, y los centros de alta y baja presión.', calc: true },
    { q: 'sinIsobaras', esc: 'sinIsobaras', nombre: 'Isobaras', frase: 'Líneas de igual presión: cuanto más juntas, más viento.' },
    { q: 'sinChorro', esc: 'sinChorro', nombre: 'Chorro', frase: 'El río de viento fuerte a unos 10 km de altura, que empuja los frentes y organiza tormentas.' },
    { q: 'campo:viento', esc: 'cViento', nombre: 'Viento', frase: 'A la altura que elijas, del suelo a 10 km. En amarillo, el que midió el satélite.' },
    { q: 'campo:cape', esc: 'cCape', nombre: 'CAPE', frase: 'La energía para tormentas según el modelo europeo, también con nubes y para las horas que vienen.' },
    { q: 'campo:cizalla', esc: 'cCizalla', nombre: 'Cizalladura', frase: 'Cuánto cambia el viento con la altura: ayuda a que las tormentas se organicen.', calc: true },
    { q: 'campo:temp850', esc: 'cTemp850', nombre: 'Temp. 850', frase: 'La temperatura a 1500 metros: dónde está el aire cálido y dónde el frío.' },
    { q: 'campo:alt500', esc: 'cAlt500', nombre: 'Vaguadas', frase: 'La altura y la temperatura a 500 hPa: las ondas que traen los cambios de tiempo.' },
    { q: 'campo:rocio', esc: 'cRocio', nombre: 'Rocío', frase: 'El punto de rocío: cuánta humedad hay cerca del suelo.' },
    { q: 'campo:agua', esc: 'cAgua', nombre: 'Agua', frase: 'Toda la humedad de la columna de aire, en milímetros.' },
    { q: 'campo:giro', esc: 'cGiro', nombre: 'Vorticidad', frase: 'Dónde gira el aire a 5500 metros en el sentido de las bajas.', calc: true },
  ],
  mas: [
    { q: 'split:2', esc: 'split2', nombre: 'Dividir en 2', frase: 'Dos vistas de la misma tormenta, sincronizadas.' },
    { q: 'split:4', esc: 'split4', nombre: 'Dividir en 4', frase: 'Cuatro a la vez. Mejor en la compu.' },
  ],
};

/** Lo que se puede sumar a la carta sinóptica sin salir de su pestaña. Los rayos, como densidad: a escala de país, sueltos tapan todo. */
export const JUNTO: [q: string, nombre: string][] = [['fondo:nubes', 'Nubes'], ['estilo:vapor', 'Vapor'], ['alertas', 'Alertas'], ['acp', 'ACP'], ['rayosDensidad', 'Rayos'], ['fondo:lluvia', 'Lluvia']];

/** Bajada de cada interruptor: qué cambia al tocarlo (la explicación larga queda en su (i)). */
export const SUB: Partial<Record<keyof Opciones, string>> = {
  smooth: 'Sin cuadraditos; apagalo para ver cada celda',
  nowcast: 'El camino estimado de cada tormenta',
  nowcastEtiqueta: 'Escritos en la punta de cada línea',
  tormentasSat: 'Contorno, fuerza y ficha de cada una',
  rayos: 'Lo que ve el satélite GOES-19',
  rayosDestello: 'Un anillo en los que recién cayeron',
};
