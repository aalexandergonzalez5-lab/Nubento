# Guardar y compartir el mapa

`src/capas/guardar.ts` es la ventana (foto o animación, formato, rayos, seguimiento, velocidad, video o GIF) y `src/capas/captura.ts` arma el archivo,
todo en el navegador.

- **Formatos**: vertical 1080×1920, 4:5 1080×1350, cuadrado 1080×1080 y horizontal 1920×1080. El mapa se pone un momento en esa medida, así no
  sale recortado ni estirado, y después vuelve a como estaba.
- **Todo acompaña**: en cada cuadro van la imagen, los avisos y el seguimiento de las tormentas de esa hora, y los rayos en su minuto. Si de
  una hora no hay rayos guardados, la franja de abajo lo dice.
- **Fluidez**: video a 30 cuadros por segundo con fundido entre imágenes. El fundido mezcla dos imágenes reales, no inventa posiciones.
  GIF a 8 cuadros por segundo y hasta 720 px, para que no pese tanto.
- **Avisos**: ACP y alertas se prenden o apagan en la ventana, y en cada cuadro van los que estaban publicados a esa hora.
- **Hasta 24 h**: en la misma ventana se elige cuánto tiempo abarca (docs/historia-24h.md). Con 12 y 24 h cada paso dura menos.
- **Nada vacío**: si una imagen no baja, se pide de nuevo; si igual no llega, esa hora se saltea, y si faltan casi todas, avisa en vez de
  guardar un mapa sin nubes. En el mapa también se vuelven a pedir solas (`src/capas/pintor.ts`).
- MP4 con [mediabunny](https://mediabunny.dev) (WebCodecs); GIF con [gifenc](https://github.com/mattdesl/gifenc) (MIT, `docs/licencias/`).
