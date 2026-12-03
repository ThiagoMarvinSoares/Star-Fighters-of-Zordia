// Menu de configurações (tecla O ou o botão de engrenagem no canto superior direito): todas as teclas do jogo, por
// grupo, e a troca de qualquer uma: clicar na tecla e apertar a nova (Esc cancela). As fixas (Esc, Enter, mouse)
// aparecem só para consulta. As teclas e as regras da troca ficam em keys.ts.
import { ACTIONS, type Action, keyText, rebind, resetKeys, pressed, key, onKeys } from './keys.ts';
import { corner } from './corner.ts';

const FIXED_ROWS = [['Fechar menus, cancelar a troca de tecla', 'Esc'], ['Confirmar conversas e perguntas', 'Enter'],
  ['Mover, travar alvo, minerar', 'Clique'], ['A nave segue o mouse', 'Segurar o clique'], ['Zoom', 'Roda do mouse']];

const el = document.createElement('div');
el.id = 'settings'; el.hidden = true;
document.body.append(el);
/** ação esperando a tecla nova */
let waiting: Action | null = null;

function render() {
  const groups = [...new Set(ACTIONS.map(a => a.group))];
  const row = (label: string, keyHtml: string) => `<dt>${label}</dt><dd>${keyHtml}</dd>`;
  el.innerHTML = `<div class="frame"><header><h2>Configurações</h2><button class="x" data-close title="Fechar (Esc)">×</button></header>
    <p class="lead">Clique numa tecla e aperte a nova. Uma tecla que já era de outra ação sai de lá. Fica guardado neste navegador.</p>
    ${groups.map(g => `<h3>${g}</h3><dl>${ACTIONS.filter(a => a.group === g).map(a => {
      const k = keyText(a.id), wait = waiting === a.id;
      return row(a.label, `<button data-bind="${a.id}" class="${wait ? 'wait' : k === '—' ? 'none' : ''}">${wait ? 'Aperte uma tecla…' : k}</button>`);
    }).join('')}</dl>`).join('')}
    <h3>Fixas</h3><dl>${FIXED_ROWS.map(([l, k]) => row(l, `<span>${k}</span>`)).join('')}</dl>
    <footer><button class="reset" data-reset>Restaurar padrões</button></footer></div>`;
}

const toggle = (on = el.hidden) => {
  if (on && el.hidden) dispatchEvent(new CustomEvent('menu', {detail: 'settings'}));
  el.hidden = !on; waiting = null;
  if (on) render();
};
addEventListener('menu', ev => { if ((ev as CustomEvent).detail !== 'settings' && !el.hidden) toggle(false); }); // um menu por vez
el.addEventListener('mousedown', ev => ev.preventDefault()); // sem foco nos botões: o Espaço continua sendo dos canhões
el.onclick = ev => {
  const b = (ev.target as Element).closest<HTMLElement>('button');
  if (!b) return;
  if (b.dataset.close !== undefined) return toggle(false);
  if (b.dataset.reset !== undefined) { if (confirm('Voltar todas as teclas para o padrão?')) resetKeys(); }
  else if (b.dataset.bind) waiting = b.dataset.bind as Action;
  render();
};
// Esperando a tecla nova: ela não chega aos comandos do jogo. Fase de captura, na janela: roda antes de todos os outros
// ouvintes de teclado (que estão na fase de borbulha).
addEventListener('keydown', ev => {
  if (!waiting) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  if (ev.repeat) return;
  if (ev.code !== 'Escape') rebind(waiting, ev.code, ev.key);
  waiting = null; render();
}, true);
addEventListener('keydown', ev => {
  if (ev.target instanceof HTMLInputElement) return;
  if (pressed(ev, 'settings')) toggle();
  else if (ev.code === 'Escape' && !el.hidden) toggle(false);
});
onKeys(() => { if (!el.hidden) render(); });

// botão no painel do canto superior direito (corner.ts), à esquerda do inventário
const btn = document.createElement('button');
btn.id = 'setbtn'; btn.tabIndex = -1;
btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19.4 10.5L22.4 10.6L22.4 13.4L19.4 13.5L18.4 16.2L20.3 18.4L18.4 20.3L16.2 18.4L13.5 19.4L13.4 22.4L10.6 22.4L10.5 19.4L7.8 18.4L5.6 20.3L3.7 18.4L5.6 16.2L4.6 13.5L1.6 13.4L1.6 10.6L4.6 10.5L5.6 7.8L3.7 5.6L5.6 3.7L7.8 5.6L10.5 4.6L10.6 1.6L13.4 1.6L13.5 4.6L16.2 5.6L18.4 3.7L20.3 5.6L18.4 7.8zM12 8.6a3.4 3.4 0 1 0 0 6.8a3.4 3.4 0 1 0 0-6.8z"/></svg><span>Config.</span>'; // engrenagem de 8 dentes
const title = () => { btn.title = `Configurações e teclas (${key('settings')})`; }; title(); onKeys(title);
btn.addEventListener('mousedown', ev => ev.preventDefault());
btn.onclick = () => toggle();
corner.append(btn);
