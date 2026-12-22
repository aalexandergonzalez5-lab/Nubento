# Nubi (asistente) y Mirador (observación de tormentas)

**Hecho (22/12/2026), etapa 1:** `src/asistente/`. Preguntas con botón, respondidas con reglas y los datos de Nubento.
No usa IA: no tiene cupo, no cuesta y no inventa. Cada respuesta dice de dónde sale y si es medido o pronóstico.

**Etapa 2, preguntas libres con un modelo de IA (sin empezar).**
- El modelo solo redacta: los datos se los da nuestro servidor. Si falta un dato, lo dice.
- La clave va en `/etc/nubento.env`, nunca en el navegador ni acá. Tope de gasto diario y freno por persona.
- Al proveedor no se le manda la ubicación exacta. Avisar que es una IA. Si se corta, quedan los botones.
- Antes de elegir: leer sus condiciones sobre menores de 18, porque Nubento es una web abierta.

**Etapa 3, sondeos.** Primero hace falta la fuente (radiosondeos medidos o perfil de los modelos) y dibujarlo.

**Etapa 4, Mirador: rutas y tráfico (sin empezar).** Nombre provisorio.
- Nunca sugiere acercarse a una tormenta ni llama «segura» a una ruta. Prioriza lugares lejos del camino de la tormenta.
- Si faltan cortes, inundaciones o tráfico, lo dice. Siempre con la antigüedad del dato.
- Google: revisar si permite mostrar sus rutas sobre un mapa que no es de Google (el nuestro es OpenFreeMap).
- Cortes: no se encontró una API oficial de Vialidad Nacional. Preguntarles; no copiar de webs de terceros.
