/**
 * Los paisajes del suelo: fotos de 360° de Poly Haven (CC0: se pueden usar para todo, también comercial, sin pedir permiso),
 * con el cielo recortado para que se vean nuestras nubes. Son un fondo, no el lugar de quien mira.
 * `veces`: cuántas veces entra la foto en la vuelta entera. Con 2, casas y edificios se ven a la mitad y dejan ver el cielo.
 */
export type Fondo = 'campo' | 'barrio' | 'ciudad' | 'playa' | 'sierra' | 'seco';
export const FONDOS: Record<Fondo, { nombre: string; arriba: number; norte: number; veces: number }> = {
  campo: { nombre: 'Campo', arriba: 20, norte: 0.12, veces: 1 },
  barrio: { nombre: 'Barrio', arriba: 46, norte: 0.42, veces: 2 },
  ciudad: { nombre: 'Ciudad', arriba: 46, norte: 0.4, veces: 2 },
  playa: { nombre: 'Playa', arriba: 34, norte: 0.86, veces: 1 },
  sierra: { nombre: 'Sierras', arriba: 14, norte: 0.3, veces: 1 },
  seco: { nombre: 'Árido', arriba: 24, norte: 0.32, veces: 1 },
};
/** Grados bajo el horizonte que trae cada foto. */
export const ABAJO = 62;

/** Fuera de pueblos y ciudades, el que más se parece a la zona: árido en el oeste y el norte de Chile, sierras en Córdoba y San Luis, campo en el resto. */
export function fondoDe(lon: number, lat: number): Fondo {
  if (lat > -24 && lon < -64.8 && lon > -70.6) return 'seco';
  if (lat <= -24 && lat > -39 && lon < -66.2 && (lat > -31.5 || lon > -70.3)) return 'seco';
  if (lat <= -39 && lat > -51 && lon > -71 && lon < -63) return 'seco';
  if (lat < -30 && lat > -33.5 && lon >= -66.2 && lon < -64.3) return 'sierra';
  return 'campo';
}

const url = (n: string) => (import.meta.glob('./fondos/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)[`./fondos/${n}.webp`];
export const miniatura = (f: Fondo) => url(`${f}-mini`);
export async function traerFondo(f: Fondo, chico: boolean): Promise<ImageBitmap> {
  const r = await fetch(url(`${f}${chico ? '-m' : ''}`));
  if (!r.ok) throw new Error('sin fondo');
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'premultiply' });
}

export const PANO_F = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D P;uniform vec3 f,r,s,abajo,arriba;uniform vec2 pa;uniform float dia,ocaso,norte,rayo,ve,va;out vec4 o;
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));float al=degrees(asin(clamp(d.z,-1.,1.)));float ar=al>0.?al*ve:ve>1.5?-62.*(1.-exp(al*ve/62.)):al;if(ar>pa.x)discard;
float x=atan(d.x,d.y)/6.2831853*ve+norte,y=(pa.x-ar)/(pa.x+pa.y);
// En la unión de la vuelta entera la derivada salta: se toma la de la otra mitad.
vec2 a=vec2(fract(x),y),b=vec2(fract(x+.5),y),dx=dFdx(a),dy=dFdy(a);if(abs(dx.x)+abs(dy.x)>.5){dx=dFdx(b);dy=dFdy(b);}
vec4 t=textureGrad(P,vec2(a.x,min(y,.995)),dx,dy);
// Bien abajo la foto se termina: se va a su color medio.
t=mix(t,vec4(textureLod(P,vec2(a.x,.97),6.).rgb,1.),smoothstep(.88,1.,y));
vec3 c=t.rgb/max(t.a,.01);float gr=dot(c,vec3(.3,.55,.15));
vec3 cie=mix(abajo,arriba,.35);
// De día como es; al atardecer más cálido y oscuro; de noche casi sin color, azulado.
vec3 k=mix(c*vec3(1.08,1.07,1.02),c*vec3(.92,.66,.50),ocaso*.8);
vec3 n=mix(vec3(gr),c,.35)*vec3(.13,.16,.25)+cie*gr*.5;
c=mix(n,k,smoothstep(0.,.75,dia));
c+=mix(vec3(gr),c,.4)*vec3(.75,.82,1.)*rayo*(1.-dia*.8);
c=mix(c,abajo,exp(-abs(al)*.9)*.22*t.a);
o=vec4(c*t.a,t.a)*va;}`;
