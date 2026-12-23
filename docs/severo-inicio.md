# Tiempo severo en el inicio

Una tira siempre a la vista (granizo, ráfagas, supercelda y lluvia fuerte de hoy) y la pestaña **Severo**.

- **Probabilidad en palabras**: cuántos modelos (ECMWF, GFS, ICON) lo muestran (`dayProbs`). Todos: alta. Más de la mitad: media. Alguno: baja. No es un porcentaje ni un pronóstico oficial. Ningún peligro de tormenta puede ser más probable que la tormenta.
- **Sin valores**: el mapa, las zonas y las fichas dicen lugar, peligro y qué tan probable es. Los números y las cuentas están solo en «Cómo se calcula» (`src/inicio/como.ts`), con las mismas constantes que usa el cálculo.
- **Tormenta**: 0,5 mm y CAPE de 100 J/kg o más en el mismo paso. Los índices se toman en esos pasos, no en el máximo del día.
- **Granizo grande**: SHIP de 1 o más, o de 0,5 con ambiente de supercelda (CAPE de 1000 J/kg y cortante de 20 m/s). El tamaño es una referencia por ambiente (`TAMANO`), sin validar con reportes.
- **Ráfagas**: la más probable entre la de tormenta (WINDEX), la que da el modelo y la supercelda con un escalón menos. Esto último es solo del mapa, la tira y la pestaña: el nivel del día y los avisos no cambian.
- **Ambiente para tornados**: índice propio para Sudamérica ([tornados.md](tornados.md)), por parte del día y solo donde los modelos dan tormenta. Se ve solo si se elige el mapa «Tornados»: no está en la tira, en «Todo», en el nivel del día, en Nubi ni en los avisos. Dice qué tan favorable es, no una probabilidad, y nunca supera a la chance de tormenta. En ese mapa se pueden ver además el corredor y los tornados registrados, con un botón (apagado al entrar).
- **Lluvia fuerte**: 30 mm en el día. Criterio de Nubento.
- **A qué hora**: por cada parte de 6 h, modelos con lluvia y CAPE a la vez. Si uno la da ahí y los demás justo antes o después, es «media»: los modelos aciertan más el día que la hora. Aparece con la primera corrida que se calcule después de actualizar; las guardadas de antes no traen ese dato.
- **Ingredientes**: cortes de color de Nubento, para orientar.
- **Lo más fuerte ahora**: tormentas por satélite con probabilidad media o alta de algo (`docs/peligros.md`). El satélite no ve el granizo ni el viento en el suelo.

## Mapa de riesgo

Diseño, niveles y textos propios de Nubento: no reproduce las categorías, los colores ni las tramas de ningún otro servicio.

