# Nubi (asistente) y Mirador (observación de tormentas)

**Hecho (22/12/2026), etapa 1:** `src/asistente/`. Preguntas con botón, respondidas con reglas y los datos de Nubento.
No usa IA: no tiene cupo, no cuesta y no inventa. Cada respuesta dice de dónde sale y si es medido o pronóstico.

**Etapa 2, preguntas libres (22/12/2026):** `server/asistente.ts`. Apagadas hasta cargar una clave con `deploy/ia.sh`.
- Pensado para Cloudflare Workers AI, plan gratis: según su web, 10.000 «neurons» por día y no entrena con lo que se le manda.
  Cuántas preguntas son depende del modelo: falta medirlo con la clave puesta. Sirve cualquier API como la de OpenAI.
- Gemini gratis no: sus condiciones prohíben usarlo en webs a las que probablemente entren menores de 18.
- El modelo solo redacta: los datos van en el pedido (los mismos que usan los botones), sin coordenadas ni IP. Nada se guarda.
- Frenos: 200 por día entre todos (`NUBENTO_IA_TOPE`), 15 por persona por día y 4 cada 10 minutos.
- Si la respuesta dice que algo es «seguro» o manda hacia una tormenta, se cambia por un texto fijo. Si trae valores que
  no están en los datos, se avisa. Si se corta el servicio, quedan los botones.

**Motor propio (22/12/2026).** Lo escrito pasa primero por reglas nuestras, sin IA y sin gastar cupo:
- `entender.ts`: qué, cuándo y dónde. Si no conoce el lugar lo dice, no adivina. La respuesta muestra lo que entendió.
- `experto.ts`: contesta con los datos de Nubento. Hoy y mañana, por parte del día (lluvia y temperatura, de
  ECMWF y GFS, que vienen cada 3 h hasta 66 h); más allá, por día entero. Nunca a una hora justa.
- Sigue la charla («¿y mañana?»): la página manda lo que se entendió de la anterior; el servidor no guarda nada.
- Tipeo: corrige solo palabras del tiempo que no entendió. Una ciudad mal escrita se propone, no se da por hecha.
- Charla: `src/asistente/chat.ts` (globos, temas, botones). Se abre desde el inicio y el mapa; no se guarda en ningún lado.
- Velocidad: lo de mañana en adelante no espera el satélite; lo de hoy solo si los rayos tienen más de 2,5 minutos.
- `glosario.ts`: palabras de meteorología, escritas a mano.
- Días lejanos: los modelos se bajan completos hasta 84 h; de ahí a 7 días (ICON, 5), solo lluvia, temperatura, ráfaga y
  CAPE. Sin los niveles de altura no se calcula granizo ni superceldas: dice que es pronto para saberlo.
- `server/fuentes.ts`: lista cerrada de organismos de ciencia, siempre con el link. Con texto: NASA Ciencia en español (su buscador abierto; también
  la guía mensual del cielo) y AEMET (MeteoGlosario; permite reproducir las definiciones citándola). Solo link: OMM, NOAA y su Servicio
  Meteorológico, SMN y NASA Space Place. Manda solo palabras clave; hasta 20 pedidos por minuto a cada sitio, con caché, y si uno frena o rechaza
  no se insiste. Va prendido; `NUBENTO_FUENTES=no` lo apaga. El identificador va sin acentos: con acento, AEMET rechazaba el pedido.
- `server/enciclopedia.ts`: Wikipedia en español, solo artículos de meteorología o astronomía y siempre con el link. Las preguntas de
  astronomía (`esAstro`) van directo ahí; las fases de la luna y las horas del sol se calculan. No dice qué se ve cada noche ni cuándo es un eclipse. Manda solo las
  palabras clave. Apagada: falta probarla (`deploy/wikipedia.sh`), porque desde la nube respondió 429. Si la frenan, espera.
- A la IA, si está prendida, le llega solo lo que nada de esto pudo contestar.

**Etapa 3, sondeos (hecha).** Globos medidos, no perfiles de modelo: ver [sondeos.md](sondeos.md). «¿Qué dice el sondeo?» cuenta el globo más cercano (hasta 400 km, últimas 26 h). Desde la ficha de un sondeo se le puede preguntar todo sobre ese globo.

**Etapa 4, Mirador: rutas y tráfico (sin empezar).** Nombre provisorio.
- Nunca sugiere acercarse a una tormenta ni llama «segura» a una ruta. Prioriza lugares lejos del camino de la tormenta.
- Si faltan cortes, inundaciones o tráfico, lo dice. Siempre con la antigüedad del dato.
- Google: revisar si permite mostrar sus rutas sobre un mapa que no es de Google (el nuestro es OpenFreeMap).
- Cortes: no se encontró una API oficial de Vialidad Nacional. Preguntarles; no copiar de webs de terceros.
