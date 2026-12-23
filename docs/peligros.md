# Tiempo severo: qué puede traer cada tormenta

Botones **Severo** del mapa: granizo (con tamaño posible), ráfagas, lluvia intensa, supercelda y altura del tope. Se ve uno a la vez (para comparar, pantalla dividida): lo más fuerte de la tormenta es un polígono rayado con el color de la probabilidad, y la línea de hacia dónde va toma ese color, con el texto arriba. Código: `shared/peligros.ts` (el cálculo), `server/peligros.ts`, `server/providers/goes/zona.ts` (los polígonos) y `src/capas/peligro-layer.ts`.

**El polígono:** desde cada tope que sobresale (o el punto más frío) se junta la nube pegada que está hasta 5 °C menos fría, a 15 km o menos; los que se tocan van en uno. Es dónde está el núcleo, no granizo medido. Se puede sumar lluvia y rayos encima.

**Es un criterio propio de Nubento.** Granizo, supercelda y lluvia intensa se ajustaron contra el radar ([calibracion-tormentas.md](calibracion-tormentas.md)) y las ráfagas, contra estaciones ([rafagas.md](rafagas.md)); falta comparar con daños denunciados acá. El satélite no ve el granizo, la rotación ni el viento en el suelo. Por eso se dice en palabras (muy baja, baja, media, alta), nunca con porcentaje.

## Qué junta

| De la tormenta (GOES-19, observado) | De los modelos (ECMWF, GFS e ICON, pronóstico de hoy ahí) |
|---|---|
| Topes que sobresalen (Bedka 2010) y cuánto | SHIP, índice de granizo del SPC |
| U/V fría | CAPE y cortante 0–6 km |
| Salto de rayos (Schultz 2009) | WINDEX, ráfaga de tormenta |
| Si el tope se enfría o se calienta, y la velocidad | Enfriamiento del aire entre 700 y 500 hPa, giro del viento |

- **Cada peligro tiene su cuenta**, con pesos ajustados: granizo, supercelda y lluvia intensa en [calibracion-tormentas.md](calibracion-tormentas.md). Lo que falta va con el valor del medio.
- **«Alta» de granizo y de supercelda** pide un tope que sobresale o la U/V fría, y «media», eso o 5 rayos por minuto: el aire solo no alcanza. Un sistema enorme no pasa de «baja» en supercelda, y sin modelos no se dice nada.
- **Tamaño en palabras:** por el medio del rango en cm. «Muy grande» solo con probabilidad alta y 4 cm o más como lo más común.
- **Actividad eléctrica:** para el nombre de la tormenta, desde 15 rayos por minuto suma un punto y desde 40 suma dos (en un sistema enorme, cuatro veces más, porque junta muchas tormentas).
- **Cuatro nombres** (`claseDe`): tormenta, fuerte, muy fuerte y severa. Cada señal del tope, los rayos y un tope 10 °C más frío que el yunque suman puntos: 1 fuerte, 2 muy fuerte, 4 con dos señales severa. Con rayos solos, sin señales del tope, es «tormenta», y «fuerte» desde 40 por minuto. También es severa con probabilidad alta de granizo grande, ráfagas o supercelda.
- **Lo que está pasando se suma al riesgo de hoy** (`server/nucleos.ts`): un sistema enorme se abre en sus celdas de rayos, cada una con los topes que tiene a 30 km o menos y el ambiente de los modelos en ese lugar. Se proyecta 90 minutos y solo donde tiene chances de llegar (docs/seguimiento.md). Baja un escalón si faltan más de 45 minutos y otro si no es seguro que llegue. Una tormenta común no pasa de «bajo» y una fuerte, de «medio». En el mapa y en cada lugar vale lo más probable entre eso y los modelos.
- **Altura del tope:** temperatura del tope más frío contra la isoterma de −20 °C y la tropopausa del GFS; por encima de la tropopausa, 1 km más cada 8 °C.
- **Lila:** topes que sobresalen de las 2 horas anteriores: por dónde pasó lo más fuerte. No es granizo medido.

La hora de llegada es la de la parte con rayos, no la del borde de la nube. Una nube de 1500 km² o más junta tormentas muy distintas: a cada lugar se le nombra la celda que le llega. Si ninguna fuerte pasa por ahí, es «tormenta» (antes decía «fuerte» como mínimo: el 23/12/2026 el AMBA recibió ese aviso con lluvia débil y rayos, bajo el borde de un sistema con lo severo en Santa Fe).

Las notificaciones van en texto corrido, sin foto y con los riesgos primero: cerradas muestran un solo renglón. Dicen solo la probabilidad de granizo y de ráfagas (desde «media»), sin tamaños ni valores: el detalle está en la web.

## Todo lo demás que se suma (`server/evidencia.ts`)

**Regla: solo suma, nunca resta.** Sin estación, sin dato o con la estación tranquila, la tormenta queda como estaba.

| Qué | Cuándo | Qué hace |
|---|---|---|
| Ráfaga medida | 74 km/h o más / 93 o más (NWS), de hace 45 min o menos | ráfagas «media» / «alta»; al menos «fuerte» / «severa» |
| Granizo que informa una estación del SMN o un aeropuerto | chico (`GS`) / granizo (`GR`), de hace 80 min o menos | granizo «media» / «alta»; al menos «fuerte» / «muy fuerte» |
| Bajón de temperatura | 7 °C o más en 75 min | un escalón para ráfagas, hasta «media» |
| Lluvia medida | 30 mm o más en 1 h | se nombra |
| Aire de alrededor | 2 estaciones o más a 120 km, sin lluvia: la mediana de θe supera al modelo en 5 K o más | sube un poco la de granizo |
| Último globo | a 250 km, de hace 9 h o menos, con 1000 J/kg y 1,5 veces el CAPE del modelo | lo mismo (no se suma dos veces) |
| ACP del SMN | vigente donde está la tormenta | nada: se nombra en la ficha, de referencia. Desde el 23/12/2026 no cambia ninguna probabilidad |
| Frente cerca | a 150 km o menos | se nombra |

