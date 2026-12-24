/**
 * El dibujo en 3D (WebGL 2, sin librerías). Las nubes tienen volumen: por cada punto de la pantalla se avanza de a pasos por el
 * aire y se suma lo que hay, con el techo, el piso y el espesor de una textura por imagen. Eso va en un lienzo más chico y se
 * agranda: es lo que más trabajo le da al celular. El ojo está en grados y km de alto, y todo lo demás se mide en km desde él
 * (x este, y norte, z arriba), con la curva de la Tierra: así vale igual parado en el suelo que desde el espacio.
 */
import { TECHO } from '../../shared/mapa3d.ts';
import { TIERRA_KM } from '../../shared/relieve.ts';

export type V3 = [number, number, number];
export interface Vista {
  /** Ojo (lon, lat, km de alto ya estirados por `ex`), y para dónde mira (grados: rumbo desde el norte y altura). */
  ojo: V3;
  az: number;
  alt: number;
  fov: number;
  /** Celular inclinado de costado (grados). */
  giro?: number;
  /** Cuánto se estira la altura. */
  ex: number;
}
export interface Escena {
  /** Imagen (con fracción: entre una y la siguiente). */
  i: number;
  /** Imágenes con hora distinta que ya pasaron: con ellas se corren los copos. */
  pasos: number;
  /** Las nubes se corren entre esta imagen y la siguiente (0 o 1: la última puede estar dos veces). */
  corre: number;
  sol: V3;
  /** 0 noche, 1 día; y cuánto de atardecer. */
  dia: number;
  ocaso: number;
  /** Por temperatura (1) o como una nube (0). */
  color: number;
  arriba: V3;
  abajo: V3;
  /** x, y, z, fuerza de hasta 6 destellos que alumbran la nube (km desde el ojo; z, alto). */
  luces: number[];
  /** x, y, z, brillo de cada rayo. */
  rayos: Float32Array;
  /** Tamaño de los rayos (0 a 1): más chicos desde lejos. */
  tam: number;
}
/** Zona en grados. */
export interface Caja { w: number; s: number; e: number; n: number }
export interface Lamina { W: number; H: number; d: Uint8Array }

