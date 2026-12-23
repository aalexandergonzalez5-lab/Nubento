# Sondeos

Pestaña **Sondeos**: lo que midieron los globos meteorológicos de los observatorios. Son mediciones oficiales; no se
muestran perfiles de modelos como si fueran sondeos.

## De dónde salen

| Qué | Fuente | Demora |
| --- | --- | --- |
| Lo del día | Partes TEMP (clave FM 35 de la OMM) que cada servicio manda a la red mundial, republicados por el NWS de EE.UU. en `tgftp.nws.noaa.gov/data/raw/` (`us` = parte A, `uk` = parte B) | 1 a 3 h |
| Días anteriores y lo que falte | IGRA 2.2 de la NOAA, `www.ncei.noaa.gov/pub/data/igra/data/data-y2d/`, con control de calidad | 1 a 2 días |

Servicios que miden: SMN (Argentina), DMC (Chile), DMH (Paraguay) y la red de Brasil. La lista de observatorios está en
`shared/sondeos.ts`.

- **Uruguay**: la lista de IGRA no tiene ninguna estación de sondeo activa, así que no hay nada para mostrar.
- **Brasil**: los partes del día salen en los mismos boletines, pero cada estación pisa a la anterior y algunas mandan solo la
  superficie. Lo que se pierda llega por IGRA, con 1 o 2 días de atraso.
- **No sueltan globos todos los días** ni todos a la misma hora. Lo más común es uno a las 12 UTC (9 h). La ficha dice
  siempre la hora, y avisa si no es de hoy.
- **Universidad de Wyoming**: no se usa. Su `robots.txt` prohíbe la bajada automática de `/wsgi`, que es donde están los
  sondeos. Con un permiso por mail se podría.

## Cuántos pedidos

Cada 10 minutos se piden los dos listados del NWS y solo los boletines que cambiaron. Hace falta porque cada archivo guarda
nada más que el último boletín y el siguiente lo pisa. IGRA se pide dos veces por día. Se guardan 10 días en
`NUBENTO_DATOS/sondeos.json`. Un parte `NIL` nunca borra un sondeo que ya había llegado, y un boletín cuya fecha no
coincide con la del archivo se descarta.

## Cuentas (`shared/sondeo-calc.ts`)

Los índices no vienen en el parte: los calcula Nubento.

- Perfil interpolado cada 5 hPa en ln p; altura por la ecuación hipsométrica con temperatura virtual.
- CAPE y CIN con corrección de temperatura virtual para tres parcelas: superficie, mezcla de los 100 hPa más bajos y la más
  inestable de los 300 hPa más bajos. LCL y adiabática húmeda de Bolton (1980). El LFC es la base del tramo con más energía.
- Si el globo no pasó los 300 hPa no hay CAPE («no llegó alto»), en vez de un número incompleto.
- Helicidad 0–3 km para la supercelda de Bunkers que se desvía a la **izquierda** (hemisferio sur): negativa favorece rotación.
- Se saca el viento de superficie cuando es de más de 20 m/s y el nivel siguiente, a menos de 30 hPa, tiene menos de la mitad.

Comparado con MetPy 1.7.1 en 48 sondeos de diciembre de 2026: el agua precipitable difiere hasta 0,1 mm, el LCL hasta
0,4 hPa y el CAPE unos 25 J/kg en promedio (hasta 232, en uno de más de 9000). La altura de 500 hPa coincide con la que informa
el propio parte.

La ficha muestra el Skew-T (con la parcela que se elija), la hodógrafa hasta 9 km, las tres parcelas, el viento, los índices
clásicos y una tabla de niveles. Lo agregado también se comparó con MetPy en 57 sondeos: K y Total de Totales dan lo mismo,
Showalter difiere hasta 0,2 °C, la helicidad hasta 4 m²/s² y el DCAPE 14 J/kg en promedio (hasta 111). El movimiento de las
superceldas difiere hasta 1,9 m/s porque acá el viento medio 0–6 km es el promedio simple en altura del trabajo original de
Bunkers, y MetPy lo pesa por presión.

La **temperatura convectiva** (nivel de condensación convectiva de la capa mezclada, el cruce más alto) difiere de MetPy hasta 0,3 °C
en 45 sondeos.

## Análisis, imagen y Nubi

- `shared/sondeo-analisis.ts` arma el análisis tema por tema (energía, tapa, organización, rotación, granizo, ráfagas, agua, humedad).
  Lo usan la ficha, la imagen y Nubi: dicen siempre lo mismo. El granizo sale del SHIP del SPC con lo medido. No trata tornados.
  Va en tres grupos (que se formen, que se organicen, qué podrían traer), con un resumen de qué había a favor y en contra, y cada tema con
  su número en una barra de cuatro tramos.
- `shared/sondeo-niveles.ts` dice qué tan alto es cada valor (bajo, medio, alto, muy alto) para la ficha, las tablas y la imagen. El color va
  siempre con su palabra o una flecha.
- En el Skew-T, adentro del dibujo solo hay curvas: alturas a la izquierda, LCL, LFC y EL a la derecha y su explicación abajo.
- `src/sondeos/lamina.ts` dibuja todo en un PNG horizontal de 1920×1490, en el navegador, siempre en claro.
- `shared/sondeo-tipo.ts`: el recuadro «Peligro posible», solo con siglas. Nivel (NULO, COM, FTE, SVR), al lado lo más favorable y abajo lo
  segundo (GRZ, RAF, SUP, LLV). No trata tornados. Es una escala propia de Nubento, sale de los temas del análisis y vale si se forma una
  tormenta. SVR pide supercelda posible (18 m/s y 1000 J/kg), energía cerca del suelo y además granizo grande, ráfagas muy fuertes o mucha
  rotación. Con más de 200 J/kg de tapa baja un escalón.
- Qué significa cada sigla y cómo se lee cada gráfico va en la guía de la lista de sondeos, no en el sondeo.
- `src/sondeos/graficos.ts`: un gráfico por pregunta, con la altura (sobre el suelo) para arriba y una frase con los números de ese sondeo.
  Fuerza del aire que sube (temperatura virtual de la parcela menos la del ambiente), humedad cada 500 m, viento con los colores de la
  hodógrafa y theta-e (Bolton 1980). Diseño propio; los cortes de las frases (chorro bajo desde 25 nudos, 20 °C de theta-e) son de Nubento.
- `src/sondeos/mapita.ts`: el mapa base centrado en la estación, sacado como foto una vez por estación y tema. El aro de 150 km es
  orientativo. El recorrido del globo es una estimación: el viento medido y una subida de 5 m/s; el parte no trae la posición.
- «Preguntarle a Nubi» manda qué sondeo se mira (`antes.sondeo`) y el servidor contesta con ese (`src/sondeos/nubi.ts`): cada tema, cada
  índice, un nivel («en 500 hPa») o qué cambió desde el anterior. Lo del pronóstico sigue saliendo de los modelos. Si está prendida la IA, para
  las preguntas libres recibe estos mismos datos.

Los cortes de «baja», «moderada», «fuerte» y las frases son criterio de Nubento para resumir; el sondeo cuenta cómo estaba el aire
a esa hora, no es un pronóstico.
