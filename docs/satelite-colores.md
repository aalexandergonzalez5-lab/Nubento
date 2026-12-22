# Colores del satélite

El servidor manda teselas grises con el **valor** (temperatura en un byte, 0,7 °C por nivel; `satCode` en `shared/satelite.ts`) y el navegador les pone el color. Así cambiar de paleta no vuelve a bajar nada y los degradés quedan sin escalones.

- `ir` y `wv`: 256 px con 2 celdas de borde, interpolación cúbica. `src/capas/pintar.ts` las dibuja al doble de puntos, interpolando la temperatura y no el color. Es solo un suavizado: el sensor ve ~2 km y no se agrega detalle que no esté.
- `foto`: tres imágenes en una (temperatura, brillo visible y cuánto es de día). «Foto» y «Foto color» salen de la misma. De noche queda solo el infrarrojo.
- Paletas: `src/capas/paletas-sat.ts`. Son propias de Nubento salvo «Dvorak (BD)», que sigue los cortes de la curva BD. La inicial está en `IR_NUBENTO` (`shared/satelite.ts`), la misma de la foto de las notificaciones.
- Se pueden importar `.pal` con `Product: IR` o `Product: WV` y `Units: C`.
