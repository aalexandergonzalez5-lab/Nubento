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

**Etapa 3, sondeos.** Primero hace falta la fuente (radiosondeos medidos o perfil de los modelos) y dibujarlo.

**Etapa 4, Mirador: rutas y tráfico (sin empezar).** Nombre provisorio.
- Nunca sugiere acercarse a una tormenta ni llama «segura» a una ruta. Prioriza lugares lejos del camino de la tormenta.
- Si faltan cortes, inundaciones o tráfico, lo dice. Siempre con la antigüedad del dato.
- Google: revisar si permite mostrar sus rutas sobre un mapa que no es de Google (el nuestro es OpenFreeMap).
- Cortes: no se encontró una API oficial de Vialidad Nacional. Preguntarles; no copiar de webs de terceros.
