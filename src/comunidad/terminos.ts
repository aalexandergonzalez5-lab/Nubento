/**
 * Lo principal de los términos, para leer sin salir de la pantalla. Los completos, de toda la web, están en public/terminos/index.html:
 * si se cambia uno hay que mirar el otro.
 */
/** Términos y privacidad de la comunidad. Si cambia algo de fondo, subir TERMINOS_VERSION (shared/comunidad.ts): se vuelve a pedir que acepten. */
/** Los de quien solo tiene cuenta (chat y mapa apagados). Si cambian de fondo, subir TERMINOS_CUENTA. */
export const TERMINOS_SOLO_CUENTA: [string, string[]][] = [
  ['Tu cuenta', ['Una cuenta por persona. No podés hacerte pasar por otra persona, por Nubento ni por un organismo oficial.', 'Si tenés menos de 18, creala con permiso de tu mamá, tu papá o quien te cuida. Con menos de 13, la tiene que crear y manejar esa persona.', 'Podemos cerrar cuentas que no cumplan.']],
  ['Para qué sirve', [
    'Con cuenta podés dibujar y medir en el mapa, ver las nubes en 3D y guardar fotos y animaciones. Es gratis.',
    'El tiempo, los mapas, las alertas y los avisos se usan sin cuenta. Qué funciones la piden puede cambiar; las alertas oficiales van a seguir siendo para todos.',
    'Las fotos y animaciones que guardes las podés compartir. No borres la marca de Nubento ni los créditos de las fuentes.',
    'No subas fotos de otras personas sin su permiso ni contenido sexual, violento o ilegal.',
  ]],
  ['Qué guardamos', [
    'Tu nombre y, si querés, tu foto. Nadie más los ve.',
    'Tu correo no lo guardamos: queda una huella que sirve para reconocer tu cuenta, no para escribirte. El código lo manda Brevo, una empresa de envío de correos, que sí recibe tu dirección.',
    'Usamos una cookie solo para que sigas con la sesión abierta. No vendemos ni compartimos tus datos.',
  ]],
  ['Si más adelante hay comunidad', ['No vas a quedar adentro sin saberlo: para usarla te vamos a pedir que aceptes sus propias condiciones.']],
  ['Irte', ['Podés borrar tu cuenta cuando quieras desde esta misma pantalla. Se van tu nombre y tu foto.', 'Nubento puede fallar o cambiar, y no reemplaza los avisos oficiales. Por dudas o para pedir tus datos: aalexandergonzalez5@gmail.com']],
];
export const TERMINOS: [string, string[]][] = [
  ['Quién puede entrar', ['Solo personas de 18 años o más. Al aceptar declarás que los tenés. Si nos enteramos de que una cuenta es de un menor, la cerramos.', 'Una cuenta por persona. No podés hacerte pasar por otra persona, por Nubento ni por un organismo oficial.']],
  ['Tu ubicación en el mapa', [
    'Arranca siempre apagada. Solo aparecés si tocás el botón, y mientras tengas Nubento abierto y con conexión.',
    'Es tu ubicación exacta y la ve cualquier persona con cuenta (menos a quien bloquees). Pensalo antes de prenderla en tu casa, tu trabajo o si estás sin compañía.',
    'Al apagarla desaparece al instante. Si cerrás Nubento o te quedás sin conexión, a más tardar al minuto y medio. No guardamos por dónde anduviste.',
  ]],
  ['El chat', [
    'Está prohibido: acosar, amenazar, discriminar, mandar contenido sexual, publicar datos de otras personas, vender, estafar, hacer spam y difundir alertas falsas.',
    'Un filtro automático frena insultos, contenido sexual, amenazas, teléfonos, direcciones, correos, redes y links, también en los privados. No guarda lo que frena. No es perfecto: si algo se escapa, denuncialo.',
    'Con 10 mensajes frenados no vas a poder escribir más, ni aparecer en el mapa, ni ver a los demás. Si fue un error, escribinos y lo revisamos.',
    'Podemos borrar mensajes y suspender cuentas que no cumplan. Podés bloquear y denunciar a cualquiera desde su perfil. Cada persona es responsable de lo que escribe.',
    'Lo que se dice acá no es un aviso oficial ni un consejo de seguridad. No te acerques a una tormenta por algo que leíste. En una emergencia, llamá al número de emergencias de tu país.',
    'Tené cuidado al juntarte con gente que no conocés y nunca pases claves, códigos ni datos de pago.',
  ]],
  ['Qué guardamos', [
    'Tu nombre, tu foto, tu región y tus mensajes. Los mensajes, del grupo y privados, se borran a las 24 horas.',
    'Tu correo no lo guardamos: queda una huella que sirve para reconocer tu cuenta, no para escribirte. El código lo manda Brevo, una empresa de envío de correos, que sí recibe tu dirección.',
    'Los mensajes privados no los lee otra gente, pero no están cifrados de punta a punta: están en nuestro servidor. Si alguien denuncia un mensaje, lo leemos.',
    'De cada denuncia queda una copia hasta 180 días, y de las cuentas con mensajes frenados o suspendidas, su huella y la cantidad (no el texto), aunque se borre la cuenta.',
    'Usamos una cookie solo para que sigas con la sesión abierta. No vendemos ni compartimos tus datos.',
  ]],
  ['Irte', ['Podés borrar tu cuenta cuando quieras desde tu perfil. Se van tu nombre, tu foto, tus mensajes y tus charlas privadas enteras.', 'Nubento puede fallar o cambiar, y no reemplaza los avisos oficiales. Por dudas o para pedir tus datos: aalexandergonzalez5@gmail.com']],
];
