# Nubento

Mapa del tiempo para Argentina y alrededores: nubes del satélite GOES-19, lluvia estimada por satélite, rayos, tormentas
seguidas una por una, avisos oficiales del SMN, ríos, estaciones y modelos.

## Correr

```bash
npm install
npm run build
npm start                 # http://localhost:8787  (API + web)
```

Desarrollo (dos terminales): `npm run api` y `npm run dev` (Vite en :5173, proxy de `/api`).
Con un **ACP simulado** (etiquetado `[SIMULACIÓN]`) para probar la interfaz: `npm run api:sim`.
Tests: `npm test`.

> En el contenedor de Claude Code hace falta `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`
> para que el servidor salga por el proxy. En un servidor normal no.

## Publicar en Render (gratis)

El repo trae `render.yaml`: en render.com → **New → Blueprint** → elegir este repositorio. Render arma la web
(`npm run build`, que además deja los archivos ya comprimidos) y corre `node server/index.ts`, el servidor completo
con sondeo de fondo. Publica lo que llega a `main`.

Límites del plan gratis (diciembre 2026): 5 GB de tráfico de salida y 500 minutos de build por mes, 512 MB de
RAM y 0,1 CPU. Se duerme tras 15 min sin visitas y tarda alrededor de 1 min en despertar. Sin tarjeta cargada,
si se pasa de un límite Render suspende el servicio hasta el mes siguiente en vez de cobrar.

## PRIV (acceso privado) y alertas a mano

PRIV es una intranet: una pantalla aparte, con su menú, en `/#priv`. Tiene resumen (servidor, novedades), estadísticas de visitas
(solo cantidades por día, sin datos de nadie: `shared/estadisticas.ts`), servidor y cuánto falta para cada límite (`server/medidor.ts`), estado de cada fuente de
datos, accesos, alertas a mano, historial del SMN, comentarios y comunidad. Con la sesión abierta se tienen todos los accesos,
también los de funciones pagas cuando existan: `shared/accesos.ts` (hoy no hay ninguna).

El mapa oficial del SMN a veces muestra zonas que no publica en sus datos abiertos (ver docs/fuentes-smn.md). El
editor de PRIV sirve para copiarlas a mano: Ajustes → **PRIV** (o entrar a `/#priv`) → «Alertas a mano». PRIV es la
parte privada de Nubento: ahí van a ir otras herramientas (reportes, etc.). Lo cargado se ve para
todos, marcado con ✎, y cada visitante lo puede ocultar en Ajustes.

Para activarlo en Render: el servicio → **Environment** → **Add Environment Variable**:

| Variable | Qué poner |
| --- | --- |
| `NUBENTO_PRIV_CLAVE` | La clave de PRIV (mínimo 8 caracteres; mejor 12 o más). Sin esta, PRIV queda apagado. |
| `NUBENTO_GH_TOKEN` | Un token de GitHub para guardar lo cargado (si falta, se borra cada vez que Render duerme el servicio). |

Cómo sacar el token de GitHub: github.com → foto de perfil → **Settings** → **Developer settings** →
**Personal access tokens** → **Fine-grained tokens** → **Generate new token**. Repository access: **Only select
repositories** → este repositorio. Permissions → **Contents: Read and write**. Copiarlo y pegarlo en Render.

Lo cargado se guarda en el archivo `editor/alertas-manuales.json` de la rama `datos-priv` (se crea sola). Render
solo publica `main`, así que guardar alertas no gasta minutos de build. Opcionales: `NUBENTO_GH_REPO` (otro
repositorio) y `NUBENTO_GH_RAMA` (otra rama).

Seguridad: la clave nunca va en el código; después de 5 intentos fallidos desde un mismo lugar, PRIV no deja
probar por 15 minutos. La sesión dura 12 horas.

## Publicar en Netlify

El repo trae `netlify.toml`: Netlify arma la web (`npm run build` → `dist/`) y publica la API como **función**
(`netlify/functions/api.ts`, ruta `/api/*`). Es el mismo código que `server/index.ts` (`server/api.ts`), pero sin
procesos de fondo: los avisos del SMN se actualizan cuando llega un pedido (como mucho uno por feed y por intervalo)
y la CDN de Netlify guarda las respuestas unos segundos (`Netlify-CDN-Cache-Control`). Si el SMN tarda más de 7 s
la API responde 503 "cargando" y la web reintenta sola a los 3 s.

## Estructura

