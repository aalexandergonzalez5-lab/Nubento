/**
 * El dibujo en 3D (WebGL 2, sin librerías). Las nubes tienen volumen: por cada punto de la pantalla se avanza de a pasos por el
 * aire y se suma lo que hay, con el techo, el piso y el espesor de una textura por imagen. Eso va en un lienzo más chico y se
 * agranda: es lo que más trabajo le da al celular. El ojo está en grados y km de alto, y todo lo demás se mide en km desde él
 * (x este, y norte, z arriba), con la curva de la Tierra: así vale igual parado en el suelo que desde el espacio.
 */
import { copos } from './copos.ts';
import { ABAJO, PANO_F } from './fondos.ts';
import { ancla, PAISAJE_KM, paisajeF, PASAR_F } from './paisaje.ts';
import { TECHO } from '../../shared/mapa3d.ts';
import { RR_HI, RR_LO } from '../../shared/lluvia.ts';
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
  /** x, y, z, fuerza de hasta 12 destellos que alumbran la nube (km desde el ojo; z, alto). */
  luces: number[];
  /** Canales de los rayos: de a nueve (desde x, y, z; hasta x, y, z; brillo; grosor; tono), km desde el ojo. */
  canales: Float32Array;
  /** Las nubes se vuelven transparentes y se ve la lluvia de adentro (0 a 1). */
  dentro: number;
  /** Altura de los 0 °C (km): de ahí para arriba la lluvia es hielo y se va achicando. */
  cero: number;
  /** Segundos, para que caiga la lluvia. */
  t: number;
  /** Lluvia donde está parado el ojo (mm/h) y cuánto tiene de nieve (0 a 1). */
  moja: [number, number];
}
/** Zona en grados. */
export interface Caja { w: number; s: number; e: number; n: number }
/** `ll`: lluvia (código de shared/lluvia.ts y cuánto tiene de nieve, de a dos), en su propia grilla. */
export interface Lamina { W: number; H: number; d: Uint8Array; ll?: { W: number; H: number; d: Uint8Array } | null }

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
/** Lluvia (mm/h) y nieve en un lugar. El código va en escala logarítmica. */
const LLUVIA = `uniform sampler2D RA,RB,palR;uniform float cero,dentro;
float mmDe(float c){return c<1.5?0.:${RR_LO}*exp((c-2.)*${(Math.log(RR_HI / RR_LO) / 253).toFixed(6)});}
vec3 colorLl(float mm){float c=2.+log(max(mm,${RR_LO})/${RR_LO})/${(Math.log(RR_HI / RR_LO) / 253).toFixed(6)};return texture(palR,vec2((c+.5)/256.,.5)).rgb;}`;
const FONDO_F = `#version 300 es
precision highp float;precision highp int;in vec2 u;uniform sampler2D A,T0,T1,T2;uniform vec3 arriba,abajo,f,r,s,sol;uniform float oz,dia,cerca,ex,fr,piso;uniform vec4 pi[3];uniform float hay[3],noc[3];out vec4 o;
${LUGAR}
${LLUVIA}
float az(vec2 p){return fract(sin(dot(mod(p,997.),vec2(12.9898,78.233)))*43758.5453);}
float ru(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return mix(mix(az(i),az(i+vec2(1.,0.)),f.x),mix(az(i+vec2(0.,1.)),az(i+1.),f.x),f.y);}
vec3 capa(sampler2D T,vec4 c,float h,float no,vec2 g,float y,vec3 col){vec2 v=vec2((g.x-c.x)*c.y,(y-c.w)*c.z);vec3 t=texture(T,v).rgb;
// Las luces de las ciudades no se apagan con el Sol.
t*=mix(1.,1.7/mix(.22,1.,dia),no);return h<.01?col:mix(col,t,h*filo(v,.09));}
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));float k=dot(d.xy,d.xy)/${CURVA},D=d.z*d.z-4.*k*oz,t=d.z<0.&&D>0.?2.*oz/(-d.z+sqrt(D)):-1.;
// Derivadas parejas: sin esto queda una raya en el horizonte.
vec2 p=d.xy*max(t,0.);vec2 g=grados(p);float y=log(tan(.785398+clamp(g.y,-85.,85.)*.0087266));
vec3 c=vec3(.045,.085,.13);c=capa(T0,pi[0],hay[0],noc[0],g,y,c);c=capa(T1,pi[1],hay[1],noc[1],g,y,c);c=capa(T2,pi[2],hay[2],noc[2],g,y,c);
float esp=smoothstep(12.,260.,oz);
if(t>=0.){vec2 v=enCaja(grados(p+sol.xy/max(sol.z,.35)*5.));float so=texture(A,v).w*filo(v,.02);
c*=1.3*mix(.22,1.,dia)*(1.-.55*smoothstep(.05,.9,so));
// La lluvia que llega al suelo: pintada desde el aire; de cerca, el suelo mojado.
vec2 cu=enCaja(g);vec2 ll=mix(texture(RA,cu).rg,texture(RB,cu).rg,fr)*filo(cu,.02)*255.;float mm=mmDe(ll.x),hl=smoothstep(.3,1.2,mm);
c*=1.-.35*hl*(1.-piso);c=mix(c,mix(colorLl(mm),vec3(.86,.91,1.),ll.y/255.*.6)*mix(.75,1.,dia),hl*piso*.8);float m=1.-exp(-t/(cerca+oz*7.));
// Parado abajo: un grano fino para que el suelo no sea una mancha lisa, y a lo lejos se pierde en la bruma.
float cs=1.-smoothstep(1.,6.,oz);if(cs>.01){vec2 e=(g+vec2(80.,60.))*vec2(92.,${KM});float gn=ru(e*3.)*.5+ru(e*13.)*.3+ru(e*47.)*.2;c*=1.+cs*(gn-.5)*1.3*exp(-t/14.);m=mix(m,1.-exp(-t/38.),cs);}
c=mix(c,abajo,m*mix(.82,.96,cs));}
else{float dip=degrees(acos(${TIERRA_KM.toFixed(1)}/(${TIERRA_KM.toFixed(1)}+oz))),h=degrees(asin(d.z))+dip;c=mix(abajo,arriba,pow(clamp(h/60.,0.,1.),.6));
c=mix(c,mix(vec3(.012,.018,.045),abajo*1.05,exp(-max(h,0.)*.75)),esp);}
o=vec4(c,1.);}`;
const NUBE_F = `#version 300 es
precision highp float;precision highp sampler3D;in vec2 u;uniform sampler2D A,B,V,pal;uniform sampler3D N;
uniform vec3 f,r,s,sol,arriba,abajo;uniform float fr,ex,oz,color,dia,ocaso,pasos,andado,corre,lejos,cerca,cu0;out vec4 o;
#define VACIO {nv+=1.;if(nv>2.)ins=false;continue;}
${LUGAR}
${LLUVIA}
vec4 S(vec2 q,vec2 m){vec4 v=texture(A,q-m*fr);if(fr>.001)v=mix(v,texture(B,q+m*(1.-fr)),fr);v.w*=filo(q,bordeUv);v.xy*=${TECHO.toFixed(1)};return v;}
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));
// Tramo del rayo dentro de la capa de nubes (hasta 20 km), con la curva de la Tierra.
float H=20.*ex,k=dot(d.xy,d.xy)/${CURVA},DH=d.z*d.z-4.*k*(oz-H),D0=d.z*d.z-4.*k*oz,t0=0.,t1;
if(oz>H){if(d.z>=0.||DH<=0.)discard;t0=2.*(oz-H)/(-d.z+sqrt(DH));}
if(d.z<0.&&D0>0.)t1=2.*oz/(-d.z+sqrt(D0));else t1=d.z<0.?(-d.z+sqrt(DH))/(2.*k):2.*(H-oz)/(d.z+sqrt(DH));
t1=min(t1,lejos);if(t1<=t0)discard;
float L=t1-t0,g=L>60.?clamp(log(1.+L/(t0+7.)),.001,4.):.001,G=exp(g)-1.,az=.15+.7*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
vec3 luzSol=mix(vec3(1.,.97,.9),vec3(1.,.62,.36),ocaso)*mix(.12,1.,dia),alto=mix(vec3(.10,.13,.24),vec3(.52,.62,.78),dia),bajo=mix(vec3(.05,.065,.12),vec3(.25,.30,.38),dia);
vec2 sh=sol.xy/max(length(sol.xy),.001);float su=sol.z/max(length(sol.xy),.05);
// A contraluz el borde de la nube brilla.
float co=dot(d,sol),plata=pow(max(co,0.),12.)*1.1+pow(max(co,0.),3.)*.25;
vec3 col=vec3(0.);float T=1.,ta=t0,e0=1./(pasos*.6),e=0.,nv=0.;bool ins=false;
// Pasos largos por el aire y cortos dentro de la nube: al tocarla se vuelve atrás y se repite más fino. Aun todo fino, alcanza para llegar al final.
for(float n=0.;n<pasos*1.6;n++){
if(e>=1.)break;
float ea=e,t2=ta;e+=ins?e0*.4:e0;
float tb=t0+L*(exp(g*min(e,1.))-1.)/G,dt=tb-ta,t=ta+dt*az;ta=tb;
vec3 p=d*t;p.z=(p.z+oz+k*t*t)/ex;if(p.z<0.||p.z>20.)VACIO
vec2 gr2=grados(p.xy),q=enCaja(gr2);if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)VACIO
vec2 mg=corre+andado>0.?texture(V,q).xy:vec2(0.),m=corre*vec2(mg.x*caja.z,-mg.y*caja.w);
vec4 v=S(q,m);
// La torre de la tormenta es gruesa: hierve en bultos grandes que asoman. El yunque y las capas son finos y más lisos.
float gru=v.x-v.y,conv=smoothstep(5.5,10.5,gru)*smoothstep(.3,.8,v.w);v.x+=conv*1.1;
if(p.z>v.x+.3)VACIO
float baja=.5+.18*gru;
if(!ins&&v.w>=.04&&p.z>=v.y-baja){ins=true;nv=0.;e=ea;ta=t2;continue;}
float dk=dt/mix(1.,ex,.6)*(1.-smoothstep(lejos*.55,lejos,t));
// Lluvia: por debajo de la nube cae hasta el suelo; con «Por dentro», también se ve la de la nube.
if(cu0>.5&&(p.z<v.y+.5||dentro>.01)){
vec2 qr=q-m*fr,ll=(fr>.001?mix(texture(RA,qr).rg,texture(RB,q+m*(1.-fr)).rg,fr):texture(RA,qr).rg)*filo(q,bordeUv)*255.;float mm=mmDe(ll.x);
if(mm>.25){
// De los 0 °C para arriba se achica hasta el tope de la nube.
float f=p.z<cero?1.:pow(max(0.,1.-(p.z-cero)/max(.8,v.x-.4-cero)),1.25),ma=mm*f;
// Hilos: el mismo ruido, muy estirado para abajo e inclinado por el viento.
vec2 hx=(gr2+vec2(60.,35.))*vec2(92.,${KM})+vec2(.32,.12)*p.z;float lh=1.-smoothstep(50.,200.,t),hi=lh<.01?1.:mix(1.,texture(N,vec3(hx*.11,p.z*.035)).r*.9+(t<70.&&pasos>40.?texture(N,vec3(hx*.31,p.z*.05)).r:.5)*.9,lh),ni=ll.y/255.;
float ab=1.-smoothstep(v.y-.3,v.y+.5,p.z),hc=smoothstep(.55,1.3,hi),sr=.06*pow(ma,.63)*(.15+1.7*hc)*smoothstep(.25,1.2,ma);
// Donde cae más fuerte la cortina se ve más oscura; la nieve, más clara.
vec3 cr=mix(bajo,alto,.62-.45*smoothstep(3.,45.,ma)+.3*ni)*(.7+.35*hc)+luzSol*(.06*(1.-smoothstep(3.,45.,ma))+.14*ni+plata*.22);
float ar=(1.-exp(-sr*dk))*ab*(1.-dentro);
// Los núcleos, con los colores de la lluvia del mapa: cuanto más llueve, menos transparente.
float an=(1.-exp(-(.012+.16*smoothstep(8.,45.,ma)+.35*smoothstep(35.,110.,ma))*smoothstep(1.5,5.,ma)*dk*1.5))*dentro;
vec3 cn=mix(colorLl(ma),vec3(.88,.93,1.),ni*.5)*(.85+.3*smoothstep(0.,12.,p.z));
if(ar>.002){cr=mix(cr,abajo,(1.-exp(-t/(cerca+oz*14.)))*.75);col+=T*ar*cr;T*=1.-ar;}
if(an>.002){col+=T*an*cn;T*=1.-an;}
if(T<.02){T=0.;break;}
}}
if(v.w<.04||p.z<v.y-baja)VACIO
vec2 kq=vec2(caja.z/(${KM}*max(.15,cos(gr2.y*.0174532925))),-caja.w/${KM});
vec3 w=vec3((gr2-mg*andado+vec2(60.,35.))*vec2(92.,${KM}),p.z*max(1.7,ex*.85));float gr=min(1.,gru/6.),nit=1.-smoothstep(500.,2200.,t);
float n1=texture(N,w*.0135).r,n2=texture(N,w*.047+.3).r,ne=mix(.5,n1*.62+n2*.38,nit),fi=mix(mix(.25,.8,gr),3.2,conv)*(1.-ne);
// Lo que ya quedó fuera de la nube no necesita más detalle.
if(v.x-fi-p.z<-.55)continue;
// De cerca se agrega un detalle más fino: si no, al lado de la nube se ve lisa.
float pr=1.-smoothstep(20.,pasos>40.?85.:45.,t);if(pr>.01){float n3=texture(N,w*.15+.6).r-.5;ne+=n3*.34*pr;fi-=n3*.8*pr*mix(.5,1.,gr);}
float pm=1.-smoothstep(4.,18.,t);if(pm>.01&&pasos>40.){float n4=texture(N,w*.52+.1).r-.5;ne+=n4*.2*pm;fi-=n4*.3*pm;}
float den=smoothstep(0.,mix(.35,1.1,gr),v.x-fi-p.z)*smoothstep(-.3,.6,p.z-v.y-(ne-.5)*(.7+.3*gru))*smoothstep(.75-v.w*1.25,1.05-v.w*.8,ne);
den*=1.-.955*dentro;if(den<.01)continue;
float sig=mix(.10,1.5,v.w*v.w);
// Sombra: cuánta nube hay entre este punto y el Sol, mirada en dos lugares.
vec4 s1=S(q+sh*3.*kq,m),s2=S(q+sh*11.*kq,m);
float som=max(0.,min(s1.x-(p.z+3.*su),4.))*s1.w+max(0.,min(s2.x-(p.z+11.*su),7.))*s2.w*.8,hondo=max(0.,v.x-fi-p.z);
float ns=mix(.5,texture(N,(w+vec3(sol.xy*4.,sol.z*5.))*.0135).r*.6+texture(N,(w+sol*2.6)*.047+.3).r*.4,nit),lu=clamp((exp(-som*.3)*(.3+.7*exp(-hondo*.45))+.08)*(1.+(ne-ns)*mix(.9,1.8,gr)+clamp((v.x-s1.x)*.38,-.45,.5)),.04,1.2);
// Los huecos entre bulto y bulto quedan más oscuros, y el borde fino a contraluz, prendido.
lu*=mix(1.,.62+.62*ne,nit*gr);
vec3 cc=luzSol*lu*(.55+plata*exp(-som*.5)*(1.-.6*v.w*smoothstep(0.,2.5,hondo)))+mix(bajo,alto,.12+.88*exp(-hondo*.2*v.w))*(.3+.5*ne);
// De código a °C: (código − 1) × 0,7 + 160 K.
if(color>.01){float gc=(v.z*255.-1.)*.7-113.15;vec3 ti=texture(pal,vec2(clamp((gc+110.)/140.,0.,1.),.5)).rgb;cc=mix(cc,ti*(.22+1.0*lu),color);}
cc=mix(cc,abajo,(1.-exp(-t/(cerca+oz*14.)))*.75);
// Hacia el Sol la nube brilla sin quemarse: lo que pasa de cierto brillo se comprime y se siguen viendo los bultos.
cc=min(cc,vec3(.66))+.30*(1.-exp(-max(cc-.66,0.)/.55));
float al=1.-exp(-den*sig*dk);col+=T*al*cc;T*=1.-al;if(T<.02){T=0.;break;}
}
o=vec4(col,1.-T);}`;
/** Agranda el lienzo de nubes, alisa el grano de los pasos y prende la nube con los rayos (`lz`: lugar en la pantalla, radio y fuerza). */
const UNIR_F = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D C;uniform vec2 px;uniform vec4 lz[12];uniform int nl;uniform float asp;out vec4 o;
void main(){o=texture(C,u)*.28;for(int k=0;k<4;k++){vec2 e=vec2(k<2?1.:-1.,k%2==0?1.:-1.);o+=texture(C,u+e*px*.8)*.11+texture(C,u+vec2(e.x*float(k%2),e.y*float(1-k%2))*px*1.35)*.07;}
float s=0.;for(int i=0;i<nl;i++){vec2 d=(u-lz[i].xy)*vec2(asp,1.)/lz[i].z;s+=lz[i].w*exp(-dot(d,d));}
// La luz sale de adentro: respeta los bultos y las sombras de la nube.
if(s>.002){s=.52*(1.-exp(-s*1.3));float l=dot(o.rgb,vec3(.3,.5,.2))/max(o.a,.05);o.rgb+=vec3(.72,.8,1.)*s*o.a*(.12+.95*l);}}`;
/** Los canales: una cinta que mira al ojo, con el centro blanco y un halo. La nube que tiene adelante la va tapando. */
const CANAL_V = `#version 300 es
precision highp float;layout(location=0) in vec3 p;layout(location=1) in vec3 q;layout(location=2) in vec3 bg;uniform mat4 M;uniform float ex,oz;uniform vec2 pant;out vec4 w;
vec4 en(vec3 a){return M*vec4(a.xy,a.z*ex-oz-dot(a.xy,a.xy)/${CURVA},1.);}
void main(){vec4 A=en(p),B=en(q);if(A.w<.5||B.w<.5){gl_Position=vec4(2.,2.,2.,1.);return;}
vec2 a=A.xy/A.w*pant,b=B.xy/B.w*pant,d=b-a;float l=length(d);d=l>.001?d/l:vec2(1.,0.);
int k=gl_VertexID%6;float s=(k==0||k==1||k==3)?-1.:1.,e=(k==0||k==2||k==5)?0.:1.;float an=bg.y*clamp(120./A.w,1.,bg.z>.5?1.5:4.)*pant.y*.0045;
vec2 c=mix(a,b,e)+d*(e*2.-1.)*an*.5+vec2(-d.y,d.x)*s*an;w=vec4(s,bg);gl_Position=vec4(c/pant,0.,1.);}`;
const CANAL_F = `#version 300 es
precision highp float;in vec4 w;uniform sampler2D C;uniform vec2 pant;out vec4 o;void main(){float d=abs(w.x),h=exp(-d*d*(w.w>.5?4.:7.))*(w.w>.5?.5:.38*w.z),n=smoothstep(.30,.10,d);
float ta=texture(C,gl_FragCoord.xy/pant).a,m=step(.5,w.w),v=w.y*(1.-mix(.72,.35,m)*ta*ta);
// El megarrayo va de blanco, donde empezó, a celeste y azul, donde terminó: como en el mapa.
vec3 az=mix(vec3(.4,.91,.98),vec3(.23,.51,.96),clamp(w.w-1.,0.,1.));o=vec4((mix(vec3(.55,.64,1.),az*1.5,m)*h+mix(vec3(1.,.98,1.),mix(vec3(1.),az,clamp(w.w-1.,0.,1.)*.75),m)*n)*v,0.);}`;
/** Gotas o copos delante de los ojos, cuando está lloviendo donde uno está parado. */
const GOTA_F = `#version 300 es
precision highp float;in vec2 u;uniform float t,cu,ni,asp,dia;out vec4 o;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){float s=0.;for(float k=0.;k<3.;k++){float z=1.+k*.8;vec2 p=vec2(u.x*asp,u.y)*z;p.x+=p.y*.07*(1.-ni)+ni*.05*sin(t*.8+p.y*6.+k);
vec2 g=mix(vec2(120.,5.),vec2(22.,22.),ni);float col=floor(p.x*g.x);p.y+=t*mix(2.3,.16,ni)*(.8+.4*h(vec2(col,k)))+h(vec2(col,k+9.))*7.;vec2 c=vec2(col,floor(p.y*g.y)),f=vec2(fract(p.x*g.x),fract(p.y*g.y));
float r=h(c+k*17.);if(r>cu*.6)continue;float raya=smoothstep(.5,.2,abs(f.x-.5))*smoothstep(0.,.25,f.y)*smoothstep(.75,.3,f.y),copo=smoothstep(.22,.05,length(f-vec2(.3+.4*h(c+3.),.5)));s+=mix(raya*.20,copo*.75,ni)/z;}
o=vec4(vec3(.8,.87,1.)*s*mix(.45,1.,dia),s*.6);}`;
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
export class Dibujo {
  readonly canvas: HTMLCanvasElement;
  private g: WebGL2RenderingContext;
  private progs: Record<'fondo' | 'nube' | 'unir' | 'canal' | 'gota' | 'pasar', Prog> & { paisaje?: Prog; pano?: Prog };
  private quad: WebGLBuffer;
  private bRayos: WebGLBuffer;
  private tex: WebGLTexture[] = [];
  /** Lluvia de cada imagen. */
  private agua: WebGLTexture[] = [];
  private seco: WebGLTexture;
  private paletaR: WebGLTexture;
  private suelos: WebGLTexture[];
  private flecha: WebGLTexture;
  private paleta: WebGLTexture;
  private copo: WebGLTexture;
  /** Lienzos de las nubes: el rápido, para moverse, y el fino, para cuando la vista queda quieta. */
  private lienzos: { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number }[];
  /** El suelo de cerca, con sus dos lienzos. El programa se arma recién al bajar. */
  private tierra: { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number }[];
  private armar: (f: string) => Prog;
  /** Barrio, monte y agua (rojo, verde y azul) del piso más cercano: el que se ve y el que se está cargando. */
  private tipo: WebGLTexture[];
  private hayTipo = [false, false];
  /** El paisaje fijo del modo Cielo. */
  private pano: { t: WebGLTexture; x: { arriba: number; norte: number; veces: number } } | null = null;
  /** Cuánto se ve el paisaje fijo (0 a 1): todo parado en el suelo y nada volando. */
  fijo = 0;
  /** Lo último que se dibujó y en cuál: si nada cambió, las nubes no se vuelven a calcular. */
  private hecho = { clave: '', fino: 0 };
  private version = 0;
  /** De cada piso: oeste, 1/ancho, 1/alto y sur (en Mercator), y cuánto se ve (0 a 1). */
  private pi = new Float32Array(PISOS * 4);
  private hay = new Float32Array(PISOS);
  /** 1: es la foto de noche, con las luces. */
  private noc = new Float32Array(PISOS);
  private caja: Caja = { w: 0, s: 0, e: 1, n: 1 };
  private borde = 0.02;
  /** Puntos del lienzo de nubes y pasos por punto: bajan solos si el equipo no llega. */
  puntos = 90_000;
  pasos = 56;
  /** Hasta dónde se buscan nubes (km) y a cuántos km la bruma empieza a taparlas. */
  lejos = 3500;
  nitidez = 260;

  /** Llegó el ruido fino: hay que dibujar de nuevo. */
  listo: () => void = () => undefined;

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
    this.armar = (f) => prog(PANTALLA_V, f);
    this.progs = { fondo: prog(PANTALLA_V, FONDO_F), nube: prog(PANTALLA_V, NUBE_F), unir: prog(PANTALLA_V, UNIR_F), canal: prog(CANAL_V, CANAL_F), gota: prog(PANTALLA_V, GOTA_F), pasar: prog(PANTALLA_V, PASAR_F) };
    this.quad = g.createBuffer()!;
    this.bRayos = g.createBuffer()!;
    g.bindBuffer(g.ARRAY_BUFFER, this.quad);
    g.bufferData(g.ARRAY_BUFFER, Float32Array.from([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), g.STATIC_DRAW);
    this.paleta = this.textura();
    const vacia = () => { const t = this.textura(); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 1, 1, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); return t; };
    this.suelos = Array.from({ length: PISOS }, vacia);
    this.tipo = [vacia(), vacia()];
    this.flecha = vacia();
    this.seco = vacia();
    this.paletaR = this.textura();
    this.copo = g.createTexture()!;
    g.bindTexture(g.TEXTURE_3D, this.copo);
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_3D, k, g.LINEAR);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    // Primero uno chico para no hacer esperar; el bueno llega en un momento, hecho aparte.
    const ruido = (n: number, d: Uint8Array) => { g.bindTexture(g.TEXTURE_3D, this.copo); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.texImage3D(g.TEXTURE_3D, 0, g.R8, n, n, n, 0, g.RED, g.UNSIGNED_BYTE, d); };
    ruido(16, copos(16));
    const w = new Worker(new URL('./copos.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<Uint8Array>) => { w.terminate(); if (!g.isContextLost()) { g.activeTexture(g.TEXTURE0); ruido(64, data); this.version++; this.listo(); } };
    const lienzos = () => [0, 1].map(() => ({ t: this.textura(), f: g.createFramebuffer()!, w: 0, h: 0 }));
    this.lienzos = lienzos();
    this.tierra = lienzos();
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
    for (const t of this.agua) if (t !== this.seco) g.deleteTexture(t);
    this.agua = cuadros.map(({ ll }) => {
      if (!ll) return this.seco;
      const t = this.textura();
      g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
      g.texImage2D(g.TEXTURE_2D, 0, g.RG8, ll.W, ll.H, 0, g.RG, g.UNSIGNED_BYTE, ll.d);
      return t;
    });
    this.version++;
    this.caja = caja;
    this.borde = borde;
    this.mov(null, 1, 1);
  }
  /** Grados que se corren las nubes por imagen, en una grilla sobre la misma zona. */
  mov(d: Float32Array | null, W: number, H: number) {
    const g = this.g;
    this.version++;
    g.bindTexture(g.TEXTURE_2D, this.flecha);
    g.texImage2D(g.TEXTURE_2D, 0, g.RG16F, W, H, 0, g.RG, g.FLOAT, d ?? new Float32Array(2));
  }

  /** Qué hay en cada lugar, para el piso más cercano. Se empieza a usar cuando llega su foto. */
  tipos(img: TexImageSource) {
    const g = this.g;
    g.bindTexture(g.TEXTURE_2D, this.tipo[1]);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
    this.hayTipo[1] = true;
  }
  /** Foto del mapa para el piso `k` y qué parte del mundo cubre. null: sin foto. */
  piso(k: number, img: TexImageSource | null, c?: Caja, noche = false) {
    const g = this.g, y = (d: number) => Math.log(Math.tan(Math.PI / 4 + (d * Math.PI) / 360));
    this.hay[k] = img ? 1 : 0;
    this.noc[k] = noche ? 1 : 0;
    this.version++;
    if (k === PISOS - 1) { this.tipo.reverse(); this.hayTipo = [this.hayTipo[1] && !!img, false]; }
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
  /** Colores de la lluvia, uno por código. */
  coloresLluvia(rgba: Uint8Array) {
    const g = this.g;
    g.bindTexture(g.TEXTURE_2D, this.paletaR);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 256, 1, 0, g.RGBA, g.UNSIGNED_BYTE, rgba);
  }
  /** Colores de −110 a 30 °C. */
  colores(rgba: Uint8Array) {
    const g = this.g;
    g.bindTexture(g.TEXTURE_2D, this.paleta);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, rgba.length / 4, 1, 0, g.RGBA, g.UNSIGNED_BYTE, rgba);
  }

  fondo(img: ImageBitmap, x: { arriba: number; norte: number; veces: number }) {
    const g = this.g, t = this.pano?.t ?? g.createTexture()!, m = g.getParameter(g.MAX_TEXTURE_SIZE) as number;
    if (img.width > m) throw new Error('foto muy grande');
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, t);
    // La foto ya viene multiplicada por su transparencia.
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img);
    g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.REPEAT);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    this.pano = { t, x };
  }

  /** `fino`: la vista está quieta, así que vale la pena una pasada con más detalle. Devuelve si calculó las nubes. */
  dibujar(v: Vista, e: Escena, fino = false): boolean {
    const g = this.g, { width: w, height: h } = this.canvas, M = matriz(v, w / h), i = Math.max(0, Math.min(this.tex.length - 1, e.i)), a = Math.min(Math.floor(i), Math.max(0, this.tex.length - 2)), b = Math.min(a + 1, this.tex.length - 1);
    const [f, r, s] = ejes(v), tg = Math.tan((v.fov * Math.PI) / 360), rr = r.map((x) => (x * tg * w) / h), ss = s.map((x) => x * tg);
    let q: Prog;
    const usar = (x: Prog) => g.useProgram((q = x).p), lu = (k: string) => { if (!q.u.has(k)) q.u.set(k, g.getUniformLocation(q.p, k)); return q.u.get(k)!; };
    const n = (k: string, ...x: number[]) => (x.length === 1 ? g.uniform1f(lu(k), x[0]) : x.length === 2 ? g.uniform2f(lu(k), x[0], x[1]) : x.length === 3 ? g.uniform3f(lu(k), x[0], x[1], x[2]) : g.uniform4f(lu(k), x[0], x[1], x[2], x[3]));
    const tx = (k: string, c: number, t: WebGLTexture, tipo: number = g.TEXTURE_2D) => { g.activeTexture(g.TEXTURE0 + c); g.bindTexture(tipo, t); g.uniform1i(lu(k), c); };
    const cinta = (x: WebGLBuffer, c: number) => { g.bindBuffer(g.ARRAY_BUFFER, x); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, c, g.FLOAT, false, 0, 0); };
    const todo = () => g.drawArrays(g.TRIANGLES, 0, 6), c = this.caja, mirada = () => { n('f', ...f); n('r', ...rr); n('s', ...ss); n('aca', v.ojo[0], v.ojo[1]); n('oz', v.ojo[2]); n('ex', v.ex); n('caja', c.w, c.n, 1 / (c.e - c.w), 1 / (c.n - c.s)); n('sol', ...e.sol); n('arriba', ...e.arriba); n('abajo', ...e.abajo); n('dia', e.dia); };
    const agua = (n0: number, conNubes: boolean) => { tx('RA', n0, conNubes ? this.agua[a] : this.seco); tx('RB', n0 + 1, conNubes ? this.agua[b] : this.seco); tx('palR', n0 + 2, this.paletaR); n('cero', e.cero); n('dentro', e.dentro); };
    g.disable(g.DEPTH_TEST);
    cinta(this.quad, 2);
    const clave = [this.version, w, h, ...v.ojo, v.az, v.alt, v.fov, v.ex, v.giro ?? 0, this.lejos, e.i, e.corre, e.pasos, e.color, e.dentro, e.dia, e.ocaso, e.cero, ...e.sol, ...e.abajo, this.puntos, this.pasos].join();
    const nuevo = clave !== this.hecho.clave || (fino && !this.hecho.fino);
    if (nuevo) this.hecho = { clave, fino: fino ? 1 : 0 };
    const C = this.lienzos[this.hecho.fino], pasos = fino ? Math.min(110, Math.round(this.pasos * 1.8)) : this.pasos;
    if (this.tex.length && nuevo) {
      const k = Math.min(1, Math.sqrt((this.puntos * (fino ? 3 : 1)) / (w * h))), cw = Math.max(16, Math.round(w * k)), ch = Math.max(16, Math.round(h * k));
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
      agua(5, true);
      n('cu0', this.agua[a] !== this.seco || this.agua[b] !== this.seco ? 1 : 0);
      n('fr', a === b ? 0 : i - a); n('corre', e.corre); n('andado', e.pasos); n('pasos', pasos); n('color', e.color); n('ocaso', e.ocaso);
      n('cerca', this.nitidez); n('lejos', this.lejos); n('bordeUv', this.borde);
      todo();
    }
    const pano = this.fijo > 0 ? this.pano : null, cerca = !(pano && this.fijo >= 1) && this.hayTipo[0] && v.ojo[2] < PAISAJE_KM, pies = this.tierra[this.hecho.fino];
    if (cerca && (nuevo || !pies.w)) {
      this.progs.paisaje ??= this.armar(paisajeF(LUGAR, CURVA));
      const k = fino ? Math.min(1, Math.sqrt(Math.min(1_500_000, this.puntos * 16) / (w * h))) : Math.min(1, Math.sqrt((this.puntos * 3.5) / (w * h))), cw = Math.round(w * k), ch = Math.round(h * k);
      if (cw !== pies.w || ch !== pies.h) {
        g.activeTexture(g.TEXTURE0);
        g.bindTexture(g.TEXTURE_2D, pies.t);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, cw, ch, 0, g.RGBA, g.UNSIGNED_BYTE, null);
        g.bindFramebuffer(g.FRAMEBUFFER, pies.f);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, pies.t, 0);
        pies.w = cw; pies.h = ch;
      }
      g.bindFramebuffer(g.FRAMEBUFFER, pies.f);
      g.viewport(0, 0, cw, ch);
      g.disable(g.BLEND);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      usar(this.progs.paisaje);
      mirada();
      if (this.tex.length) tx('A', 0, this.tex[i - a > 0.5 ? b : a]);
      this.suelos.forEach((t, k) => tx(`T${k}`, 1 + k, t));
      tx('TT', 4, this.tipo[0]);
      // El azul oscuro de las fotos de noche no es agua: ahí no se usan.
      g.uniform4fv(lu('pi'), this.pi); g.uniform1fv(lu('hay'), this.hay.map((x, k) => x * (1 - this.noc[k])));
      n('anc', ...ancla(v.ojo[0], v.ojo[1])); n('ocaso', e.ocaso); n('pasosT', (fino ? 68 : 48) * (this.puntos < 40_000 ? 0.75 : 1));
      todo();
    }
    const pasar = (solo: number) => { if (!cerca) return; usar(this.progs.pasar); mirada(); tx('C', 0, pies.t); n('solo', solo); todo(); };
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, w, h);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    usar(this.progs.fondo);
    mirada();
    n('cerca', this.nitidez);
    agua(5, !!this.tex.length);
    n('fr', a === b ? 0 : i - a);
    n('piso', Math.min(1, Math.max(e.dentro, (v.ojo[2] - 1.5) / 6, 0)));
    if (this.tex.length) tx('A', 0, this.tex[i - a > 0.5 ? b : a]);
    this.suelos.forEach((t, k) => tx(`T${k}`, 1 + k, t));
    g.uniform4fv(lu('pi'), this.pi); g.uniform1fv(lu('hay'), this.hay); g.uniform1fv(lu('noc'), this.noc);
    todo();
    const paisajeFijo = () => {
      if (!pano) return;
      this.progs.pano ??= this.armar(PANO_F);
      usar(this.progs.pano);
      cinta(this.quad, 2);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      mirada();
      // Un rayo cerca alumbra el campo.
      let ray = 0;
      for (let k = 0; k + 3 < e.luces.length; k += 4) { const p = e.luces[k + 3] > 0.01 ? desdeOjo(v.ojo, e.luces[k], e.luces[k + 1]) : null; if (p) ray += e.luces[k + 3] / (1 + (p[0] * p[0] + p[1] * p[1]) / 900); }
      tx('P', 0, pano.t); n('pa', pano.x.arriba, ABAJO); n('norte', pano.x.norte); n('ve', pano.x.veces); n('va', this.fijo); n('ocaso', e.ocaso); n('rayo', Math.min(0.55, ray * 0.4));
      todo();
    };
    pasar(0);
    if (!this.tex.length) { paisajeFijo(); return false; }
    usar(this.progs.unir);
    tx('C', 0, C.t);
    n('px', 1 / C.w, 1 / C.h); n('asp', w / h);
    const lz: number[] = [];
    for (let k = 0; k + 3 < e.luces.length && lz.length < 48; k += 4) {
      const p = e.luces[k + 3] > 0.01 ? proyectar(M, v, [e.luces[k], e.luces[k + 1], e.luces[k + 2]]) : null;
      if (p) lz.push(p[0], 1 - p[1], Math.max(0.008, 20 / (2 * tg * Math.max(8, p[2]))), e.luces[k + 3]);
    }
    g.uniform1i(lu('nl'), lz.length / 4);
    if (lz.length) g.uniform4fv(lu('lz'), lz);
    todo();
    // Las nubes del horizonte quedan atrás de las casas y los árboles.
    pasar(1);
    if (e.canales.length) {
      usar(this.progs.canal);
      n('oz', v.ojo[2]); n('ex', v.ex); n('pant', w, h);
      g.uniformMatrix4fv(lu('M'), false, M);
      tx('C', 0, C.t);
      g.bindBuffer(g.ARRAY_BUFFER, this.bRayos);
      g.bufferData(g.ARRAY_BUFFER, e.canales, g.DYNAMIC_DRAW);
      for (const [k, c, o] of [[0, 3, 0], [1, 3, 12], [2, 3, 24]]) { g.enableVertexAttribArray(k); g.vertexAttribPointer(k, c, g.FLOAT, false, 36, o); g.vertexAttribDivisor(k, 1); }
      g.drawArraysInstanced(g.TRIANGLES, 0, 6, e.canales.length / 9);
      for (const k of [0, 1, 2]) g.vertexAttribDivisor(k, 0);
      g.disableVertexAttribArray(1); g.disableVertexAttribArray(2);
    }
    // Los rayos caen detrás de las casas y los edificios.
    paisajeFijo();
    if (e.moja[0] > 0.3 && v.ojo[2] / v.ex < 2 && !e.dentro) {
      usar(this.progs.gota);
      cinta(this.quad, 2);
      n('t', e.t % 1000); n('cu', Math.min(1, 0.12 + Math.sqrt(e.moja[0]) / 8)); n('ni', e.moja[1]); n('asp', w / h); n('dia', e.dia);
      todo();
    }
    return nuevo;
  }

  quitar() {
    this.g.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
