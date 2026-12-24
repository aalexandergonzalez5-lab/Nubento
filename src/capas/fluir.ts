/**
 * Pasar de una imagen a la siguiente desplazando las nubes. Las dos imágenes ya están en el mapa (transparentes): esta capa las
 * dibuja una sola vez cada una en un lienzo aparte y después, en cada cuadro, corre los puntos según el movimiento medido entre
 * las dos (shared/movimiento.ts) y las mezcla. Lo de en medio es calculado: con la animación en pausa se ve la imagen real.
 */
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import { MOV_H, MOV_MAX_MS, MOV_U, MOV_W } from '../../shared/movimiento.ts';
import { SAT_REGION } from '../../shared/satelite.ts';

/** De qué imagen (fuente del mapa) a cuál, y por dónde va (0 a 1). `mov`: null si no se sabe cómo se movió: se funden. */
export interface Paso { a: string; b: string; f: number; op: number; mov: Int8Array | null }

// ---------- el movimiento, del servidor ----------
const guardados = new Map<string, Int8Array | null | Promise<void>>();
/** Se piden los de los próximos pasos: undefined mientras no llegó; null si no se sabe. */
export function movimientoEntre(a: number, b: number): Int8Array | null | undefined {
  if (b <= a || b - a > MOV_MAX_MS) return null;
  const k = `${a}-${b}`, ya = guardados.get(k);
  if (ya instanceof Promise) return undefined;
  if (ya !== undefined) return ya;
  guardados.set(k, fetch(`/api/satelite/movimiento?a=${a}&b=${b}`)
    .then(async (r) => (r.ok ? new Int8Array(await r.arrayBuffer()) : null))
    .catch(() => null)
    .then((m) => {
      guardados.set(k, m?.length === MOV_W * MOV_H * 2 ? m : null);
      while (guardados.size > 120) guardados.delete(guardados.keys().next().value!);
    }));
  return undefined;
}

/** Lo mismo, esperando la respuesta. */
export async function pedirMovimiento(a: number, b: number): Promise<Int8Array | null> {
  const m = movimientoEntre(a, b);
  if (m !== undefined) return m;
  await guardados.get(`${a}-${b}`);
  return movimientoEntre(a, b) ?? null;
}

// ---------- dibujo ----------
/** Lo que se usa por dentro de MapLibre: las teselas ya subidas a la placa de una fuente. */
interface Tesela { tileID: { canonical: { x: number; y: number; z: number }; wrap: number }; texture?: { bind(f: number, w: number, m?: number): void; context: { activeTexture: { set(n: number): void }; bindTexture: { dirty: boolean } } } }
interface Manejador { getVisibleCoordinates(): unknown[]; getTile(c: unknown): Tesela | undefined }
const manejador = (m: MlMap, id: string) => (m.style as unknown as { tileManagers: Record<string, Manejador | undefined> }).tileManagers[id];

