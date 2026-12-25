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
  polígonos superpuestos (archivos "Llanura" y "Patagonia"). Nubento muestra **una tarjeta por fenómeno y nivel**
  (ej. "Tormentas · Amarilla"); si sus zonas tienen distinto horario, la tarjeta dice el rango total "(varía según la
  zona)" y el detalle lista las zonas por horario. A veces el inicio llega con la hora de emisión (20:58:32) en vez
  de la del bloque (21:00): se compara por hora redondeada.
- **ACP que se pisan**: el SMN emite uno nuevo cuando la tormenta avanza y el anterior sigue vigente hasta vencer.
  Nubento compara por **departamentos** (lo que dice `areaDesc`), no por la forma: si todos los departamentos del viejo
  están en uno más nuevo, se dibuja atenuado; si comparten algunos, la tarjeta dice cuáles ("Juan M. de Pueyrredon
  está también en el ACP de las 22:14, más nuevo"). Sin `areaDesc` se usa la caja del polígono.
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
- ~~Se listan departamentos hasta cubrir el 85 % del área, ignorando franjas < 4 %~~ (hasta el 17/12/2026). **Estaba
  mal**: en avisos grandes dejaba afuera departamentos enteros (Capital de Corrientes al 97 %, Lanús y Hurlingham al
  100 %, …): 414 departamentos en las 123 alertas del 16/12 20:58, contra 468 con el método nuevo.
- Ahora se mira también qué parte **del departamento** cae dentro del aviso (`cover`, con puntos de muestra dentro
  de cada departamento). Se lista si: cubre ≥ 50 % del departamento, o el departamento tiene ≥ 12 % del aviso
  (avisos más chicos que un departamento), o es un pedazo grande de un departamento partido (≥ 25 % de él y ≥ 4 %
  del aviso: el SMN parte algunos, como Lácar, 67 % en una zona y 32 % en otra).
- El panel lista todos los departamentos por provincia (antes mostraba como mucho 3 por zona y "y N más") y marca
  «(parte)» los cubiertos menos de la mitad.
- Las 15 comunas porteñas se nombran "Ciudad de Buenos Aires".
- Las zonas del SMN resultaron ser **grupos de departamentos** (p. ej. "Bolívar, Pehuajó, Carlos Tejedor y 1 más").
- La UI aclara que el nombre es estimado; si algún día el SMN completa `areaDesc`, se usa el oficial.
- `GET /api/lugar?lat=&lon=` devuelve el departamento de un punto (redondeado a ~1 km, sin registro).

## Inferido (verificar)

- **Severidad → color**: `Moderate`→amarillo y `Severe`→naranja ya están confirmados (el ACP real dice "AVISO NARANJA"
  con `Severe`). Falta ver un `Extreme` para confirmar rojo.

## Pendiente

- Validar los nombres estimados contra el mapa de smn.gob.ar/alertas en algunos casos.

## Hora de los ACP: UTC rotulada como -03:00 (verificado 16-17/12/2026)

- El CAP `2026_12_16_2341_cap_es.xml` dice `sent 2026-12-16T23:41:00-03:00` y `expires 2026-12-17T00:41:00-03:00`,
  pero el servidor del SMN lo modificó (`Last-Modified`) el 16/12 a las 23:42:30 **GMT** y se descargó a las 00:03
  GMT del 17: con "-03:00" la emisión quedaría 2 h 38 min en el futuro. El índice `real-acp-rss-2026-12-16.xml`
  (armado a las 22:00:01 GMT) lista el ACP "21:27-03:00", que sería posterior al índice. Conclusión: las horas de
  los ACP están en UTC. Las alertas (AR.php) no tienen este problema.
- Nubento (`fixMislabeledUtc`) toma esas horas como UTC solo si la emisión queda más de 20 min después del armado
  del índice y restando 3 h cierra. Marca `timeFixed` y la tarjeta lo aclara. Si el SMN lo corrige, no se toca nada.
- El color del ACP sale del `headline` ("AVISO NARANJA POR TORMENTAS FUERTES…"), que gana sobre la inferencia por
  `severity`.
- **ACP por tormentas severas: todavía no vimos uno real.** Se distinguen por el `event` ("TORMENTAS SEVERAS") y se
  dibujan en rojo, como los muestra el SMN; los de tormentas fuertes, en naranja. Revisar con el primero que aparezca.

## Cambio de servidor de los CAP (17/12/2026)

Desde la emisión de la noche del 16/12 (índice de las 01:21 UTC), `AR.php` enlaza los CAP de alertas en
`https://www3.smn.gob.ar/feeds/CAP/xml_generados/…` en vez de `ssl.smn.gob.ar`, con las mismas rutas. Los mismos
archivos siguen en `ssl.smn.gob.ar` (comprobado: 200). Los ACP siguen en `ssl`.

Qué hace Nubento:
- Si el servidor del enlace no responde, pide el mismo archivo en `ssl.smn.gob.ar` (`sslFallback`).
- La caché de CAP se indexa por ruta, no por dirección completa: un cambio de servidor no obliga a bajar todo de nuevo.
- Si no se puede leer **ningún** CAP del índice, es una falla de la fuente y se conservan las alertas anteriores
  (antes se mostraba "no hay alertas vigentes", que es falso).

El feed `https://ssl.smn.gob.ar/feeds/CAP/rss_alertaCAP_nuevo_2026.xml` (lo pasó el usuario) trae las mismas 123
alertas que `AR.php`, sin los ACP; solo cambia la hoja de estilo (`estilo_cap_2026.xsl`).


## Zonas que el mapa oficial muestra y los feeds no (17/12/2026)

- El mapa del SMN (visto en Meteorología Argentina, que lo replica) tenía amarilla en el este y sur de San Luis y el
  este de Mendoza. **No está en los feeds abiertos**: se dibujaron los polígonos crudos de los CAP (sin código de
  Nubento: Python + matplotlib directo sobre los XML) de las emisiones del 16/12 20:58 y del 17/12 09:31, y en San
  Luis solo aparece la franja del faldeo de los Comechingones; el resto de la amarilla empieza en el límite con
  Córdoba (−65°). `AR.php` y `rss_alertaCAP_nuevo_2026.xml` listan exactamente los mismos archivos.
- Los feeds solo traen Tormentas, Lluvias y Nevadas: ninguna alerta por viento ni zonda.
- www.smn.gob.ar/alertas responde 403 de Cloudflare a pedidos automáticos: no se intenta esquivar.
- La pestaña de Alertas lo avisa y enlaza al mapa oficial.

## Alertas repetidas

La emisión del 17/12 09:31 trae cada alerta de tormenta dos veces ("Tormenta_Llanura" y "Tormenta_Patagonia",
102 + 102, mismo polígono, horario y nivel; la del 16/12 09:18 también, 63 + 63). El servidor deja una
(`dedupeFeatures`): 217 → 115.

## De dónde saca las zonas el mapa oficial (17/12/2026)

En una copia pública de la página smn.gob.ar/alertas (guardada en GitHub por un tercero; la página misma da 403 de
Cloudflare a este servidor) se ve que el mapa **no usa el CAP**: `smn_alerts/templates/js/alerts.js` pide las
alertas a `https://ws1.smn.gob.ar/v1` con un token (JWT) que la página guarda en `localStorage`. Esa API devuelve
las zonas por departamento, con viento y zonda incluidos. `mapa.smn.gob.ar/mapcache/...argentina_smn_3857_alertas`
es solo el mapa de fondo.

Nubento **no usa** esa API: el token es de la web del SMN, no está ofrecido a terceros, y se puede cortar en
cualquier momento. En su lugar está el **editor de alertas** (server/editor.ts): el administrador copia a mano,
mirando el mapa oficial, las zonas que faltan. Se publican con `provider: 'Nubento'` y `manual: true`; la interfaz
las marca con ✎, explica de dónde salen y se pueden ocultar en Ajustes.

## Causa encontrada: un grupo publicado con los datos de otro (17/12/2026)

Los archivos de cada emisión vienen por grupos (`Tormenta_Llanura`, `Tormenta_Patagonia`, `Lluvia_Patagonia`,
`Nevada_Cordillera`). En la emisión del 17/12 09:31 los 102 `Tormenta_Patagonia` son **copia exacta** de los 102
`Tormenta_Llanura`: mismo polígono, mismo `identifier`, mismos horarios, en el mismo número de archivo. Diferencias
que delatan un error del generador del SMN: `senderName` repetido ("…(SMN) de Argentina (SMN) de Argentina") y
`references` que apunta a otra emisión anterior. La del 16/12 09:18 tenía lo mismo (63 + 63). Numeración completa
(1–102 en cada grupo): no falta ningún archivo, falta el **contenido** del grupo Patagonia.

Comparado con el mapa oficial del mismo día (visto en Meteorología Argentina): faltaban el este y norte de San Luis,
San Juan y La Rioja (tormentas). Lo más probable es que sean las zonas que debían ir en `Tormenta_Patagonia`; no se
puede confirmar porque esos archivos no existen.

Qué hace Nubento: `duplicatedGroups` lo detecta en cada lectura y lo informa en `SourceStatus.incompleto`; la
pestaña de Alertas muestra un aviso en rojo ("Hoy los datos abiertos del SMN vienen incompletos…") con el detalle.
Contacto que figura en los CAP: pronos@smn.gob.ar.

### Respaldo con la emisión anterior

Otras apps (TRP, Tormentas Argentinas) mostraban el este de San Luis con el mismo CAP: lo más probable es que
conserven la emisión anterior. Nubento ahora hace eso de forma explícita (`server/providers/smn/respaldo.ts`):
recuerda la última versión buena de cada grupo y, si un grupo llega como copia de otro, usa sus zonas de la emisión
anterior que no vencieron, marcadas con `respaldo` (↺ en la interfaz; se apaga en Ajustes). Para decidir cuál de
los dos grupos idénticos es el roto, compara cada uno con su propia versión anterior (el roto ya no se parece). Sin
versión anterior no inventa nada. Se guarda en el disco del servidor (`datos/smn/respaldo.json`), junto con un historial de emisiones que se ve en PRIV.

### Corrección: el grupo Patagonia vino mal en las tres emisiones vistas

Revisando la emisión del 16/12 20:59 (guardada durante la investigación): no traía `Tormenta_Llanura`, y los 104
`Tormenta_Patagonia` cubrían Buenos Aires, Chaco, Misiones, Córdoba, Santa Fe… (la llanura), con San Luis solo en la
franja de los Comechingones. O sea: en las tres emisiones vistas (16/12 09:18, 16/12 20:59, 17/12 09:31) el grupo
Patagonia trajo el contenido de la llanura, y ninguna trajo el este de San Luis. El respaldo con la emisión anterior
solo sirve si alguna emisión viene bien; el historial de PRIV lo va a mostrar. La de 20:59 no se habría detectado como
copia (no había otro grupo igual): se ve en el historial porque "Tormenta Patagonia" lista provincias de la llanura.

## Página «Fuentes y permisos»
`public/fuentes/index.html` (`/fuentes/`): todas las fuentes, para qué se usan, su licencia y cómo pedir que algo se corrija o se saque.
Si se suma una fuente hay que agregarla ahí (lo controla `server/test/fuentes-pagina.test.ts`). Si cambian los paquetes: `npm run licencias`.
Sin licencia escrita encontrada al 25/12/2026: INA, INUMET, DMH, INMET, SGB, DMC, Marina de Brasil e IBGE. Conviene pedirles permiso por
escrito antes de cobrar por esos datos.
