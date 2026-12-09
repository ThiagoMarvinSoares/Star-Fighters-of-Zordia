// Teclas do jogo: cada ação tem uma ou mais teclas (KeyboardEvent.code, a posição da tecla: vale igual em qualquer
// layout de teclado). O jogador troca no menu de configurações (ui/settings.ts) e a escolha fica neste navegador.
// Fixos, fora daqui: Esc fecha menus, Enter confirma conversas e perguntas, e o mouse.
// Textos que citam teclas (dicas das missões, rótulos e títulos da barra e dos botões) leem daqui, então acompanham a troca.

type SlotAction = `slot${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
export type Action = SlotAction | 'auto' | 'flare' | 'dodge' | 'shop' | 'quests' | 'settings' | 'uiUp' | 'uiDown' | 'fps';
/** as casas da barra, na ordem */
export const SLOTS = Array.from({length: 9}, (_, i) => `slot${i + 1}` as SlotAction);
export const ACTIONS: { id: Action; group: string; label: string; keys: string[] }[] = [
  // casa 1 = canhões: a mesma ação no 1 e no Espaço (antes eram duas ações que faziam a mesma coisa)
  ...SLOTS.map((id, i) => ({id, group: 'Combate', label: i ? `Casa ${i + 1} da barra` : 'Ligar e desligar os canhões (casa 1)', keys: i ? [`Digit${i + 1}`] : ['Digit1', 'Space']})),
  {id: 'auto', group: 'Combate', label: 'Mira automática', keys: ['KeyT']},
  {id: 'flare', group: 'Combate', label: 'Flare (desvia os teleguiados)', keys: ['KeyF']},
  {id: 'dodge', group: 'Combate', label: 'Esquiva (para o lado do mouse)', keys: ['ShiftLeft', 'ShiftRight']},
  {id: 'shop', group: 'Menus', label: 'Inventário e hangar', keys: ['KeyB']},
  {id: 'quests', group: 'Menus', label: 'Missões', keys: ['KeyJ']},
  {id: 'settings', group: 'Menus', label: 'Configurações', keys: ['KeyO']},
  {id: 'uiUp', group: 'Interface', label: 'Aumentar a interface', keys: ['Equal', 'NumpadAdd']},
  {id: 'uiDown', group: 'Interface', label: 'Diminuir a interface', keys: ['Minus', 'NumpadSubtract']},
  {id: 'fps', group: 'Interface', label: 'Mostrar quadros por segundo', keys: ['Backquote']},
];
/** teclas que não podem ser de nenhuma ação: Esc cancela a troca e fecha menus, Enter confirma */
export const FIXED = ['Escape', 'Enter', 'NumpadEnter'];

const STORE = 'star-fighters-of-zordia:keys';
/** só as ações que o jogador mudou (as outras seguem o padrão), e o caractere que cada tecla escolhida escreve no
 *  teclado dele (a posição não diz isso: a tecla depois do L é ";" num teclado americano e "Ç" num brasileiro) */
let custom: Partial<Record<Action, string[]>> = {}, printed: Record<string, string> = {};
try { ({custom = {}, printed = {}} = JSON.parse(localStorage.getItem(STORE) ?? '{}')); } catch {}
// A antiga ação 'fire' (canhões no Espaço) virou parte da casa 1: as teclas que o jogador tinha nela passam para lá.
// Quem a mudou não tem mais o Espaço garantido (pode estar noutra ação), então a base é só o 1.
const legacy = custom as Record<string, string[] | undefined>;
if (legacy.fire) { custom.slot1 = [...new Set([...(custom.slot1 ?? ['Digit1']), ...legacy.fire])]; delete legacy.fire; }
const listeners: (() => void)[] = [];
/** avisa quem mostra teclas (barra, botões) que algo mudou */
export const onKeys = (fn: () => void) => listeners.push(fn);
function changed() {
  try { localStorage.setItem(STORE, JSON.stringify({custom, printed})); } catch {}
  for (const fn of listeners) fn();
}

export const keysOf = (a: Action): string[] => custom[a] ?? ACTIONS.find(x => x.id === a)?.keys ?? [];
export const pressed = (ev: { code: string }, a: Action) => keysOf(a).includes(ev.code);
/** Dá a tecla à ação, no lugar das que ela tinha. Se a tecla era de outra ação, sai de lá (ela pode ficar sem tecla:
 *  o menu mostra). Uma tecla é de uma ação só. char = o que ela escreve (KeyboardEvent.key), para o nome na tela. */
export function rebind(a: Action, code: string, char = '') {
  if (FIXED.includes(code)) return;
  if (char.trim().length === 1) printed[code] = char.toUpperCase();
  for (const x of ACTIONS) if (x.id !== a && keysOf(x.id).includes(code)) custom[x.id] = keysOf(x.id).filter(c => c !== code);
  custom[a] = [code];
  changed();
}
export function resetKeys() { custom = {}; changed(); }

const NAMES: Record<string, string> = {Space: 'Espaço', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl',
  AltLeft: 'Alt', AltRight: 'AltGr', Backquote: '`', Equal: '+', Minus: '-', Tab: 'Tab', CapsLock: 'Caps', Backspace: '⌫',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', NumpadAdd: 'Num +', NumpadSubtract: 'Num -'};
/** nome curto de uma tecla para a tela ("KeyT" -> "T", "Digit1" -> "1", "Numpad5" -> "Num 5") */
export const keyName = (code: string) => printed[code] ?? NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
/** a primeira tecla da ação, ou "—" sem nenhuma (rótulos curtos: barra, ajuda) */
export const key = (a: Action) => { const k = keysOf(a)[0]; return k ? keyName(k) : '—'; };
/** todas as teclas da ação, sem repetir nome ("Shift", "+ ou Num +") */
export const keyText = (a: Action) => [...new Set(keysOf(a).map(keyName))].join(' ou ') || '—';
/** troca {ação} pela tecla dela, nos textos com teclas (dicas das missões, em game/missions.ts) */
export const withKeys = (s: string) => s.replace(/\{(\w+)\}/g, (all, a) => ACTIONS.some(x => x.id === a) ? keyText(a as Action) : all);
