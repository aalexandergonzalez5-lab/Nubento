# Productos de radar para Nubento: investigación y viabilidad

Relevado el 17/12/2026. Todavía **no se implementó nada** de esto: es la base para decidir qué sumar.

## Lo primero: qué datos tenemos de verdad

Cada producto se evaluó contra lo que Nubento puede conseguir hoy, sin inventar ni suponer. Lo comprobado está en
[`fuentes-webmet.md`](fuentes-webmet.md), [`fuentes-glm.md`](fuentes-glm.md) y en los archivos de
`server/test/fixtures/webmet/`.

**Radar: WebMet (OHMC), red SINARAME.** Llegan imágenes 2D en teselas, no volúmenes.

- **Productos públicos** (`see_in_open: true`):
  - `COLMAX`: reflectividad máxima de la columna.
  - `DBZH`: Z a 0,5°, solo el barrido más bajo.
  - `VRAD`/`VRADo`: velocidad radial, ~117 km de alcance.
  - `ZDR`: a 0,5°.
- **Productos que existen pero no son públicos** (`see_in_open: false`): `KDP`, `RHOHVo` (CC) y `WRADo` (ancho espectral).
- **Radares AR (INTA):** no tienen ZDR. Los **RMA** sí (banda C, doble polarización).
- **No hay acceso a volúmenes 3D** (todas las elevaciones). Es lo que piden MESH, VIL, topes, etc.
- **Cada cuánto y con qué demora:** un barrido cada ~9–10 min por radar y ~15–20 min de demora.
- **Cantidades reales, no solo colores:** WebMet guarda los valores reales (COG `raw_float`) y Nubento decodifica
  las teselas con su paleta. Eso da dBZ / m/s / dB reales con ~0,4 dBZ de resolución, y alcanza para hacer cuentas.
- **Para ir atrás en el tiempo:** `/cogs` acepta rango de tiempo. Cuánto para atrás permite, falta medirlo.

**Volúmenes polarimétricos del SMN.** Existen, pero no son públicos: un estudio técnico del SMN dice que salen
"del banco de datos del Servicio Meteorológico".

