/** Textos del menú del mapa: categorías, y qué es cada cosa en una frase que entienda cualquiera. */
import type { Opciones } from './options.ts';

export type Categoria = 'satelite' | 'lluvia' | 'rayos' | 'tormentas' | 'severo' | 'mas';

export const CATEGORIAS: { id: Categoria; nombre: string; titulo: string; bajada: string }[] = [
  { id: 'satelite', nombre: 'Satélite', titulo: 'Satélite', bajada: 'Las nubes desde el espacio, cada 10 minutos.' },
  { id: 'lluvia', nombre: 'Lluvia', titulo: 'Lluvia', bajada: 'Cuánto llueve y cuánto llovió, estimado con satélites por NOAA. Se ve una a la vez.' },
  { id: 'rayos', nombre: 'Rayos', titulo: 'Rayos', bajada: 'Los detecta el satélite, casi en vivo.' },
  { id: 'tormentas', nombre: 'Tormentas', titulo: 'Seguir las tormentas', bajada: 'Dónde están, hacia dónde van y qué avisó el SMN. Se pueden sumar.' },
  { id: 'severo', nombre: 'Severo', titulo: 'Tiempo severo', bajada: 'Qué puede traer cada tormenta, juntando el satélite con los modelos. Podés prender varias a la vez. Es una estimación: el satélite no ve el granizo ni el viento.' },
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
  lluvia: [
    { q: 'lluvia:ahora', esc: 'lluvia', nombre: 'Ahora', frase: 'Cuánto estaría lloviendo, en milímetros por hora.' },
    { q: 'lluvia:1', esc: 'acum1', nombre: '1 hora', frase: 'Lo que habría caído en la última hora.' },
    { q: 'lluvia:3', esc: 'acum3', nombre: '3 horas', frase: 'Lo que habría caído en las últimas 3 horas.' },
    { q: 'lluvia:24', esc: 'acum24', nombre: '24 horas', frase: 'Lo que habría caído en el último día.' },
  ],
  rayos: [
    { q: 'rayos', esc: 'rayos', nombre: 'Rayos', frase: 'Cada rayo, con el color de hace cuánto cayó.' },
    { q: 'rayosDensidad', esc: 'rayosDensidad', nombre: 'Densidad', frase: 'Dónde caen más: cuántos hubo en cada cuadro de 10 km.' },
    { q: 'megarrayos', esc: 'megarrayos', nombre: 'Megarrayos', frase: 'Los de 100 km o más. Tocá uno y mirá su recorrido.' },
  ],
  tormentas: [
    { q: 'tormentasSat', esc: 'tormentasSat', nombre: 'En vivo', frase: 'Cada tormenta con rayos, y qué tan fuerte parece. Tocá su círculo para ver la ficha.' },
    { q: 'nowcast', esc: 'nowcast', nombre: 'Hacia dónde va', frase: 'Por dónde pasaría en la próxima hora si sigue igual.', calc: true },
    { q: 'alertas', esc: 'alertas', nombre: 'Alertas', frase: 'Las zonas con alerta oficial.' },
  ],
  severo: [
    { q: 'peligro:granizo', esc: 'granizo', nombre: 'Granizo', frase: 'Dónde es más probable y de qué tamaño podría ser.', calc: true },
    { q: 'peligro:rafagas', esc: 'rafagas', nombre: 'Ráfagas', frase: 'Qué tormentas podrían dar viento fuerte, y hasta cuánto.', calc: true },
    { q: 'peligro:supercelda', esc: 'supercelda', nombre: 'Supercelda', frase: 'Las que podrían rotar, por su ambiente y sus señales.', calc: true },
    { q: 'peligro:altura', esc: 'altura', nombre: 'Altura', frase: 'Hasta cuántos kilómetros llega el tope de cada una.', calc: true },
  ],
  mas: [
    { q: 'split:2', esc: 'split2', nombre: 'Dividir en 2', frase: 'Dos vistas de la misma tormenta, sincronizadas.' },
    { q: 'split:4', esc: 'split4', nombre: 'Dividir en 4', frase: 'Cuatro a la vez. Mejor en la compu.' },
  ],
};

/** Bajada de cada interruptor: qué cambia al tocarlo (la explicación larga queda en su (i)). */
export const SUB: Partial<Record<keyof Opciones, string>> = {
  smooth: 'Sin cuadraditos; apagalo para ver cada celda',
  nowcast: 'El camino estimado de cada tormenta',
  nowcastEtiqueta: 'Escritos debajo de cada tormenta',
  tormentasSat: 'Contorno, fuerza y ficha de cada una',
  rayos: 'Lo que ve el satélite GOES-19',
  rayosDestello: 'Un anillo en los que recién cayeron',
};
