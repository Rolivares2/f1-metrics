export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3800);
  setTimeout(() => el.remove(), 4300);
}

/**
 * Diálogo modal. Con `input` pide un texto (devuelve string o null); sin él es una confirmación (true/false).
 */
export function dialog({ title, message = '', input = null, options = null, ok = 'Aceptar', danger = false }) {
  const dlg = document.getElementById('dlg');
  const CUSTOM = '__custom';
  // Con `options` se muestra un desplegable (más "Otro nombre…" con texto libre) en vez de un campo de texto.
  const known = options?.some((o) => o.value === input);
  const customMode = options && input && !known;
  const field = options
    ? `<select name="sel" aria-label="${esc(title)}">
         <option value="">Sin nombre</option>
         ${options.map((o) => `<option value="${esc(o.value)}" ${o.value === input ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
         <option value="${CUSTOM}" ${customMode ? 'selected' : ''}>Otro nombre…</option>
       </select>
       <input name="v" type="text" maxlength="80" value="${esc(customMode ? input : '')}" placeholder="Escribe el nombre" autocomplete="off" ${customMode ? 'required' : 'hidden'}>`
    : input !== null
      ? `<input name="v" type="text" maxlength="80" value="${esc(input)}" autocomplete="off" required>` : '';
  dlg.innerHTML = `
    <form method="dialog" class="dlg-body">
      <h2>${esc(title)}</h2>
      ${message ? `<p>${esc(message)}</p>` : ''}
      ${field}
      <div class="dlg-actions">
        <!-- "Aceptar" va primero en el DOM para que Enter lo active; el CSS lo muestra a la derecha -->
        <button class="btn ${danger ? 'danger-solid' : 'primary'}" value="ok">${esc(ok)}</button>
        <button class="btn ghost" value="cancel" formnovalidate>Cancelar</button>
      </div>
    </form>`;
  return new Promise((resolve) => {
    const sel = dlg.querySelector('select[name=sel]');
    const text = dlg.querySelector('input[name=v]');
    dlg.addEventListener('close', () => {
      const confirmed = dlg.returnValue === 'ok';
      if (sel) {
        // desplegable: '' = quitar el nombre, null = cancelar
        resolve(!confirmed ? null : sel.value === CUSTOM ? (text.value.trim() || null) : sel.value);
        return;
      }
      const v = text?.value.trim();
      resolve(input !== null ? (confirmed && v ? v : null) : confirmed);
    }, { once: true });
    sel?.addEventListener('change', () => {
      const custom = sel.value === CUSTOM;
      text.hidden = !custom; text.required = custom;
      if (custom) text.focus();
    });
    dlg.returnValue = 'cancel';
    dlg.showModal();
    const first = sel ?? text;
    if (first) { first.focus(); if (!sel) first.select(); }
  });
}

export const teamColor = (team = '') => {
  const t = team.toLowerCase();
  const map = [
    ['mclaren', '#ff8000'], ['red bull', '#3671c6'], ['ferrari', '#e8002d'], ['mercedes', '#27f4d2'],
    ['aston', '#229971'], ['alpine', '#ff87bc'], ['williams', '#64c4ff'], ['bulls', '#6692ff'],
    ['rb', '#6692ff'], ['sauber', '#52e252'], ['kick', '#52e252'], ['haas', '#b6babd'],
  ];
  return map.find(([k]) => t.includes(k))?.[1] ?? '#8b93a7';
};

// Onda al pulsar, como en Material Design.
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.btn, .link, .tab, .pick, .segmented button, .icon-button, .menu-items button');
  if (!el || el.disabled) return;
  const box = el.getBoundingClientRect();
  const size = Math.max(box.width, box.height) * 2;
  const wave = document.createElement('span');
  wave.className = 'ripple';
  wave.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - box.left - size / 2}px;top:${e.clientY - box.top - size / 2}px`;
  el.append(wave);
  setTimeout(() => wave.remove(), 500);
});