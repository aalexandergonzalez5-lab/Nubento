# Tiempo severo: qué puede traer cada tormenta

Botones **Severo** del mapa: granizo (con tamaño posible), ráfagas, lluvia intensa, supercelda, tornado y altura del tope. Se ve uno a la vez (para comparar, pantalla dividida): lo más fuerte de la tormenta es un polígono rayado con el color de la probabilidad, y la línea de hacia dónde va toma ese color, con el texto arriba. Código: `shared/peligros.ts` (el cálculo), `server/peligros.ts`, `server/providers/goes/zona.ts` (los polígonos) y `src/capas/peligro-layer.ts`.

**El polígono:** desde cada tope que sobresale (o el punto más frío) se junta la nube pegada que está hasta 5 °C menos fría, a 15 km o menos; los que se tocan van en uno. Es dónde está el núcleo, no granizo medido. Se puede sumar lluvia y rayos encima.

**Es un criterio propio de Nubento y todavía no está comparado con granizo ni viento denunciados.** El satélite no ve el granizo, la rotación ni el viento en el suelo. Por eso se dice en palabras (muy baja, baja, media, alta), nunca con porcentaje.

## Qué junta

| De la tormenta (GOES-19, observado) | De los modelos (ECMWF, GFS e ICON, pronóstico de hoy ahí) |
|---|---|
| Topes que sobresalen (Bedka 2010) y cuánto | SHIP, índice de granizo del SPC |
| U/V fría | CAPE y cortante 0–6 km |
| Salto de rayos (Schultz 2009) | WINDEX, ráfaga de tormenta |
| Si el tope se enfría o se calienta, y la velocidad | Altura de la isoterma de 0 °C |

- Se suman puntos de cada columna. **Sin ninguna señal en la tormenta no pasa de «baja»**, aunque el ambiente sea muy bueno.
- **Granizo «alta»** pide tres puntos de la tormenta: con dos, en un día de mucho ambiente, la juntaba casi cualquiera.
- **Tamaño del granizo:** «5 cm o más» con SHIP de 1,5 o más y al menos dos puntos de la tormenta, o SHIP de 1 o más con ambiente de supercelda, una señal y cuatro puntos; «2 a 5 cm» con SHIP desde 0,5 y alguna señal; si no, «menos de 2 cm».
- **Supercelda:** hace falta el ambiente (cortante de 20 m/s con energía). Un sistema enorme no pasa de «baja».
- **Tornado** (solo en su mapa, nunca en avisos ni en Nubi)**:** qué tan favorable es el ambiente (índice de `docs/tornados.md`, sin pasar de «favorable»), nunca más que la supercelda. El satélite no ve tornados. En el mapa se escribe solo desde «favorable».
- **Actividad eléctrica:** para el nombre de la tormenta, desde 15 rayos por minuto suma un punto y desde 40 suma dos (en un sistema enorme, cuatro veces más, porque junta muchas tormentas).
- **Cuatro nombres** (`claseDe`): tormenta, fuerte, muy fuerte y severa. Cada señal del tope, los rayos y un tope 10 °C más frío que el yunque suman puntos: 1 fuerte, 2 muy fuerte, 4 con dos señales severa. Con rayos solos, sin señales del tope, es «tormenta», y «fuerte» desde 40 por minuto. También es severa con probabilidad alta de granizo grande, ráfagas o supercelda.
- **Lo que está pasando se suma al riesgo de hoy** (`server/nucleos.ts`): un sistema enorme se abre en sus celdas de rayos, cada una con los topes que tiene a 30 km o menos y el ambiente de los modelos en ese lugar. Se proyecta 2 horas; desde los 90 minutos baja un escalón. En el mapa y en cada lugar vale lo más probable entre eso y los modelos. El tornado no cambia.
- **Altura del tope:** temperatura del tope más frío contra la isoterma de −20 °C y la tropopausa del GFS; por encima de la tropopausa, 1 km más cada 8 °C.
- **Lila:** topes que sobresalen de las 2 horas anteriores: por dónde pasó lo más fuerte. No es granizo medido.

