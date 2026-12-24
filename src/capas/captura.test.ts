import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entreHoras, fmtTimes, reparto, suave, videoFrames, zoomMinimo } from './captura.ts';
import { parseLink } from './enlace.ts';

test('video: solo cuadros con dato en todos los paneles; si son muchos, salteados parejo', () => {
  assert.deepEqual(videoFrames(6, (i) => i >= 2 && i !== 4), [2, 3, 5]);
  assert.deepEqual(videoFrames(21, () => true, 3), [0, 10, 20]);
});

test('video: si casi ninguno está completo, igual sale con los que haya', () => {
  assert.deepEqual(videoFrames(3, (i) => i === 0), [0, 1, 2]);
});

test('link compartido: se lee, y los de antes (con un producto que ya no está) también', () => {
  assert.deepEqual(parseLink('#r=-34.600,-58.400,7.2,lluvia'), { lat: -34.6, lng: -58.4, zoom: 7.2, product: 'lluvia' });
  assert.equal(parseLink('#r=-34.600,-58.400,7.2,colmax')!.product, 'colmax');
  assert.equal(parseLink('#r=-134,-58,7,lluvia'), null);
});

test('captura: los mapas divididos se reparten según el formato', () => {
  assert.deepEqual(reparto(2, 1920, 1080), [{ x: 0, y: 0, w: 960, h: 1080 }, { x: 960, y: 0, w: 960, h: 1080 }]);
  assert.deepEqual(reparto(2, 1080, 1920)[1], { x: 0, y: 960, w: 1080, h: 960 });
  assert.deepEqual(reparto(4, 1080, 1080)[3], { x: 540, y: 540, w: 540, h: 540 });
});

test('captura: la hora va en la de Argentina y en UTC, y el fundido empieza y termina quieto', () => {
  assert.match(fmtTimes(Date.parse('2026-12-23T00:50:00Z')), /22\/12\/26, 21:50 · 00:50 UTC/);
  assert.equal(fmtTimes(null), '');
  assert.deepEqual([suave(0), suave(0.5), suave(1)], [0, 0.5, 1]);
  assert.ok(suave(0.1) < 0.1);
});

test('GIF: los cuadros hechos por separado y pegados dan un archivo válido', async () => {
  const { cuadroGif } = await import('./gif-cuadro.ts'), lib = ((await import('gifenc')) as unknown as { default: Parameters<typeof cuadroGif>[0] }).default;
  const px = (c: number) => { const d = new Uint8ClampedArray(8 * 6 * 4); for (let i = 0; i < d.length; i += 4) d.set([c, i % 256, 0, 255], i); return d; };
  const a = cuadroGif(lib, px(200), 8, 6, 100, true), b = cuadroGif(lib, px(10), 8, 6, 250, false);
  assert.equal(new TextDecoder().decode(a.slice(0, 6)), 'GIF89a');
  assert.deepEqual([a[6], a[8]], [8, 6]);
  // El segundo empieza con su control (cuánto dura), sin repetir el encabezado.
  assert.deepEqual([...b.slice(0, 6)], [0x21, 0xf9, 4, b[3], 25, 0]);
});

test('video: desde y hasta qué hora; si no quedan dos imágenes, van todas', () => {
  const h = (i: number) => i * 10;
  assert.deepEqual(entreHoras(7, h, null, null), [0, 6]);
  assert.deepEqual(entreHoras(7, h, 20, 45), [2, 4]);
  assert.deepEqual(entreHoras(7, h, 15, null), [2, 6]);
  assert.deepEqual(entreHoras(7, h, 200, 300), [0, 6]);
  assert.deepEqual(entreHoras(7, h, 30, 30), [0, 6]);
});

test('video: al alejarse no se ve el borde de la imagen del satélite', () => {
  // A 4,4° del borde este: a ese zoom, medio ancho (270 px) entra justo.
  const z = zoomMinimo([-51.4, -32.4], 540, 430, 530);
  assert.ok(Math.abs((270 / (512 * 2 ** z)) * 360 - 4.4) < 0.01, String(z));
  // En el medio de la zona se puede alejar mucho más.
  assert.ok(zoomMinimo([-61, -36], 540, 430, 530) < z - 1);
});
