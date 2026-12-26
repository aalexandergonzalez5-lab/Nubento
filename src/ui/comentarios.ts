/** Caja de comentarios: errores e ideas que llegan al administrador (los lee en PRIV). */
import { esc } from './panel.ts';

export function showComentarios(donde: string) {
  let tipo: 'error' | 'idea' | 'otro' = 'error';
  let msg = '';
  let busy = false;
  let sent = false;
  const host = document.createElement('div');
  host.className = 'welcome';
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-modal', 'true');
  host.setAttribute('aria-label', 'Comentarios');
  host.style.zIndex = '60';
  const chip = (v: typeof tipo, t: string) => `<button type="button" class="cchip${tipo === v ? ' on' : ''}" data-c="tipo" data-v="${v}">${t}</button>`;
  const paint = () => {
    const texto = host.querySelector<HTMLTextAreaElement>('.ctext')?.value ?? '';
    const contacto = host.querySelector<HTMLInputElement>('.ccontact')?.value ?? '';
    host.innerHTML = sent
      ? `<div class="welcome-in wb"><h2>¡Gracias! 💙</h2><p class="wsub">Tu mensaje llegó. Lo vamos a leer y, si es un error, a arreglarlo.</p><button type="button" class="wbtn" data-c="close">Cerrar</button></div>`
      : `<div class="welcome-in wb cbox">
      <h2>💬 Comentarios</h2>
      <p class="wsub">Contanos qué anda mal o qué te gustaría que tenga.</p>
      <div class="cchips">${chip('error', '🐞 Error')}${chip('idea', '💡 Idea')}${chip('otro', '💬 Otro')}</div>
      <textarea class="ctext" maxlength="2000" rows="6" placeholder="${tipo === 'error' ? 'Qué pasó, dónde y qué estabas mirando (por ejemplo: «la lluvia no carga en el celu»)' : 'Escribí acá'}">${esc(texto)}</textarea>
      <input class="ccontact" type="text" maxlength="120" placeholder="Tu contacto, si querés respuesta (opcional)" value="${esc(contacto)}">
      ${msg ? `<p class="wmsg">${esc(msg)}</p>` : ''}
      <button type="button" class="wbtn" data-c="send" ${busy ? 'disabled' : ''}>${busy ? 'Enviando…' : 'Enviar'}</button>
      <button type="button" class="wlink" data-c="close">Cancelar</button>
      <p class="wsmall">No guardamos tu ubicación ni tu IP: solo lo que escribas, si es celu o compu y la sección. <a href="/terminos/#datos" target="_blank" rel="noopener">Cómo cuidamos tus datos</a>.</p>
    </div>`;
  };
  host.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
    if (!b || busy) return;
    const a = b.dataset.c;
    if (a === 'close') return host.remove();
    if (a === 'tipo') {
      tipo = b.dataset.v as typeof tipo;
      return paint();
    }
    if (a === 'send') {
      const texto = host.querySelector<HTMLTextAreaElement>('.ctext')!.value.trim();
      const contacto = host.querySelector<HTMLInputElement>('.ccontact')!.value.trim();
      if (texto.length < 3) {
        msg = 'Escribí un poco más.';
        return paint();
      }
      busy = true;
      msg = '';
      paint();
      try {
        const r = await fetch('/api/comentarios', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tipo, texto, contacto, donde: `${matchMedia('(pointer: coarse)').matches ? 'celu' : 'compu'} · ${donde}` }),
        });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
        sent = true;
      } catch (err) {
        msg = `No se pudo enviar: ${(err as Error).message}`;
      }
      busy = false;
      paint();
    }
  });
  paint();
  document.body.appendChild(host);
  host.querySelector<HTMLTextAreaElement>('.ctext')?.focus();
}
