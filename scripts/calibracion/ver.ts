import {readFileSync,writeFileSync} from 'node:fs';
const {peligrosDe,claseDe,gradosVivos}=await import('../../shared/peligros.ts');
const S=(process.env.DATOS ?? './');
for(const [f,o] of [['mr/u.json','n0'],['dump-d5.json','n5'],['dump-d6.json','n6']]){
 const R=JSON.parse(readFileSync(S+f,'utf8'));
 writeFileSync(S+`mr/${o}.json`,JSON.stringify(R.map((r:any)=>{const s=r.p,v=s.pel,l=r.l??(v.intensa?.mmh!=null?{mmh:v.intensa.mmh,media:v.intensa.mmh*.6,ancho:12.7,h1:null}:null);
  const p=peligrosDe(s,r.d,v.altura,null,{viento:r.v,lluvia:l,trop:r.n?.trop??(v.sobre!=null&&v.altura!=null?v.altura-v.sobre:null)});const c=claseDe(s,p);return{c0:claseDe(s,v),c,g:gradosVivos(p,c,!!s.jump),p,o:v,lon:s.lon,lat:s.lat,sg:s.signals.length,mesh:r.mesh,rg:r.rotg,qpe:r.qpe}})));
}