La estación cuenta si está a 10 km de la nube (15 de la celda activa), donde está la tormenta ahora o donde estaba cuando se
midió. La tormenta tiene que tener rayos. Distancias, tiempos y puntos: criterio de Nubento, sin comparar con daños denunciados.
En la ficha va como «Medido abajo», sin valores.

## Cada núcleo por separado (`server/providers/goes/partes.ts`)

El 23/12/2026 un sistema de 850.000 km² tapaba Entre Ríos y Santa Fe y salía como una sola tormenta, con el nombre de su punto más frío (Federación). En Santa Fe caía granizo y no se nombraba, aunque los datos estaban: núcleos de hasta 62 rayos por minuto y topes 7 a 12 °C más fríos que el yunque. Desde entonces:

- Una nube con dos zonas de rayos o más se abre en **núcleos** (hasta 25). Cada uno tiene su lugar, su ficha, su polígono, sus topes (a 30 km o menos), su salto de rayos (desde 10 por minuto) y su enfriamiento.
- **Los topes que sobresalen duran poco:** si ahora no se ve ninguno, vale el de los últimos 20 minutos, corrido con el movimiento del núcleo. Si se repiten en tres imágenes, la ficha lo dice: la corriente se mantiene.
- Un tope lejos de toda zona con rayos es un núcleo aparte. Las notificaciones usan las mismas señales.

## Tamaño estimado en cm (`piedraDe`)

Solo en la ficha, con «est.»; nunca en avisos ni en el mapa. Es lo más común en tormentas parecidas, según el radar; entre 0,5 y 6 cm, de a medio centímetro. **El satélite no ve el granizo:** es un orden de magnitud, no una medición.

## Cuentas propias de cada núcleo

Los modelos GFS y ECMWF guardan, paso a paso de las primeras 36 h (`CLAVES_VIENTO`), el viento medio 0–6 km, la cortante de Bunkers, el viento en 500 hPa, la helicidad 0–3 km del hemisferio sur y el WINDEX. Cada núcleo usa el de su hora (`ModelStore.viento`). Lo que falta no baja nada.

| Qué | Cuenta | De dónde |
|---|---|---|
| **Desvío** (supercelda) | Se corre 5 a 16 m/s a la izquierda del viento medio, y 5 m/s más a la izquierda que el resto de los núcleos del sistema. Se nombra en la ficha; no suma, porque contra el radar no mejoró nada | [Bunkers y otros 2000](https://www.weather.gov/media/unr/soo/scm/BKZTW00.pdf): 7,5 m/s con 4,1 de error; para las que van a la izquierda usan los mismos números. Comparar con los vecinos es de Nubento: sin eso, el 45 % de los núcleos «se desviaba» porque se corría todo el sistema |
| **Rayos según el viento** | La ficha dice «muchos rayos» desde 10 rayos/min con 40 nudos de cortante o más, desde 40 con 10 nudos o menos; en el medio, proporcional | [Cintineo y otros 2018](https://cimss.ssec.wisc.edu/severe_conv/training/waf-d-17-0099.1.pdf) (ProbSevere). Usan una red de tierra, que ve más rayos que el GLM |
| **Helicidad 0–3 km** | Con 150 m²/s² o más se nombra; en la cuenta entra por el índice de supercelda | Criterio de Nubento |
| **Ráfaga** de cada tormenta | Altura de la nube, rayos, WINDEX y viento 0–6 km, con pesos ajustados a tormentas argentinas; nunca menos que lo medido | [rafagas.md](rafagas.md) |
| **Corriente** de la ficha | La mayor entre una parte de √(2·CAPE) (25 a 45 %, según las señales) y lo que el tope pasa de largo (0,02 1/s × ΔT / 8 K por km) | Criterio de Nubento |

- **Probabilidad de ráfagas:** sale de la misma cuenta que los km/h (cortes en 55, 75 y 90). Un bajón de temperatura medido la sube un escalón, hasta «media»; una ráfaga medida o un aviso del SMN, según lo de arriba.

## Lluvia intensa

Junta la lluvia que estima el satélite a 30 km del núcleo (corregida con las estaciones) con lo que se ve de la tormenta.

- **Lo que dejaría** en un lugar = lluvia media de la zona de 10 mm/h o más × lo que tarda en pasar (ancho ÷ velocidad), hasta 2 h: la cuenta de Doswell y otros 1996. Sin movimiento conocido no se calcula.
- **Probabilidad:** pesan qué tan lento va, la lluvia del satélite, el ancho de esa zona, la altura del tope y los rayos. Con 40 mm ya sumados en la última hora es al menos «media»; con 30 mm medidos por una estación, «alta».
- **Límite:** la estimación del satélite casi nunca pasa de 40 mm/h. No dice si un lugar se inunda: depende del suelo y los desagües.
- Se suma a «Lluvia fuerte» de hoy en el inicio y en el mapa de riesgo. No genera notificaciones.

## Falta

Comparar con denuncias de granizo, viento e inundaciones (reportes de vecinos, SMN) y ajustar los pesos con tormentas de acá.
