# Seguimiento de incendios

- Dato: GOES-19, producto ABI-L2-FDCF de la NOAA (detección de fuegos, disco completo), cada 10 minutos, unos 2 MB. Dominio público. `server/providers/goes/fuegos.ts` lo lee en el proceso aparte.
- Cada píxel mide de 2 a 4 km según la latitud. Los códigos 10 a 15 y 30 a 35 son fuego; 14 y 12 son dudosos, y 15 muy dudoso. Un incendio nuevo no arranca con un 15 solo, y se muestra si se vio tres veces y al menos una sin dudas.
- `incendios.ts` junta los píxeles a 7 km o menos, los reconoce de una imagen a otra y une dos fuegos que se tocan (queda el más viejo).
- Estado: la última hora contra las dos anteriores. Crece: 50 % más y 20 MW más, con suelo nuevo o el doble de potencia. Baja: menos del 60 %. Tapado: más de la mitad de la hora con nubes encima; nunca se da por apagado por eso. Criterios de Nubento.
- Avance: el centro de lo nuevo contra el de lo que ardía 3 h antes, solo si son 5 km o más.
- Falsos: se mira 120 días de 2026 a cinco horas. Dos lugares de Chile se repiten y están en `FIJOS`. Los salares dan solo códigos dudosos y no pasan. Un brillo de menos de una hora que desapareció tampoco se muestra.
- Se guardan 24 horas en `incendios/estado.json`; un incendio se borra a las 24 h de su último calor (3 h si se vio una o dos veces).
- Al arrancar mira las últimas 24 h, una imagen cada media hora, y tarda uno o dos minutos.
- No avisa por notificación, no dice que un lugar sea seguro ni recomienda por dónde salir.
