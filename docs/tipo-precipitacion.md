# Lluvia, nieve, aguanieve o graupel

El satélite estima cuánta agua cae, no en qué forma. Eso se decide con la temperatura y la humedad a 2 m del modelo (ECMWF primero), a la
hora de cada imagen, y se guarda junto con ella (`server/providers/lluvia/tipo.ts`, 24 h como el resto). El criterio es de Nubento y está en
`shared/tipo-precip.ts`.

## De dónde salen los límites

75 448 informes METAR con precipitación de 15 aeropuertos de Argentina y Chile, 2015–2024 (NOAA, Global Hourly), donde un observador anotó
qué caía. Se compararon con el bulbo húmedo de ese momento (Stull 2011).

| Bulbo húmedo | Nieve | Mezcla | Lluvia |
| --- | --- | --- | --- |
| −2 °C | 91 % | 3 % | 3 % |
| −1 °C | 84 % | 7 % | 8 % |
| 0 °C | 60 % | 17 % | 22 % |
| 1 °C | 12 % | 17 % | 69 % |
| 2 °C | 2 % | 3 % | 95 % |

Nieve hasta 0,2 °C, aguanieve hasta 1,2 °C, lluvia más arriba. Entre −4 y 6 °C eso coincide con el observador el 85 % de las veces. La
aguanieve es lo que peor sale: donde el criterio la da, el observador la anotó 1 de cada 5 veces. Los límites se eligieron con los mismos
datos con los que se midió el acierto, y con la temperatura medida: con la del modelo va a ser menor.

- **Hielo y lluvia engelante** (menos del 1 % de los casos): bajo cero en el suelo y capa cálida en altura en el perfil del GFS (Bourgouin 2000).
- **Graupel posible**: bulbo húmedo de 0,2 a 6 °C con rayos a unos 15 km (con más frío, aun en chaparrones lo más común es la nieve). Se dice «posible» a propósito: de las 22 tormentas con menos de
  9 °C de temperatura, el observador anotó graupel o granizo en 2. No alcanza para calcular una probabilidad.
- **«Graupel/granizo»** en vez de «granizo»: con bulbo húmedo de hasta 9 °C. Ahí más de la mitad de los informes (GS o GR) fueron del chico
  (GS); con más calor, 1 de cada 5. No cambia la probabilidad, solo el nombre. En el pronóstico del día, si la máxima no pasa de 12 °C. Los
  nombres fijos (botones y títulos) cambian de junio a septiembre.

## Límites

La temperatura es de una grilla de 25 km: en valles y laderas la línea de nieve real puede estar en otro lado. Si los modelos no cubren la
hora de una imagen, se pinta como lluvia. Los acumulados son de agua, sin distinguir el tipo.