const KM = 111.32, CURVA = (2 * TIERRA_KM).toFixed(1);
/** Pisos: toda la zona, los alrededores y lo que está justo adelante. */
export const PISOS = 3;
const PANTALLA_V = `#version 300 es
in vec2 a;out vec2 u;void main(){u=a;gl_Position=vec4(a*2.-1.,1.,1.);}`;
/** De km desde el ojo a grados, y de ahí al lugar en la textura (el norte es la fila 0). */
const LUGAR = `uniform vec2 aca;uniform vec4 caja;uniform float bordeUv;
vec2 grados(vec2 p){float la=aca.y+p.y/${KM};return vec2(aca.x+p.x/(${KM}*max(.15,cos(la*.0174532925))),la);}
vec2 enCaja(vec2 g){return vec2((g.x-caja.x)*caja.z,(caja.y-g.y)*caja.w);}
float filo(vec2 u,float b){vec2 e=min(u,1.-u);return smoothstep(0.,b,min(e.x,e.y));}`;
const FONDO_F = `#version 300 es
precision highp float;precision highp int;in vec2 u;uniform sampler2D A,T0,T1,T2;uniform vec3 arriba,abajo,f,r,s,sol;uniform float oz,dia,cerca,ex;uniform vec4 pi[3];uniform float hay[3];out vec4 o;
${LUGAR}
vec3 capa(sampler2D T,vec4 c,float h,vec2 g,float y,vec3 col){vec2 v=vec2((g.x-c.x)*c.y,(y-c.w)*c.z);vec3 t=texture(T,v).rgb;return h<.01?col:mix(col,t,h*filo(v,.09));}
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));float k=dot(d.xy,d.xy)/${CURVA},D=d.z*d.z-4.*k*oz,t=d.z<0.&&D>0.?2.*oz/(-d.z+sqrt(D)):-1.;
// Derivadas parejas: sin esto queda una raya en el horizonte.
vec2 p=d.xy*max(t,0.);vec2 g=grados(p);float y=log(tan(.785398+clamp(g.y,-85.,85.)*.0087266));
vec3 c=vec3(.045,.085,.13);c=capa(T0,pi[0],hay[0],g,y,c);c=capa(T1,pi[1],hay[1],g,y,c);c=capa(T2,pi[2],hay[2],g,y,c);
float esp=smoothstep(12.,260.,oz);
if(t>=0.){vec2 v=enCaja(grados(p+sol.xy/max(sol.z,.35)*5.));float so=texture(A,v).w*filo(v,.02);
c*=1.3*mix(.22,1.,dia)*(1.-.55*smoothstep(.05,.9,so));float m=1.-exp(-t/(cerca+oz*7.));c=mix(c,abajo,m*.82);}
else{float dip=degrees(acos(${TIERRA_KM.toFixed(1)}/(${TIERRA_KM.toFixed(1)}+oz))),h=degrees(asin(d.z))+dip;c=mix(abajo,arriba,pow(clamp(h/60.,0.,1.),.6));
c=mix(c,mix(vec3(.012,.018,.045),abajo*1.05,exp(-max(h,0.)*.75)),esp);}
o=vec4(c,1.);}`;
const NUBE_F = `#version 300 es
precision highp float;precision highp sampler3D;in vec2 u;uniform sampler2D A,B,V,pal;uniform sampler3D N;
uniform vec3 f,r,s,sol,arriba,abajo;uniform float fr,ex,oz,color,dia,ocaso,pasos,andado,corre,lejos,cerca;uniform vec4 luces[6];out vec4 o;
${LUGAR}
vec4 S(vec2 q,vec2 m){vec4 v=texture(A,q-m*fr);if(fr>.001)v=mix(v,texture(B,q+m*(1.-fr)),fr);v.w*=filo(q,bordeUv);v.xy*=${TECHO.toFixed(1)};return v;}
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));
// Tramo del rayo dentro de la capa de nubes (hasta 19 km), con la curva de la Tierra.
float H=19.*ex,k=dot(d.xy,d.xy)/${CURVA},DH=d.z*d.z-4.*k*(oz-H),D0=d.z*d.z-4.*k*oz,t0=0.,t1;
if(oz>H){if(d.z>=0.||DH<=0.)discard;t0=2.*(oz-H)/(-d.z+sqrt(DH));}
if(d.z<0.&&D0>0.)t1=2.*oz/(-d.z+sqrt(D0));else t1=d.z<0.?(-d.z+sqrt(DH))/(2.*k):2.*(H-oz)/(d.z+sqrt(DH));
t1=min(t1,lejos);if(t1<=t0)discard;
float L=t1-t0,g=L>60.?clamp(log(1.+L/(t0+7.)),.001,4.):.001,G=exp(g)-1.,az=.15+.7*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
vec3 luzSol=mix(vec3(1.,.97,.9),vec3(1.,.62,.36),ocaso)*mix(.12,1.,dia),alto=mix(vec3(.10,.13,.24),vec3(.52,.62,.78),dia),bajo=mix(vec3(.05,.065,.12),vec3(.25,.30,.38),dia);
vec2 sh=sol.xy/max(length(sol.xy),.001);float su=sol.z/max(length(sol.xy),.05);
vec3 col=vec3(0.);float T=1.,ta=t0;
for(float n=0.;n<pasos;n++){
float tb=t0+L*(exp(g*(n+1.)/pasos)-1.)/G,dt=tb-ta,t=ta+dt*az;ta=tb;
vec3 p=d*t;p.z=(p.z+oz+k*t*t)/ex;if(p.z<0.||p.z>19.)continue;
vec2 gr2=grados(p.xy),q=enCaja(gr2);if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)continue;
vec2 mg=corre+andado>0.?texture(V,q).xy:vec2(0.),m=corre*vec2(mg.x*caja.z,-mg.y*caja.w);
vec4 v=S(q,m);if(v.w<.04||p.z>v.x+.3||p.z<v.y-1.2)continue;
vec2 kq=vec2(caja.z/(${KM}*max(.15,cos(gr2.y*.0174532925))),-caja.w/${KM});
vec3 w=vec3((gr2-mg*andado+vec2(60.,35.))*vec2(92.,${KM}),p.z*1.7);float gr=min(1.,(v.x-v.y)/6.),nit=1.-smoothstep(500.,2200.,t);
float n1=texture(N,w*.0135).r,n2=texture(N,w*.047+.3).r,ne=mix(.5,n1*.62+n2*.38,nit),fi=mix(.25,1.6,gr)*(1.-ne);
// De cerca se agrega un detalle más fino: si no, al lado de la nube se ve lisa.
float pr=1.-smoothstep(14.,70.,t);if(pr>.01){float n3=texture(N,w*.17+.6).r-.5;ne+=n3*.3*pr;fi-=n3*.55*pr;}
float den=smoothstep(0.,mix(.35,1.1,gr),v.x-fi-p.z)*smoothstep(-.3,.6,p.z-v.y-(ne-.5)*.8)*smoothstep(.75-v.w*1.25,1.05-v.w*.8,ne);
if(den<.01)continue;
float sig=mix(.10,1.5,v.w*v.w);
// Sombra: cuánta nube hay entre este punto y el Sol, mirada en dos lugares.
vec4 s1=S(q+sh*3.*kq,m),s2=S(q+sh*11.*kq,m);
float som=max(0.,min(s1.x-(p.z+3.*su),4.))*s1.w+max(0.,min(s2.x-(p.z+11.*su),7.))*s2.w*.8,hondo=max(0.,v.x-fi-p.z);
float ns=mix(.5,texture(N,(w+vec3(sol.xy*4.,sol.z*5.))*.0135).r*.6+texture(N,(w+sol*2.6)*.047+.3).r*.4,nit),lu=clamp((exp(-som*.3)*(.3+.7*exp(-hondo*.45))+.08)*(1.+(ne-ns)*mix(.8,1.3,gr)+clamp((v.x-s1.x)*.38,-.45,.5)),.04,1.2);
vec3 cc=luzSol*lu*.6+mix(bajo,alto,.12+.88*exp(-hondo*.2*v.w))*(.3+.5*ne);
// De código a °C: (código − 1) × 0,7 + 160 K.
if(color>.01){float gc=(v.z*255.-1.)*.7-113.15;vec3 ti=texture(pal,vec2(clamp((gc+110.)/140.,0.,1.),.5)).rgb;cc=mix(cc,ti*(.45+.65*lu),color);}
for(int i=0;i<6;i++){if(luces[i].w>.01){vec3 e=vec3(p.xy-luces[i].xy,(p.z-luces[i].z)*1.6);cc+=vec3(.72,.8,1.)*luces[i].w*exp(-dot(e,e)/260.);}}
cc=mix(cc,abajo,(1.-exp(-t/(cerca+oz*14.)))*.75);
float al=1.-exp(-den*sig*dt/mix(1.,ex,.6));col+=T*al*cc;T*=1.-al;if(T<.02){T=0.;break;}
}
o=vec4(col,1.-T);}`;
/** Agranda el lienzo de nubes y alisa el grano de los pasos. */
const UNIR_F = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D C;uniform vec2 px;out vec4 o;
void main(){o=texture(C,u)*.28;for(int k=0;k<4;k++){vec2 e=vec2(k<2?1.:-1.,k%2==0?1.:-1.);o+=texture(C,u+e*px*.95)*.11+texture(C,u+vec2(e.x*float(k%2),e.y*float(1-k%2))*px*1.7)*.07;}}`;
const RAYO_V = `#version 300 es
precision highp float;layout(location=0) in vec4 a;uniform mat4 M;uniform float px,ex,oz;out float b;void main(){b=a.w;gl_Position=M*vec4(a.xy,a.z*ex-oz-dot(a.xy,a.xy)/${CURVA},1.);gl_PointSize=px*(.6+.9*a.w);}`;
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
  const [f, r, u] = ejes(v), t = 1 / Math.tan((v.fov * Math.PI) / 360), n = 0.5, l = 14_000, A = (l + n) / (n - l), B = (2 * l * n) / (n - l);
  return Float32Array.from([0, 1, 2].flatMap((k) => [(t / aspecto) * r[k], t * u[k], -A * f[k], f[k]]).concat([0, 0, B, 0]));
}
/** Km al este y al norte del ojo (cada grado de longitud mide lo que en ese paralelo). */
export const desdeOjo = (ojo: V3, lon: number, lat: number): [number, number] => [(lon - ojo[0]) * KM * Math.cos((lat * Math.PI) / 180), (lat - ojo[1]) * KM];
/** Lugar en la pantalla (0 a 1, desde arriba a la izquierda) y distancia hacia adelante de un punto (km desde el ojo; z, alto real). null: queda atrás o lo tapa la Tierra. */
export function proyectar(M: Float32Array, v: Vista, p: V3, curva = 1): [number, number, number] | null {
  const [x, y] = p, d2 = x * x + y * y, z = p[2] * v.ex - v.ojo[2] - (curva * d2) / (2 * TIERRA_KM), c = (k: number) => M[k] * x + M[k + 4] * y + M[k + 8] * z + M[k + 12], w = c(3);
  if (w <= 0.1) return null;
  // Más allá del horizonte: lo que alcanza a ver el ojo más lo que asoma el punto.
  if (curva && Math.sqrt(d2) > Math.sqrt(2 * TIERRA_KM * v.ojo[2]) + Math.sqrt(2 * TIERRA_KM * p[2] * v.ex) + 1) return null;
  return [0.5 + c(0) / w / 2, 0.5 - c(1) / w / 2, w];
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
  private progs: Record<'fondo' | 'nube' | 'unir' | 'rayo', Prog>;
  private quad: WebGLBuffer;
  private bRayos: WebGLBuffer;
  private tex: WebGLTexture[] = [];
  private suelos: WebGLTexture[];
  private flecha: WebGLTexture;
  private paleta: WebGLTexture;
  private copo: WebGLTexture;
  private chico: { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };
  /** De cada piso: oeste, 1/ancho, 1/alto y sur (en Mercator), y cuánto se ve (0 a 1). */
  private pi = new Float32Array(PISOS * 4);
  private hay = new Float32Array(PISOS);
  private caja: Caja = { w: 0, s: 0, e: 1, n: 1 };
  private borde = 0.02;
  /** Puntos del lienzo de nubes y pasos por punto: bajan solos si el equipo no llega. */
  puntos = 110_000;
  pasos = 56;
  /** Hasta dónde se buscan nubes (km) y a cuántos km la bruma empieza a taparlas. */
  lejos = 3500;
  nitidez = 260;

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
    this.progs = { fondo: prog(PANTALLA_V, FONDO_F), nube: prog(PANTALLA_V, NUBE_F), unir: prog(PANTALLA_V, UNIR_F), rayo: prog(RAYO_V, RAYO_F) };
    this.quad = g.createBuffer()!;
    this.bRayos = g.createBuffer()!;
    g.bindBuffer(g.ARRAY_BUFFER, this.quad);
    g.bufferData(g.ARRAY_BUFFER, Float32Array.from([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), g.STATIC_DRAW);
    this.paleta = this.textura();
    const vacia = () => { const t = this.textura(); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 1, 1, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); return t; };
    this.suelos = Array.from({ length: PISOS }, vacia);
    this.flecha = vacia();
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

  /** `cuadros`: techo, piso, temperatura y nube de cada imagen (shared/mapa3d.ts), de norte a sur. `borde`: qué parte se desvanece en la orilla. */
  poner(caja: Caja, cuadros: Lamina[], borde: number) {
    const g = this.g;
    for (const t of this.tex) g.deleteTexture(t);
    this.tex = cuadros.map((c) => {
      const t = this.textura();
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, c.W, c.H, 0, g.RGBA, g.UNSIGNED_BYTE, c.d);
      return t;
    });
    this.caja = caja;
    this.borde = borde;
    this.mov(null, 1, 1);
  }
  /** Grados que se corren las nubes por imagen, en una grilla sobre la misma zona. */
  mov(d: Float32Array | null, W: number, H: number) {
    const g = this.g;
    g.bindTexture(g.TEXTURE_2D, this.flecha);
    g.texImage2D(g.TEXTURE_2D, 0, g.RG16F, W, H, 0, g.RG, g.FLOAT, d ?? new Float32Array(2));
  }

  /** Foto del mapa para el piso `k` y qué parte del mundo cubre. null: sin foto. */
  piso(k: number, img: TexImageSource | null, c?: Caja) {
    const g = this.g, y = (d: number) => Math.log(Math.tan(Math.PI / 4 + (d * Math.PI) / 360));
    this.hay[k] = img ? 1 : 0;
    if (!img || !c) return;
    this.pi.set([c.w, 1 / (c.e - c.w), 1 / (y(c.n) - y(c.s)), y(c.s)], k * 4);
    g.bindTexture(g.TEXTURE_2D, this.suelos[k]);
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
    const todo = () => g.drawArrays(g.TRIANGLES, 0, 6), c = this.caja, mirada = () => { n('f', ...f); n('r', ...rr); n('s', ...ss); n('aca', v.ojo[0], v.ojo[1]); n('oz', v.ojo[2]); n('ex', v.ex); n('caja', c.w, c.n, 1 / (c.e - c.w), 1 / (c.n - c.s)); n('sol', ...e.sol); n('arriba', ...e.arriba); n('abajo', ...e.abajo); n('dia', e.dia); };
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
      tx('V', 4, this.flecha);
      n('fr', a === b ? 0 : i - a); n('corre', e.corre); n('andado', e.pasos); n('pasos', this.pasos); n('color', e.color); n('ocaso', e.ocaso);
      n('cerca', this.nitidez); n('lejos', this.lejos); n('bordeUv', this.borde);
      g.uniform4fv(lu('luces'), Float32Array.from({ length: 24 }, (_, x) => e.luces[x] ?? 0));
      todo();
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, w, h);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    usar(this.progs.fondo);
    mirada();
    n('cerca', this.nitidez);
    if (this.tex.length) tx('A', 0, this.tex[i - a > 0.5 ? b : a]);
    this.suelos.forEach((t, k) => tx(`T${k}`, 1 + k, t));
    g.uniform4fv(lu('pi'), this.pi); g.uniform1fv(lu('hay'), this.hay);
    todo();
    if (!this.tex.length) return;
    usar(this.progs.unir);
    tx('C', 0, C.t);
    n('px', 1 / C.w, 1 / C.h);
    todo();
    if (e.rayos.length) {
      usar(this.progs.rayo);
      n('oz', v.ojo[2]); n('ex', v.ex); n('px', Math.min(w, h) * 0.05 * e.tam);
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
