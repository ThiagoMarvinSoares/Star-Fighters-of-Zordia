// Pergunta do portal: encostou num portal, a viagem espera o piloto dizer sim (Enter) ou não (Esc). A regra fica em
// game/sim.ts (gate, go); aqui é só a tela.
import { MAPS } from '../game/data.ts';
import { gate, go } from '../game/sim.ts';

const el = document.createElement('div');
el.id = 'gate'; el.hidden = true;
el.innerHTML = `<div class="box"><div></div><button class="yes" type="button">Sim</button><button class="no" type="button">Não</button></div>`;
document.body.append(el);
el.addEventListener('mousedown', ev => ev.preventDefault()); // sem foco nos botões: o Espaço continua sendo dos canhões
const q = el.querySelector('.box div')!;
el.querySelector<HTMLElement>('.yes')!.onclick = go;
el.querySelector<HTMLElement>('.no')!.onclick = () => { gate.open = false; };
addEventListener('keydown', ev => {
  if (!gate.open || ev.target instanceof HTMLInputElement || !document.getElementById('talk')!.hidden) return; // o Enter da conversa é dela
  if (ev.code === 'Enter') go(); else if (ev.code === 'Escape') gate.open = false;
});

export function syncPortal() {
  if (el.hidden === gate.open) el.hidden = !gate.open;
  const t = gate.at ? `Ir para ${MAPS[gate.at.to].name}?` : '';
  if (gate.open && q.textContent !== t) q.textContent = t;
}
