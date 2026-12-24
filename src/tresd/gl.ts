/**
 * El dibujo en 3D (WebGL 2, sin librerías). Las nubes tienen volumen: por cada punto de la pantalla se avanza de a pasos por el
 * aire y se suma lo que hay, con el techo, el piso y el espesor de una textura por imagen. Eso va en un lienzo más chico y se
 * agranda: es lo que más trabajo le da al celular. Unidades: km (x este, y norte, z arriba).
 */
import { TIERRA_KM, type RelieveResponse } from '../../shared/relieve.ts';

export type V3 = [number, number, number];
export interface Vista {
  /** Ojo, y para dónde mira (grados: rumbo desde el norte y altura). */
  ojo: V3;
  az: number;
  alt: number;
  fov: number;
  /** Celular inclinado de costado (grados). */
  giro?: number;
  /** Cuánto se estira la altura. */
  ex: number;
  /** Baja lo lejano por la curva de la Tierra (0 o 1). */
  curva: number;
}
export interface Escena {
  /** Imagen (con fracción: entre una y la siguiente). */
  i: number;
  /** Km que se corre por imagen. */
  mov: [number, number];
  /** Km que ya se corrieron los copos. */
  deriva: [number, number];
  sol: V3;
  /** 0 noche, 1 día; y cuánto de atardecer. */
  dia: number;
  ocaso: number;
  /** Por temperatura (1) o como una nube (0). */
  color: number;
  arriba: V3;
  abajo: V3;
  /** x, y, z, fuerza de hasta 6 destellos que alumbran la nube. */
  luces: number[];
  /** x, y, z, brillo de cada rayo. */
  rayos: Float32Array;
}

