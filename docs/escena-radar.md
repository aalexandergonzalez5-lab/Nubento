# Fotos de referencia del menú del radar

Las fotos del menú (`src/radar/escena.ts`) muestran **una tormenta inventada**: una supercelda sobre el AMBA, siempre la
misma, para comparar cómo se ve cada producto y cada capa. No son datos reales y la galería lo aclara.

- `scripts/escena-radar.py` (numpy + Pillow, ~1,5 min) calcula los campos y los guarda en `src/radar/escena/campos-*.webp`:
  un campo por canal, 0 = sin dato. Los rangos están en `CAMPOS` de `escena.ts` y tienen que coincidir.
- La tormenta es del hemisferio sur (gira en sentido horario), muestreada en celdas polares de 0,5° × 300 m.
- `mapa-*.webp` y `nombres-*.webp`: nuestro mapa base (OpenFreeMap), abajo y arriba del radar.
  © OpenMapTiles, © OpenStreetMap: la atribución está al pie de la galería.
- El color se pinta en el navegador con la paleta que cada uno eligió. Se baja recién al abrir el menú.
- Los textos del menú están en `src/radar/menu.ts`; un test controla que ningún producto ni capa quede sin botón.