- **Datos** (`GET /api/riesgo/0..2`, `server/riesgo.ts`): cada casilla de 0,25° con las mismas cuentas que un punto (`shared/riesgo.ts`). Se calcula una vez por corrida y día (unos 0,3 s) y baja unos 25 KB; cambiar de peligro o de hora no pide nada más.
- **Color**: seis niveles (abajo). Azul: tormentas comunes, sin peligro severo. Los bordes están suavizados; al tocar se ve lo de ese punto. Encima de los colores van solo ciudades y un anillo chico en las tormentas severas de ahora.
- **Moverse**: dos dedos (uno sigue bajando la página), doble toque, rueda con Ctrl y botones; en pantalla completa alcanza con un dedo.
- **Horas**: cada peligro donde los modelos dan tormenta en esas 6 h. Hoy se abre en la parte del día en que se está (hora argentina) y avanza solo, salvo que la persona elija otra. «Resto de hoy», la tira y la pestaña cuentan desde la parte de ahora (`peligrosEn`, `quedan`). Si una corrida guardada no trae las partes, vale lo del día entero.
- **Potencial** (`shared/potencial.ts`, `server/potencial.ts`): qué tan fuerte podría ser una tormenta si se forma, por parte del día y cada 0,5°, con los campos y los frentes de la sinóptica. La cuenta está en «Potencial con datos de Sudamérica», más abajo. Mueve al granizo y a las superceldas un escalón como mucho (`enParte`): baja si es muy bajo, sube hasta «media» si es alto y algún modelo ya mostraba ese peligro o todos dan tormenta. Con potencial alto y tormenta posible, las ráfagas son al menos «baja». Sin dato no cambia nada. No toca los avisos ni el tornado.
- **La ficha de un lugar** dice además la tormenta que llega antes o la más cercana a menos de 200 km (`GET /api/riesgo/cerca`, satélite y rayos).
- **Zonas**: provincias y países con riesgo medio o más en el 8 % de su superficie o más.
- **Fuentes de los mapas** (`src/inicio/fuentes-mapas.ts`): al costado del mapa (en el celu, abajo), cada mapa con sus colores, los datos y los estudios. Al elegir un mapa se abre lo suyo. Si cambia de dónde sale algo, se cambia ahí.
- **Compartir**: imagen de 1080×1350, sin la ubicación marcada.
- **Fondo** (`src/inicio/riesgo-mapa.ts`): OpenStreetMap por OpenFreeMap (gratis, sin clave), con estilo propio y MapLibre. Las manchas son polígonos (`manchas`, d3-contour) que dibuja la placa gráfica, debajo del mar para que terminen en la costa. Se sacan las islas de menos de 1,6 casillas en «baja» y tormentas comunes, y los agujeritos de ese tamaño.
- **Fluidez**: con el inicio encima, el mapa principal no se redibuja (antes el destello de los rayos lo hacía 60 veces por segundo).
- **Zonas** (`src/inicio/zonas.ts`, hecho con `scripts/zonas-riesgo.mjs`): países de [Natural Earth](https://www.naturalearthdata.com/), dominio público; provincias del IGN vía Georef.
- **Tormentas de ahora:** `GET /api/riesgo/vivo` da la misma grilla con lo que traen las tormentas que hay (ver `docs/peligros.md`); la página la junta con la de los modelos, solo para hoy y para la parte del día en que están (y la que sigue, si falta menos de una hora: `partesVivas`). La imagen para compartir no nombra zonas.

## Los seis niveles

Hasta el 23/12/2026 el color salía solo de cuántos modelos coincidían: con dos de dos ya era «alta», aunque el índice pasara apenas el
límite, y casi todo quedaba en rojo. Ahora junta el acuerdo con la **fuerza** (`gradoDe` y `FUERZA`, `shared/modelos.ts`):

| Acuerdo | Fuerza 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| Uno (baja) | muy bajo | bajo | bajo | medio |
| La mayoría (media) | bajo | medio | alto | alto |
| Todos (alta) | medio | alto | muy alto | extremo |

- **Fuerza** (valor de acuerdo del día): SHIP 1, 1,5 y 2,5; ráfaga 93, 110 y 130 km/h (con superceldas claras, al menos 1); CAPE × cortante de la tormenta 60 000, 100 000 y 150 000 m³/s³; lluvia 50, 80 y 120 mm. Criterio de Nubento, elegido con la corrida del 23/12/2026 (tres días): «Todo» del 23 quedó en 721 casillas de tierra en bajo, 411 medio, 202 alto, 77 muy alto y 3 extremo. Son pocos días y todos muy cargados: hay que revisarlo con más.
- **Tornados** (`gradoTornado`): índice de 1, 1,5, 2, 3, 4 y 6. Llegan el 79, 66, 57, 38, 22 y 7 % de los 76 tornados comparados, y el 25, 14, 8, 2,5, 0,7 y 0,1 % de las tormentas comunes.
- **Potencial**: cada nivel de abajo se abre en dos; muy alto y extremo, desde 90 000 y 160 000 m³/s³.
- **Tormentas de ahora** (`gradosVivos`, `shared/peligros.ts`): lo que tiene probabilidad alta marca alto o más; en una severa, alcanza con media. Extremo, solo en las severas. A más de 90 minutos baja uno. Nunca bajan lo de los modelos.
- **No cambia**: el nivel del día, los avisos y la ficha del satélite siguen con la probabilidad de siempre (baja, media, alta).
- Los mapas guardados antes no traen la fuerza: valen con fuerza 1.

## Potencial con datos de Sudamérica

Los ingredientes son los de siempre (CAPE, cortante profunda, helicidad, corriente en chorro en capas bajas, gradiente térmico); los cortes, de estudios de acá:

- **Medio**: MLCAPE × cortante^3,88 ≥ 13 355 291, con MLCAPE ≥ 100 J/kg y cortante ≥ 4 m/s. Es la función de dos Santos, Nascimento y Allen (2023, Monthly Weather Review 151), tal como la publican [dos Santos, Allen y Nascimento (2025)](https://par.nsf.gov/servlets/purl/10715339). Se usa la cortante 10 m–500 hPa en lugar de 0–6 km.
- **Bajo**: un cuarto de ese valor (criterio de Nubento).
- **Alto**: además CAPE × cortante ≥ 20 000 m³/s³ (Craven y otros 2004) con la capa mezclada; en RELAMPAGO, en Córdoba, se dio el 37 % de los días con convección ([Schumacher y otros 2021](https://par.nsf.gov/servlets/purl/10275464)). Y cortante de 20 m/s, el corte de [Elkins y Hence (2024)](https://par.nsf.gov/servlets/purl/10539954) para los regímenes del granizo de Córdoba.
- **CAPE**: los estudios usan la de la capa mezclada; los mapas de ECMWF traen la más inestable. Con los globos de 2026 de Resistencia, Córdoba, Mendoza, Buenos Aires, Santa Rosa, Londrina, Foz, Florianópolis, Uruguaiana y Santa Maria (IGRA, 3671 perfiles; `scripts/calibrar-potencial.ts`) se eligió 0,4 y rocío de 14 °C o más en el suelo: de 441 ambientes «severos» acierta 389 y marca 222 de más. El 20 000 pasa a 40 000: 35 de 52, 25 de más.
- **Ayudas**: helicidad 0–3 km de 150 m²/s² para la supercelda que se desvía a la izquierda (la pasa el 34 % de los perfiles severos contra el 19 % de todos; Bechis y otros 2025 encontraron que separa mejor el tamaño del granizo que la cortante); norte de 12 m/s a 925 u 850 hPa, porque acá el máximo va de menos de 1 a 2 km de altura; frente, vaguada y aire frío arriba. Sin nada que dispare (frente, vaguada o norte) baja un escalón.
- **Lo que no se cambió**: el SHIP desde 1 (en RELAMPAGO, el 25 % de los días con convección).
- **Extremo**: CAPE × cortante de 80 000 m³/s³ alcanza sin ayudas para «alto» (6 de los 3671 globos).
- **Límites**: no se comparó con reportes de tormentas de Argentina, salvo los dos días de abajo.

### Comparación con el 21 y el 22 de diciembre de 2026

Se rehicieron los mapas con las corridas de 00 UTC de cada día (ECMWF y GFS; el ICON ya no estaba publicado) y se compararon con 19 localidades que salieron en las noticias. Lo que se midió es si lo que pasó estaba marcado; no se sabe cuánto se marcó de más, porque donde no hubo noticias no hay dato.

| | Antes | Después |
|---|---|---|
| 21/12 (14 lugares), granizo o supercelda «alta» | 13 | 13 |
| 21/12, ráfagas «media» | 0 | 13 |
| 21/12, sur de Córdoba a la tarde (la hora del desastre) | baja | media |
| 22/12, norte de Santa Fe (4 lugares), granizo | baja | media |
| Casillas en «alta» («Todo»), 21 y 22 | 851 y 1164 | 851 y 1164 |
| Casillas en «media» («Todo»), 21 y 22 | 30 y 35 | 291 y 408 |

- **Caleufú** (La Pampa, madrugada del 21) y **Santiago** (Rio Grande do Sul, 22) siguen en «baja».
- **La tapa (CIN) no se usa para bajar el riesgo**: el 22 a la madrugada el GFS daba 200 a 290 J/kg en Vera y Reconquista, más que los 150 que el estudio de 2025 llama «demasiado», y hubo tormentas severas igual (de noche se alimentan de más arriba).
- Los cortes se ajustaron mirando estos mismos días: hace falta probarlos con otros.

### El mapa de ayer

`server/riesgo-historia.ts` guarda en `$NUBENTO_DATOS/historia/riesgo` el primer mapa de cada día (no se corrige con las corridas nuevas) y, cada 10 minutos, dónde hay tormentas severas según satélite y rayos. Se ve con «Cómo nos fue ayer» (`GET /api/riesgo/ayer`) y se borra cuando termina el día siguiente. Las severas son estimadas: no reemplazan a los reportes.
