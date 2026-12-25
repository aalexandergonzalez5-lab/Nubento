# Incendios y sequía, Agro, y Antes y ahora

## Antes y ahora (Climatología)
- `server/providers/historia-clima.ts`. Lluvia mensual PREC/L (Chen y otros, 2002) y temperatura mensual GHCN_CAMS (Fan y van den Dool, 2008), NOAA CPC, cada 0,5°, desde enero de 1950. Dominio público.
- La primera vez baja unos 230 MB de lluvia por partes y un archivo de 75 MB de temperatura; tarda un par de minutos. Queda en `clima/historia.bin` (30 MB). Después, una vez por mes, los últimos 14 meses.
- Lo normal es 1991-2020. Niño y Niña: índice RONI ≥ 0,5 o ≤ −0,5 en el trimestre de esa estación del año. Hay señal si coinciden 6 de cada 10 años (criterio de Nubento).
- GHCN_CAMS no corrige cambios de estaciones. En la montaña hay saltos de hasta 4 °C que no son del clima: `confiable()` los detecta (8 años contra los 8 anteriores, 0,9 °C) y corta o no muestra. Se descartó GHCN-Daily por los huecos.

## Seguimiento diario (`server/providers/campo/`)
- 120 días para atrás: ECMWF de las 00 UTC de cada día, pasos 9, 15, 18 y 24 h, de la copia de Google Cloud. Se guarda en `campo/estado.bin` (25 MB) y cada día suma uno.
- 7 días para adelante: ECMWF, GFS e ICON (5 días) cada 3 h. Una corrida por día, en un proceso aparte de prioridad baja.

## Peligro de incendio
- FWI canadiense (Van Wagner, 1987), con el largo del día del sur (Lawson y Armitage, 2008). Probado contra la tabla de Van Wagner y Pickett (1985).
- Mediodía solar: promedio de las 12 y las 15 h de Argentina. Niveles EFFIS: 5,2, 11,2, 21,3, 38, 50 y 70. No se pinta donde llueven menos de 100 mm por año: casi no hay qué quemar.
- Regla 30-30-30 para las horas. Giro del viento: 90° o más en 6 h con 20 km/h o más, en dos modelos o más (criterio de Nubento).
- Humo: solo el viento a 10 m del ECMWF, 12 h. No calcula cuánto humo hay ni a qué altura sube.

## Agro
- Balance de agua de FAO 56: Hargreaves para la evapotranspiración, coeficientes, raíces y etapas de sus tablas. La lluvia calculada se corrige con la medida por estaciones en 90 días (factor de 0,5 a 2). Arranca hace 120 días con 60 % de agua.
- Las fechas de siembra y los períodos críticos son aproximados. El dato es para un cuadro de 25 km, no para un lote.
- Pulverizar: Delta T de 2 a 8, viento a 2 m de 4 a 15 km/h, sin lluvia. Cosechar: humedad de 60 % o menos (criterio de Nubento). ITH de Thom (1959) con cortes 75, 79 y 84. Hoja mojada: horas con 90 % o más de humedad, o lluvia.
