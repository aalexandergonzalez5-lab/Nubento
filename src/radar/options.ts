/**
 * Opciones del radar elegidas por el usuario. Cada cosa que se transforma o se oculta tiene su opción;
 * se guardan solo en este navegador.
 */
export interface RadarOptions {
  enabled: boolean;
  /** Hi-Res: teselas de más detalle (~1 km por píxel en vez de ~2 km). Usa unas 4 veces más datos. */
  hiRes: boolean;
  /** Suavizado: interpola entre píxeles en vez de mostrar cuadraditos. Es solo visual, no agrega información. */
  smooth: boolean;
  opacity: number;
  /** Minutos de animación hacia atrás. */
  minutes: 30 | 60 | 90;
  speed: 'lenta' | 'normal' | 'rapida';
  /** Dibujar el alcance de cada radar (dónde hay y dónde no hay cobertura). */
  coverage: boolean;
}

export const DEFAULT_OPTIONS: RadarOptions = {
  enabled: true,
  hiRes: false,
  smooth: true,
  opacity: 0.8,
  minutes: 60,
  speed: 'normal',
  coverage: false,
};

export const SPEED_MS: Record<RadarOptions['speed'], number> = { lenta: 1000, normal: 600, rapida: 320 };

const KEY = 'nb.radar';

export function loadOptions(): RadarOptions {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const o = { ...DEFAULT_OPTIONS, ...v } as RadarOptions;
    if (![30, 60, 90].includes(o.minutes)) o.minutes = DEFAULT_OPTIONS.minutes;
    if (!(o.speed in SPEED_MS)) o.speed = DEFAULT_OPTIONS.speed;
    o.opacity = Math.min(1, Math.max(0.2, Number(o.opacity) || DEFAULT_OPTIONS.opacity));
    for (const k of ['enabled', 'hiRes', 'smooth', 'coverage'] as const) o[k] = Boolean(o[k]);
    return o;
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

export function saveOptions(o: RadarOptions) {
  localStorage.setItem(KEY, JSON.stringify(o));
}
