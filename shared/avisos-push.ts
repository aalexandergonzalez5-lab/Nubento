/** Notificaciones al celu (Web Push): tipos compartidos entre el servidor y la web. */

/** Qué quiere recibir cada persona. */
export interface PushPrefs {
  /** ACP del SMN (avisos a muy corto plazo) que tocan su zona, y sus actualizaciones. */
  acp: boolean;
  /** Alertas oficiales (SMN o el organismo del país vecino) para su zona. */
  alertas: boolean;
  /** Tormentas vistas por satélite y rayos: 'todas' las que tienen rayos, solo las 'fuertes' (con señales) o 'no'. */
  tormentas: 'todas' | 'fuertes' | 'no';
  /** Rayos a 16 km o menos, y el aviso de que pasaron 30 min sin rayos cerca. */
  rayos: boolean;
  /** Resumen de la mañana del potencial de tormentas de los modelos (solo los días con señales). */
  resumen: boolean;
  /** Un río cerca llega (o se prevé que llegue) a su nivel de alerta o de evacuación, también por sudestada. */
  rios: boolean;
}

export const DEFAULT_PUSH_PREFS: PushPrefs = { acp: true, alertas: true, tormentas: 'todas', rayos: true, resumen: true, rios: true };

/** Lo que llega al celu (lo muestra el service worker). */
export interface PushPayload {
  title: string;
  body: string;
  /** Avisos con la misma etiqueta se reemplazan en vez de amontonarse. */
  tag: string;
  /** Adónde lleva al tocarla. */
  url: string;
  /** Queda en pantalla hasta que la persona la toque (ACP, tormentas severas). */
  important?: boolean;
}

export interface PushStatus {
  /** Clave pública VAPID (base64url) para suscribirse. */
  clave: string;
  /** Las suscripciones sobreviven a que el servidor se reinicie. */
  persistente: boolean;
}
