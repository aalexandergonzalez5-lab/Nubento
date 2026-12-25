/**
 * El suelo visto de cerca. La foto del satélite tiene ~15 m por punto y a ras del piso se estira en manchas: acá se usa solo para el
 * color. Dónde hay barrio, monte y agua sale de OpenStreetMap (suelo.ts); cada casa, cada árbol y el pasto son dibujo.
 * El rayo avanza por una grilla de casilleros (una casa, un árbol o nada), que se agrandan a lo lejos.
 */
export const PAISAJE_KM = 2.5;
/** Cada cuánto se repite el azar (km): así los números quedan chicos y no se pierde detalle. */
export const VUELTA = 99.7;
/** El lugar del ojo en la grilla, y cuánto se achata el este-oeste para que las casas no se corran al volar. */
export function ancla(lon: number, lat: number): [number, number, number] {
  const m = (x: number) => ((x % VUELTA) + VUELTA) % VUELTA;
  return [m((lon + 180) * 92), m((lat + 90) * 111.32), 92 / (111.32 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)))];
}

export const paisajeF = (lugar: string, curva: string) => `#version 300 es
precision highp float;precision highp int;in vec2 u;uniform sampler2D A,T0,T1,T2,TT;uniform vec3 arriba,abajo,f,r,s,sol,anc;uniform float oz,dia,ocaso,pasosT;uniform vec4 pi[3];uniform float hay[3];out vec4 o;
${lugar}
float az(vec2 p){return fract(sin(dot(mod(p,997.),vec2(12.9898,78.233)))*43758.5453);}
float ru(vec2 p){vec2 i=floor(p),q=p-i;q=q*q*(3.-2.*q);return mix(mix(az(i),az(i+vec2(1.,0.)),q.x),mix(az(i+vec2(0.,1.)),az(i+1.),q.x),q.y);}
vec2 uvDe(vec4 c,vec2 g){return vec2((g.x-c.x)*c.y,(log(tan(.785398+g.y*.0087266))-c.w)*c.z);}
vec3 foto(vec2 g){vec3 c=hay[0]>.5?textureLod(T0,uvDe(pi[0],g),0.).rgb:vec3(.15,.17,.11);vec2 v=uvDe(pi[1],g);c=mix(c,textureLod(T1,v,1.).rgb,hay[1]*filo(v,.09));v=uvDe(pi[2],g);return mix(c,textureLod(T2,v,2.5).rgb,hay[2]*filo(v,.09));}
// Barrio, monte y agua (0 a 1). Más allá del mapa, por el color de la foto.
vec3 tipo(vec2 g,vec3 c){vec2 v=uvDe(pi[2],g);vec3 l=vec3(0.,smoothstep(.015,.05,c.g-max(c.r,c.b))*.5,step(c.r*1.2,c.b)*step(c.g*.97,c.b));return mix(l,textureLod(TT,v,0.).rgb,filo(v,.03));}
// Tierra pelada: la foto da más rojo que verde, o es muy clara y sin verde (salares, arena).
float seca(vec3 c){return max(smoothstep(-.022,.028,c.r-c.g),smoothstep(.34,.48,dot(c,vec3(.333)))*(1.-smoothstep(.03,.08,c.g-c.r)));}
// El árbol (o la mata) de un casillero: hileras en los bordes de los lotes, sueltos en el campo, tupido en el monte; donde es seco, matas.
bool arbol(vec2 ce,float L,vec3 fo,vec3 ti,out vec3 C,out vec3 R){
 float gr=L/.02,h=az(ce+L*311.),h2=az(ce*1.7+31.),seco=seca(fo)*(1.-ti.y),pr=.006*gr;
 vec2 lo=mod(floor(ce*gr+.01),16.),fi=floor(ce*gr/16.);bool fx=lo.x<gr-.5&&az(vec2(fi.x,floor(fi.y*.5)))>.4,fy=lo.y<gr-.5&&az(vec2(floor(fi.x*.5),fi.y+77.))>.4;
 if(fx||fy)pr=.78;pr=mix(mix(pr,.14,seco),.9,ti.y);if(ti.x>.4)pr=.75;if(h>pr)return false;
 float al=mix(.007+.008*h2,.0020+.0014*h2,seco),k=smoothstep(1.,3.,gr);vec2 a=vec2(min(L*.42,al*(.42+.2*h2)));
 // A lo lejos un casillero es un pedazo de hilera o de monte, no un árbol suelto.
 if(ti.y>.5)a=mix(a,vec2(L*.5),k);else if(fx)a.y=mix(a.y,L*.55,k);else if(fy)a.x=mix(a.x,L*.55,k);
 R=vec3(a,al*.5);C=vec3((ce+.5)*L+(vec2(h2,fract(h*57.))-.5)*max(L*.9-2.*a,0.)*.8,al*.53);return true;}
void main(){
vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));float ll=max(length(d.xy),.02),sl=d.z/ll;if(sl>.2)discard;
vec2 D=d.xy/ll;D+=(1.-step(1e-4,abs(D)))*2e-4;vec2 De=D*vec2(anc.z,1.);
// Largo hasta el suelo y cuánto mide un punto de la pantalla ahí.
float q=sl*sl-4.*oz/${curva},sg=sl<0.&&q>0.?2.*oz/(-sl+sqrt(q)):1e5,px=fwidth(u.y)*2.*length(s),fin=min(sg,7.);
if(sg>9e4&&sl>.12&&oz>.06)discard;
vec3 luz=mix(vec3(1.,.96,.87),vec3(1.,.66,.42),ocaso)*mix(.05,1.,dia),cielo=mix(abajo,arriba,.3);cielo=mix(cielo,vec3(dot(cielo,vec3(.33))),.55);cielo=max(cielo,vec3(.05,.06,.085));
vec2 sh=sol.xy/max(sol.z,.35);vec2 vs=enCaja(grados(sh*5.));float so=texture(A,vs).w*filo(vs,.02),claro=1.-.55*smoothstep(.05,.9,so);
float L=.02,x=0.,H=0.,hit=0.,N=pasosT;vec3 c=vec3(0.),n=vec3(0.,0.,1.),em=vec3(0.);
for(float i=0.;i<72.;i++){
 if(i>=N||x>=fin)break;
 if(x>L*14.&&L<.15)L*=2.;
 vec2 P=anc.xy+De*x,ce=floor(P/L),b=(ce+step(0.,De))*L,w=(b-anc.xy)/(De+vec2(1e-7));float sal=max(min(w.x,w.y),x)+L*.002;
 float z0=oz+sl*x+x*x/${curva},z1=oz+sl*sal+sal*sal/${curva};
 if(min(z0,z1)<.046){
  vec2 cc=(ce+.5)*L,g=grados((cc-anc.xy)/vec2(anc.z,1.));vec3 fo=foto(g),ti=tipo(g,fo);
  float h=az(ce+L*311.),h2=az(ce*1.7+31.),gr=L/.02,le=length((cc-anc.xy)/vec2(anc.z,1.));vec2 cb=mod(ce,5.);
  bool calle=gr<1.5&&(cb.x<.5||cb.y<.5),verde=true;
  // Alrededor del ojo queda libre: si no, habría una pared en la cara.
  if(ti.z>.5||le<.045)verde=false;
  else if(ti.x>.4&&!calle&&h2>.2){
   H=h<.80?.0035+.006*h:h<.955?.010+.012*h2:.018+.026*h2;H=min(H,.010+le*.09);if(gr>1.5)H*=.85;
   bool pared=z0<H;
   if(pared||z1<H){
    float t=pared?x:mix(x,sal,clamp((z0-H)/max(z0-z1,1e-6),0.,1.));vec2 pp=anc.xy+De*t;float z=oz+sl*t+t*t/${curva};
    vec3 col=h2<.45?vec3(.80,.76,.68):h2<.65?vec3(.70,.54,.42):h2<.85?vec3(.74,.74,.72):vec3(.60,.63,.66);
    if(pared){vec2 e=abs(pp-(ce+.5)*L);n=e.x>e.y?vec3(-sign(D.x),0.,0.):vec3(0.,-sign(D.y),0.);
     float al=(e.x>e.y?pp.y:pp.x)*1000./3.2,pi2=z*1000./3.,fi=1.-smoothstep(.0007,.0022,t*px);
     float ve=step(.28,fract(al))*step(fract(al),.68)*step(.32,fract(pi2))*step(fract(pi2),.78);
     col=mix(col,col*vec3(.42,.47,.55),ve*fi);
     // De noche, algunas ventanas prendidas (de lejos, su luz repartida en la pared).
     em=vec3(1.,.74,.38)*(1.-smoothstep(.1,.45,dia))*mix(.05,ve*step(.62,az(vec2(floor(al)+ce.y*3.,floor(pi2)+ce.x*7.)))*.85,fi);
     col*=.72+.28*smoothstep(0.,.006,z);}
    else{n=vec3(0.,0.,1.);col=mix(vec3(.52,.50,.48),vec3(.58,.33,.24),step(h,.38))*(.85+.3*az(ce+5.));}
    c=col;x=t;hit=1.;break;}
   verde=false;}
  if(verde&&ti.z<.5&&!(ti.x>.4&&calle)){
   vec3 C,R;
   if(arbol(ce,L,fo,ti,C,R)){
    float seco=seca(fo)*(1.-ti.y);
    vec3 V=vec3(De,sl)/R,O=(vec3(anc.xy,oz+x*x/${curva})-C)/R;
    float a=dot(V,V),bb=dot(O,V),di=bb*bb-a*(dot(O,O)-1.);
    if(di>0.){float t=(-bb-sqrt(di))/a;vec3 m=O+V*t;float bo=di/a,hj=smoothstep(.22,.78,(ru(m.xy*4.+h*90.)+ru(m.yz*4.+h*40.)+ru(m.zx*4.+h*20.))*.24+ru((m.xy+m.z*.7)*13.+h*60.)*.28);
     if(t>0.&&t<sg&&bo>.32*hj*(1.-smoothstep(.001,.004,t*px))){n=normalize(m*R.z/R+vec3(hj-.5,ru(m.xz*5.+h*50.)-.5,hj*.4)*.7);
      c=mix(mix(vec3(.24,.32,.13),vec3(.34,.39,.17),h2),vec3(.42,.40,.24),seco)*(.6+.55*hj)*(.65+.45*clamp(m.z+.4,0.,1.));x=t;hit=1.;break;}}
   }}
 }
 x=sal;}
if(hit<.5){
 if(sg>9e4)discard;
 x=sg;vec2 p=D*sg,g=grados(p),e=anc.xy+De*sg;vec3 fo=foto(g),ti=tipo(g,fo);float lu=dot(fo,vec3(.3,.55,.15)),pie=sg*px*max(1.,sg/oz);
 // Cada tamaño de detalle se apaga cuando ya no entra en un punto de la pantalla.
#define G(k) (ru(e*k)-.5)*(1.-smoothstep(.25,.9,pie*k))
 float gn=G(10.)*.5+G(50.)*.45+G(200.)*.45+G(1000.)*.5+G(5000.)*.5;
 vec3 ti2=fo/max(lu,.04);ti2=mix(vec3(dot(ti2,vec3(.333))),ti2,.6);float seco=seca(fo);
 vec2 lt=floor(e/.512);float lh=az(lt+3.),lf=1.-smoothstep(.2,.6,pie*2.);
 vec3 pasto=mix(mix(vec3(.25,.33,.12),vec3(.44,.42,.20),mix(.4,lh,lf)),ti2*mix(.30,.40,clamp(lu*3.,0.,1.)),.35),tierra=ti2*mix(.36,.55,clamp(lu*2.,0.,1.));
 c=mix(pasto,tierra,seco)*(1.+gn*.62);
 vec2 cb=mod(floor(e/.02),5.);float ca=max(1.-step(.5,cb.x),1.-step(.5,cb.y));
 vec3 vd=mix(vec3(.40,.39,.36),pasto,.55)*(1.+gn*.4);c=mix(c,mix(vd,vec3(.33,.33,.34)*(1.+gn*.25),ca*(1.-smoothstep(.2,1.,pie*16.))),smoothstep(.3,.6,ti.x));
 c=mix(c,vec3(.13,.17,.08)*(1.+gn),smoothstep(.3,.7,ti.y)*.85);
 // Sombra de los árboles, corrida para el lado contrario al Sol.
 float ag=smoothstep(.35,.6,ti.z),ls=claro*dia;
 if(x<.9&&ag<.5&&ti.y<.4&&(ti.x<.4||ca<.5)&&length(p)>.05){vec2 so2=sh*vec2(anc.z,1.);for(float k=0.;k<2.;k++){vec3 C,R;vec2 q2=e+so2*.004*k;if(arbol(floor(q2/.02),.02,fo,ti,C,R)){vec2 z=(e+so2*C.z-C.xy)/(R.xy*1.15);c*=1.-.5*ls*(1.-smoothstep(.6,1.15,length(z)+(ru(e*900.)-.5)*.5));}}}
 c*=luz*claro*max(sol.z,.25)*1.35+cielo*.62;
 if(ag>.01){float o1=G(200.)*.5+G(1000.)+G(50.)*.35,fr=pow(1.-clamp(-d.z,0.,1.),5.);vec3 re=mix(abajo,arriba,clamp(-d.z*1.5+o1*.25+.08,0.,.8));
  vec3 fon=(ti2*.10+vec3(.03,.07,.09))*mix(.15,1.,dia);float de=max(0.,dot(normalize(vec3(d.xy,-d.z)+vec3(o1*.12,o1*.09,0.)),sol));
  c=mix(c,mix(fon,re,.22+.7*fr)*(1.+o1*.22)+luz*claro*pow(de,90.)*.8,ag);}
}else c*=luz*claro*(max(dot(n,sol),0.)*1.05+.06)+cielo*(.42+.24*n.z)+em/max(c,vec3(.05));
c=mix(c,abajo,(1.-exp(-x/mix(11.,30.,smoothstep(.02,2.,oz))))*.97);
float a=1.-smoothstep(.6,${PAISAJE_KM.toFixed(1)},oz);o=vec4(c*a,a);}`;
/** Pasa el paisaje a la pantalla. `solo`: después de las nubes, lo que asoma sobre el horizonte. */
export const PASAR_F = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D C;uniform vec3 f,r,s;uniform float solo;out vec4 o;void main(){o=texture(C,u);if(solo>.5){vec3 d=normalize(f+r*(u.x*2.-1.)+s*(u.y*2.-1.));o*=smoothstep(-.012,-.002,d.z);}}`;
