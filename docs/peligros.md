# Tiempo severo: qué puede traer cada tormenta

Botones **Severo** del mapa: granizo (con tamaño posible), ráfagas, supercelda, tornado y altura del tope. Se ve uno a la vez (para comparar, pantalla dividida): la zona más fuerte de la tormenta va rayada con el color de la probabilidad, y la línea de hacia dónde va toma ese color, con el texto arriba. Código: `shared/peligros.ts` (el cálculo), `server/peligros.ts` y `src/capas/peligro-layer.ts`.

**Es un criterio propio de Nubento y todavía no está comparado con granizo ni viento denunciados.** El satélite no ve el granizo, la rotación ni el viento en el suelo. Por eso se dice en palabras (muy baja, baja, media, alta), nunca con porcentaje.

## Qué junta

| De la tormenta (GOES-19, observado) | De los modelos (ECMWF, GFS e ICON, pronóstico de hoy ahí) |
|---|---|
| Topes que sobresalen (Bedka 2010) y cuánto | SHIP, índice de granizo del SPC |
| U/V fría | CAPE y cortante 0–6 km |
| Salto de rayos (Schultz 2009) | WINDEX, ráfaga de tormenta |
| Si el tope se enfría o se calienta, y la velocidad | Altura de la isoterma de 0 °C |

- Se suman puntos de cada columna. **Sin ninguna señal en la tormenta no pasa de «baja»**, aunque el ambiente sea muy bueno.
- **Tamaño del granizo:** «5 cm o más» con SHIP de 1,5 o más y al menos dos puntos de la tormenta; «2 a 5 cm» con SHIP desde 0,5 y alguna señal; si no, «menos de 2 cm».
- **Supercelda:** hace falta el ambiente (cortante de 20 m/s con energía). Un sistema enorme no pasa de «baja».
- **Tornado** (solo en su mapa, nunca en avisos ni en Nubi)**:** qué tan favorable es el ambiente (STP), nunca más que la supercelda. El satélite no ve tornados. En el mapa se escribe solo desde «favorable».
- **Actividad eléctrica:** desde 15 rayos por minuto suma un punto y desde 40 suma dos (en un sistema enorme, cuatro veces más, porque junta muchas tormentas).
- **Cuatro nombres** (`claseDe`): tormenta, fuerte, muy fuerte y severa. Cada señal del tope, los rayos y un tope 10 °C más frío que el yunque suman puntos: 1 fuerte, 2 muy fuerte, 4 con dos señales severa. Con rayos solos, sin señales del tope, es «tormenta», y «fuerte» desde 40 por minuto. También es severa con probabilidad alta de granizo grande, ráfagas o supercelda.
- **Lo que está pasando se suma al riesgo de hoy** (`server/nucleos.ts`): un sistema enorme se abre en sus celdas de rayos, cada una con los topes que tiene a 30 km o menos y el ambiente de los modelos en ese lugar. Se proyecta 2 horas; desde los 90 minutos baja un escalón. En el mapa y en cada lugar vale lo más probable entre eso y los modelos. El tornado y la lluvia no cambian.
- **Altura del tope:** temperatura del tope más frío contra la isoterma de −20 °C y la tropopausa del GFS; por encima de la tropopausa, 1 km más cada 8 °C.
- **Mancha de fondo:** dónde los modelos dan hoy ese ambiente, solo donde alguno da lluvia con energía.
- **Lila:** topes que sobresalen de las 2 horas anteriores: por dónde pasó lo más fuerte. No es granizo medido.

Una nube de 5000 km² o más junta tormentas muy distintas: a cada lugar se le nombra la celda que le llega. Si ninguna fuerte pasa por ahí, es «tormenta» (antes decía «fuerte» como mínimo: el 23/12/2026 el AMBA recibió ese aviso con lluvia débil y rayos, bajo el borde de un sistema con lo severo en Santa Fe).

Las notificaciones van en texto corrido, sin foto y con los riesgos primero: cerradas muestran un solo renglón. Dicen solo la probabilidad de granizo y de ráfagas (desde «media»), sin tamaños ni valores: el detalle está en la web.

## Falta

Comparar con denuncias de granizo (reportes de vecinos, SMN) y ajustar los puntos.
