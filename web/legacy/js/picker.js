// Lista de pilotos que hace de leyenda y de selector.
import { esc } from './ui.js';

/**
 * items: [{ name, value, color (si está marcado), attrs }]
 * actions: [[texto, atributos]]
 */
export function picker(items, actions) {
  return `<aside class="picker" aria-label="Pilotos que se muestran">
    <div class="picker-actions">${actions.map(([text, attrs]) => `<button class="link" ${attrs}>${text}</button>`).join('')}</div>
    ${items.map((it) => `<button class="pick ${it.color ? 'on' : ''}" aria-pressed="${!!it.color}" style="${it.color ? `--c:${it.color}` : ''}" ${it.attrs}><i></i><span>${esc(it.name)}</span><em>${esc(it.value ?? '')}</em></button>`).join('')}
  </aside>`;
}
