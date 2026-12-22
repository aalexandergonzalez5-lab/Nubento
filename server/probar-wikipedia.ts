/** Prueba manual de las fuentes de Nubi: NASA y AEMET primero, y después Wikipedia con cinco preguntas, de a una y con pausa. La usa deploy/wikipedia.sh. */
import { createEnciclopedia } from './enciclopedia.ts';
import { createFuentes } from './fuentes.ts';

const f = createFuentes(fetch);
console.log('== NASA y AEMET (ya andan solas)\n');
for (const q of ['¿Qué es un agujero negro?', '¿Qué es la niebla?']) {
  const h = await f.explicar(q);
  console.log(`» ${q}\n  ${h ? `${h.titulo} · ${h.link.url}\n  ${h.texto}` : 'Sin resultado'}\n`);
}
console.log('== Wikipedia\n');
let estado = 0;
const e = createEnciclopedia(async (u, o) => {
  const r = await fetch(u, o);
  estado = r.status;
  return r;
});
for (const q of ['¿Qué es la zona de convergencia intertropical?', '¿Cómo se forma un huracán?', '¿Qué es un eclipse solar?', '¿Cuántas lunas tiene Saturno?', '¿Qué es el bitcoin?']) {
  const h = await e(q);
  console.log(`» ${q}\n  ${h ? `${h.titulo} · ${h.url}\n  ${h.texto}` : `Sin resultado (Wikipedia respondió ${estado || 'nada'})`}\n`);
  if (estado === 429 || !estado) process.exit(1);
  await new Promise((r) => setTimeout(r, 5000));
}
