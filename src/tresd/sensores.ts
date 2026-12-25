/** Los sensores del celular: pide el permiso, escucha lo que haya y se lo pasa a la brújula (brujula.ts). */
import { declinacion, ejesCelu, type V3 } from '../../shared/cielo-nubes.ts';
import { Brujula, ejesQ, type Estado } from './brujula.ts';

type Ev = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
type Pide = { requestPermission?: () => Promise<string> };
type Generico = EventTarget & { quaternion?: number[]; start(): void; stop(): void };
const ABS = 'deviceorientationabsolute' as 'deviceorientation';
const pantalla = () => (screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0) as number;

export class Sensores {
  /** null: no llega nada. */
  mira: { az: number; alt: number; giro: number } | null = null;
  /** Ya se avisó que anda (lo usa la pantalla). */
  avisado = false;
  private b: Brujula;
  private avisar: () => void;
  private extra: Generico | null = null;
  private vivo = true;

  constructor(lon: number, lat: number, avisar: () => void) {
    this.b = new Brujula(declinacion(lon, lat));
    this.avisar = avisar;
  }
  get estado(): Estado { return this.b.estado(performance.now()); }
  get ajuste() { return this.b.ajuste; }
  set ajuste(g: number) { this.b.ajuste = ((g % 360) + 360) % 360; }

  /**
   * Hay que llamarla en el mismo toque de la persona: iPhone y los Chrome nuevos solo preguntan ahí, y hasta que se acepta no mandan nada.
   * false: falta el permiso.
   */
  async prender(): Promise<boolean> {
    const w = window as { DeviceOrientationEvent?: Pide; DeviceMotionEvent?: Pide }, ps = [w.DeviceOrientationEvent, w.DeviceMotionEvent].map((p) => p?.requestPermission?.().catch(() => 'no'));
    this.escuchar();
    const rs = await Promise.all(ps);
    if (!this.vivo) return true;
    // Algunos navegadores no prenden los sensores si se empezó a escuchar antes del permiso.
    this.callar();
    this.escuchar();
    setTimeout(() => this.otro(), 1500);
    return rs[0] === undefined || rs[0] === 'granted';
  }
  private escuchar() {
    addEventListener(ABS, this.leer);
    addEventListener('deviceorientation', this.leer);
    addEventListener('devicemotion', this.mueve);
  }
  private callar() {
    removeEventListener(ABS, this.leer);
    removeEventListener('deviceorientation', this.leer);
    removeEventListener('devicemotion', this.mueve);
  }
  /** Si por el camino de siempre no llegó el norte, se prueba el otro que tiene Android. */
  private otro() {
    const S = (window as { AbsoluteOrientationSensor?: new (o: object) => Generico }).AbsoluteOrientationSensor;
    if (!S || !this.vivo || this.extra || this.estado === 'bien') return;
    try {
      const s = (this.extra = new S({ frequency: 30, referenceFrame: 'device' }));
      s.addEventListener('reading', () => { if (s.quaternion) this.b.absoluto(ejesQ(s.quaternion, pantalla()), performance.now()), this.listo(); });
      s.addEventListener('error', () => undefined);
      s.start();
    } catch {
      this.extra = null;
    }
  }
  private listo() {
    this.mira = this.b.mira(performance.now());
    if (this.mira) this.avisar();
  }
  private leer = (e: Ev) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const a = { alpha: e.alpha, beta: e.beta, gamma: e.gamma }, t = performance.now();
    // Firefox manda el norte en el evento común.
    if (e.type !== 'deviceorientation' || e.absolute) this.b.absoluto(ejesCelu(a.alpha, a.beta, a.gamma, pantalla()), t);
    else this.b.relativo(a, pantalla(), t, e.webkitCompassHeading, e.webkitCompassAccuracy);
    this.listo();
  };
  private mueve = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (g?.x == null || g.y == null || g.z == null) return;
    this.b.gravedad([g.x, g.y, g.z] as V3, pantalla(), performance.now());
    if (this.estado === 'inclinacion') this.listo();
  };
  apagar() {
    this.vivo = false;
    this.callar();
    this.extra?.stop();
    this.mira = null;
  }
}