Una nube de 5000 km² o más junta tormentas muy distintas: a cada lugar se le nombra la celda que le llega. Si ninguna fuerte pasa por ahí, es «tormenta» (antes decía «fuerte» como mínimo: el 23/12/2026 el AMBA recibió ese aviso con lluvia débil y rayos, bajo el borde de un sistema con lo severo en Santa Fe).

Las notificaciones van en texto corrido, sin foto y con los riesgos primero: cerradas muestran un solo renglón. Dicen solo la probabilidad de granizo y de ráfagas (desde «media»), sin tamaños ni valores: el detalle está en la web.

## Todo lo demás que se suma (`server/evidencia.ts`)

**Regla: solo suma, nunca resta.** Sin estación, sin dato o con la estación tranquila, la tormenta queda como estaba.

| Qué | Cuándo | Qué hace |
|---|---|---|
| Ráfaga medida | 74 km/h o más / 93 o más (NWS), de hace 45 min o menos | ráfagas «media» / «alta»; al menos «fuerte» / «severa» |
| Granizo que informa una estación del SMN o un aeropuerto | chico (`GS`) / granizo (`GR`), de hace 80 min o menos | granizo «media» / «alta»; al menos «fuerte» / «muy fuerte» |
| Bajón de temperatura | 7 °C o más en 75 min | un punto para ráfagas |
| Lluvia medida | 30 mm o más en 1 h | se nombra |
| Aire de alrededor | 2 estaciones o más a 120 km, sin lluvia: la mediana de θe supera al modelo en 5 K o más | un punto de ambiente para granizo |
| Último globo | a 250 km, de hace 9 h o menos, con 1000 J/kg y 1,5 veces el CAPE del modelo | lo mismo (no se suma dos veces) |
| ACP del SMN | vigente donde está la tormenta | lo que nombra, al menos «media»; al menos «fuerte», o «severa» si el SMN la llama así |
| Frente cerca | a 150 km o menos | se nombra |

La estación cuenta si está a 10 km de la nube (15 de la celda activa), donde está la tormenta ahora o donde estaba cuando se
midió. La tormenta tiene que tener rayos. Distancias, tiempos y puntos: criterio de Nubento, sin comparar con daños denunciados.
En la ficha va como «Medido abajo», sin valores.

## Cada núcleo por separado (`server/providers/goes/partes.ts`)

El 23/12/2026 un sistema de 850.000 km² tapaba Entre Ríos y Santa Fe y salía como una sola tormenta, con el nombre de su punto más frío (Federación). En Santa Fe caía granizo y no se nombraba, aunque los datos estaban: núcleos de hasta 62 rayos por minuto y topes 7 a 12 °C más fríos que el yunque. Desde entonces:

- Una nube con dos zonas de rayos o más se abre en **núcleos** (hasta 25). Cada uno tiene su lugar, su ficha, su polígono, sus topes (a 30 km o menos), su salto de rayos (desde 10 por minuto) y su enfriamiento.
- **Los topes que sobresalen duran poco:** si ahora no se ve ninguno, vale el de los últimos 20 minutos, corrido con el movimiento del núcleo. Si se repiten en tres imágenes, suma un punto: la corriente se mantiene.
- **Supercelda «alta»** en un núcleo pide topes en tres imágenes.
- Un tope lejos de toda zona con rayos es un núcleo aparte. Las notificaciones usan las mismas señales.

Repitiendo la noche del 22 al 23 (34 imágenes, 1365 núcleos), «alta» queda en 1 de cada 4, con Las Colonias, Rafaela, La Capital y Paraná entre las 23 y las 4. No está comparado con granizo denunciado.

## Tamaño estimado en cm (`tamanoCm`)

Solo en la ficha, con «est.»; nunca en avisos ni en el mapa. Es la piedra que podría sostener la corriente que sube, W, y vale la mayor de dos cuentas:

1. del 25 al 45 % (según los puntos de la tormenta) de la máxima teórica, √(2·CAPE);
2. lo que el tope pasa de largo: ΔT sobre el yunque / 8 K por km, y W = 0,02 1/s × esa altura.

La piedra que cae a esa velocidad mide W² / 245 cm (esfera, Cd 0,6, aire 0,8 kg/m³, hielo 900 kg/m³). Se queda dentro del rango de tamaño de arriba, entre 0,5 y 8 cm, de a medio centímetro. **El satélite no ve el granizo:** es un orden de magnitud, no una medición.

