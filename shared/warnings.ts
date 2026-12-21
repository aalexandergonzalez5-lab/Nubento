/**
 * Modelo normalizado de avisos OFICIALES (no propios de Nubento).
 * Compartido entre servidor y cliente: el cliente solo recibe esto,
 * nunca el XML original del proveedor.
 */

/** Tipo de producto oficial. */
export type WarningKind =
  | 'alerta' // Alertas por fenómenos (pronóstico, días)  — SMN AR.php
  | 'acp'; //  Aviso a muy Corto Plazo (≈3 h, tormentas detectadas) — SMN rss_acpCAP

/**
 * Nivel de color derivado del campo CAP <severity>.
 * NOTA: el CAP del SMN no trae el color explícito; la correspondencia
 * Moderate→amarillo, Severe→naranja, Extreme→rojo es una inferencia
 * (ver docs/fuentes-smn.md) y se debe revisar contra smn.gob.ar/alertas.
 */
export type WarningLevel = 'amarillo' | 'naranja' | 'rojo' | 'desconocido';

/** Países con avisos oficiales en Nubento, además de Argentina (que va sin `pais`). */
export type PaisVecino = 'UY' | 'PY' | 'BR' | 'CL';

/** Departamento/partido cubierto por un aviso (estimado por Nubento, no informado por el SMN). */
export interface ZoneRef {
  id: string;
  nombre: string;
  provincia: string;
  /** Fracción del área del aviso que cae en este departamento (0–1). */
  share: number;
  /** Fracción del departamento que queda dentro del aviso (0–1). */
  cover?: number;
}

export interface WarningProps {
  /** Id único estable (identifier CAP + índice de área). */
  id: string;
  /** Id del mensaje CAP (agrupa áreas del mismo aviso). */
  capId: string;
  /** 'Nubento': zona cargada a mano por el administrador copiando el mapa oficial del SMN (ver `manual`). */
  provider: 'SMN-AR' | 'Nubento' | 'INUMET-UY' | 'DMH-PY' | 'INMET-BR' | 'DMC-CL';
  /** País del organismo que lo emite; sin esto, Argentina (SMN). */
  pais?: PaisVecino;
  /** Sigla del organismo de un país vecino ("DMH"), para nombrarlo en la interfaz y en las notificaciones. */
  organismo?: string;
  /** Cómo llama ese organismo al nivel ("Perigo", "Alarma"), si no usa colores. */
  nivelOficial?: string;
  kind: WarningKind;
  event: string;
  headline: string;
  description: string;
  instruction: string;
  areaDesc: string;
  /** Nombre legible de la zona: areaDesc del SMN si viene, si no el estimado con `zones`. */
  areaName: string;
  /** 'smn' si el nombre lo informó el SMN ('oficial': el organismo de un país vecino); 'estimado' si lo calculó Nubento con límites del IGN. */
  areaNameSource: 'smn' | 'oficial' | 'estimado' | 'manual' | 'ninguno';
  /**
   * true: no viene de los datos abiertos del SMN. La cargó a mano el administrador de Nubento copiando el mapa
   * oficial (smn.gob.ar/alertas), que a veces muestra zonas que el CAP no trae. La interfaz lo aclara siempre.
   */
  manual?: boolean;
  /**
   * Hora de envío (ISO) de la emisión anterior del SMN de donde se tomó esta zona: la última emisión publicó su grupo
   * de archivos con el contenido de otro grupo (error del SMN). Ver server/providers/smn/respaldo.ts.
   */
  respaldo?: string;
  zones: ZoneRef[];
  severity: string;
  urgency: string;
  certainty: string;
  level: WarningLevel;
  msgType: string;
  /** ISO 8601 con zona */
  sent: string;
  onset: string | null;
  expires: string | null;
  /**
   * true si Nubento corrigió las horas: el SMN publica las de los ACP en UTC aunque digan "-03:00"
   * (ver fixMislabeledUtc). La interfaz lo aclara.
   */
  timeFixed?: boolean;
  web: string | null;
  sourceUrl: string;
}

export interface WarningFeature {
  type: 'Feature';
  id?: number;
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] } | null;
  properties: WarningProps;
}

export interface SourceStatus {
  id: string;
  label: string;
  url: string;
  ok: boolean;
  lastSuccess: string | null;
  lastAttempt: string | null;
  error: string | null;
  /** Ítems publicados en el feed (sin contar relleno tipo "No se han emitido…"). */
  items: number;
  /** Texto informativo del feed cuando no hay avisos. */
  note: string | null;
  /** Formato del índice recibido ('html' = el SMN sirvió la página en vez del RSS). */
  format?: 'rss' | 'html';
  /**
   * El SMN publicó un grupo de archivos con el contenido de otro (17/12/2026: los 102 "Tormenta_Patagonia" eran copia
   * de los 102 "Tormenta_Llanura"): las zonas propias de ese grupo faltan en los datos abiertos. null = no se detectó.
   */
  incompleto?: string | null;
}

export interface WarningsResponse {
  generatedAt: string;
  license: string;
  sources: SourceStatus[];
  data: { type: 'FeatureCollection'; features: WarningFeature[] };
}