const CURVA = (2 * TIERRA_KM).toFixed(1);
const PANTALLA_V = `#version 300 es
in vec2 a;out vec2 u;void main(){u=a;gl_Position=vec4(a*2.-1.,1.,1.);}`;
const SUELO_V = `#version 300 es
precision highp float;layout(location=0) in vec2 a;uniform vec4 merc;uniform vec3 ojo;uniform mat4 M;uniform float curva,R;out vec2 u,p;
void main(){p=(a*2.-1.)*R*1.12;float la=(merc.x+p.y/111.32)*.0174532925;float y=log(tan(.785398+la*.5));u=vec2(.5+p.x/merc.w,(y-merc.z)/(merc.y-merc.z));vec2 d=p-ojo.xy;gl_Position=M*vec4(d,-ojo.z-curva*dot(d,d)/${CURVA},1.);}`;
const SUELO_F = `#version 300 es
precision highp float;in vec2 u,p;uniform sampler2D T,A;uniform vec2 org,tam;uniform float R,hay,dia,borde;uniform vec3 abajo,sol;out vec4 o;
void main(){float d=length(p)/R;vec4 s=texture(A,(p+sol.xy/max(sol.z,.35)*5.-org)/tam);vec3 c=mix(vec3(.13,.18,.2),texture(T,u).rgb*1.25,hay)*mix(.3,1.,dia);c*=1.-.6*smoothstep(.05,.9,s.w)*step(d,.97);
c=mix(c,vec3(.55,.68,.9),(smoothstep(.985,.99,d)-smoothstep(.996,1.001,d))*borde*.8);c=mix(c,abajo,(1.-borde)*smoothstep(.1,.95,d)*.8);
float al=1.-smoothstep(mix(.8,1.,borde),mix(1.1,1.006,borde),d);o=vec4(c*al,al);}`;
const CIELO_F = `#version 300 es
precision highp float;in vec2 u;uniform vec3 arriba,abajo,f,r,s;uniform float real;out vec4 o;
void main(){vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));float g=real>.5?degrees(asin(d.z)):u.y*30.;vec3 c=mix(abajo,arriba,pow(clamp(g/60.,0.,1.),.6));if(real<.5)c*=.5;else if(g<0.)c=mix(c*.85,(arriba+abajo)*.12+vec3(.03,.05,.05),smoothstep(0.,-1.5,g));o=vec4(c,1.);}`;
const NUBE_F = `#version 300 es
precision highp float;precision highp sampler3D;in vec2 u;uniform sampler2D A,B,pal;uniform sampler3D N;
uniform vec3 ojo,f,r,s,sol,arriba,abajo;uniform vec2 org,tam,mov,deriva;uniform float fr,ex,curva,R,color,dia,ocaso,pasos;uniform vec4 luces[6];out vec4 o;
vec4 S(vec2 p){vec4 v=texture(A,(p-mov*fr-org)/tam);if(fr>.001)v=mix(v,texture(B,(p+mov*(1.-fr)-org)/tam),fr);v.w*=1.-smoothstep(.86*R,.98*R,length(p));return v;}
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));
// Tramo del rayo dentro del cilindro de nubes (radio R, hasta 19 km).
float a=dot(d.xy,d.xy),b=dot(ojo.xy,d.xy),c=dot(ojo.xy,ojo.xy)-R*R,q=b*b-a*c;if(q<0.)discard;q=sqrt(q);
float t0=max(0.,(-b-q)/a),t1=(-b+q)/a,H=19.*ex,k=curva*a/${CURVA};
if(curva<.5){float za=(H-ojo.z)/d.z,zb=-ojo.z/d.z;t0=max(t0,min(za,zb));t1=min(t1,max(za,zb));}
else if(d.z<0.){float D=d.z*d.z-4.*k*ojo.z;if(D>0.)t1=min(t1,(-d.z-sqrt(D))/(2.*k));}
else t1=min(t1,H/max(d.z,.02));
if(t1<=t0)discard;
float L=t1-t0,g=t0<.5&&L>60.?4.:.001,G=exp(g)-1.,az=.15+.7*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
vec3 luzSol=mix(vec3(1.,.97,.9),vec3(1.,.62,.36),ocaso)*mix(.12,1.,dia),alto=mix(vec3(.10,.13,.24),vec3(.52,.62,.78),dia),bajo=mix(vec3(.05,.065,.12),vec3(.25,.30,.38),dia);
vec2 sh=sol.xy/max(length(sol.xy),.001);float su=sol.z/max(length(sol.xy),.05);
vec3 col=vec3(0.);float T=1.,ta=t0;
for(float n=0.;n<pasos;n++){
float tb=t0+L*(exp(g*(n+1.)/pasos)-1.)/G,dt=tb-ta,t=ta+dt*az;ta=tb;
vec3 p=ojo+d*t;p.z=(p.z+k*t*t)/ex;if(p.z<0.||p.z>19.)continue;
vec4 v=S(p.xy);if(v.w<.04||p.z>v.x+.3||p.z<v.y-1.2)continue;
vec3 w=vec3(p.xy-deriva,p.z*1.7);float gr=min(1.,(v.x-v.y)/6.);
float n1=texture(N,w*.0135).r,n2=texture(N,w*.047+.3).r,ne=n1*.62+n2*.38,filo=mix(.25,1.6,gr)*(1.-ne);
float den=smoothstep(0.,mix(.35,1.1,gr),v.x-filo-p.z)*smoothstep(-.3,.6,p.z-v.y-(ne-.5)*.8)*smoothstep(.75-v.w*1.25,1.05-v.w*.8,ne);
if(den<.01)continue;
float sig=mix(.10,1.5,v.w*v.w);
// Sombra: cuánta nube hay entre este punto y el Sol, mirada en dos lugares.
vec4 s1=S(p.xy+sh*3.),s2=S(p.xy+sh*11.);
float som=max(0.,min(s1.x-(p.z+3.*su),4.))*s1.w+max(0.,min(s2.x-(p.z+11.*su),7.))*s2.w*.8,hondo=max(0.,v.x-filo-p.z);
float ns=texture(N,(w+vec3(sol.xy*4.,sol.z*5.))*.0135).r*.6+texture(N,(w+sol*2.6)*.047+.3).r*.4,lu=clamp((exp(-som*.3)*(.3+.7*exp(-hondo*.45))+.08)*(1.+(ne-ns)*mix(.8,1.3,gr)+clamp((v.x-s1.x)*.38,-.45,.5)),.04,1.2);
vec3 cc=luzSol*lu*.6+mix(bajo,alto,.12+.88*exp(-hondo*.2*v.w))*(.3+.5*ne);
if(color>.01){vec3 ti=texture(pal,vec2(clamp((v.z*100.+110.)/140.,0.,1.),.5)).rgb;cc=mix(cc,ti*(.45+.65*lu),color);}
for(int i=0;i<6;i++){if(luces[i].w>.01){vec3 e=vec3(p.xy-luces[i].xy,(p.z-luces[i].z)*1.6);cc+=vec3(.72,.8,1.)*luces[i].w*exp(-dot(e,e)/260.);}}
cc=mix(cc,abajo,curva*(1.-exp(-t/260.))*.75);
float al=1.-exp(-den*sig*dt/mix(1.,ex,.6));col+=T*al*cc;T*=1.-al;if(T<.02){T=0.;break;}
}
o=vec4(col,1.-T);}`;
/** Agranda el lienzo de nubes y alisa el grano de los pasos. */
const UNIR_F = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D C;uniform vec2 px;out vec4 o;
void main(){o=texture(C,u)*.28;for(int k=0;k<4;k++){vec2 e=vec2(k<2?1.:-1.,k%2==0?1.:-1.);o+=texture(C,u+e*px*.95)*.11+texture(C,u+vec2(e.x*float(k%2),e.y*float(1-k%2))*px*1.7)*.07;}}`;
const RAYO_V = `#version 300 es
precision highp float;layout(location=0) in vec4 a;uniform vec3 ojo;uniform mat4 M;uniform float px,ex,curva;out float b;void main(){b=a.w;vec2 d=a.xy-ojo.xy;gl_Position=M*vec4(d,a.z*ex-ojo.z-curva*dot(d,d)/${CURVA},1.);gl_PointSize=px*(.6+.9*a.w);}`;
const RAYO_F = `#version 300 es
precision highp float;in float b;out vec4 o;void main(){float d=length(gl_PointCoord-.5)*2.;float g=exp(-d*d*5.)*b,n=smoothstep(.3,.05,d)*b;o=vec4(vec3(1.,.86,.38)*g+vec3(1.)*n,0.);}`;

/** Matriz de la cámara (WebGL ordena por columnas): el ojo ya está restado (con números chicos no tiembla). */
/** Ejes de la cámara: adelante, derecha y arriba. */
export function ejes(v: Pick<Vista, 'az' | 'alt' | 'giro'>): [V3, V3, V3] {
  const R = Math.PI / 180, a = v.az * R, e = v.alt * R, g = (v.giro ?? 0) * R, f: V3 = [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)], r: V3 = [Math.cos(a), -Math.sin(a), 0];
  const u: V3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return [f, r.map((x, k) => x * Math.cos(g) - u[k] * Math.sin(g)) as V3, u.map((x, k) => x * Math.cos(g) + r[k] * Math.sin(g)) as V3];
}
export function matriz(v: Pick<Vista, 'az' | 'alt' | 'fov' | 'giro'>, aspecto: number): Float32Array {
  const [f, r, u] = ejes(v), t = 1 / Math.tan((v.fov * Math.PI) / 360), n = 0.5, l = 2500, A = (l + n) / (n - l), B = (2 * l * n) / (n - l);
  return Float32Array.from([0, 1, 2].flatMap((k) => [(t / aspecto) * r[k], t * u[k], -A * f[k], f[k]]).concat([0, 0, B, 0]));
}
/** Lugar en la pantalla (0 a 1, desde arriba a la izquierda) y distancia hacia adelante. null: queda atrás. */
export function proyectar(M: Float32Array, v: Vista, p: V3): [number, number, number] | null {
  const x = p[0] - v.ojo[0], y = p[1] - v.ojo[1], z = p[2] * v.ex - v.ojo[2] - (v.curva * (x * x + y * y)) / (2 * TIERRA_KM), c = (k: number) => M[k] * x + M[k + 4] * y + M[k + 8] * z + M[k + 12], w = c(3);
  return w <= 0.1 ? null : [0.5 + c(0) / w / 2, 0.5 - c(1) / w / 2, w];
}

type Prog = { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> };
/** Copos que se repiten sin costura: ruido suave de 32³. */
function copos(): Uint8Array {
  const N = 32, out = new Float32Array(N ** 3), al = (x: number, y: number, z: number, s: number) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 53.3) * 43758.5453; return h - Math.floor(h); };
  for (const [P, w] of [[4, 0.55], [8, 0.3], [16, 0.15]])
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const e = N / P, c = [x, y, z].map((v) => v / e), i = c.map(Math.floor), f = c.map((v, k) => { const t = v - i[k]; return t * t * (3 - 2 * t); });
      let v = 0;
      for (let k = 0; k < 8; k++) v += al((i[0] + (k & 1)) % P, (i[1] + ((k >> 1) & 1)) % P, (i[2] + (k >> 2)) % P, P) * (k & 1 ? f[0] : 1 - f[0]) * (k & 2 ? f[1] : 1 - f[1]) * (k & 4 ? f[2] : 1 - f[2]);
      out[(z * N + y) * N + x] += v * w;
    }
  let a = 1, b = 0;
  for (const v of out) { a = Math.min(a, v); b = Math.max(b, v); }
  return Uint8Array.from(out, (v) => ((v - a) / (b - a)) * 255);
}

export class Dibujo {
  readonly canvas: HTMLCanvasElement;
  private g: WebGL2RenderingContext;
  private progs: Record<'cielo' | 'suelo' | 'nube' | 'unir' | 'rayo', Prog>;
  private quad: WebGLBuffer;
  private bRayos: WebGLBuffer;
  private tex: WebGLTexture[] = [];
  private suelo: WebGLTexture;
  private paleta: WebGLTexture;
  private copo: WebGLTexture;
  private chico: { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };
  private hay = 0;
  private merc = [0, 1, 0, 1];
  private org = [0, 0];
  private tam = [1, 1];
  private R = 200;
  /** Puntos del lienzo de nubes y pasos por punto: bajan solos si el equipo no llega. */
  puntos = 110_000;
  pasos = 56;

  constructor(canvas: HTMLCanvasElement) {
    const g = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!g) throw new Error('sin WebGL 2');
    this.canvas = canvas;
    this.g = g;
    const prog = (v: string, f: string): Prog => {
      const p = g.createProgram()!;
      for (const [t, s] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]] as const) {
        const x = g.createShader(t)!;
        g.shaderSource(x, s);
        g.compileShader(x);
        g.attachShader(p, x);
      }
      g.bindAttribLocation(p, 0, 'a');
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(`no compila: ${g.getProgramInfoLog(p)} ${g.getAttachedShaders(p)?.map((x) => g.getShaderInfoLog(x)).join(' ')}`);
      return { p, u: new Map() };
    };
    this.progs = { cielo: prog(PANTALLA_V, CIELO_F), suelo: prog(SUELO_V, SUELO_F), nube: prog(PANTALLA_V, NUBE_F), unir: prog(PANTALLA_V, UNIR_F), rayo: prog(RAYO_V, RAYO_F) };
    this.quad = g.createBuffer()!;
    this.bRayos = g.createBuffer()!;
    // En cuadraditos por el suelo: la curva y la proyección del mapa salen por esquina.
    const N = 24, q: number[] = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) q.push((x + a) / N, (y + b) / N);
    g.bindBuffer(g.ARRAY_BUFFER, this.quad);
    g.bufferData(g.ARRAY_BUFFER, Float32Array.from(q), g.STATIC_DRAW);
    this.paleta = this.textura();
    this.suelo = this.textura();
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 1, 1, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4));
    this.copo = g.createTexture()!;
    g.bindTexture(g.TEXTURE_3D, this.copo);
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_3D, k, g.LINEAR);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    g.texImage3D(g.TEXTURE_3D, 0, g.R8, 32, 32, 32, 0, g.RED, g.UNSIGNED_BYTE, copos());
    this.chico = { t: this.textura(), f: g.createFramebuffer()!, w: 0, h: 0 };
  }

  private textura(): WebGLTexture {
    const g = this.g, t = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, t);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
    return t;
  }

  /** `cuadros`: los datos de cada imagen (relieve()), de norte a sur. */
  poner(r: RelieveResponse, cuadros: Float32Array[]) {
    const g = this.g, kx = 111.32 * Math.cos((r.lat * Math.PI) / 180), ky = 111.32;
    for (const t of this.tex) g.deleteTexture(t);
    this.tex = cuadros.map((d) => {
      const t = this.textura();
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, r.W, r.H, 0, g.RGBA, g.FLOAT, d);
      return t;
    });
    // La fila 0 de la textura es el norte: el origen va arriba y el tamaño en y es negativo.
    this.org = [(r.w - r.lon - r.step / 2) * kx, (r.nn - r.lat + r.step / 2) * ky];
    this.tam = [r.W * r.step * kx, -r.H * r.step * ky];
    this.R = r.km;
  }

  /** Foto del mapa para el piso: norte, sur (grados) y ancho (km) que cubre, centrada en el lugar. */
  piso(img: TexImageSource | null, lat = 0, n = 1, s = 0, ancho = 1) {
    const g = this.g, y = (d: number) => Math.log(Math.tan(Math.PI / 4 + (d * Math.PI) / 360));
    this.hay = img ? 1 : 0;
    this.merc = [lat, y(n), y(s), ancho];
    if (!img) return;
    g.bindTexture(g.TEXTURE_2D, this.suelo);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
    g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
    const an = g.getExtension('EXT_texture_filter_anisotropic');
    if (an) g.texParameterf(g.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
  /** Colores de −110 a 30 °C. */
  colores(rgba: Uint8Array) {
    const g = this.g;
    g.bindTexture(g.TEXTURE_2D, this.paleta);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, rgba.length / 4, 1, 0, g.RGBA, g.UNSIGNED_BYTE, rgba);
  }

  dibujar(v: Vista, e: Escena) {
    const g = this.g, { width: w, height: h } = this.canvas, M = matriz(v, w / h), i = Math.max(0, Math.min(this.tex.length - 1, e.i)), a = Math.min(Math.floor(i), Math.max(0, this.tex.length - 2)), b = Math.min(a + 1, this.tex.length - 1);
    const [f, r, s] = ejes(v), tg = Math.tan((v.fov * Math.PI) / 360), rr = r.map((x) => (x * tg * w) / h), ss = s.map((x) => x * tg);
    let q: Prog;
    const usar = (x: Prog) => g.useProgram((q = x).p), lu = (k: string) => { if (!q.u.has(k)) q.u.set(k, g.getUniformLocation(q.p, k)); return q.u.get(k)!; };
    const n = (k: string, ...x: number[]) => (x.length === 1 ? g.uniform1f(lu(k), x[0]) : x.length === 2 ? g.uniform2f(lu(k), x[0], x[1]) : x.length === 3 ? g.uniform3f(lu(k), x[0], x[1], x[2]) : g.uniform4f(lu(k), x[0], x[1], x[2], x[3]));
    const tx = (k: string, c: number, t: WebGLTexture, tipo: number = g.TEXTURE_2D) => { g.activeTexture(g.TEXTURE0 + c); g.bindTexture(tipo, t); g.uniform1i(lu(k), c); };
    const cinta = (x: WebGLBuffer, c: number) => { g.bindBuffer(g.ARRAY_BUFFER, x); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, c, g.FLOAT, false, 0, 0); };
    const todo = () => g.drawArrays(g.TRIANGLES, 0, 24 * 24 * 6), mirada = () => { n('f', ...f); n('r', ...rr); n('s', ...ss); };
    g.disable(g.DEPTH_TEST);
    cinta(this.quad, 2);
    const C = this.chico;
    if (this.tex.length) {
      const k = Math.min(1, Math.sqrt(this.puntos / (w * h))), cw = Math.max(16, Math.round(w * k)), ch = Math.max(16, Math.round(h * k));
      if (cw !== C.w || ch !== C.h) {
        g.bindTexture(g.TEXTURE_2D, C.t);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, cw, ch, 0, g.RGBA, g.UNSIGNED_BYTE, null);
        g.bindFramebuffer(g.FRAMEBUFFER, C.f);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, C.t, 0);
        C.w = cw; C.h = ch;
      }
      g.bindFramebuffer(g.FRAMEBUFFER, C.f);
      g.viewport(0, 0, cw, ch);
      g.disable(g.BLEND);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      usar(this.progs.nube);
      mirada();
      tx('A', 0, this.tex[a]); tx('B', 1, this.tex[b]); tx('pal', 2, this.paleta); tx('N', 3, this.copo, g.TEXTURE_3D);
      n('org', ...this.org); n('tam', ...this.tam); n('mov', ...e.mov); n('deriva', e.deriva[0], e.deriva[1]); n('fr', a === b ? 0 : i - a);
      n('ojo', ...v.ojo); n('ex', v.ex); n('curva', v.curva); n('R', this.R); n('pasos', this.pasos);
      n('sol', ...e.sol); n('arriba', ...e.arriba); n('abajo', ...e.abajo); n('color', e.color); n('dia', e.dia); n('ocaso', e.ocaso);
      g.uniform4fv(lu('luces'), Float32Array.from({ length: 24 }, (_, x) => e.luces[x] ?? 0));
      todo();
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, w, h);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    usar(this.progs.cielo);
    mirada();
    n('arriba', ...e.arriba); n('abajo', ...e.abajo); n('real', v.curva);
    todo();
    if (!this.tex.length) return;
    usar(this.progs.suelo);
    tx('T', 2, this.suelo); tx('A', 0, this.tex[i - a > 0.5 ? b : a]);
    n('org', ...this.org); n('tam', ...this.tam); n('merc', ...this.merc); n('ojo', ...v.ojo); n('curva', v.curva); n('R', this.R); n('hay', this.hay); n('dia', e.dia); n('borde', 1 - v.curva); n('abajo', ...e.abajo); n('sol', ...e.sol);
    g.uniformMatrix4fv(lu('M'), false, M);
    todo();
    usar(this.progs.unir);
    tx('C', 0, C.t);
    n('px', 1 / C.w, 1 / C.h);
    todo();
    if (e.rayos.length) {
      usar(this.progs.rayo);
      n('ojo', ...v.ojo); n('ex', v.ex); n('curva', v.curva); n('px', Math.min(w, h) * 0.05);
      g.uniformMatrix4fv(lu('M'), false, M);
      cinta(this.bRayos, 4);
      g.bufferData(g.ARRAY_BUFFER, e.rayos, g.DYNAMIC_DRAW);
      g.drawArrays(g.POINTS, 0, e.rayos.length / 4);
    }
  }

  quitar() {
    this.g.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
