# Lluvia estimada por satélite

**Fuente**: NOAA, *Enterprise Rain Rate*, producto combinado instantáneo (`BLEND/RainRate-Blend-INST`), datos abiertos en
`noaa-enterprise-rainrate-pds` (AWS, sin clave). Un archivo NetCDF de ~5 MB cada 10 min, con ~10–16 min de demora y una
grilla de 0,02° (~2 km). Reemplaza al producto viejo del GOES-R (RRQPE), que NOAA retiró.

**Qué hace Nubento** (`server/providers/lluvia/`)

- Recorta la región, pasa cada celda a un código de un byte (0 sin dato, 1 no llueve, 2–255 escala logarítmica de 0,1 a
  500) y guarda 24 h en disco. La primera vez baja ~700 MB de fondo; después, un archivo cada 10 min.
- Acumulado de 1, 3 y 24 h: suma de las imágenes, cada una vale por 10 min. Si faltan imágenes se dice el porcentaje; una
  celda con menos del 80 % queda sin dato.
- Sirve teselas PNG en gris: cada gris es el código. De lejos, cada píxel muestra lo máximo de su zona para que una
  tormenta chica no desaparezca. El color se pone en el navegador (`src/capas/pintar.ts`).

**Ajuste con pluviómetros** (`ajuste.ts`)

El 22/12/2026, con un sistema grande sobre Santa Fe y Entre Ríos, la suma de 24 h del satélite dio unas 15 veces lo medido
en 214 estaciones oficiales (Salto: 0,2 mm medidos y 364 estimados; Santa Fe: 40 a 48 medidos y 410). Las unidades y la suma
están bien: es el producto. Por eso el acumulado se multiplica por la proporción medido/estimado de las estaciones
de alrededor (peso gaussiano, 200 km; donde no hay, la proporción de toda la región).

Prueba dejando afuera cada estación y estimándola con las demás (24 h, 214 estaciones, **un solo día**):

| | error medio (mm) | en las que llovió | correlación |
|---|---|---|---|
| satélite sin ajustar | 47,2 | 110,7 | 0,58 |
| satélite ajustado, 200 km | 3,1 | 8,2 | 0,60 |
| solo estaciones (mejor de 25, 50 y 100 km) | 3,6 | 9,2 | 0,46 |
| decir siempre 0 | 3,2 | 12,4 | |

O sea: ajustado ayuda donde llueve, pero sigue siendo grueso. Hay que repetirlo con más días.

- Hacen falta 60 estaciones y el 80 % de las imágenes del día; si no, el acumulado no se muestra (nunca sin ajustar).
- 1 y 3 h usan la proporción de 24 h. No hay estaciones con ese dato en Chile ni en buena parte de Brasil: ahí es más incierto.
- La lluvia del momento no se ajusta: se muestra en palabras, y si en la zona viene exagerando se avisa. Para que una
  notificación diga «lluvia fuerte» se usa el valor ajustado.

**Límites** (se dicen en la web)

- Es una estimación a partir de las nubes, no una medición. Puede errar la cantidad y correrse unos km.
- Suele quedarse corta con nubes bajas y cálidas, y marcar lluvia debajo de nubes altas que no llueven.
- No dice nada de granizo ni de viento: para eso están las señales de tormenta (topes, U/V fría, salto de rayos).
