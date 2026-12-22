# Fotos de referencia del menú del mapa

Las fotos del menú (`src/capas/escena.ts`) muestran **una tormenta inventada**: una supercelda sobre el AMBA, siempre la
misma, para comparar cómo se ve cada producto y cada capa. No son datos reales y la galería lo aclara.

- Los campos están en `src/capas/escena/campos-*.webp`: un campo por canal, 0 = sin dato (se calcularon una vez con un
  script que está en la historia del repositorio, `scripts/escena-radar.py`). Los rangos están en `CAMPOS` de `escena.ts` y tienen que coincidir.
- La tormenta es del hemisferio sur (gira en sentido horario).
- `mapa-*.webp` y `nombres-*.webp`: nuestro mapa base (OpenFreeMap), abajo y arriba de la capa.
  © OpenMapTiles, © OpenStreetMap: la atribución está al pie de la galería.
- El color se pinta en el navegador con la paleta que cada uno eligió. Se baja recién al abrir el menú.
- Los textos del menú están en `src/capas/menu.ts`; un test controla que ninguna capa quede sin botón.