## Cuentas propias de cada núcleo

Los modelos GFS y ECMWF guardan, paso a paso de las primeras 36 h (`CLAVES_VIENTO`), el viento medio 0–6 km, la cortante de Bunkers, el viento en 500 hPa, la helicidad 0–3 km del hemisferio sur y el WINDEX. Cada núcleo usa el de su hora (`ModelStore.viento`). Lo que falta no baja nada.

| Qué | Cuenta | De dónde |
|---|---|---|
| **Desvío** (supercelda) | Se corre 5 a 16 m/s a la izquierda del viento medio, y 5 m/s más a la izquierda que el resto de los núcleos del sistema. Suma un punto si hay una señal en el tope o los rayos | [Bunkers y otros 2000](https://www.weather.gov/media/unr/soo/scm/BKZTW00.pdf): 7,5 m/s con 4,1 de error; para las que van a la izquierda usan los mismos números. Comparar con los vecinos es de Nubento: sin eso, el 45 % de los núcleos «se desviaba» porque se corría todo el sistema |
| **Rayos según el viento** | Un punto desde 10 rayos/min con 40 nudos de cortante o más, desde 40 con 10 nudos o menos; en el medio, proporcional | [Cintineo y otros 2018](https://cimss.ssec.wisc.edu/severe_conv/training/waf-d-17-0099.1.pdf) (ProbSevere). Usan una red de tierra, que ve más rayos que el GLM |
| **Helicidad 0–3 km** | Con 150 m²/s² o más, 18 m/s de cortante valen como ambiente de supercelda | Criterio de Nubento |
| **Ráfaga posible** | El mayor entre WINDEX y GUSTEX = 0,6 × WINDEX + 0,5 × viento en 500 hPa | McCann 1994; Geerts 2001. No pudimos leer el trabajo original de Geerts: la forma y el 0,5 los describe el Observatorio de Hong Kong; **el 0,6 está sin verificar** |
| **Viento** de la ficha | Entre el GUSTEX y el máximo posible, según las señales; nunca menos que lo medido | Criterio de Nubento |
| **Se desarma** (ráfagas) | Los rayos caen a la mitad o menos después de un tope que sobresalía: un punto | Criterio de Nubento |
| **Corriente** de la ficha | La W de la cuenta del granizo | Ver arriba |

- **Ráfagas «alta»** no se da si lo máximo posible no llega a 70 km/h, salvo que una estación las haya medido.
- **Supercelda:** sin ninguna señal en el tope o en los rayos no pasa de «baja»: solo con rayos y ambiente, «media» le salía a casi la mitad.

## Lluvia intensa

Junta la lluvia que estima el satélite a 30 km del núcleo (corregida con las estaciones) y el agua del aire según los modelos.

- **Lo que dejaría** en un lugar = lluvia media de la zona de 10 mm/h o más × lo que tarda en pasar (ancho ÷ velocidad), hasta 2 h: la cuenta de Doswell y otros 1996. Sin movimiento conocido no se calcula.
- **Puntos:** 15, 25 y 40 mm/h (uno cada uno); menos de 20 km/h; 20 o 40 mm en la última hora; que deje 30 o 45 mm. Del aire: 32 y 45 mm de agua. Cortes de Nubento.
- **«Alta»** pide 25 mm/h y 30 mm (que deje o que ya cayó en una hora), o 30 mm en una hora medidos por una estación.
- **Límite:** la estimación del satélite casi nunca pasa de 40 mm/h. No dice si un lugar se inunda: depende del suelo y los desagües.
- Se suma a «Lluvia fuerte» de hoy en el inicio y en el mapa de riesgo. No genera notificaciones.

Repitiendo la noche del 22 al 23 (34 imágenes, 1365 núcleos, con el viento de los modelos de esa hora), «alta» queda en 17 % para granizo, 3 % ráfagas, 8 % supercelda y 1 % lluvia intensa (esa noche sin la corrección de estaciones ni el acumulado de 1 h). El desvío marca a 1 de cada 8 de los que tienen rumbo propio.

## Falta

Comparar con denuncias de granizo, viento e inundaciones (reportes de vecinos, SMN) y ajustar los puntos.
