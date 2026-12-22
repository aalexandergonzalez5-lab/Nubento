# Pantalla de inicio

Es lo primero que se ve siempre, salvo con un link compartido (`#r=`), el acceso privado (`#priv`) o «Ver en el mapa» de una notificación (`#mapa`). El mapa se carga recién al entrar. «Atrás» del celu y el botón «Inicio» vuelven acá.

- **Cielo**: mirando al norte. Sol, Luna y planetas en su lugar real; nubes según lo que informa la estación; el molino gira según el viento medido.
- **Ahora**: estación oficial más cercana con datos recientes. Nunca un modelo.
- **La frase de color** (`src/inicio/texto.ts`): combina avisos oficiales, tormentas por satélite, rayos y modelos. Si falta una fuente nunca dice que está tranquilo.
- **A tu alrededor**: 150 km a la redonda (`GET /api/inicio?lat=&lon=`, redondeado a ~1 km; no se guarda).
- **Sol, Luna, planetas y eclipses**: calculados en el dispositivo con [Astronomy Engine](https://github.com/cosinekitty/astronomy) (MIT), con horizonte despejado.
- **Punto de rocío**: cortes de 55 y 65 °F de la NOAA ([SciJinks](https://scijinks.gov/what-is-humidity)).
- **Letra**: Archivo, de Omnibus-Type (OFL).
- **Severo** (`src/inicio/severo.ts`): ver `docs/severo-inicio.md`.
