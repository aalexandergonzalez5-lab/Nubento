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
- «Se vienen más nubes» o «se iría despejando»: lo que ahora está a una hora de distancia por donde vienen las nubes. Se dice solo si cambia bastante; supone que siguen igual.

El texto sale del satélite, salvo que una estación a 30 km o menos haya informado hace poco lluvia, niebla o bruma. Sin imagen de los últimos 40 minutos se usa la estación, y si no, el modelo.

**Medido** (24/12/2026 a las 12:00, 91 estaciones del SMN, imagen de 2 minutos antes): el satélite coincide con el observador en 65 y el modelo en 62; error medio de 0,19 y 0,22 de cielo cubierto. Las nubes finitas cuentan menos (0,7, o 0,4 si no se les pudo medir el espesor), porque desde abajo casi no se notan. Esos números se eligieron con esa misma hora: falta probarlos de noche y en otros días. El satélite no ve los cúmulos más chicos que su cuadrito ni lo que tapa otra nube.
