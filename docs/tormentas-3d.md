# El cielo y las nubes en 3D

Se abre desde Inicio («¿Qué nube es esa?» y «Nubes 3D»), con el botón **3D** del mapa y desde la ficha de una tormenta. El código (`src/tresd/`) se baja recién al abrirlo.

- **Cámara**: se prende sola al entrar. Con la brújula y el giróscopo, dice qué nube hay en esa dirección, su altura y a cuántos km está. La imagen no se guarda ni sale del celular. Si la brújula está corrida, se arrastra. El norte magnético se pasa al verdadero con el modelo IGRF (tabla en `shared/cielo-nubes.ts`: en el sur de Brasil son ~20°).
  La brújula queda escuchando siempre: mientras está abierto un cartel de permiso el celular no manda nada, así que no se la da por perdida. En iPhone puede hacer falta un toque. La cámara y los puntos cardinales no esperan al satélite.
  La cinta de arriba muestra siempre el rumbo; los carteles N, NE, E… se prenden y apagan con un botón. Si se entra desde una tormenta de Inicio, arriba dice para qué lado girar.
- **Cielo**: lo mismo, dibujado, con el Sol, la Luna y los planetas.
- **Nubes 3D**: toda la zona del satélite, para volar libremente, desde el espacio hasta parado en el suelo (`src/tresd/vuelo.ts`). Un dedo arrastra el mapa (en el suelo, gira la mirada); dos acercan, giran e inclinan; la palanca avanza y dobla, y las flechas suben y bajan. Al acercarse del todo la mirada se levanta sola. Tocando una nube se va hasta ella, y se la puede ver desde el suelo. La altura va al doble desde el aire y a escala real en el suelo.

## Qué es dato y qué es dibujo

| | De dónde sale |
|---|---|
| Altura del tope, ahora | Medida: producto ACHA de GOES-19 (`ABI-L2-ACHAF`, ~10 km), más detalle con la temperatura del canal 13 en las nubes gruesas |
| Altura del tope, en las imágenes anteriores | Temperatura del canal 13 con el perfil del modelo a esa hora: cuanto más frío, más alto. Las nubes bajas no aparecen, porque se confunden con el suelo |
| Cuánta luz tapa | Medido: espesor óptico (`ABI-L2-CODF`, ~4 km). De noche no pasa de 16 |
| Tipo | Los nueve tipos del ISCCP (Rossow y Schiffer 1999) por altura y espesor. Con rayos cerca, cumulonimbus o yunque (criterio de Nubento) |
| Rayos | Medidos por el GLM. En el cielo se repiten los últimos 5 minutos, acelerados |
| Piso de la nube, copos y sombras | Dibujo: desde arriba el satélite solo ve el techo |

El satélite no ve lo que está tapado por otra nube ni un cúmulo más chico que su cuadrito. La imagen puede tener 10 a 20 minutos.

El satélite mira de costado y las nubes altas se ven corridas (~1 km por km de alto). El servidor las corrige antes de mandarlas; los rayos ya vienen en su lugar (rayos-y-nubes.md).

## Servidor

`/api/satelite/relieve?lon=&lat=&km=200|300[&cielo=1]`: el recorte de imágenes, núcleos, altura, espesor y rayos (70 a 230 KB). El navegador manda el lugar redondeado a 0,1° y el servidor lo lleva a 0,2°. La altura y el espesor (8 MB cada 10 min) se bajan solo mientras alguien lo usa, y queda en memoria la última imagen: no se guarda nada nuevo en el disco.

Para volar por toda la zona (`shared/mapa3d.ts`):

- `/api/satelite/mapa3d`: horas, núcleos, rayos y perfil del modelo cada 2° (~60 KB).
- `/mapa3d/ir?id=&paso=1|2`: una imagen entera (~1 MB) o a la mitad (~280 KB). Al abrir se baja solo la última; la hora y media, a la mitad y recién al tocar ▶.
- `/mapa3d/nubes?t=`: altura y espesor medidos (~340 KB).

El navegador arma las nubes en otro hilo (`region.worker.ts`). Entre una imagen y la otra se corren con el movimiento medido (`shared/movimiento.ts`). El suelo son tres fotos del mapa, de lo lejano a lo cercano, que se renuevan al moverse (`suelo.ts`).

## Celulares modestos

Las nubes se dibujan en un lienzo chico que se agranda. Si el equipo no llega, baja solo la definición y después los pasos. En los equipos modestos la imagen de ahora va a la mitad y la historia salta de a dos.
