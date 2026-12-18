# Validación de la rotación (AzShear) contra MRMS de EE. UU.

Hecho el 18/12/2026. Pregunta: el producto **Rotación** de Nubento (`azShearField` en `src/radar/derivados.ts`),
¿da números parecidos a los del sistema oficial de EE. UU.? En Argentina no hay una referencia pública. En EE. UU.
sí, y abierta en AWS:

- **Radar:** volúmenes NEXRAD Level II, en el bucket `unidata-nexrad-level2` de AWS. Es la velocidad cruda, sin
  corregir el plegado.
- **Referencia:** MRMS `MergedAzShear_0-2kmAGL_00.50` (bucket `noaa-mrms-pds`), cada 2 min, en grilla de 0,01°.
  La unidad es **0,001/s**, según la [tabla GRIB2 oficial de NSSL](https://github.com/NOAA-National-Severe-Storms-Laboratory/mrms-support/blob/master/GRIB2_TABLES/UserTable_MRMS_v12.2.csv)
  (`209,3,0,MergedAzShear0to2kmAGL,2-min,0.001/s`). Es la misma unidad que usa Nubento (10⁻³ s⁻¹).

## Cómo

1. **`tools/validacion-rotacion/prep.py`** toma el barrido de velocidad más bajo del volumen (0,3°–0,5°, el corte
   Doppler) y lo pasa a teselas de zoom 7 de 256 px, **como las de WebMet**:
   - ~1 km por píxel (la grilla de WebMet medida es de ~1,2 km: ver `fuentes-webmet.md`);
   - velocidad cortada en ±30 m/s, en 256 escalones;
   - hasta 117 km del radar;
   - con la Z del barrido de superficie para la máscara de eco.
   
   También toma MRMS en esos mismos píxeles.
2. **`tools/validacion-rotacion/compara.ts`** corre el `azShearField` de Nubento sin cambios. En el hemisferio norte
   el giro ciclónico es antihorario, así que se da vuelta el signo para comparar con MRMS. Después mide:
   - el **pico propio** a ≤ 4 px (~4 km) del máximo de MRMS (tomado donde hay velocidad completa alrededor);
   - para cada umbral, cuántos píxeles lo superan y cuántos son **falsos**: MRMS < 5 en ±4 px, o sea sin rotación
     cerca.

Se probaron 14 barridos de 4 tornados conocidos, vistos por 5 radares:

| Tornado | Radar | Barridos (UTC) | Pico Nubento | MRMS |
|---|---|---|---|---|
| Mayfield, KY, 11/12/2021 | KPAH | 03:17, 03:23, 03:29, 03:35 | 4,7 · 5,5 · 4,7 · 6,5 | 33 · 35 · 35 · 39 |
| Mayfield, KY, 11/12/2021 | KHPX | 03:21, 03:27 | 1,0 · 5,4 | 18 · 19 |
| Rolling Fork, MS, 25/03/2023 | KDGX | 00:54, 01:00, 01:06 | 5,6 · 1,3 · 2,8 | 20 · 20 · 31 |
| Elkhorn, NE, 26/04/2024 | KOAX | 20:15, 20:27, 20:39 | 5,5 · 6,3 · 7,0 | 13 · 11 · 26 |
| Barnsdall, OK, 07/05/2024 | KINX | 02:27, 02:40 | 5,2 · 3,4 | 27 · 25 |

![Velocidad, rotación de Nubento y MRMS en Mayfield](capturas/validacion-rotacion-mayfield.png)

## Qué dio

- **El signo y la ubicación están bien.** El giro aparece en el mismo lugar que en MRMS, con el sentido correcto
  (también lo verifica el test del vórtice de Rankine).
- **El cálculo está bien; la grilla achata el pico.** Con la velocidad corregida (pyart) y píxeles de ~0,3 km, el
  mismo `azShearField` da 33 donde MRMS da 44 (Mayfield 03:35), y 33 donde da 22 (Rolling Fork 00:54): del mismo
  orden. Con la grilla de ~1 km de WebMet da 7,2 y 5,8. Un tornado mide unos cientos de metros: en un píxel de
  1,2 km la diferencia «se acerca / se aleja» se reparte, y el valor baja 4 a 6 veces. Con la divergencia pasa lo
  mismo o más (60 → 6 y 43 → 6 en los mismos barridos).
- **La escala de palabras vieja era inalcanzable.** Con «fuerte» desde 10 y «muy fuerte» desde 15, ninguno de los
  14 barridos de tornados pasaba de «moderada».
- **El filtro de saltos (18 m/s) hace falta.** Sin él, con la velocidad cruda, aparecen 50 a 200 píxeles ≥ 10 por
  barrido donde MRMS no ve rotación (es plegado). Con 18 m/s, casi ninguno. Subirlo a 25–40 m/s cambia poco el
  pico. Se deja en 18.
- **Falsas alarmas por umbral** (14 barridos, con la velocidad cruda como WebMet):

  | Umbral (10⁻³ s⁻¹) | Píxeles | Sin rotación en MRMS cerca | El pico del tornado lo alcanza |
  |---|---|---|---|
  | ≥ 3 | 1171 | 274 (23 %) | 11 de 14 |
  | ≥ 4 | 483 | 44 (9 %) | 10 de 14 |
  | ≥ 5 | 194 | 11 (6 %) | 8 de 14 |
  | ≥ 6 | 60 | 6 (10 %) | 3 de 14 |
  | ≥ 8 | 4 | 1 | 0 de 14 |

## Qué se cambió

La escala de Rotación y Divergencia pasa a **3–12** (antes 3–25). Las palabras:

| Valor (10⁻³ s⁻¹) | 3–4 | 4–6 | 6–8 | +8 |
|---|---|---|---|---|
| Palabra | débil | moderada | fuerte | muy fuerte |

La paleta corre sus colores a esos cortes: amarillo desde 4, rojo desde 6, magenta desde 8.

## Barridos con interferencia (datos reales de Argentina)

Con la escala nueva se probó en vivo el 18/12/2026 (~04:20 UTC, tormentas en Santa Fe y Córdoba). En RMA1
(Córdoba) y en AR7 (Paraná) a las 04:14, el ruido es como el de EE. UU.: percentil 99,9 de 4 a 5.

Pero el barrido de AR7 de las 04:24 tenía **interferencia**: rayos que salen del radar, con Z de más de 15 dBZ, y
velocidad que era puro ruido. Ahí aparecían cientos de píxeles «fuertes». El filtro de franjas de los acumulados
(`dropStreaks`) no lo limpia, porque las franjas se juntan cerca del radar en una sola mancha.

Lo que sí separa es **qué parte de la tesela da ≥ 4**:

| Teselas | Rotación | Divergencia |
|---|---|---|
| Tornados de EE. UU. y barridos normales de RMA1/AR7 | ≤ 1,5 % | ≤ 2,3 % |
| AR7 04:24 (interferencia) | 4,3–6,9 % | 12–14 % |

Por eso, una tesela con más del 3 % (rotación) o del 6 % (divergencia) de sus píxeles ≥ 4 no se pinta
(`ROT_NOISE_FRAC`). Es provisorio: se midió con un solo barrido con interferencia.

## Límites

- Son 4 tornados de EE. UU. y radares en banda S. Los RMA de Argentina son de banda C, y WebMet puede remuestrear
  distinto a lo que hace `prep.py` (vecino más cercano).
- El «falso» se mide contra MRMS, que mezcla varios radares y toma el máximo de 0–2 km. No es la verdad en el suelo.
- La divergencia no tiene referencia en MRMS abierto. Solo se midió que la grilla la achata igual o más que a la
  rotación.
- Las palabras siguen siendo orientativas: dicen cuán marcada es la señal en esta grilla, no si hay un tornado.