```
shared/warnings.ts          modelo normalizado (servidor y cliente)
server/providers/smn/       adaptador SMN: RSS/HTML + CAP 1.2 → GeoJSON (cap.ts puro, index.ts red/caché/sondeo)
server/geo/zonas.ts         nombres de zona: polígono SMN × departamentos IGN (server/data/departamentos.json)
server/api.ts               la API (/api/*) sobre Request/Response estándar: la usan el servidor Node y Netlify
server/index.ts             HTTP sin framework: API comprimida (brotli/gzip + ETag) y estáticos precomprimidos
netlify/functions/api.ts    la misma API como función de Netlify (avisos a pedido, sin sondeo de fondo)
src/map/basemaps.ts         mapa base intercambiable (OpenFreeMap positron/dark), etiquetas en español
server/providers/sondeos/   globos meteorológicos medidos: partes TEMP (NWS) + archivo IGRA; detalle en docs/sondeos.md
src/warnings/               lógica pura (tiempo, agrupado, punto-en-polígono) + capas MapLibre + sondeo
src/ui/panel.ts             panel / bottom-sheet
shared/lluvia.ts            lluvia estimada: grilla, códigos de un byte y productos (ahora, 1, 3 y 24 h)
server/providers/lluvia/    la estima con nubes y rayos (cálculo propio), guarda 24 h, suma y arma las teselas (docs/lluvia-satelite.md)
server/providers/goes/      GOES-19: nubes, rayos (GLM), topes, tormentas e inestabilidad
src/capas/                  mapa: capas MapLibre, barra de tiempo, menú, opciones, leyenda, pantalla dividida, capturas
docs/fuentes-smn.md         qué está comprobado y qué es inferencia sobre los feeds del SMN
docs/lluvia-satelite.md     cómo se calcula la lluvia estimada, cuánto acierta y sus límites
docs/seguimiento.md         cómo se separan los núcleos y para dónde va cada tormenta
```

La pantalla de inicio está explicada en `docs/inicio.md`.

## Decisiones

- **Sin framework de UI** (TS + DOM): JS inicial ≈ 9 KB gzip. MapLibre (≈ 300 KB gzip) se carga en paralelo con
  `import()`, así el panel con avisos aparece antes que el mapa.
- **El servidor procesa, el cliente dibuja**: el navegador nunca toca XML del SMN (además evita CORS y respeta su caché).
- **Capas meteorológicas debajo de límites y nombres**: los nombres de las ciudades siempre quedan legibles.
- **Filtro temporal por bloques reales**: "Ahora" + cada inicio de aviso futuro.
- **Nombres de zona estimados** cruzando el polígono con límites del IGN (el SMN no los publica); la UI lo aclara.
- **Si el SMN no responde**, se conserva el último dato bueno y se indica el error y su antigüedad.
- **Lluvia por satélite**: el servidor guarda las últimas 24 h y sirve teselas en gris (cada gris es un valor); el navegador
  las pinta con la paleta elegida. Siempre dice «estimada». Ver `docs/lluvia-satelite.md`.
- **Animación sin recargas**: al animar quedan cargados todos los cuadros y solo cambia la opacidad (tope de 36 capas).
- **Pocas opciones y a la vista** (paleta, suavizado, opacidad, duración, seguimiento), guardadas en el navegador.
- **Pantalla para celular o computadora**: la primera visita pregunta desde dónde se usa (con el logo animado) y arma
  la pantalla según eso; se cambia en Ajustes, junto con tema, animaciones, resaltado del mapa y referencias.
- **Tocá el mapa y mirá el valor**: lluvia estimada ahora y acumulada, rayos a 10 km, tope de la nube y tipo de
  precipitación (GFS), con la hora. Con rayos cerca dice «Tormenta».
- **Rayos del satélite GOES-19** (NOAA, datos abiertos): el servidor lee los archivos del GLM (uno cada 20 s) y manda
  solo los puntos; en el mapa, rayitos de ~7-11 px coloreados por antigüedad. El satélite no mide polaridad (+/−) y
  la web lo dice. Ver `docs/fuentes-glm.md`.
- **Nubes del satélite GOES-19** (Satélite → Nubes): de día la foto visible, de noche el infrarrojo, cada 10 min y
  debajo de la lluvia.
- **Parámetros del satélite** (botón Satélite): nubes en foto, temperatura del tope en colores o vapor de agua (canal 9),
  inestabilidad (CAPE y LI oficiales de NOAA, con cielo despejado), cuánto se enfría el tope al tocar y
  tormentas fuertes.
- **Tormentas fuertes por satélite** (Satélite → Tormentas fuertes): topes que sobresalen del yunque (método de Bedka y
  otros 2010, con la tropopausa del GFS) y sus rayos del GLM, más la U/V fría (zona cálida viento abajo del tope,
  con el viento de 250 hPa; guía de EUMETSAT). Anda en Argentina, Chile, Uruguay, Paraguay
  y el sur de Brasil.
- **Movimiento estimado de las tormentas**: hacia dónde iría cada tormenta con rayos si sigue igual, comparando la imagen
  del satélite con las anteriores. Rotulado como estimación; se puede apagar.
- **Mapa más legible**: límites de provincias marcados desde lejos y capitales y ciudades grandes resaltadas (opción).
- **Paletas propias**: la lluvia se pinta en el navegador con la paleta elegida (de Nubento, daltonismo, `.pal`
  importadas o creadas con el editor). La leyenda siempre usa la misma paleta que el mapa.
