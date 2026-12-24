# Pantalla de inicio

Es lo primero que se ve siempre, salvo con un link compartido (`#r=`), el acceso privado (`#priv`) o «Ver en el mapa» de una notificación (`#mapa`). El mapa se carga recién al entrar. «Atrás» del celu y el botón «Inicio» vuelven acá.

- **Cielo**: Sol, Luna y planetas en su lugar real; las nubes y las tormentas que ve el satélite (abajo, «El cielo de arriba»); el molino gira según el viento medido.
- **Ahora**: estación oficial más cercana con datos recientes. Nunca un modelo.
- **La frase de color** (`src/inicio/texto.ts`): combina avisos oficiales, tormentas por satélite, rayos y modelos. Si falta una fuente nunca dice que está tranquilo.
- **A tu alrededor**: 150 km a la redonda (`GET /api/inicio?lat=&lon=`, redondeado a ~1 km; no se guarda).
- **Sol, Luna, planetas y eclipses**: calculados en el dispositivo con [Astronomy Engine](https://github.com/cosinekitty/astronomy) (MIT), con horizonte despejado.
- **Punto de rocío**: cortes de 55 y 65 °F de la NOAA ([SciJinks](https://scijinks.gov/what-is-humidity)).
- **Letra**: Archivo, de Omnibus-Type (OFL).
- **Severo** (`src/inicio/severo.ts`): ver `docs/severo-inicio.md`.

## El cielo de arriba

Las nubes del dibujo son las que ve el satélite GOES-19 (altura ACHA y espesor COD de NOAA, cada 10 minutos; `server/cielo.ts`), con una forma para cada tipo (`shared/nubes.ts`):

- Lo que hay a 20 km o menos va arriba; lo de alrededor, hasta 100 km, en su dirección y más cerca del horizonte cuanto más lejos.
- Las tormentas con rayos van en su dirección, más grandes cuanto más cerca, con los km. «Viene» es la misma cuenta que los avisos. El tamaño es orientativo.
- Se mira al norte. Si la tormenta está al sur, se da vuelta solo; también con el botón de la brújula.
- Las nubes pasan para el lado y a la velocidad que miden las dos últimas imágenes (`server/movimiento.ts`), acelerado como una animación del satélite; si no se pudo medir, con el viento de la estación o el modelo. Las de lejos se corren poco y vuelven, para no irse de su dirección. Se mueven capas ya dibujadas: no se vuelve a pintar nada. Queda quieto solo si el celular tiene puesto «reducir movimiento».
- «Se vienen más nubes» o «se iría despejando»: lo que ahora está a una hora de distancia por donde vienen las nubes. Se dice solo si cambia bastante; supone que siguen igual.

Cuánto está nublado sale de los tres juntos: satélite 40 %, estación 40 % (a 60 km o menos y de hace menos de 80 minutos) y modelo 20 %. Sin estación, satélite 60 % y modelo 40 %. Si falta otro, se reparte. Una estación a 30 km o menos que informó hace poco lluvia, niebla o bruma manda en el texto. La forma de las nubes es siempre la del satélite.

**Medido** (24/12/2026 a las 12:00, 91 estaciones del SMN, imagen de 2 minutos antes): el satélite coincide con el observador en 65 y el modelo en 62; error medio de 0,19 y 0,22 de cielo cubierto. Las nubes finitas cuentan menos (0,7, o 0,4 si no se les pudo medir el espesor), porque desde abajo casi no se notan. Esos números se eligieron con esa misma hora: falta probarlos de noche y en otros días. En las 25 que tienen otra estación a 60 km o menos, prediciendo cada una con su vecina: los tres juntos 22, satélite 21, vecina 20, modelo 20. Son pocos casos: la mezcla no pierde contra ninguno, pero la ventaja es chica. El satélite no ve los cúmulos más chicos que su cuadrito ni lo que tapa otra nube.
