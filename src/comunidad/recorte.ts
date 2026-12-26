/** Acomodar la foto de perfil: moverla, acercarla y girarla. Lo que se manda es el cuadrado que se ve, sin los datos que trae la foto (dónde y cuándo se sacó). */
export const ZOOM_MAX = 6;
const LADO = 256;

export interface Encuadre {
  /** Centro, en píxeles de la foto. */
  x: number;
  y: number;
  /** 1: entra el lado más corto entero. */
  z: number;
  /** Cuartos de vuelta. */
  giro: number;
}
/** Que nunca quede un borde vacío. */
export function ajustar(e: Encuadre, w: number, h: number): Encuadre {
  const z = Math.min(ZOOM_MAX, Math.max(1, e.z)), m = Math.min(w, h) / (2 * z), en = (v: number, max: number) => Math.min(max - m, Math.max(m, v));
  return { x: en(e.x, w), y: en(e.y, h), z, giro: ((e.giro % 4) + 4) % 4 };
}
/** Mover el dedo (dx, dy), en partes del cuadrado, con la foto girada. */
export function mover(e: Encuadre, dx: number, dy: number, w: number, h: number): Encuadre {
  const l = Math.min(w, h) / e.z, a = (e.giro * Math.PI) / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  return ajustar({ ...e, x: e.x - (dx * c + dy * s) * l, y: e.y - (dy * c - dx * s) * l }, w, h);
}

export class Recorte {
  private img: HTMLCanvasElement;
  private e: Encuadre;
  private lienzo: HTMLCanvasElement | null = null;
  private barra: HTMLInputElement | null = null;
  private dedos = new Map<number, { x: number; y: number }>();

  private constructor(img: HTMLCanvasElement) {
    this.img = img;
    this.e = { x: img.width / 2, y: img.height / 2, z: 1, giro: 0 };
  }
  static async abrir(f: File): Promise<Recorte> {
    const b = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement('canvas');
    // Más chica se mueve sin trabas, y para 256 píxeles sobra.
    c.width = Math.max(1, Math.round(b.width * k));
    c.height = Math.max(1, Math.round(b.height * k));
    c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height);
    b.close();
    return new Recorte(c);
  }
  /** Se vuelve a enganchar cada vez que la pantalla se redibuja. */
  poner(host: HTMLElement) {
    const c = (this.lienzo = host.querySelector('canvas')!), q = Math.min(2, devicePixelRatio || 1);
    this.barra = host.querySelector('input');
    this.dedos.clear();
    c.width = c.height = Math.round(c.clientWidth * q) || 512;
    c.onpointerdown = (ev) => {
      c.setPointerCapture(ev.pointerId);
      this.dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    };
    c.onpointerup = c.onpointercancel = (ev) => void this.dedos.delete(ev.pointerId);
    c.onpointermove = (ev) => {
      const d = this.dedos.get(ev.pointerId);
      if (!d) return;
      const otro = [...this.dedos].find(([id]) => id !== ev.pointerId)?.[1], n = this.dedos.size > 1 ? 2 : 1, l = c.clientWidth;
      if (otro) this.e.z *= Math.hypot(ev.clientX - otro.x, ev.clientY - otro.y) / Math.max(20, Math.hypot(d.x - otro.x, d.y - otro.y));
      this.cambiar(mover(ajustar(this.e, this.img.width, this.img.height), (ev.clientX - d.x) / l / n, (ev.clientY - d.y) / l / n, this.img.width, this.img.height));
      d.x = ev.clientX;
      d.y = ev.clientY;
    };
    c.onwheel = (ev) => {
      ev.preventDefault();
      this.zoom(this.e.z * Math.exp(-ev.deltaY / 500));
    };
    c.onkeydown = (ev) => {
      const p = { ArrowLeft: [0.04, 0], ArrowRight: [-0.04, 0], ArrowUp: [0, 0.04], ArrowDown: [0, -0.04] }[ev.key];
      if (!p) return;
      ev.preventDefault();
      this.cambiar(mover(this.e, p[0], p[1], this.img.width, this.img.height));
    };
    if (this.barra) this.barra.oninput = () => this.zoom(Number(this.barra!.value));
    this.cambiar(this.e);
  }
  girar() {
    this.cambiar({ ...this.e, giro: (this.e.giro + 1) % 4 });
  }
  private zoom(z: number) {
    this.cambiar({ ...this.e, z });
  }
  private cambiar(e: Encuadre) {
    this.e = ajustar(e, this.img.width, this.img.height);
    if (this.barra) this.barra.value = String(this.e.z);
    if (this.lienzo) this.dibujar(this.lienzo);
  }
  private dibujar(c: HTMLCanvasElement) {
    const g = c.getContext('2d')!, k = (c.width / Math.min(this.img.width, this.img.height)) * this.e.z;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Las fotos con transparencia salen en JPEG: sin fondo quedarían negras.
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2);
    g.rotate((this.e.giro * Math.PI) / 2);
    g.scale(k, k);
    g.drawImage(this.img, -this.e.x, -this.e.y);
  }
  resultado(): string {
    const c = document.createElement('canvas');
    c.width = c.height = LADO;
    this.dibujar(c);
    return c.toDataURL('image/jpeg', 0.87);
  }
}
