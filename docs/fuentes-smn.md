# Fuente: SMN Argentina — Alertas y ACP (CAP)

Relevado el 16/12/2026 consultando los feeds reales.

## Comprobado

| Feed | URL | Formato | Contenido |
|---|---|---|---|
| Alertas | `https://ssl.smn.gob.ar/CAP/AR.php` | RSS 2.0 (`application/rss+xml`) | 1 ítem por zona; `<link>` → un CAP 1.2 en `/feeds/CAP/xml_generados/CAP_<timestamp>_<Fenómeno>_<Región>_alertas_alertas_<n>.xml` |
| ACP | `https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml` | RSS 2.0 (`text/xml`) | Sin ACP vigentes trae **un ítem de relleno** ("No se han emitido Avisos…") con link a `smn.gob.ar/rss` (no a un CAP) |

- **Licencia**: CC BY 4.0 (declarada en `<copyright>` del RSS). Se atribuye en el mapa y en el panel.
- **Caché**: Cloudflare, `cache-control: max-age=60`. Nubento sondea ACP cada 60 s y alertas cada 180 s.
- **Cloudflare** bloquea (403) las XSL y el listado de directorios; los RSS y los CAP individuales responden 200.
- **CAP de alertas**: `status=Actual`, `msgType` `Alert`/`Update` (con `<references>`), `severity`, `urgency=Future`,
  `onset`/`expires` con zona `-03:00`, `description`, `instruction`, `web`, y **`<polygon>` en formato CAP `lat,lon`**.
- **`areaDesc` llega vacío**: el CAP no dice el nombre de la zona.
- Las alertas vienen en **bloques de 6 h** (09, 15, 21 h…) para hoy, mañana y pasado; el mismo aviso aparece en
  polígonos superpuestos (archivos "Llanura" y "Patagonia"). Nubento agrupa por fenómeno+nivel+período+texto.
- Día relevado: 140 zonas (Tormentas, Lluvias, Nevadas), todas `severity=Moderate`.

- **16/12/2026 20:06 GMT: `AR.php` pasó a servir una página HTML** ("RSS CAP SMN") en lugar del RSS, sin importar
  `Accept` ni User-Agent. Contiene los mismos enlaces a los CAP. Nubento acepta ambos formatos (`parseFeedIndex`) y
  el panel de fuentes informa `format: 'html'`. No sabemos si el cambio es definitivo.
- Por seguridad solo se siguen enlaces CAP con host `*.smn.gob.ar`.
- **16/12/2026 ~22 UTC: `AR.php` volvió a servir RSS** (`real-alertas-rss-con-acp-2026-12-16.xml`) y **también lista los
  ACP** (`/feeds/CAP/avisocortoplazo/…`). El feed de alertas los ignora (`isAcpLink`) para no mostrarlos duplicados:
  los trae el feed de ACP, que se consulta cada 60 s.

## ACP real (16/12/2026)

Primeros ACP reales vistos (Mendoza y San Luis), guardados en `server/test/fixtures/real-acp-*.xml`:

- Archivos `/feeds/CAP/avisocortoplazo/AAAA_MM_DD_HHMM_cap_es.xml`; el RSS de ACP los enlaza directo.
- `msgType=Alert`, `event=TORMENTAS FUERTES`, `urgency=Immediate`, `severity=Severe`, `certainty=Observed`.
- `headline`: **"AVISO NARANJA POR TORMENTAS FUERTES CON RAFAGAS Y CAIDA DE GRANIZO"** → confirma Severe = naranja.
- **Sin `onset`** (vigente desde `sent`) y `expires` a **1 h** y **2 h** de la emisión.
- **`areaDesc` completo**, a diferencia de las alertas: "MENDOZA: RIVADAVIA - SAN CARLOS - SANTA ROSA." Se usa tal cual.
- Un `<polygon>` por área, en `lat,lon`, como las alertas.

## Nombres de zona (estimados por Nubento)

El CAP trae solo el polígono. Nubento cruza cada polígono con los límites de departamentos/partidos de
**Georef (datos.gob.ar, fuente IGN, CC BY 4.0)**, guardados simplificados en `server/data/departamentos.json`
(regenerar con `node scripts/build-departamentos.ts`).

- Se muestrean puntos en grilla dentro del polígono (14×14 alertas, 24×24 ACP) y se cuenta el departamento de cada uno.
- Se listan departamentos hasta cubrir el 85 % del área, ignorando franjas < 4 % (desbordes por simplificación).
- Las 15 comunas porteñas se nombran "Ciudad de Buenos Aires".
- Las zonas del SMN resultaron ser **grupos de departamentos** (p. ej. "Bolívar, Pehuajó, Carlos Tejedor y 1 más").
- La UI aclara que el nombre es estimado; si algún día el SMN completa `areaDesc`, se usa el oficial.
- `GET /api/lugar?lat=&lon=` devuelve el departamento de un punto (redondeado a ~1 km, sin registro).

## Inferido (verificar)

- **Severidad → color**: `Moderate`→amarillo y `Severe`→naranja ya están confirmados (el ACP real dice "AVISO NARANJA"
  con `Severe`). Falta ver un `Extreme` para confirmar rojo.

## Pendiente

- Validar los nombres estimados contra el mapa de smn.gob.ar/alertas en algunos casos.
