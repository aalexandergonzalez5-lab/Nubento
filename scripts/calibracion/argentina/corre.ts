import {readFileSync,writeFileSync,existsSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const R='./rep/',M=(process.env.DATOS ?? './');
const {SatStorms}=await import(R+'server/providers/goes/tormentas.ts'),{SatTops}=await import(R+'server/providers/goes/topes.ts'),{crearPeligros}=await import(R+'server/peligros.ts');
const {derive}=await import(R+'server/providers/modelos/fuentes.ts'),{N,NI,cellOf}=await import(R+'server/providers/modelos/region.ts');
const {lluviaDe}=await import(R+'server/providers/lluvia/calculo.ts'),{rrValue}=await import(R+'shared/lluvia.ts'),{SatRain}=await import(R+'server/providers/lluvia/index.ts'),{SAT_GRID:g}=await import(R+'shared/satelite.ts');
const {nivelesAt}=await import(R+'server/providers/gfs/index.ts');
const P=[1000,925,850,700,600,500,400,300,250],W=Number(process.argv[2]),K=Number(process.argv[3]),out:any[]=[],t0=Date.now();
for(const e of JSON.parse(readFileSync(M+'sel.json','utf8'))){
 const [A0,B0]=[+(process.env.A??0),+(process.env.B??9999)];if(e.i<A0||e.i>=B0||e.i%K!==W||!existsSync(M+`b/${e.i}.json`)||!existsSync(M+`k/${e.i}.bin`))continue;
 const raw=readFileSync(M+`b/${e.i}.ir`),n=g.W*g.H,irs=[0,1,2,3].map(k=>new Uint8Array(raw.buffer,raw.byteOffset+k*n,n));
 const fb=readFileSync(M+`b/${e.i}.fl`),fa=new Float64Array(new Uint8Array(fb).buffer),fl:any[]=[];for(let i=0;i<fa.length;i+=3)fl.push({lon:fa[i],lat:fa[i+1],t:fa[i+2]*1000,energyFj:1});fl.sort((a,b)=>a.t-b.t);
 const ts:number[]=JSON.parse(readFileSync(M+`b/${e.i}.json`,'utf8')).map((x:number)=>x*1000),OFF=7.5*60000;
 const fr=ts.map((t,k)=>({id:String(k),time:new Date(t-OFF).toISOString()}));
 const env=new Float32Array(new Uint8Array(readFileSync(M+`k/${e.i}.bin`)).buffer),F=(k:number)=>env.slice(k*N,(k+1)*N),mapa=(o:number)=>new Map(P.map((p,i)=>[p,F(10+o*9+i)]));
 const z=mapa(0),t=mapa(1),q=mapa(2),u=mapa(3),v=mapa(4),nada=new Float32Array(N);
 const f=derive({cape:F(0),gust:nada,precip:nada,ground:F(1),u10:F(2),v10:F(3),pwat:F(4),t2:F(5),w2:F(6)},z,t,q,u,v,null);
 const iso:any={run:'r'+e.i,valid:'v',west:-80,north:-15,step:.25,ni:NI,nj:N/NI,ttrop:F(7),htrop:F(8),hm20:F(9),u250:u.get(250),v250:v.get(250)};
 const sat={frames:()=>({frames:fr}),newest:()=>'3',irFrame:(id:string)=>({time:Date.parse(fr[+id].time),ir:irs[+id]})};
 const entre=(a:number,b:number)=>fl.filter(x=>x.t>=a&&x.t<b);
 const tops=new SatTops(sat as never,()=>iso,{flashesBetween:entre} as never);
 // la lluvia de Nubento en esta imagen
 const T=ts[3],ry=new Float32Array(entre(T-20*60000,T).flatMap(x=>[x.lon,x.lat,(T-x.t)/60000])),ll=lluviaDe(irs[3],irs[2],ry);
 const rain=Object.assign(Object.create(SatRain.prototype),{at:()=>'x',grid:()=>ll,factor:()=>1,acc:null});
 const dia=(lon:number,lat:number)=>{const c=cellOf(lon,lat);if(c<0)return null;const x=(a:any)=>a&&Number.isFinite(a[c])?a[c]:null,cape=x(f.cape),sh=x(f.shear);
  return {date:'x',cape,ship:x(f.ship),shipDia:x(f.ship),shear:sh,shearStorm:(cape??0)>=1000?sh:0,fzl:x(f.fzl),windex:(cape??0)>=500?x(f.windex):null,pwat:x(f.pwat),lr75:x(f.lr75),rota:x(f.rota),rotaDia:x(f.rota),t2:x(f.t2),precip:null,gust:null}};
 const viento=(lon:number,lat:number)=>{const c=cellOf(lon,lat);if(c<0)return null;const o=Object.fromEntries(Object.entries(f.viento).map(([k,a]:any)=>[k,a[c]]));return Number.isFinite(o.mu)?o:null};
 const ms={point:(lon:number,lat:number)=>({models:[{days:[dia(lon,lat)].filter(Boolean)}]}),viento};
 const pel=crearPeligros({modelos:()=>ms as never,gfs:()=>iso,topes:tops,cuadros:()=>fr,lluvia:(a:number,b:number,t:number)=>rain.nucleo(a,b,t)} as never);
 const st=new SatStorms(sat as never,{tops:(id:string)=>tops.get(id),flashesBetween:entre,longFlashes:()=>null,dsi:()=>null,peligros:(s:any,k:number,tt:number,r:number)=>pel.de(s,k,tt,r)} as never);
 for(const id of ['1','2'])st.get(id);
 const x=st.get('3');for(const s of x.storms)for(const p of (s.partes??[s])){const n=nivelesAt(iso,p.lon,p.lat);
  out.push({sc:e.i,p:{...p,hull:undefined,zonas:undefined},d:dia(p.lon,p.lat),v:viento(p.lon,p.lat),n:{trop:n.hTrop/1000},l:p.big?null:rain.nucleo(p.lon,p.lat,T),nube:s.areaKm2});}
}
writeFileSync(M+`o${process.env.A??0}_${W}.json`,JSON.stringify(out));console.log(W,out.length,Date.now()-t0,'ms');process.exit()
