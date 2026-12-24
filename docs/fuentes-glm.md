# Rayos: GOES-19 GLM (NOAA)

Relevado el 17/12/2026.

## Qué es

El **GLM** (Geostationary Lightning Mapper) del satélite **GOES-19** (GOES-Este, 75,2° O) es una cámara que mira la
Tierra desde 36 000 km y detecta el destello de los rayos de día y de noche. Cubre toda la Argentina.

- Ve **todos los rayos**: entre nubes y de nube a tierra, **sin distinguirlos**.
- **No mide la polaridad** (rayos positivos o negativos) ni la corriente: eso lo miden solo redes de sensores en tierra
  (Vaisala GLD360, Earth Networks, WWLLN), que son pagas. Blitzortung (red de aficionados) tampoco publica polaridad y
  sus condiciones de uso no permiten tomar sus datos así. Nubento no inventa la polaridad: la leyenda y el menú lo dicen.
- Ubicación aproximada: el píxel del sensor mide ~8 km en el centro del disco y ~10-14 km sobre la Argentina.
- Un "flash" del GLM = un rayo (agrupa los destellos de 330 ms a 2 s de un mismo rayo).

## De dónde sale

- Bucket público de AWS **`noaa-goes19`** (NOAA Open Data Dissemination), sin registro ni clave.
  `https://noaa-goes19.s3.amazonaws.com/?list-type=2&prefix=GLM-L2-LCFA/AAAA/DDD/HH/` (DDD = día del año, hora UTC).
- Producto **GLM-L2-LCFA**: un archivo NetCDF4 (HDF5) cada **20 s**, ~250 KB, publicado ~40 s después.
  Nombre: `OR_GLM-L2-LCFA_G19_s20263510200000_e20263510200200_c….nc` (inicio y fin: año, día, hh, mm, ss, décimas).
- Datos del gobierno de EE. UU.: dominio público. Se atribuye "NOAA GOES-19 (GLM)" en el mapa.

## Cómo se procesa (servidor)

`server/providers/glm/`:

1. A pedido (nadie mirando = ningún pedido) y como mucho cada 20 s: lista las carpetas de la última media hora y baja
   solo los archivos nuevos, los más nuevos primero (12 a la vez).
2. Los lee con **h5wasm** (HDF5 compilado a WebAssembly, software del NIST: `docs/licencias/h5wasm-NIST.txt`). Se leen
   `flash_lat`, `flash_lon`, `flash_time_offset_of_first_event`, `flash_energy` y `flash_quality_flag`. h5wasm no aplica
   `scale_factor`, `add_offset` ni `_Unsigned`: se aplican en `unpack()` según la convención CF del archivo.
3. Se guardan solo los rayos de **calidad buena** (flag 0) dentro de lon −76…−52, lat −56…−20.
4. `/api/rayos?min=5|15|30` devuelve `[lon, lat, segundos antes del último dato, energía óptica en fJ]` (3 decimales:
   ~100 m, de sobra para un dato de ±10 km). Tope 25 000 rayos (los más nuevos).

Medido el 17/12/2026 ~02 UTC (tormentas en Mendoza, San Luis y Córdoba): 104 archivos de 35 min leídos de cero en
2,2 s (~28 ms cada uno); 541 rayos en 15 min = 14 KB de respuesta.

En Netlify, `h5wasm` se sube sin empaquetar (`external_node_modules` en `netlify.toml`): es ESM con el WebAssembly
adentro y necesita `import.meta.url`, que se pierde si la función se empaqueta como CommonJS.

## En la web

- Símbolo chico (rayo de ~7-11 px, o punto de 3-5 px, opción "Símbolo"), coloreado por antigüedad: blanco < 2 min,
  amarillo 2-5, naranja 5-15, gris más viejo. Borde oscuro para que se lean sobre cualquier color del mapa.
- Opciones (menú del mapa, se guardan en el navegador): mostrar u ocultar, ventana 5/15/30 min, símbolo.
- Se piden cada 30 s mientras se ven; con la pestaña oculta, no.
- Al tocar un punto: cuántos rayos hubo a menos de 10 km y hace cuánto el último (observado, ±10 km).

## Cuándo un megarrayo son dos (criterio de Nubento)

La regla de unión del GLM (16,5 km y 330 ms) también junta a dos rayos que caen pegados a la vez. En 23 megarrayos del 24/12/2026 (31.025
pedazos), dentro de un mismo rayo del LCFA el 99 % de la luz nueva apareció a menos de 38 km de la que ya había y el 97,5 % a menos de 22. Por eso:
si uno de los rayos que se unen **arrancó a más de 38 km** de todo lo iluminado antes, se mide aparte (`junto`: lo que darían si fueran uno); si arrancó
a entre 22 y 38, el largo queda en duda (`salto`). En la web esos van con «~». La forma se arma con un punto cada 8 km o más (el píxel del
sensor); una unión de más de 20 km es un tramo donde no se vio luz y va punteada.
