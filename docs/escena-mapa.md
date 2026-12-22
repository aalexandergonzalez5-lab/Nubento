# Fotos de referencia del menú del mapa

Las fotos del menú (`src/capas/escena.ts`) muestran **una tormenta real** del GOES-19: una celda aislada en Mato Grosso
do Sul, el 22/12/2026 a las 14:50 (hora argentina). Es siempre la misma, para comparar cómo se ve cada capa.

- Reales (NOAA): nubes, temperatura del tope, vapor, lluvia estimada, acumulados (de 3 h, escalados para 1 y 24 h) y
  rayos. De ejemplo: los símbolos (granizo, viento, giro, altura), la energía, el megarrayo y las zonas de alerta.
- Los campos están en `src/capas/escena/campos-*.webp`: un campo por canal, 0 = sin dato. Los rangos están en `CAMPOS`
  de `escena.ts` y tienen que coincidir. Se recortan con `scripts/escena-satelite.ts` (solo hay imágenes de las últimas
  2 h) y los rayos quedan en `escena/rayos.ts`.
- `mapa-*.webp` y `nombres-*.webp`: nuestro mapa base (OpenFreeMap), solo para las alertas.
  © OpenMapTiles, © OpenStreetMap: la atribución está al pie de la galería.
- El color se pinta en el navegador con la paleta que cada uno eligió. Se baja recién al abrir el menú.
- Los textos del menú están en `src/capas/menu.ts`; un test controla que ninguna capa quede sin botón.
