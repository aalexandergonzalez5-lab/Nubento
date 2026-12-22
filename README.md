# Nubento

Mapa de radar y avisos oficiales del SMN (alertas y Avisos a muy Corto Plazo) para Argentina.
Etapa 1: mapa + avisos. Etapa 2 (en curso): radar de WebMet/OHMC con animación y opciones (`docs/fuentes-webmet.md`):
reflectividad máxima (COLMAX), reflectividad a 0,5° (DBZH), velocidad Doppler (VRAD) y ZDR, con o sin el filtro de
ruido de WebMet.

## Correr

```bash
npm install
npm run build
npm start                 # http://localhost:8787  (API + web)
```

Desarrollo (dos terminales): `npm run api` y `npm run dev` (Vite en :5173, proxy de `/api`).
Con un **ACP simulado** (etiquetado `[SIMULACIÓN]`) para probar la interfaz: `npm run api:sim`.
Con **radar simulado** (tormentas inventadas, marcadas como SIMULACIÓN): `npm run build` y `npm run start:simulado`
(o `npm run api:radar-sim` en desarrollo). Sirve cuando WebMet no responde, p. ej. desde un servidor fuera de Argentina.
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
shared/radar.ts             modelo normalizado de radar (radares, barridos, leyenda)
server/providers/webmet/    adaptador WebMet: parse.ts puro, productos.ts (catálogo verificado), index.ts caché + teselas,
                            simulacion.ts (solo desarrollo)
src/radar/                  lógica pura (cuadros de animación), capas MapLibre, barra, opciones y leyenda
docs/fuentes-smn.md         qué está comprobado y qué es inferencia sobre los feeds del SMN
docs/fuentes-webmet.md      radar WebMet/OHMC: qué está comprobado y qué es hipótesis
scripts/relevar-webmet.ts   relevamiento de la API de WebMet; correr desde Argentina (ver el doc)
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
- **Radar a pedido**: el cliente pide solo los radares que cubren la vista (máx. 8); el servidor guarda 90 s la lista
  de barridos y en memoria las teselas (un barrido no cambia), así cada tesela se baja de WebMet una vez para todos.
- **Animación sin recargas**: al animar quedan cargados todos los cuadros y solo cambia la opacidad (tope de 36 capas).
- **Todo ajuste visual es una opción** (paleta, Hi-Res, suavizado, opacidad, duración y velocidad, alcance de
  radares, mosaico, movimiento estimado), guardada en el navegador.
- **Pantalla para celular o computadora**: la primera visita pregunta desde dónde se usa (con el logo animado) y arma
  la pantalla según eso; se cambia en Ajustes, junto con tema, animaciones, resaltado del mapa y referencias.
- **Tocá el mapa y mirá el valor**: el panel del punto muestra lo que mide el radar ahí (dBZ, m/s o ZDR), con hora
  y radar. Se lee de las teselas ya cargadas, sin bajar nada.
- **Rayos del satélite GOES-19** (NOAA, datos abiertos): el servidor lee los archivos del GLM (uno cada 20 s) y manda
  solo los puntos; en el mapa, rayitos de ~7-11 px coloreados por antigüedad. El satélite no mide polaridad (+/−) y
  la web lo dice. Ver `docs/fuentes-glm.md`.
- **Nubes del satélite GOES-19** (Capas → Nubes): de día la foto visible, de noche el infrarrojo, cada 10 min y
  debajo del radar. Ver `docs/productos-radar.md`.
- **Lluvia por satélite** (Capas → Lluvia por satélite): estimada con el infrarrojo y calibrada en vivo con los
  radares; se pinta solo donde no llega ningún radar. Nieve, aguanieve y hielo según el perfil del GFS (Bourgouin 2000).
- **Parámetros del satélite** (botón Satélite): nubes en foto, temperatura del tope en colores o vapor de agua (canal 9),
  inestabilidad (CAPE y LI oficiales de NOAA, con cielo despejado), cuánto se enfría el tope al tocar, lluvia estimada y
  tormentas fuertes. Al tocar el mapa se juntan radar, rayos y satélite: con rayos cerca dice «Tormenta» aunque
  el radar vea lluvia débil.
- **Tormentas fuertes por satélite** (Satélite → Tormentas fuertes): topes que sobresalen del yunque (método de Bedka y
  otros 2010, con la tropopausa del GFS) y sus rayos del GLM, más la U/V fría (zona cálida viento abajo del tope,
  con el viento de 250 hPa; guía de EUMETSAT). Anda también donde no hay radar: Argentina, Chile, Uruguay, Paraguay
  y el sur de Brasil.
- **Mosaico de radares**: donde se pisan dos radares se combinan píxel por píxel (valor más alto o radar más
  cercano, a elección; velocidad y ZDR siempre el más cercano) en vez de superponer capas.
- **Movimiento estimado de las tormentas** (nowcasting): línea punteada hacia dónde iría cada tormenta si sigue
  igual, con marcas cada 15 min, calculada comparando el último barrido con el anterior. Rotulada como estimación;
  se puede apagar. Detalle en `docs/fuentes-webmet.md`.
- **Mapa más legible**: límites de provincias marcados desde lejos y capitales y ciudades grandes resaltadas (opción).
- **Paletas propias**: el radar se repinta en el navegador con la paleta elegida (incluidas, daltonismo, `.pal`
  importadas o creadas con el editor). La leyenda siempre usa la misma paleta que el mapa.
