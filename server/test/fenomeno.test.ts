import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fenomenoDe } from '../../src/warnings/fenomeno.ts';

test('Fenómeno de cada alerta, con los nombres reales de cada organismo', () => {
  const casos: Record<string, string[]> = {
    tormenta: ['Tormentas', 'TORMENTAS FUERTES', 'Tormentas muy fuertes y severas', 'Probables Tormentas Eléctricas', 'Prob. Nubes Convectivas Tornádicas', 'Tempestade'],
    lluvia: ['Lluvias', 'Precipitaciones Moderadas', 'Chuvas Intensas', 'Acumulado de Chuva'],
    viento: ['Viento', 'Viento Zonda', 'Viento Moderado', 'Vendaval'],
    temperatura: ['Altas Temperaturas Extremas', 'Onda de Calor', 'Geada', 'Frío extremo'],
    nieve: ['Nevadas', 'Nieve'],
    otros: ['Baixa Umidade', 'Nevoeiro', 'Niebla'],
  };
  for (const [f, xs] of Object.entries(casos)) for (const x of xs) assert.equal(fenomenoDe(x), f, x);
});
