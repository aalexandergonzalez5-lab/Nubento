# Modo análisis (dibujar sobre el mapa)

El botón del lápiz (abajo a la derecha del mapa, y en Capas → Más) abre el modo: `src/dibujo/`.

- **Herramientas:** mover, lápiz, flecha, polígono (por esquinas o a mano alzada), círculo, texto, frente frío, frente cálido y goma. Seis colores, tres grosores, deshacer, rehacer y borrar todo.
- **Medir** (segunda pestaña, `src/dibujo/medir.ts`). El cartel va en el mapa y el detalle en el renglón de arriba:
  - *Distancia:* recta o por tramos, y hacia dónde.
  - *Área:* superficie, borde y, con los rayos prendidos, cuántos cayeron adentro en la hora que se mira.
  - *Radio* y *Anillos:* kilómetros reales sobre la Tierra. Los anillos se adaptan al zoom.
  - *Velocidad:* se toca la tormenta en dos imágenes distintas. Da km/h, rumbo y por dónde pasaría a los 30, 60 y 90 minutos si sigue igual. Es una cuenta de quien marca, no el seguimiento de Nubento.
  - *Llegada:* distancia, tiempo y hora con la velocidad que se elige (o la última medida).
  - *Trueno:* segundos entre el rayo y el trueno × 0,34 km/s (sonido a 15 °C). Pasados 75 s se corta: a más de 25 km casi no se oye.
- **Un dedo dibuja, dos mueven el mapa.** Con «Mover» se tocan las tormentas y estaciones como siempre.
- **Compatible con todo:** se guarda en grados y es una capa más del mapa. Sirve con cualquier capa, con la animación, en los paneles de la pantalla dividida y sale en las fotos y videos que se bajan. Ahí se aclara «Dibujos: análisis de quien lo comparte», para que no parezca un dato oficial.
- **Pantalla limpia para filmar:** se esconden el panel, los botones y la barra de arriba. Quedan el mapa, el tiempo, las referencias y las herramientas.
- Al salir con «Listo» el dibujo queda. Se guarda solo en esa pestaña del navegador (`sessionStorage`): no va al servidor ni en el link compartido.
- La goma corta el lápiz donde pasa; lo demás lo saca entero.
