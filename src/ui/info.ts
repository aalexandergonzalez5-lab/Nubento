/**
 * Botoncito (i) al lado de cada opción: el nombre queda corto y la explicación aparece solo si se toca.
 * Lo abierto se recuerda mientras la página está abierta, así no se cierra cuando el menú se vuelve a dibujar.
 */
import { esc } from './panel.ts';

const open = new Set<string>();

/** Botón (i). `key` identifica la explicación (única en la página). */
export function infoBtn(key: string, label: string): string {
  return `<button type="button" class="ib" data-info="${esc(key)}" aria-expanded="${open.has(key)}" aria-label="Qué es ${esc(label)}" title="Qué es esto">i</button>`;
}

/** La explicación (HTML ya escapado), oculta hasta que se toca su (i). */
export function infoText(key: string, html: string): string {
  return `<div class="ihelp" data-info-for="${esc(key)}"${open.has(key) ? '' : ' hidden'}>${html}</div>`;
}

/** El nombre solo, sin la bajada (`<small>`) ni etiquetas. */
const sinBajada = (l: string) => l.replace(/<small>.*?<\/small>/g, '').replace(/<[^>]+>/g, '');

/** Nombre + (i) + control a la derecha, y la explicación abajo. `control` vacío: solo título. */
export function optRow(key: string, label: string, help: string, control = '', tag: 'label' | 'div' = 'div'): string {
  return `<${tag} class="opt"><span class="ot"><strong>${label}</strong>${help ? infoBtn(key, sinBajada(label)) : ''}</span>${control}</${tag}>${help ? infoText(key, help) : ''}`;
}

/** Fila con un control debajo (botones de opción, deslizador). */
export function optCol(key: string, label: string, help: string, control: string, extra = ''): string {
  return `<div class="opt col"><span class="ot"><strong>${label}</strong>${extra}${help ? infoBtn(key, sinBajada(label)) : ''}</span>${help ? infoText(key, help) : ''}${control}</div>`;
}

let installed = false;

/** Un solo manejador para toda la página. */
export function installInfo() {
  if (installed) return;
  installed = true;
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-info]');
    if (!b) return;
    // Dentro de un <label> el toque no debe prender o apagar el interruptor.
    e.preventDefault();
    e.stopPropagation();
    const key = b.dataset.info!;
    const now = !open.has(key);
    if (now) open.add(key);
    else open.delete(key);
    b.setAttribute('aria-expanded', String(now));
    const scope = b.closest('.sheet, .rlegend, .legends, #panel') ?? document;
    const help = scope.querySelector<HTMLElement>(`[data-info-for="${CSS.escape(key)}"]`);
    if (help) help.hidden = !now;
  }, true);
}