- Lo único abierto que encontré es el RMA1 de Córdoba durante la campaña RELAMPAGO (2018–2019), en
  [NCAR EOL](https://data.eol.ucar.edu/dataset/553.022), en formato CfRadial.
- Pesa ~0,5 GB por hora y sirve para **probar algoritmos**, no para tiempo real.

**Otras fuentes ya integradas o al alcance:**

- Rayos GLM del GOES-19 (ya integrado).
- Lluvia estimada por satélite del GOES-19 (ABI L2 RRQPE, en el mismo bucket público de NOAA).
- Altura de la isoterma de 0 °C de modelos vía Open-Meteo, gratis.

**Fuera de Argentina, para comparar:** NEXRAD y MRMS son de EE. UU. y **no cubren Argentina**. Sirven como
referencia de algoritmos y para probar con datos reales (NEXRAD Nivel II es abierto en AWS).

### Leyenda de viabilidad

- 🟢 **Se puede ya** con lo que publica WebMet hoy (un estimado se marca como tal).
- 🟡 **Solo aproximado o con límites fuertes**: se puede mostrar algo honesto, pero no el producto completo.
- 🔴 **No se puede** con datos abiertos actuales. Haría falta acceso a volúmenes o a KDP/RHOHV: pedirlo al OHMC / SMN / INTA.
- "Observado" = medido directo por el radar. "Derivado" = sale de un algoritmo (en el mapa se marca como estimado).

---

## Productos de radar básicos

### Base Reflectivity (Z, reflectividad base) — 🟢 ya está
- **Qué es:** cuánta energía devuelven gotas, granizo o nieve en el barrido más bajo. Base de todo lo demás.
- **Unidad:** dBZ. **Necesita:** el barrido más bajo. **Radar:** cualquiera. **Tipo:** observado.
- **En Nubento:** "Z 0,5°" (`DBZH`).

### Composite Reflectivity (Z máx de la columna) — 🟢 ya está
- **Qué es:** el máximo de todas las elevaciones en cada punto. Muestra núcleos altos que el barrido bajo no ve.
- **Unidad:** dBZ. **Necesita:** volumen completo (WebMet ya lo calcula). **Radar:** cualquiera. **Tipo:** derivado simple.
- **En Nubento:** "Z máx" (`COLMAX`).

### Differential Reflectivity (ZDR) — 🟢 ya está (solo RMA)
- **Qué es:** diferencia entre la señal horizontal y la vertical. Gotas grandes y achatadas dan ZDR alto; granizo
  que cae dando vueltas, cerca de 0.
- **Unidad:** dB. **Radar:** **polarimétrico**. **Tipo:** observado.
- **En Nubento:** ya está. En los AR no existe.

### Correlation Coefficient (CC / ρHV) — 🔴 existe pero no es público
- **Qué es:** cuán parecidos son los ecos horizontal y vertical.
  - ~1: lluvia o nieve uniforme.
  - 0,8–0,95: mezcla (granizo con lluvia, capa de fusión).
  - Muy bajo: no meteorológico (aves, escombros de tornado: el "debris ball").
- **Unidad:** adimensional (0–1). **Radar:** **polarimétrico**. **Tipo:** observado.
- **Viabilidad:** WebMet tiene `RHOHVo` con `see_in_open: false`. **Pedir acceso al OHMC** es el camino más corto y
  el que más suma para tormentas severas.

### Specific Differential Phase (KDP) — 🔴 existe pero no es público
- **Qué es:** cuánto se atrasa la onda horizontal respecto de la vertical por kilómetro. Proporcional al agua
  líquida y **no lo afecta la atenuación** ni la calibración. Es el mejor estimador de lluvia intensa en banda C.
- **Unidad:** °/km. **Necesita:** fase diferencial (ΦDP) procesada, por ejemplo con
  [`pyart.retrieve.kdp_maesaka`](https://pyart.readthedocs.io/en/latest/API/generated/pyart.retrieve.html).
  **Radar:** **polarimétrico**. **Tipo:** derivado.
- **Viabilidad:** WebMet tiene `KDP` no público. Mismo pedido que CC.

### Hydrometeor Classification (HCA) — 🔴
- **Qué es:** clasifica cada punto en lluvia, lluvia intensa, granizo, graupel, nieve, cristales, eco no
  meteorológico, etc., con lógica difusa.
- **Necesita:** Z, ZDR, CC y KDP, más la altura de la capa de fusión, en todas las elevaciones.
- **Unidad:** categorías. **Radar:** **polarimétrico**. **Tipo:** derivado.
- **Algoritmos:**
  - WSR-88D: [Park et al. 2009, *Wea. Forecasting* 24](https://arrc.ou.edu/~guzhang/Polarimetry/img/class/Park2009.pdf),
    hecho para banda S.
  - Banda C (como los RMA): [`pyart.retrieve.hydroclass_semisupervised`](https://pyart.readthedocs.io/en/latest/API/generated/pyart.retrieve.hydroclass_semisupervised.html)
    (Besic et al. 2016) viene ajustado para banda C.
- **Viabilidad:** sin CC ni KDP, no. Con ZDR + Z a 0,5° solo se puede un indicador de granizo (ver HDR abajo).

### Echo Tops (topes de eco) — ✅ por tormenta (OHMC)
- **Qué es:** altura máxima donde hay eco por encima de un umbral (18 dBZ, 30 dBZ, etc.). Torres altas = corriente
  ascendente fuerte.
- **Unidad:** km. **Necesita:** volumen con todas las elevaciones. **Radar:** cualquiera. **Tipo:** derivado.
- **Hecho:** no hay volúmenes abiertos, pero el OHMC publica por núcleo el tope (~30 dBZ, grilla 3D de ~586 m) en
  `/tops-cores`. Capa **Topes** (Capas → Topes, apagada por defecto): un punto por tormenta con el color del tope y la
  altura en km; los núcleos que se tocan, o que ven dos radares, se agrupan (`src/radar/nucleos.ts`). No es un campo
  continuo píxel a píxel: es un dato por tormenta.

---

## Precipitación

### Rainfall Rate (RR, intensidad de lluvia) — 🟢 estimado
- **Qué es:** cuánto llueve ahora.
- **Unidad:** mm/h. **Tipo:** **derivado**, siempre "estimado".
- **Necesita:** Z del barrido más bajo y una relación Z‑R:
  - Marshall‑Palmer: Z = 200 R^1,6.
  - Convectiva: Z = 300 R^1,4.
  - Tope de ~53 dBZ para que el granizo no infle la lluvia.
  - Con polarimetría (KDP) es mucho mejor.
- **Radar:** cualquiera (convencional alcanza para Z‑R).
- **Código:**
  - [wradlib](https://github.com/wradlib/wradlib): Z‑R, atenuación, clutter.
  - [Py-ART `est_rain_rate_*`](https://pyart.readthedocs.io/en/latest/API/generated/pyart.retrieve.html).
  - Referencia operativa: [MRMS Surface Precipitation Rate](https://vlab.noaa.gov/web/wdtd/mrms-products-guide/-/asset_publisher/IxcQMoMMU83h/content/surface-precipitation-rate-spr-).
- **Viabilidad:** alta, con `DBZH` decodificado.
- **Límites que hay que avisar:**
  - En banda C la lluvia fuerte **atenúa**: detrás de un núcleo se subestima.
  - Lejos del radar el haz pasa alto.
  - No hay corrección con pluviómetros.
- **Satélite, para comparar:** [GOES-19 ABI L2 RRQPE](https://catalog.data.gov/dataset/noaa-goes-r-series-advanced-baseline-imager-abi-level-2-rainfall-rate-quantitative-precipi).
  - Cubre Argentina, en mm/h, cada 10 min.
  - Se basa en infrarrojo: anda mejor en convección que en lluvia estratiforme
    ([ReadMe](https://noaasis.noaa.gov/pdf/ps-pvr/goes19/ABI/Rainfall%20Rate/Provisional/GOES-19%20ABI%20L2%20RRQPE%20Provisional%20ReadMe.pdf)).
  - Ojo: NOAA [propuso retirar el RRQPE "legacy"](https://www.nesdis.noaa.gov/news/retirement-of-goes-r-rainfall-ratequantitative-precipitation-estimation-grrqpe)
    desde noviembre 2026 y reemplazarlo por el "Enterprise". Hay que verificar qué sigue publicado antes de usarlo.

### Rainfall Accumulation (1 h, 3 h, 24 h) — 🟢 1 h, 3 h y 24 h
- **Qué es:** suma de la intensidad en el tiempo: cuánto llovió.
- **Unidad:** mm. **Tipo:** derivado (estimado).
- **Necesita:**
  - Todos los barridos del período, uno cada ~10 min.
  - Interpolar el movimiento entre barridos, si no los núcleos rápidos quedan como "cuentas de collar".
    Para eso sirve la advección que ya calcula el seguimiento, o [pysteps](https://github.com/pySTEPS/pysteps).
- **Radar:** cualquiera.
- **Viabilidad:**
  - **1 h y 3 h:** factibles, en el servidor con caché (6–18 barridos por radar).
  - **24 h:** ~144 barridos por radar. Factible solo si el servidor va acumulando todo el día. En Render gratis el
    servidor se duerme, así que habría que bajar el histórico de WebMet al despertar. Falta medir cuánto permite.
- Se suman los errores de RR. Mostrar siempre como "estimado por radar, sin pluviómetros".
- **Hecho (17/12/2026), producto «Acumulado»:**
  - El servidor suma la lluvia (Z‑R, la misma fórmula y tope que «Lluvia») de cada barrido de DBZH de la ventana.
    Cada barrido vale desde el anterior (tope 15 min, así un radar caído no se rellena). Ver `shared/acumulado.ts`.
  - Sale como teselas PNG con una paleta lectora propia (0 a 300 mm, cada 0,25 mm) y se guarda en la caché del
    servidor: se calcula una vez para todos. Con datos reales: ~0,5–1,5 s la primera vez por tesela.
  - Sin animación (cada cuadro sería otra suma entera). La barra y la lectura dicen cuántos barridos entran y avisan
    si faltan.
  - **24 h (17/12/2026):** lista de un día por radar (hasta 4 páginas de `/cogs`), suma en teselas de zoom 6
    (~2,5 km) y ampliada para más zoom. **Suma incremental:** el servidor guarda la suma de cada tesela y con un
    volumen nuevo solo suma/resta los barridos cuyo peso cambió (3 o 4 pedidos, no 160). La primera vez, ~1 min.
  - **Ecos falsos (siempre, sin opción), `server/providers/webmet/ecos.ts`:**
    - Eco fijo que **titila**: con el filtro de WebMet el terreno aparece y desaparece de un barrido al otro. Medido
      en las sierras de Córdoba (6 h, 38 barridos): mediana 0,38 cambios por paso; donde llovió, 0,03. Regla:
      presente ≥ 30 %, cambia en ≥ 20 % de los pasos, media ≤ 40 dBZ, con ≥ 12 barridos (historia: 2 h para 1 h, 3 h
      para 3 h, 24 h para 24 h).
    - Con 24 h también el eco **quieto y parejo** (≥ 85 % de los barridos, desvío ≤ 4 dB).
    - Por barrido: **franjas** largas y finas que apuntan al radar (interferencia) y **puntitos** sueltos débiles.
    - Es una estimación: puede dejar alguno o recortar algo de lluvia justo sobre las sierras.
  - **Velocidad (17/12/2026):** decodificador PNG con un bucle por filtro (13× más rápido); 1 h y 3 h se calculan
    en zoom 7 (~1 km) y se amplían; hasta 10 pedidos a la vez a WebMet. Servidor recién despierto, vista grande de
    compu: 1 h ~18 s, 3 h ~10 s, 24 h ~90 s; después, cada volumen nuevo suma en un instante.
  - Probado y descartado: sumar cada lugar solo con su radar más cercano. Dejaba cortes rectos y zonas sin lluvia
    donde el más cercano ve peor (haz tapado); se volvió al máximo de todos los radares, como el resto del mosaico.
  - **Falta:** interpolar el movimiento entre barridos. Hoy las tormentas rápidas quedan como «cuentas de collar»
    (está dicho en la (i)). Necesita el vector de movimiento por zona y las teselas vecinas: pesado para Render gratis.

---

## Granizo

### MESH (Maximum Estimated Size of Hail, tamaño máximo estimado) — 🟡 aproximado por tormenta

> **Actualización (17/12/2026): versión aproximada por tormenta, hecha.** WebMet publica `/api/v1/tops-cores`: para
> cada núcleo, el OHMC calcula con el volumen completo el dBZ del núcleo, su contorno y el tope (nivel más alto de una
> grilla 3D cada ~586 m con eco ≥ ~30 dBZ, en m sobre el radar, con su dBZ). Con eso y las isotermas de 0 °C y −20 °C
> del GFS (NOAA, bucket público de AWS, grilla de 1°, pedidos por rango) se arma un perfil vertical de dos puntos
> (núcleo a la altura del haz de 0,5°, tope arriba, recta entre los dos) y se calculan POH (Foote/Delobbe y Holleman:
> 0,319 + 0,133·ΔH), MESH (Witt 1998) y densidad de VIL por núcleo. Es orientativo y tiende a subestimar: una
> tormenta real mantiene el eco alto más arriba que la recta. Código: `server/estimar-granizo.ts`,
> `server/providers/gfs/`, `src/radar/poh-layer.ts`.

- **Qué es:** tamaño máximo esperable del granizo.
- **Unidad:** mm. **Tipo:** derivado (empírico).
- **Cómo se calcula:** integra la energía cinética del granizo (SHI) entre la isoterma de 0 °C y la de −20 °C.
- **Necesita:**
  - **Volumen 3D de Z.**
  - Alturas de 0 °C y −20 °C: de modelo, por ejemplo
    [Open-Meteo `freezing_level_height`](https://open-meteo.com/en/docs) (la de −20 °C habría que buscarla).
- **Radar:** cualquiera.
- **Algoritmos:**
  - Witt et al. 1998, *Wea. Forecasting* 13: 286–303.
  - [Murillo y Homeyer 2019, *JAMC* 58](https://impacts.ucar.edu/en/publications/severe-hail-fall-and-hailstorm-detection-using-remote-sensing-obs/)
    recalibró MESH. Tiene un [corrigendum](https://impacts.ucar.edu/en/publications/corrigendum-severe-hail-fall-and-hailstorm-detection-using-remote/) en las ecuaciones.
  - Código: [pyhail](https://pypi.org/project/pyhail/) (BoM, MIT): MESH con 4 calibraciones, POSH, HDR, HSDA y
    acumulación.
- **Viabilidad:** sin volúmenes, **no**. Es el producto que pediste para "tamaño del granizo". Hay que decirlo claro:
  con Z máx y ZDR a 0,5° **no se puede estimar el tamaño** sin inventar.
- Además, las calibraciones son de banda S (EE. UU.) o de Australia; en banda C habría que validar con reportes locales.

### POH (Probability of Hail, probabilidad de granizo) — 🟡 aproximado por tormenta (ver la nota de MESH)
- **Qué es:** probabilidad de granizo de cualquier tamaño en superficie.
- **Unidad:** %. **Tipo:** derivado.
- **Necesita:** altura del tope de 45 dBZ menos la altura de 0 °C (Waldvogel 1979; Witt 1998). Requiere volumen 3D.
- **Viabilidad:** no, sin volúmenes. Ver HDR (🟢) como alternativa honesta.

### SHI (Severe Hail Index, índice de granizo severo) — 🔴
- **Qué es:** el paso intermedio de MESH: flujo de energía cinética del granizo.
- **Unidad:** J m⁻¹ s⁻¹. **Necesita:** volumen 3D y alturas de 0 y −20 °C. **Tipo:** derivado.
- **Viabilidad:** no.

### Hail Accumulation (granizo acumulado) — 🔴
- **Qué es:** cuánto granizo se juntó en el suelo, en espesor o masa.
- **Unidad:** mm o kg/m². **Necesita:** volumen y, en general, polarimetría. **Tipo:** derivado, experimental.
- **Algoritmos:** pyhail trae una opción de acumulación ("hAcc").
- **Viabilidad:** no. Con datos de campaña (RELAMPAGO) se podría investigar.

### VIL (Vertically Integrated Liquid) — 🔴
- **Qué es:** agua líquida integrada en la columna. Valores altos = tormenta con mucho contenido; se usó como guía
  de granizo.
- **Unidad:** kg/m². **Necesita:** volumen 3D de Z. **Radar:** cualquiera. **Tipo:** derivado.
- **Referencia:** Greene y Clark 1972, *Mon. Wea. Rev.*
- **Viabilidad:** no. **Ojo:** calcularlo con el Z máx de la columna como si fuera un perfil sería inventar.

### VIL Density (densidad de VIL) — 🔴
- **Qué es:** VIL dividido por el tope de eco. Mejor indicador de granizo que VIL solo; ~3,5 g/m³ es un umbral usado.
- **Unidad:** g/m³. **Necesita:** VIL + echo tops, o sea volumen. **Tipo:** derivado.
- **Referencia:** Amburn y Wolf 1997, *Wea. Forecasting* 12
  ([resumen NWS](https://www.weather.gov/lmk/vil_density), [validación NWS](https://repository.library.noaa.gov/view/noaa/6684)).
- **Viabilidad:** no.

### 🟢 Lo que sí se puede para granizo: HDR (Hail Differential Reflectivity)
No estaba en tu lista, pero es la alternativa real con nuestros datos.

- **Qué es:** cuánto se aparta el punto de lo que daría lluvia pura en el par (Z, ZDR):
  HDR = Z − f(ZDR).
  - La lluvia fuerte tiene Z alto **y** ZDR alto.
  - El granizo tiene Z alto con ZDR cerca de 0.
- **Unidad:** dB. **Tipo:** derivado (indicador).
- **Necesita:** Z y ZDR del **mismo barrido**: `DBZH` y `ZDR` a 0,5°, públicos en los RMA.
- **Radar:** **polarimétrico** (solo RMA, no AR).
- **Referencias:**
  - [Aydin, Seliga y Balaji 1986, *J. Climate Appl. Meteor.* 25](https://pure.psu.edu/en/publications/remote-sensing-of-hail-with-a-dual-linear-polarization-radar/).
  - Implementado en [pyhail](https://pypi.org/project/pyhail/) ("HDR … estimates hail size from ZH and ZDR").
- **Viabilidad: alta**, como capa "Posible granizo (estimado)".
- **Límites:**
  - Ve granizo **cerca del suelo** solo cerca del radar: a 0,5° el haz está a ~1,5 km de altura a 100 km y a ~3,5 km
    a 200 km.
  - La atenuación en banda C baja Z y ZDR detrás de núcleos fuertes.
  - El tamaño que se le asocia (Depue et al. 2007) es de banda S: **no prometer tamaño**, solo "señal de granizo".
- Combinado con COLMAX ≥ 55–60 dBZ y el salto de rayos, da un indicador de "celda con granizo probable" que no inventa nada.

---

## Viento y seguimiento de tormentas

### Storm Motion Vector y Storm Tracking — 🟢 ya está
- **Qué es:** hacia dónde y a qué velocidad se mueve cada celda, y por dónde pasó e irá.
- **Unidad:** km/h y grados. **Necesita:** Z en barridos sucesivos. **Radar:** cualquiera. **Tipo:** derivado.
- **En Nubento:** seguimiento propio con QC y zona de posible desvío.
- **Código para mejorarlo:**
  - [tobac](https://github.com/tobac-project/tobac) (BSD-3).
  - [pysteps](https://github.com/pySTEPS/pysteps): flujo óptico y nowcasting probabilístico
    ([paper GMD 2019](https://gmd.copernicus.org/articles/12/4185/2019/)).
  - TITAN, en [LROSE](https://github.com/NCAR/lrose-core).
- **Datos por tormenta (hecho):** cada celda seguida muestra en el mapa su ritmo de rayos GLM y si sube; al tocarla,
  el ritmo de hace 10 min, el salto de rayos y, si el OHMC lo publica, el tope del eco y la señal de granizo de su
  volumen. Se apaga con el interruptor "Datos de cada tormenta" en la pestaña Tormentas.
- **Mejora posible:** Z máx, área y tendencia, al estilo de la tabla de celdas de GR2Analyst o RadarScope.

### Azimuthal Shear (cizalladura azimutal) — 🟢 ya está (producto "Rotación")
- **Qué es:** cuánto cambia la velocidad radial "de costado". Valores altos = rotación (mesociclón). El
  complemento, DivShear, marca divergencia (reventones, outflow).
- **Unidad:** s⁻¹ (×10⁻³). **Tipo:** derivado.
- **Necesita:** velocidad radial de un barrido. Hacen falta dealiasing y QC: sacar ecos de < ~20 dBZ y ruido.
- **Radar:** Doppler (los RMA y AR lo son).
- **Algoritmo:** LLSD (Smith y Elmore 2004), actualizado y corregido en
  [Mahalik et al. 2019, *Wea. Forecasting* 34](https://repository.library.noaa.gov/view/noaa/25111). La guía de MRMS
  lo describe en [Azimuthal Shear](https://vlab.noaa.gov/web/wdtd/mrms-products-guide/-/asset_publisher/IxcQMoMMU83h/content/azimuthal-she-2).
- **Viabilidad:** media-alta con `VRADo`.
- **Límites:**
  - Alcance ~117 km.
  - Un solo barrido: es "baja altura" solo cerca del radar.
  - VRADo es el dato **sin filtrar** y con escala ±30 m/s: hay que corregir el aliasing.
  - Cuantización por la paleta.
  - Un píxel de ~1,2 km es grueso para mesociclones chicos.
- **En Nubento:** LLSD 3×3 sobre `VRADo`, en 10⁻³ s⁻¹, con el signo dado vuelta para el hemisferio sur (giro
  ciclónico = horario). Contra el aliasing descarta vecinos con saltos de más de 18 m/s y aplica una mediana 3×3. Solo
  donde hay eco de ≥ 15 dBZ y a más de 6 km del radar. Opción "Sentido": solo ciclónica (por defecto) o ambas.
  Probado con un vórtice de Rankine sintético y **comparado con MRMS de EE. UU.** en 14 barridos de 4 tornados
  ([validacion-rotacion.md](validacion-rotacion.md)). El cálculo da del mismo orden que MRMS con una grilla fina,
  pero la grilla de ~1,2 km de WebMet achata el pico 4 a 6 veces. Por eso la escala se recalibró: 3–4 débil, 4–6
  moderada, 6–8 fuerte, +8 muy fuerte.

### Rotation Track (traza de rotación) — 🟢 ya está
- **Qué es:** el máximo de AzShear en cada punto durante 30, 60 o 120 min. Dibuja por dónde pasó la rotación y si
  se intensificó.
- **Unidad:** s⁻¹. **Necesita:** AzShear de cada barrido. **Tipo:** derivado.
- **Referencia:** [MRMS Rotation Tracks](https://vlab.noaa.gov/web/wdtd/-/rotation-tracks), que advierte huecos
  entre barridos.
- **En Nubento:** opción "Traza" del producto Rotación: máximo de los barridos de los últimos 30, 60 o 90 min.

### Mesocyclone Detection (detección de mesociclones) — 🟡
- **Qué es:** algoritmo que marca circulaciones que cumplen criterios de tamaño, intensidad y **continuidad
  vertical** (NSSL MDA, Stumpf et al. 1998).
- **Necesita:** velocidad en varias elevaciones. **Tipo:** derivado.
- **Viabilidad:** con un solo barrido no se puede hacer el MDA real. Sí se puede marcar "rotación fuerte en
  baja altura" donde AzShear supere un umbral varios barridos seguidos, sin llamarlo mesociclón confirmado.

### Maximum Wind Gust (ráfaga máxima) — 🟡 solo indicadores
- **Qué es:** la ráfaga en superficie.
- **El radar no la mide:** ve la componente radial en altura, no el viento en el suelo.
- **Indicadores honestos, todos estimados:**
  - Velocidad radial máxima cerca del suelo, en m/s. Hay que aclarar que es radial y en altura.
  - DivShear: divergencia de salida en reventones.
  - Seguimiento de la línea de ráfaga.
- MRMS y ProbSevere combinan radar, satélite y modelo para "probabilidad de viento dañino", pero solo para EE. UU.
- **Viabilidad:** mostrar velocidades altas y divergencia como "indicio", nunca como "ráfaga de X km/h".

### 🟢 Salto de rayos (lightning jump) — ya está
- **Qué es:** un aumento brusco del ritmo de rayos de una celda suele adelantar granizo o viento severo.
- **Referencia:** Schultz, Petersen y Carey 2009, *J. Appl. Meteor. Climatol.*
- **En Nubento:** método 2σ con intervalos de 2 min durante 20 min. Hay salto si el último cambio de ritmo supera dos
  desvíos de los 5 anteriores y la celda tiene al menos 5 rayos/min (umbral más bajo que con LMA porque el GLM ve
  menos rayos). Cada rayo va a la celda más cercana, movida según su velocidad. El GLM ubica con ±10 km de error.
  Si faltan minutos de rayos en esos 20 min, el salto no se evalúa y se avisa.

---

## Resumen de viabilidad

| Producto | Unidad | Radar | ¿Observado? | Nubento |
|---|---|---|---|---|
| Reflectividad base | dBZ | cualquiera | observado | 🟢 ya está |
| Reflectividad compuesta | dBZ | cualquiera | derivado simple | 🟢 ya está |
| ZDR | dB | polarimétrico | observado | 🟢 ya está (RMA) |
| CC / ρHV | 0–1 | polarimétrico | observado | 🔴 no público (pedir) |
| KDP | °/km | polarimétrico | derivado | 🔴 no público (pedir) |
| HCA | clases | polarimétrico | derivado | 🔴 |
| Echo tops | km | cualquiera | derivado | ✅ por tormenta (núcleos del OHMC) |
| Intensidad de lluvia | mm/h | cualquiera | derivado | 🟢 estimado |
| Acumulado 1 h / 3 h | mm | cualquiera | derivado | 🟢 estimado |
| Acumulado 24 h | mm | cualquiera | derivado | 🟢 estimado (z6, incremental) |
| MESH | mm | cualquiera + 0/−20 °C | derivado | ✅ aprox. por tormenta (núcleo + tope OHMC + GFS) |
| POH | % | cualquiera + 0 °C | derivado | ✅ por tormenta (núcleo + tope OHMC + GFS) |
| SHI | J m⁻¹ s⁻¹ | cualquiera | derivado | 🔴 |
| Granizo acumulado | mm | polarimétrico | derivado | 🟢 como traza de la señal (HDR máx. 30–90 min), sin mm |
| VIL / densidad de VIL | kg/m² · g/m³ | cualquiera | derivado | ✅ densidad de VIL por tormenta (aprox.) |
| **HDR (señal de granizo)** | dB | polarimétrico | derivado | 🟢 estimado (RMA, cerca del radar) |
| Movimiento y seguimiento | km/h | cualquiera | derivado | 🟢 ya está |
| AzShear (Rotación) | 10⁻³ s⁻¹ | Doppler | derivado | 🟢 ya está (estimado) |
| Traza de rotación | 10⁻³ s⁻¹ | Doppler | derivado | 🟢 ya está |
| Mesociclones (MDA) | — | Doppler, varias elevaciones | derivado | 🟡 solo "rotación en baja altura" |
| Ráfaga máxima | km/h | — | no se mide | 🟡 solo indicios: Divergencia |
| **Divergencia (reventones)** | 10⁻³ s⁻¹ | Doppler | derivado | 🟢 estimado, con traza |
| **Salto de rayos** | rayos/min | satélite GLM | derivado | 🟢 ya está |

## Propuesta de orden

1. ✅ **Intensidad de lluvia + acumulado 1 h/3 h** (estimado, Z‑R con opción Marshall‑Palmer o convectiva). Fácil, útil
   para cualquiera.
2. ✅ **Señal de granizo HDR** en los RMA, con el alcance donde tiene sentido dibujado en el mapa.
3. ✅ **Datos por tormenta** en el seguimiento: ritmo de rayos, **salto de rayos**, tope y granizo del OHMC.
4. ✅ **AzShear + traza de rotación**, comparado con MRMS y con la escala recalibrada.
5. **Pedido al OHMC / SMN:** acceso a `RHOHV` y `KDP` (ya existen en WebMet) y, si se puede, a volúmenes. Con
   volúmenes se abren MESH, POH, VIL, densidad de VIL, topes y HCA.
   - Mientras tanto, probar esos algoritmos con los datos abiertos de RMA1 de
     [RELAMPAGO](https://data.eol.ucar.edu/dataset/553.022) y con [pyhail](https://pypi.org/project/pyhail/).

Todo lo derivado va **etiquetado como estimado**. Cada producto nuevo sería una opción que se puede apagar, con su
(i) explicando qué es y qué no es.

## Enlaces

**Guías y algoritmos**
- Bedka y otros (2010), topes que sobresalen: https://www.ssec.wisc.edu/~jasono/papers/bedka_jamc_feb2010.pdf
- EUMETSAT CWG, guía de buenas prácticas 2014 (U/V fría, anillo frío; secciones 4.4 y 4.5): https://cwg.eumetsat.int/res/pdf/BP-EUMETSAT_20140612.pdf
- EUMETSAT CWG, topes que sobresalen y V realzada: https://cwg.eumetsat.int/overshooting-top-and-enhanced-v-detections/
- Bourgouin (2000), método de tipo de precipitación, código de NOAA: https://github.com/NOAA-EMC/UPP/blob/develop/sorc/ncep_post.fd/CALWXT_BOURG.f
- MRMS Products Guide (NOAA WDTD): https://vlab.noaa.gov/web/wdtd/mrms-products-guide/
- MRMS Rotation Tracks: https://vlab.noaa.gov/web/wdtd/-/rotation-tracks
- Mahalik et al. 2019 (LLSD): https://repository.library.noaa.gov/view/noaa/25111
- Park et al. 2009 (HCA): https://arrc.ou.edu/~guzhang/Polarimetry/img/class/Park2009.pdf
- Murillo y Homeyer 2019 (MESH): https://impacts.ucar.edu/en/publications/severe-hail-fall-and-hailstorm-detection-using-remote-sensing-obs/
- Aydin et al. 1986 (HDR): https://pure.psu.edu/en/publications/remote-sensing-of-hail-with-a-dual-linear-polarization-radar/
- VIL density (NWS): https://www.weather.gov/lmk/vil_density

**Código abierto**

- Py-ART `retrieve`: https://pyart.readthedocs.io/en/latest/API/generated/pyart.retrieve.html
- pyhail: https://pypi.org/project/pyhail/ · https://openradargithubio.readthedocs.io/en/latest/posts/packages/pyhail.html
- wradlib: https://github.com/wradlib/wradlib
- pysteps: https://github.com/pySTEPS/pysteps
- tobac: https://github.com/tobac-project/tobac
- LROSE (TITAN): https://github.com/NCAR/lrose-core

**Datos**

- NEXRAD en AWS: https://registry.opendata.aws/noaa-nexrad/
- GOES-19 RRQPE: https://catalog.data.gov/dataset/noaa-goes-r-series-advanced-baseline-imager-abi-level-2-rainfall-rate-quantitative-precipi
- RMA1 RELAMPAGO (NCAR EOL): https://data.eol.ucar.edu/dataset/553.022
- Open-Meteo: https://open-meteo.com/en/docs

## Velocidad relativa a la tormenta (SRV) — 🟢 estimado
- **Qué es:** la velocidad Doppler menos el movimiento de las tormentas: muestra la circulación propia de la tormenta
  (rotación, entradas y salidas de aire) sin el sesgo de que toda la tormenta se mueve.
- **Cómo:** movimiento = mediana de los desplazamientos de los núcleos del OHMC (`/tops-cores`) entre volúmenes
  seguidos, emparejados por vecino más cercano mutuo (`stormMotion` en `src/radar/nucleos.ts`). Luego
  `srvField` resta la componente radial de ese vector en cada píxel. Si no hay tormentas para medir, se muestra la
  velocidad común y la barra lo dice.
- **Límites:** un solo vector para todo (las tormentas de otra zona pueden moverse distinto); velocidad sin filtrar.

## Divergencia (reventones y ráfagas) — 🟢 estimado
- **Qué es:** cuánto cambia la velocidad Doppler a lo largo del haz (∂V/∂r). Si el aire pasa de acercarse a alejarse
  del radar en pocos km, se está abriendo: la firma de un reventón (downburst) o del frente de ráfagas.
- **Cómo:** el mismo ajuste de plano LLSD 3×3 que la rotación (`azShearField`, modo `'div'`), proyectado en la
  dirección radial en lugar de la azimutal. Solo se pinta lo positivo (divergencia). Máscara de eco y gris de fondo
  compartidos con Rotación. Traza opcional de 30/60/90 min.
- **Límites:** barrido de 0,5° (lejos pasa alto), solo la componente hacia el radar, reventones de pocos minutos
  entre barridos de ~5–10 min, velocidad sin filtrar (saltos > 18 m/s descartados). No es viento medido.

## Traza de granizo — 🟢
- La señal de granizo (HDR) máxima de cada punto en 30/60/90 min: la franja por donde pasó («hail swath»). Con traza
  no se dibuja el rayado POH por tormenta (es de un momento).


## Nubes del satélite (GOES-19) — 🟢 observado

- **Fuente**: NOAA, datos abiertos en AWS (`noaa-goes19`, producto ABI-L2-CMIPF, disco completo cada 10 min).
  Canal 13 (infrarrojo 10,3 µm, ~24 MB) y canal 1 (visible azul 0,47 µm, ~74 MB). El canal 2 (rojo, 0,5 km)
  pesa 370 MB por imagen: no se usa.
- **Servidor**: baja cada archivo una vez, recorta Argentina y lo guarda en un byte por punto (infrarrojo cada
  0,025°, visible cada 0,0125°). Navegación con las fórmulas de la guía de usuario del GOES-R (PUG). Visible solo
  para la última hora y solo si es de día en alguna parte de la zona.
- **Proceso aparte** (`server/providers/goes/abi-proc.ts`): leer una imagen visible lleva ~1 s de CPU y ~170 MB.
  En el servidor chico eso trababa el radar, así que corre en otro proceso con prioridad baja. Baja el archivo
  directo al disco, lo lee por franjas y se cierra a los 60 s sin trabajo (libera la memoria). El índice grilla →
  píxel se guarda en un archivo temporal para no recalcularlo.
- **Visible**: el archivo trae reflectancia × cos(ángulo del sol); se divide por el coseno (mínimo 0,25) para que
  el atardecer no se vea oscuro.
- **Livianas**: las teselas van en PNG con paleta (16 tonos × 16 opacidades para las nubes; los escalones de la
  leyenda para la lluvia), ~12–16 KB en vez de ~55 KB. Nubes hasta zoom 7 y lluvia hasta 6 (más cerca se amplían).
  La animación baja solo las imágenes del rato que muestra el radar. La primera respuesta no espera el visible.
- **Teselas "nubes"**: de día el visible, de noche el infrarrojo; en el amanecer y el atardecer se mezclan según la
  altura del sol (todo visible con el sol a más de ~10°). Tema oscuro: nubes blancas; claro: gris pizarra.
- **Lluvia estimada por satélite** — 🟡 estimado (Capas → Lluvia por satélite). NOAA dejó de publicar su producto
  abierto (RRQPE) en noviembre de 2026 y el reemplazo es por suscripción, así que se calcula acá:
  - **Calibración en vivo** (`server/providers/goes/lluvia.ts`, `shared/lluvia-sat.ts`): cada 20 min se toma una
    imagen infrarroja y la lluvia de todos los radares a la misma hora. El disco se barre de norte a sur, así que
    Argentina pasa ~7,5 min después del inicio. Se usa Z 0,5° filtrada, Z‑R convectiva con tope de granizo, hasta
    200 km de cada radar. Las teselas son de zoom 5 (~5 km, ~50 pedidos a WebMet por comparación) y solo se piden
    mientras alguien mira la capa. Como WebMet publica con 10–15 min de atraso, se compara una imagen de hace
    ≥ 20 min.
  - **Emparejamiento de distribuciones** (probability matching, la idea de Calheiros y Zawadzki, 1987, para
    calibrar Z‑R): donde miran los radares, las nubes ordenadas de la más fría a la más cálida reciben las lluvias
    ordenadas de mayor a menor. Se juntan las comparaciones de la última hora. No hay coeficientes fijos: qué parte
    llueve y cuánto salen de los radares de ese momento.
  - **Sin lluvia sobre los radares** (menos de ~1500 celdas con ≥ 1 mm/h) no hay estimación, y la capa lo dice.
  - **Se pinta** desde 0,5 mm/h y solo fuera del alcance de los radares que respondieron (donde hay radar, manda el
    radar). Misma paleta que «Lluvia» del radar.
  - **Límites**: el satélite ve el tope de la nube, no la lluvia. Los yunques de cirros fríos pueden dar lluvia
    donde no hay, y la lluvia de nubes bajas y cálidas no se ve. Es una curva para todo el país, sin corrección de
    paralaje (un tope de 12 km aparece corrido hacia el sur ~9 km en el norte del país, ~11 km a −35° y ~16 km en Patagonia). Sirve para ver dónde hay tormentas fuera del
    radar, no para medir milímetros.
  - **Tipo de precipitación** (lluvia, nieve, aguanieve, hielo, lluvia engelante) — 🟡 esperado por el modelo
    (`shared/tipo-precip.ts`, `server/providers/gfs/index.ts`). Ni el radar ni el satélite distinguen nieve de
    lluvia, así que se usa el perfil de temperatura del GFS 1° (2 m + niveles de 1000 a 250 hPa) con el método de
    Bourgouin (2000, *Weather and Forecasting* 15:583–592), copiado del código operativo de NOAA
    (`CALWXT_BOURG.f` en NOAA-EMC/UPP). Se calculan las áreas de energía de las capas cálidas (> 0 °C) y frías y
    se decide con sus umbrales (5,6 y 13,2 J/kg en superficie; 66 + 0,66·área y 46 + 0,66·área para el hielo y la
    lluvia engelante). Cuando el método queda «al azar» se muestra «aguanieve» o «hielo o engelante».
    - En la capa de satélite cada tipo tiene su paleta: lluvia (la de siempre), nieve en blanco y lavanda,
      aguanieve en rosas, hielo/engelante en ocres. La intensidad es en **mm/h de agua** (1 mm/h de agua ≈ 1 cm/h
      de nieve, a grandes rasgos).
    - Al tocar el radar (Z o lluvia ≥ 15 dBZ) se agrega el tipo si no es lluvia, con la nota de que lo dice el modelo.
    - **Límites**: es lo que espera el modelo, no una medición. El GFS tiene el relieve suavizado (~100 km), así que
      en la cordillera puede fallar el nivel de la nieve; no usamos los campos CRAIN/CSNOW del GFS porque solo
      existen donde el modelo llueve.

## Tormentas fuertes por satélite (topes que sobresalen) — 🟢 calculado de datos observados

Capas → Tormentas fuertes. Anda en todo lo que ve el satélite, **también donde no hay radar** (Chile, Uruguay,
Paraguay, sur de Brasil), así que sirve para cuando Nubento se extienda a la región.

- **Qué es**: cuando la corriente ascendente de una tormenta es muy fuerte, la nube atraviesa la tropopausa y su
  tope queda como una burbuja más fría que el yunque que la rodea (overshooting top). Es la señal satelital de las
  tormentas capaces de dar granizo grande.
- **Método** (`shared/topes.ts`): «IRW-texture» de Bedka y otros (2010, *J. Appl. Meteor. Climatol.* 49:181–202),
  sección 3a, con sus números textuales sobre el canal 13 del GOES-19:
  - píxeles ≤ 215 K y ≤ la temperatura de la tropopausa del GFS en ese lugar (campo `TMP:tropopause`);
  - del más frío al más cálido; se saltea el que tiene otro más frío a menos de 15 km;
  - yunque: 16 direcciones a 8 km (4 píxeles de 2 km); cuentan los ≤ 225 K y tiene que haber al menos 5;
  - es tope que sobresale si está al menos 6,5 K más frío que el promedio del yunque.
  - Altura sobre el yunque: la diferencia dividida por 7–9 K por km (el rango que cita el mismo trabajo: Negri
    1982; Adler y otros 1983). 6,5 K son ~0,7–0,9 km.
- **Rayos** (`server/providers/goes/topes.ts`): se cuentan los del GLM a menos de 10 km del tope (la distancia que
  usa el trabajo para comparar con rayos) en los 10 min alrededor del barrido. Bedka y otros encontraron rayos a
  menos de 10 km en el 46 % de los topes que sobresalen contra el 21 % de los píxeles fríos comunes (78 % y 55 %
  con topes de menos de 200 K). Rojo: con rayos; ámbar: sin rayos o sin datos de rayos de esa hora (el servidor
  guarda solo la última media hora).
- **Costo**: ~5–20 ms por imagen (solo se miran los píxeles ≤ 215 K); se guarda por imagen y corrida del GFS.
- **Límites**: con 6,5 K el trabajo reporta 16–39 % de falsas alarmas sobre imágenes simuladas del ABI, según qué
  altura se tome como verdad (tabla 1).
  Nuestra grilla es de ~2,5 km (el canal 13 tiene 2 km en el centro del disco y algo más sobre Argentina), sin
  corrección de paralaje (ver nubes). La tropopausa sale de un pronóstico de 1°. Indica dónde hay una corriente
  ascendente muy fuerte, no confirma granizo ni viento en superficie.

### U o V fría (enhanced-V) y anillo frío — 🟢 calculado de datos observados

Con los topes prendidos, un segundo anillo violeta y una línea punteada marcan los topes con U/V fría.

- **Qué es**: el tope que sobresale frena el viento de arriba, que lo rodea; los "brazos" fríos forman una U o V
  abierta viento abajo y encierran una zona más cálida (o un anillo cerrado, el «cold ring»). Al par tope frío +
  zona cálida se le dice «anvil thermal couplet» (ATC).
- **Método** (`findColdUV` en `shared/topes.ts`): el objetivo de Bedka y otros (2010) tal como lo describe la guía
  de buenas prácticas del Convection Working Group de EUMETSAT (BP-EUMETSAT 2014, sección 4.5), con sus números:
  - se parte de los topes que sobresalen;
  - la zona cálida se busca a menos de 35 km del tope y a ±45° de la dirección del viento en 250 hPa (GFS,
    campos `UGRD/VGRD:250 mb`);
  - el tope tiene que ser al menos 10 K más frío que el promedio de 3×3 píxeles de la zona cálida;
  - la zona cálida tiene que tener 225 K o menos (es yunque, no cielo despejado);
  - controles espaciales para que sea una zona cálida rodeada de yunque frío y no el borde del yunque. **La guía no
    da estos números**, así que son de Nubento: el promedio 3×3 tiene que ser el más cálido de su entorno de 5×5 y,
    en 16 direcciones a 8 km (como el yunque del tope), todo tiene que ser yunque (≤ 225 K) y en promedio más frío.
- **Qué tan bien anda** (EE.UU., AVHRR/MODIS, 415 casos de Brunner y otros 2007): detecta ~53 % de las U/V frías
  con 20 % de falsas alarmas; el 76 % de las tormentas con U/V detectada dieron tiempo severo (contra 62 % de las
  que no se detectaron). La causa principal de no detectarla es no encontrar el tope; las falsas alarmas vienen de
  zonas cálidas entre yunques vecinos. Brunner y otros (2007) vieron que con tope ≤ 205 K y diferencia ≥ 7 K más del
  90 % dio tiempo severo (veranos 2003–2004).
- **Límites**: esas cifras son de EE.UU. y con otros satélites; acá no hay validación propia todavía. Con píxeles de
  ~2,5 km la V se ve peor que en las imágenes de 1 km (la guía lo aclara). Es una señal de tormenta severa, no
  confirma granizo, viento ni tornado.

### Zona que cubre el satélite

Infrarrojo, visible y rayos del GOES-19: de 76° O a 47° O y de 56° S a 18° S. Entra toda Argentina, Chile hasta
Aysén/Magallanes, Uruguay, Paraguay entero (un poco más al norte de su límite) y el sur de Brasil (Rio Grande do
Sul, Santa Catarina y Paraná), justo la parte del corredor de tormentas donde no hay radares públicos.

### Inestabilidad (CAPE y LI) — 🟢 producto oficial de NOAA

Satélite → Inestabilidad (CAPE). Producto **ABI-L2-DSIF** de NOAA («Derived Stability Indices»), cada 10 min,
~10 km, **solo con cielo despejado** (control de calidad del archivo: se usan «bueno» y «degradado por ángulo»; el
resto, sobre todo nubes, queda sin dato). NOAA saca perfiles de temperatura y humedad de los canales infrarrojos del
ABI con el GFS de punto de partida y de ahí calcula CAPE, LI, TT, KI y SI.

- **CAPE** (J/kg): energía de una burbuja que sube. Capa en el mapa (escala 100–4000+; lo poco casi transparente).
- **LI** (K): temperatura en 500 hPa del aire menos la de la burbuja. Negativo = inestable. En la tarjeta del punto
  con palabras orientativas (> 0 estable, 0 a −3 algo inestable, −3 a −6 inestable, < −6 muy inestable).
- Se baja (3 MB) solo cuando alguien mira la capa o toca el mapa; se guarda la imagen más nueva.
- Es el "combustible": no dice si se va a disparar una tormenta ni mide el viento (cizalladura).
- Ficha de NOAA: https://www.goes-r.gov/products/baseline-derived-stability-indices.html

### Tope que se enfría — 🟢 medido (sin umbral de severidad)

Al tocar el mapa: «Tope de nube, cambio» = promedio del infrarrojo en un cuadrado de ~10 km en esta imagen menos el
de la anterior (10 min antes). Es la idea del método «de caja» de UW-CIMSS (Sieglaff y otros, en la guía de
EUMETSAT 2014, sección 3.2): enfriarse = la nube crece. **Límites**: la guía aclara que hace falta lógica compleja
para separar el enfriamiento real del que produce el movimiento de las nubes, así que con tormentas que se mueven
rápido el número puede engañar. No se marca "severo" con ningún valor: el umbral que se cita en la literatura
(Roberts y Rutledge 2003) no se pudo leer en la fuente original (la revista de la AMS bloquea las descargas
automáticas), así que no se usa.

### Lo que se investigó y no se agregó

- **Pluma de cirros sobre el yunque (AACP)**: muy buena señal de tiempo severo (Bedka y otros 2018), pero en el
  trabajo que se pudo leer (Homeyer, McAuliffe y Bedka 2017, J. Atmos. Sci.) las plumas se identifican **a ojo**
  (sombras en el visible, textura y que son "más cálidas que el yunque"), sin un umbral numérico. La U/V fría ya
  marca parte de eso (zona cálida viento abajo del tope). Si aparece un método objetivo publicado, se suma.

## Parámetros del satélite (botón «Satélite»)

Al lado del producto del radar: nubes (con «Foto» o «Colores»), lluvia estimada y tormentas fuertes / señal de
granizo. Se pueden prender juntos y andan con el radar apagado.

- **Topes en colores** (infrarrojo realzado, `irEnhanced` en `shared/satelite.ts`): siempre el canal 13, lo más
  cálido que −30 °C en grises y un color por cada escalón de 10 °C hasta −90 °C. Es solo una paleta sobre el mismo
  dato. La tesela usa pocos colores (~20) para pesar como la de nubes (~15–20 KB).
- **Granizo**: el satélite no lo mide. Lo que da es la señal de una corriente ascendente capaz de sostenerlo (topes
  que sobresalen). El tamaño estimado sale del radar (producto Granizo: HDR, POH y MESH).

- **Qué mostrar** (Nubes · Temperatura · Vapor), un toque:
  - **Nubes**: foto visible de día, infrarrojo en grises de noche.
  - **Temperatura del tope** (canal 13, 10,3 µm): la temperatura de brillo en °C con una escala continua de colores
    debajo de −30 °C (grises arriba). Más frío = tope más alto. Es el mismo dato, solo otra paleta.
  - **Vapor de agua** (canal 9, 6,9 µm, «vapor de niveles medios»): temperatura de brillo de la capa húmeda más
    alta. Oscuro/naranja = aire seco en altura; blanco/celeste/azul = húmedo o nubes altas. Se ve aunque no haya
    nubes (frentes, ondas, chorro, entrada de aire seco). El servidor lo baja (17 MB por imagen) **solo mientras
    alguien lo mira** y guarda la última hora. Las palabras de la tarjeta («aire seco en altura», etc.) son una
    guía cualitativa, no umbrales publicados.
  - Al tocar el mapa: «Tope de nube» y, si se está mirando el vapor, «Vapor de agua» en °C.

## Lectura del punto con todo junto — 🟢

Al tocar el mapa se mezclan el radar, los rayos y el satélite (`src/radar/mezcla.ts`, servidor en
`/api/satelite/punto`):

- **Tormenta** si hubo rayos a menos de 10 km en los últimos 15 min (GLM). Así la define la OMM: una tormenta es
  la que da rayos y truenos. Aunque el radar vea lluvia débil en ese punto, la tarjeta dice «Tormenta · lluvia
  débil a moderada», y la letra chica explica por qué (la parte fuerte puede estar al lado, o el haz pasar por
  arriba lejos del radar).
- **Tormenta fuerte** si además hay un tope que sobresale a menos de 15 km (Bedka y otros 2010).
- **Sin radar** (apagado o fuera de alcance): lo grande es la tormenta si hay rayos o tope que sobresale; si no, la
  temperatura del tope de la nube.
- Siempre se muestran, si hay datos: rayos a 10 km, tope que sobresale, lluvia por satélite (si la capa está
  prendida) y tope de la nube, aunque esas capas no estén prendidas. Los rayos solo existen para la última media
  hora: en cuadros más viejos dice «sin datos de esa hora».
