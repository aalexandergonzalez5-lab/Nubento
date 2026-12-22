/**
 * Manda el código para entrar. Brevo (plan gratis: 300 correos por día), por su API.
 *   NUBENTO_CORREO_CLAVE  clave de la API (la pide deploy/correo.sh en el servidor; nunca va al repositorio)
 *   NUBENTO_CORREO_DE     desde qué dirección sale
 *   NUBENTO_CORREO=consola  solo para desarrollo: el código sale en la consola y no se manda nada
 */
export type Correo = (a: string, codigo: string) => Promise<void>;

export function armarCorreo(de: string, a: string, codigo: string) {
  return {
    sender: { name: 'Nubento', email: de },
    to: [{ email: a }],
    subject: `${codigo} es tu código para entrar a Nubento`,
    textContent: `Tu código para entrar a Nubento es ${codigo}\n\nVence en 10 minutos. No se lo pases a nadie: Nubento nunca te lo va a pedir por chat.\nSi no lo pediste vos, ignorá este correo.`,
    htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px;color:#0a1838"><p>Tu código para entrar a Nubento es</p><p style="font-size:32px;font-weight:bold;letter-spacing:4px;margin:12px 0">${codigo}</p><p>Vence en 10 minutos. No se lo pases a nadie: Nubento nunca te lo va a pedir por chat.</p><p style="color:#56648a">Si no lo pediste vos, ignorá este correo.</p></div>`,
  };
}

export function correoDelEntorno(env: Record<string, string | undefined> = process.env, pedir: typeof fetch = fetch): Correo | null {
  if (env.NUBENTO_CORREO === 'consola' && env.NODE_ENV !== 'production') return async (_a, c) => console.log(`comunidad: código ${c}`);
  const clave = env.NUBENTO_CORREO_CLAVE, de = env.NUBENTO_CORREO_DE;
  if (!clave || !de) return null;
  return async (a, codigo) => {
    const r = await pedir('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': clave, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(armarCorreo(de, a, codigo)), signal: AbortSignal.timeout(12_000),
    });
    // Sin la dirección ni la respuesta entera: no tienen que quedar en los registros.
    if (!r.ok) throw new Error(`el correo no salió (${r.status})`);
  };
}