const VERT = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 r;
void main(){ uv=p; gl_Position=vec4(mix(r.xy,r.zw,p),0.,1.); }`;
const COPIA = `#version 300 es
precision highp float; in vec2 uv; out vec4 c; uniform sampler2D t; void main(){ c=texture(t,uv); }`;
/** `m`: esquina de abajo a la izquierda y de arriba a la derecha de la pantalla, en Mercator (0 a 1). */
const MUEVE = `#version 300 es
precision highp float; in vec2 uv; out vec4 c;
uniform sampler2D a,b,d; uniform vec4 m,g; uniform float f,op,u; const float PI=3.14159265;
void main(){
  vec2 q=mix(m.xy,m.zw,uv);
  float lat=degrees(2.*atan(exp(PI*(1.-2.*q.y)))-PI/2.), lon=q.x*360.-180.;
  vec2 e=vec2((lon-g.x)/(g.z-g.x),(g.y-lat)/(g.y-g.w));
  vec2 z=texture(d,e).rg*u;
  vec2 s=vec2(z.x/360.,-z.y/360./cos(radians(lat)))/(m.zw-m.xy);
  c=mix(texture(a,uv-s*f),texture(b,uv+s*(1.-f)),f)*op;
}`;

interface Lienzo { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number; k: string }

export class Fluir implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  readonly id: string;
  private map: MlMap;
  private nitido: boolean;
  private paso: Paso | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private copia: WebGLProgram | null = null;
  private mueve: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private quad: WebGLBuffer | null = null;
  private lienzos: Lienzo[] = [];
  private flechas: WebGLTexture | null = null;
  private subidas: Int8Array | null | undefined = undefined;

  constructor(map: MlMap, id: string, nitido = false) {
    this.map = map;
    this.id = id;
    this.nitido = nitido;
  }

  poner(p: Paso | null) {
    if (!p && !this.paso) return;
    this.paso = p;
    this.map.triggerRepaint();
  }

  onAdd(_: MlMap, g: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = (this.gl = g as WebGL2RenderingContext);
    const armar = (fs: string) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]] as const) {
        const x = gl.createShader(t)!;
        gl.shaderSource(x, s);
        gl.compileShader(x);
        gl.attachShader(p, x);
        gl.deleteShader(x);
      }
      gl.bindAttribLocation(p, 0, 'p');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`animación: ${gl.getProgramInfoLog(p)}`);
      return p;
    };
    this.copia = armar(COPIA);
    this.mueve = armar(MUEVE);
    this.vao = gl.createVertexArray();
    this.quad = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  onRemove() {
    const gl = this.gl;
    if (gl) {
      this.soltar(gl);
      gl.deleteTexture(this.flechas);
      gl.deleteProgram(this.copia);
      gl.deleteProgram(this.mueve);
      gl.deleteBuffer(this.quad);
      gl.deleteVertexArray(this.vao);
    }
    this.gl = this.flechas = null;
    this.subidas = undefined;
  }

  private soltar(gl: WebGL2RenderingContext) {
    for (const l of this.lienzos) (gl.deleteFramebuffer(l.fb), gl.deleteTexture(l.tex));
    this.lienzos = [];
  }

  private lienzo(gl: WebGL2RenderingContext): Lienzo {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, tex = gl.createTexture()!, fb = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h, k: '' };
  }

  /** Dibuja las dos imágenes en sus lienzos, solo si cambió algo: en casi todos los cuadros no hace nada. */
  prerender(g: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const gl = g as WebGL2RenderingContext, p = this.paso;
    if (!p) {
      // En pausa no ocupan memoria de la placa.
      if (this.lienzos.length) this.soltar(gl);
      return;
    }
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, M = args.defaultProjectionData.mainMatrix as ArrayLike<number>;
    if (this.lienzos.length && (this.lienzos[0].w !== W || this.lienzos[0].h !== H)) this.soltar(gl);
    while (this.lienzos.length < 2) this.lienzos.push(this.lienzo(gl));
    const camara = `${M[0]},${M[5]},${M[12]},${M[13]}`;
    // La imagen que recién era «la que sigue» ahora es «la de antes»: se aprovecha tal cual.
    if (this.lienzos[1].k.startsWith(`${p.a}|`)) this.lienzos.reverse();
    for (const [n, fuente] of [p.a, p.b].entries()) {
      const s = manejador(this.map, fuente), ts = (s?.getVisibleCoordinates() ?? []).map((c) => s!.getTile(c)).filter((t): t is Tesela => !!t?.texture);
      const L = this.lienzos[n], k = `${fuente}|${camara}|${ts.map((t) => `${t.tileID.canonical.z}/${t.tileID.canonical.x}/${t.tileID.canonical.y}/${t.tileID.wrap}`).join()}`;
      if (L.k === k) continue;
      L.k = k;
      gl.bindFramebuffer(gl.FRAMEBUFFER, L.fb);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.colorMask(true, true, true, true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.copia);
      gl.uniform1i(gl.getUniformLocation(this.copia!, 't'), 0);
      gl.bindVertexArray(this.vao);
      const r = gl.getUniformLocation(this.copia!, 'r'), w = M[15];
      // Las de menos detalle primero: si falta una fina, queda la gruesa.
      for (const t of ts.sort((a, b) => a.tileID.canonical.z - b.tileID.canonical.z)) {
        const c = t.tileID.canonical, z = 2 ** c.z, x = c.x / z + t.tileID.wrap, y = c.y / z, X = (v: number) => (M[0] * v + M[12]) / w, Y = (v: number) => (M[5] * v + M[13]) / w;
        const cx = t.texture!.context;
        cx.activeTexture.set(gl.TEXTURE0);
        cx.bindTexture.dirty = true;
        t.texture!.bind(this.nitido ? gl.NEAREST : gl.LINEAR, gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_NEAREST);
        gl.uniform4f(r, X(x), Y(y), X(x + 1 / z), Y(y + 1 / z));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.bindVertexArray(null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
  }

  private subirFlechas(gl: WebGL2RenderingContext, mov: Int8Array | null) {
    if (this.subidas === mov) return;
    this.subidas = mov;
    this.flechas ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.flechas);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (mov) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8_SNORM, MOV_W, MOV_H, 0, gl.RG, gl.BYTE, mov);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8_SNORM, 1, 1, 0, gl.RG, gl.BYTE, new Int8Array(2));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  render(g: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const gl = g as WebGL2RenderingContext, p = this.paso, P = this.mueve;
    if (!p || !P || this.lienzos.length < 2) return;
    const M = args.defaultProjectionData.mainMatrix as ArrayLike<number>, w = M[15], u = (n: string) => gl.getUniformLocation(P, n);
    gl.useProgram(P);
    gl.activeTexture(gl.TEXTURE2);
    this.subirFlechas(gl, p.mov);
    gl.bindTexture(gl.TEXTURE_2D, this.flechas);
    this.lienzos.forEach((l, n) => {
      gl.activeTexture(gl.TEXTURE0 + n);
      gl.bindTexture(gl.TEXTURE_2D, l.tex);
      gl.uniform1i(u(n ? 'b' : 'a'), n);
    });
    gl.uniform1i(u('d'), 2);
    gl.uniform4f(u('r'), -1, -1, 1, 1);
    // De la pantalla (−1 a 1) al mapa: la cámara no gira ni se inclina.
    gl.uniform4f(u('m'), (-w - M[12]) / M[0], (-w - M[13]) / M[5], (w - M[12]) / M[0], (w - M[13]) / M[5]);
    gl.uniform4f(u('g'), SAT_REGION.w, SAT_REGION.n, SAT_REGION.e, SAT_REGION.s);
    gl.uniform1f(u('f'), p.f);
    gl.uniform1f(u('op'), p.op);
    gl.uniform1f(u('u'), 127 * MOV_U);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}
