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
- **Desde y hasta**: dos perillas sobre la misma barra recortan el video a las horas que interesan (`entreHoras`); abajo dice cuántas imágenes
  son y cuánto va a durar (`planDe`).
- **Peso**: el video usa hasta 6 Mbit/s y apunta a no pasar de unos 14 MB; uno largo baja el detalle por segundo, nunca de 2,5 Mbit/s.
- **Nada vacío**: si una imagen no baja, se pide de nuevo; si igual no llega, esa hora se saltea, y si faltan casi todas, avisa en vez de
  guardar un mapa sin nubes. En el mapa también se vuelven a pedir solas (`src/capas/pintor.ts`).
- MP4 con [mediabunny](https://mediabunny.dev) (WebCodecs); GIF con [gifenc](https://github.com/mattdesl/gifenc) (MIT, `docs/licencias/`).

## Velocidad
Lo que más tardaba era esperar cada imagen, no codificar el video. Por eso:
- Se espera solo a lo que se ve (`entero`), no a las imágenes que se bajan para los cuadros que siguen, y sin fundidos del mapa (`sinFundidos`).
- Mientras se codifica el paso entre dos imágenes, el mapa ya pone la que sigue.
- Al elegir «Animación» se empiezan a bajar tormentas, rayos y avisos (`adelantar`).
- El GIF se comprime en varios workers (`gif.worker.ts`): cada cuadro es independiente y se pegan en orden.
- Antes de empezar se espera la lista de nubes de toda la barra (`SatLayer.lista`); una hora sin imagen de nubes se saltea.

**Siguiendo una tormenta** la cámara va con ella (`foco` en `CaptureSource`), el video dura lo que ella, y arriba sale un recuadro con sus
rayos y su tope a esa hora. Por defecto empieza mostrando toda la zona y se acerca con la hora quieta (`q.acercar`; en la ventana, «¿Con zoom al empezar?»), sin alejarse tanto
como para que se vea dónde termina la imagen del satélite (`zoomMinimo`). Antes de grabar se recorre el camino una vez para que el mapa de fondo ya esté bajado.

**Megarrayos**: el servidor guarda los de 100 km o más de las últimas 24 h (`server/providers/glm/historia-largos.ts`, se borran solos). En la
animación (`src/capas/megas-anim.ts`) cada uno nace a su hora donde empezó y avanza por su recorrido en el orden real, en cámara lenta (duran
unos segundos); después se apaga. Si de una hora no hay datos, el pie lo dice.
