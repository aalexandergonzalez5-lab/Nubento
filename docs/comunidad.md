# Comunidad

Cuentas con el correo, gente en el mapa en tiempo real y chat. El registro está apagado (y no se ve) hasta correr `deploy/correo.sh` en el servidor.

**Por ahora hay solo cuentas** (nombre y foto, que no ve nadie más). El chat, los privados y la gente en el mapa se prenden con `NUBENTO_COMUNIDAD=si`; sin eso el servidor tampoco los atiende. Al prenderlos, quien tenía solo cuenta tiene que volver a entrar y aceptar el «+18» y los términos de la comunidad. Lo que sigue describe todo prendido.

**Funciones con cuenta** (`src/registro.ts`): modo análisis, nubes en 3D y crear fotos o animaciones del mapa. Se pide en el momento de usarlas y, al terminar, sigue con lo que la persona quería hacer. El tiempo, los mapas, las alertas, los avisos y Nubi no la piden nunca. Si el registro está apagado o ese día no salen más códigos, tampoco se pide. Es un pedido de la pantalla, no una protección: por ahí no pasan datos reservados.

- **Entrar**: primero hay que aceptar «tengo 18 o más» y los términos (`src/comunidad/terminos.ts`); después, código de 6 números al correo. Sin contraseña.
- **Ubicación**: exacta, a pedido, y solo mientras la página está abierta y conectada. Vive en memoria: nunca va al disco. Sale al apagarla, a los 10 s de cortarse la conexión o a los 75 s sin noticias (por ejemplo, con el celu bloqueado). La ven solo las cuentas.
- **Chat**: un grupo por región (`REGIONES` en `shared/comunidad.ts`) y privados. El primer mensaje privado es un pedido que la otra persona acepta o no.
- **Filtro automático** (`server/comunidad/filtro.ts`): frena insultos fuertes, contenido sexual, amenazas, teléfonos, direcciones, correos, redes y links en el grupo, los privados y los nombres. No guarda lo que frena, solo cuántos lleva cada cuenta: con 10 en total queda limitada (lee, pero no escribe, no aparece en el mapa ni ve a los demás) y borrar la cuenta no lo reinicia. Se levanta en PRIV → Comunidad. Al insistir (más de 5 en 10 minutos) hay que esperar 10. Es por reglas y no mira las fotos.
- **Moderación**: bloquear, denunciar, y en PRIV → «Comunidad: denuncias» borrar el mensaje, sacar la foto o suspender. PRIV no muestra charlas privadas, solo el mensaje denunciado.
- **Datos**: SQLite en `$NUBENTO_DATOS/comunidad/` (por defecto `datos/comunidad/`, fuera de git). Del correo se guarda solo un HMAC con el `secreto` de esa carpeta: si se pierde ese archivo, nadie puede volver a su cuenta. Los mensajes duran 24 horas (grupo y privados); las denuncias, 180 días.
- **Límites**: 5 códigos por hora por correo y 40 por conexión (en el celu mucha gente comparte la misma), 290 correos por día en total (el plan gratis de Brevo da 300), 8 mensajes cada 20 s, 10 personas nuevas por día.
- **En vivo**: `/api/comunidad/vivo` es un flujo de eventos (SSE). Detrás de Caddy anda sin tocar nada.
- **Probar en desarrollo**: `NUBENTO_CORREO=consola` muestra el código en la consola en vez de mandarlo (no funciona en producción).

**Términos**: los completos, de toda la web, están en `public/terminos/index.html` (`/terminos/`); en la pantalla de la cuenta va lo principal (`src/comunidad/terminos.ts`). Si se empieza a guardar o mandar a otro lado un dato nuevo, hay que contarlo ahí. Un cambio de fondo se avisa en la web 15 días antes; al llegar la fecha se sube `TERMINOS_CUENTA` y quien tiene cuenta los acepta con un botón, sin otro código. Antes de cobrar hacen falta el botón de arrepentimiento y el de baja (Disposición 954/2025). Las cláusulas que no valen con consumidores están en la Disposición 377/2026: aceptar por solo navegar, cambiar el contrato sin límite, no responder por daños u obligar a reclamar en otro lugar.

Los términos no los revisó un abogado, y la declaración de edad no reemplaza las leyes de cada país.
