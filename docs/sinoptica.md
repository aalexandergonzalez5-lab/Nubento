# Carta sinóptica

Botón «Frentes» del inicio y pestaña «Sinóptica» del mapa: frentes, centros de alta y baja, isobaras y corriente en chorro
arriba del satélite. La barra de tiempo sigue hasta 48 h adelante; en esas horas no hay satélite y dice «pronóstico».

## Por qué hace falta un modelo

El satélite ve nubes. La presión y las masas de aire no se ven en la imagen, así que salen del ECMWF IFS (0,25°, corridas de
00 y 12 UTC, CC BY 4.0, la misma copia abierta de `docs/fuentes-modelos.md`): `msl`, `sp`, `t`, `q`, `u` y `v` a 850 hPa, `u` y
`v` a 250 hPa, cada 3 h hasta 72 h. Entre dos pasos se interpola hora por hora. Son ~3 MB por paso y ~20 s de procesador por
corrida, en un proceso aparte con prioridad baja (`server/providers/sinoptica/`).

El satélite se usa para contrastar: en la carta de la hora actual, cada frente dice qué parte de su largo tiene nubes de −20 °C
o menos a unos 150 km (`conNubes`). No mueve el frente ni lo saca.

## Cómo se marca un frente

La idea es la de Hewson (1998) y Berry, Reeder y Jakob (2011): en la temperatura potencial de bulbo húmedo a 850 hPa, el
parámetro térmico del frente, TFP = −∇|∇θw| · ∇θw/|∇θw|, es máximo en el borde cálido de la franja donde cambia el aire. La
línea va por ese máximo.

Criterio de Nubento, elegido mirando cartas de diciembre de 2026 (no está comparado con cartas oficiales):

- θw suavizada ~120 km; TFP de 0,9 × 10⁻¹¹ K/m² o más y un cambio de 1,5 K cada 100 km o más en los 320 km de atrás;
- 500 km de largo o más, sin rulos, y presente en al menos dos de las cuatro horas vecinas;
- tipo según el viento a 850 hPa perpendicular a la línea: 2 m/s o más del lado frío, frente frío; 2 m/s o más del lado cálido,
  frente cálido; en el medio, estacionario. No se distinguen los ocluidos;
- no se marca donde la presión del suelo es menor a 890 hPa, ni si atrás está la cordillera: ahí el nivel queda bajo tierra.

Los centros son el valor más alto o más bajo en ~550 km a la redonda, separado 1,5 hPa o más de lo que lo rodea. Isobaras cada
4 hPa. Chorro: 40, 55 y 70 m/s a 250 hPa.

Es un análisis automático y no oficial, y la página lo dice.
