/** Hacia dónde apunta el celular: brújula y giróscopo, corregidos al norte verdadero y suavizados para que no tiemble. */
import { aCamara, declinacion, ejesCelu, type V3 } from '../../shared/cielo-nubes.ts';

type Ev = DeviceOrientationEvent & { webkitCompassHeading?: number };
type Pide = { requestPermission?: () => Promise<string> };

export class Sensores {
  /** null: todavía no llegó nada. */
  mira: { az: number; alt: number; giro: number } | null = null;
  /** Lo que la persona corrigió arrastrando (grados). */
  ajuste = 0;
  /** El celular no dice dónde está el norte: hay que acomodarlo a mano. */
  sinNorte = false;
  /** Ya se avisó que anda (lo usa la pantalla). */
  avisado = false;
  private f: V3 | null = null;
  private u: V3 = [0, 0, 1];
  private decl: number;
  private iosDif: number | null = null;
  private absoluto = false;
  private avisar: () => void;

  constructor(lon: number, lat: number, avisar: () => void) {
    this.decl = declinacion(lon, lat);
    this.avisar = avisar;
  }

  /**
   * Empieza a escuchar y sigue hasta apagar(): la primera lectura puede tardar (mientras está abierto un cartel de permiso, el
   * celular no manda nada). false: el iPhone necesita que se toque un botón para dar permiso.
   */
  async prender(): Promise<boolean> {
    const p = (window as { DeviceOrientationEvent?: Pide }).DeviceOrientationEvent;
    if (!p) return true;
    addEventListener('deviceorientationabsolute' as 'deviceorientation', this.leer);
    addEventListener('deviceorientation', this.leer);
    return p.requestPermission ? p.requestPermission().then((r) => r === 'granted', () => false) : true;
  }

  private leer = (e: Ev) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const abs = e.type === 'deviceorientationabsolute' || e.absolute, ios = e.webkitCompassHeading;
    // Llegan los dos eventos: si hay uno con norte, el otro no sirve.
    if (abs) { if (!this.absoluto) this.f = null; this.absoluto = true; }
    else if (this.absoluto) return;
    let a = e.alpha;
    if (ios !== undefined && ios >= 0) {
      // En iPhone el ángulo arranca en cualquier lado y la brújula viene aparte: dice hacia dónde apunta el borde de arriba.
      const y = ejesCelu(a, e.beta, e.gamma).arriba;
      if (Math.hypot(y[0], y[1]) > 0.5) this.iosDif = (Math.atan2(y[0], y[1]) * 180) / Math.PI - ios;
      else this.iosDif ??= 360 - a - ios;
      a += this.iosDif;
    } else this.sinNorte = !abs;
    const g = (screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0) as number, { adelante, arriba } = ejesCelu(a, e.beta, e.gamma, g);
    // Quieto se suaviza mucho; al girar rápido, sigue la mano.
    const dif = this.f ? Math.hypot(...adelante.map((x, k) => x - this.f![k])) : 9, k = Math.min(1, 0.08 + dif * 2.5), lerp = (p: V3, q: V3) => { const v = p.map((x, i) => x + (q[i] - x) * k), l = Math.hypot(...v) || 1; return v.map((x) => x / l) as V3; };
    this.f = this.f ? lerp(this.f, adelante) : adelante;
    this.u = dif > 5 ? arriba : lerp(this.u, arriba);
    const c = aCamara(this.f, this.u);
    this.mira = { ...c, az: (c.az + this.decl + this.ajuste + 720) % 360 };
    this.avisar();
  };

  apagar() {
    removeEventListener('deviceorientationabsolute' as 'deviceorientation', this.leer);
    removeEventListener('deviceorientation', this.leer);
    this.mira = this.f = null;
  }
}
