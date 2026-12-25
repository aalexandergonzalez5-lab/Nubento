# El cielo y las nubes en 3D

Se abre desde Inicio («Tu cielo» y «Nubes 3D»), con el botón **3D** del mapa y desde la ficha de una tormenta. El código (`src/tresd/`) se baja recién al abrirlo.

- **Cielo**: el cielo del lugar elegido, dibujado, con el Sol, la Luna y los planetas. Abajo va la lista de todas las nubes de alrededor (hasta 300 km, de la más cercana a la más lejana): qué es, para dónde queda, a cuántos km y su altura. Tocando una, la mirada gira hasta ella. Lo que queda en el círculo del medio se explica en la ficha. Si se entra desde una tormenta de Inicio, arriba dice para qué lado girar. No usa la cámara del celular.
  La primera vez sale un mini tutorial (`src/tresd/guia.ts`, uno por pantalla; se vuelve a ver con «?»).

  «Seguir el celular» es opcional: el cielo gira con el teléfono. Los permisos se piden en ese toque, porque iPhone y los Chrome nuevos solo los dan ahí. `src/tresd/brujula.ts` junta los sensores: el giróscopo da el movimiento y la brújula lo corrige de a poco. Sin norte, se acomoda con el dedo o con «Calibrar» (poniendo el Sol o la Luna en el círculo). Sin giróscopo ni brújula queda la inclinación. El norte magnético se pasa al verdadero con el modelo IGRF (tabla en `shared/cielo-nubes.ts`: en el sur de Brasil son ~20°).
- **Nubes 3D**: toda la zona del satélite, para volar libremente, desde el espacio hasta parado en el suelo (`src/tresd/vuelo.ts`). Desde muy arriba un dedo arrastra el mapa; a menos de 500 km de alto (`CERCA_KM`) un dedo mira para todos lados, y dos mueven, acercan y giran. La palanca vuela hacia donde se mira (también para arriba y para abajo) y de costado; las flechas suben y bajan. Al acercarse del todo la mirada se levanta sola, salvo que la persona ya la haya movido. Tocando una nube se va hasta ella, y se la puede ver desde el suelo. La altura va a algo más del triple desde el aire (`ESTIRA`) y a escala real en el suelo: una tormenta mide 17 km de alto y 300 de ancho, y sin estirar se ve como una chapa.

## Qué es dato y qué es dibujo

| | De dónde sale |
|---|---|
| Altura del tope, ahora | Medida: producto ACHA de GOES-19 (`ABI-L2-ACHAF`, ~10 km), más detalle con la temperatura del canal 13 en las nubes gruesas |
| Altura del tope, en las imágenes anteriores | Temperatura del canal 13 con el perfil del modelo a esa hora: cuanto más frío, más alto. Las nubes bajas no aparecen, porque se confunden con el suelo |
| Cuánta luz tapa | Medido: espesor óptico (`ABI-L2-CODF`, ~4 km). De noche no pasa de 16 |
| Suelo de cerca (menos de 2,5 km de alto) | El color sale de la foto satelital; dónde hay barrio, monte y agua, de OpenStreetMap (OpenFreeMap). Cada casa, árbol, calle y el pasto son dibujo (`src/tresd/paisaje.ts`), y también las ventanas prendidas de noche |
| Tipo | Los nueve tipos del ISCCP (Rossow y Schiffer 1999) por altura y espesor. Con rayos cerca, cumulonimbus o yunque (criterio de Nubento) |
| Rayos: dónde y cuándo | Medidos por el GLM, con los lugares por donde se vio pasar cada uno (cuadros de ~8 km). Se repiten los 5 minutos anteriores a la imagen, 12 veces más rápido |
| Rayos: forma, ramas y altura | Dibujo (`src/tresd/rayos.ts`), a la altura de los −20 °C del modelo. **El GLM no distingue los que tocan el suelo** de los que van por la nube: ninguno se dibuja cayendo |
| Lluvia: dónde y cuánta | Estimada por Nubento con las nubes y los rayos (docs de la lluvia), no medida. Es la misma del mapa |
| Lluvia: altura y cortinas | Dibujo: pareja del suelo a los 0 °C y achicándose hasta el tope. Un satélite no ve la lluvia por dentro |
| Nieve | El tipo estimado con el modelo: cortinas más blancas y copos |
| Relieve del techo | Lo que un tope alto sobresale o se hunde respecto de los ~45 km de alrededor va agrandado 2,5 veces, hasta 3 km más (`resaltar`). **Los números de los carteles y la ficha son los medidos** |
| Piso de la nube, bultos y sombras | Dibujo: desde arriba el satélite solo ve el techo. La torre (más de ~8 km de grosor) hierve en bultos grandes; el yunque y las capas van más lisos |

**Núcleos** vuelve casi transparente la nube y muestra la lluvia estimada con los colores del mapa: donde más llueve, más lleno. En el suelo, la lluvia queda pintada desde el aire; parado abajo se ven las cortinas y, si llueve ahí, las gotas.

Los rayos se prenden como mucho dos veces por segundo y se apagan de a poco, sin parpadeo. Con «reducir movimiento» del celular no hay rayos ni gotas.

El satélite no ve lo que está tapado por otra nube ni un cúmulo más chico que su cuadrito. La imagen puede tener 10 a 20 minutos.

El satélite mira de costado y las nubes altas se ven corridas (~1 km por km de alto). El servidor las corrige antes de mandarlas; los rayos ya vienen en su lugar (rayos-y-nubes.md).

## Servidor

`/api/satelite/relieve?lon=&lat=&km=200|300[&cielo=1]`: el recorte de imágenes, núcleos, altura, espesor y rayos (70 a 230 KB). El navegador manda el lugar redondeado a 0,1° y el servidor lo lleva a 0,2°. La altura y el espesor (8 MB cada 10 min) se bajan solo mientras alguien lo usa, y queda en memoria la última imagen: no se guarda nada nuevo en el disco.

Para volar por toda la zona (`shared/mapa3d.ts`):

- `/api/satelite/mapa3d`: horas, núcleos, rayos y perfil del modelo cada 2° (~60 KB).
- `/mapa3d/ir?id=&paso=1|2`: una imagen entera (~1 MB) o a la mitad (~280 KB). Al abrir se baja solo la última; la hora y media, a la mitad y recién al tocar ▶.
- `/mapa3d/nubes?t=`: altura y espesor medidos (~340 KB).
- `/mapa3d/lluvia?id=`: lluvia estimada de esa imagen a la mitad del detalle, el valor más alto de cada cuatro celdas (~10 KB). 404 si no se calculó.
- `/mapa3d/rayos?t=`: los rayos de los 5 minutos anteriores a esa imagen, con su recorrido.

El navegador arma las nubes en otro hilo (`region.worker.ts`). Entre una imagen y la otra se corren con el movimiento medido (`shared/movimiento.ts`). El suelo son tres fotos del mapa, de lo lejano a lo cercano, que se renuevan al moverse (`suelo.ts`).

## Fluidez

- Las nubes se calculan solo si cambió algo (la vista, la hora, un botón). Quieto no se recalcula nada: los rayos prenden la nube al agrandar el lienzo, que cuesta casi nada.
- Moviéndose se dibujan en un lienzo chico. Al quedar quieto se hace una sola pasada fina, con el triple de puntos.
- Cada rayo de la vista avanza con pasos largos por el aire y cortos dentro de la nube.

## Celulares modestos

Las nubes se dibujan en un lienzo chico que se agranda. Si el equipo no llega, baja solo la definición y después los pasos y el detalle fino. En los equipos modestos la imagen de ahora va a la mitad y la historia salta de a dos.

## Rayos

`src/tresd/destellos.ts` decide qué se ve y `src/tresd/rayos.ts` lo dibuja. No hay puntos: cada rayo prende la nube desde adentro.

- **Rayo común**: un trazo simple por los lugares donde el GLM vio luz. El GLM no distingue los que caen a tierra, así que ninguno se dibuja cayendo.
- **Megarrayo** (100 km o más): su recorrido de verdad, en el orden en que se fue prendiendo, en cámara lenta, de blanco a azul, con su largo y su hora. Donde el satélite no vio luz por más de 20 km va un hilo fino. La altura y las ramitas son dibujo.
- **En vivo** se repiten los últimos 5 minutos de rayos **a velocidad real** (`horaViva`): si una tormenta hace 2 por minuto, se ven 2 por minuto. Cada 25 s sale además un megarrayo de la última media hora, con su hora. **En la animación** cada uno sale a su hora, pero el tiempo va acelerado.
- La nube se prende por zonas de ~40 km, hasta 12 a la vez y no más de dos veces por segundo.

## Qué se ve desde el suelo

`src/tresd/vista.ts`. Parado abajo no se ve todo el mapa: tapan la curva de la Tierra (con la refracción normal del aire, 7/6 del radio), las nubes y la lluvia que hay en el medio, y la bruma. Las nubes se pierden entre 165 y 300 km. Vale para nubes, rayos, resplandores y carteles, y se va de a poco al subir (de 2 a 14 km de alto). Cuánto tapan la nube, la lluvia y la bruma es criterio de Nubento, no medido.

Con una nube elegida, el botón dice «Desde tu lugar» si se alcanza a ver desde ahí, y si no «Ir hasta ahí». Arriba dice dónde se está parado.

## Paisaje, día y noche

- **Cielo**: el suelo es una foto de 360° fija (`src/tresd/fondos.ts`), con el cielo recortado para que se vean nuestras nubes. Son seis (campo, barrio, ciudad, playa, sierras y árido); arranca la más parecida a la zona («Mi zona») y el botón «Paisaje» abre las miniaturas para elegir otra. Es un fondo, no el lugar de quien mira, y la pantalla lo dice. En celulares va una versión más chica (de 230 a 670 KB). La patente del auto y un par de carteles van borrados. Si no se puede bajar, queda el suelo dibujado.
- Fotos de Poly Haven, [CC0](https://polyhaven.com/license) (uso libre, también comercial): «Approaching Storm» y «Goegap» (Greg Zaal) y «Golden Gate Hills» (Dimitrios Savva y Jarod Guest). Se eligieron sin edificios, marcas ni personas en primer plano.
- **Nubes 3D**: al bajar al suelo aparece la foto que va con ese lugar, no la elegida en Cielo; al subir se funde con el paisaje dibujado (de 80 a 400 m de alto). De noche, de lejos, el mapa pasa a las luces de las ciudades: Black Marble 2016 de la NASA, por GIBS.
- **Qué foto va** (`src/tresd/zona.ts`, criterio de Nubento): se mira el cuadro de ~2 km de OpenStreetMap (OpenFreeMap). Zona urbana o 100 calles o más: ciudad si hay al menos 10 alturas distintas de 18 m o más (o 4 y 2000 lugares anotados), si no barrio. Fuera de eso, playa si toca el mar; y si no, campo, sierras o árido según la región. Puede fallar donde OpenStreetMap tiene pocos datos. Sin conexión al mapa, queda la región.
- **Día o noche**: según el Sol de ese lugar y esa hora. El botón de la luna o el sol lo cambia a mano; al volver a coincidir con la hora, la sigue solo.
