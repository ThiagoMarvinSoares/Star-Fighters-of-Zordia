// Barra de atalhos: 9 casas no rodapé (teclas 1..9, configuráveis). Clicar na casa ou apertar a tecla usa a casa.
// Casa 1: canhões, de ligar e desligar (acesa em azul = atirando). Da casa 2 em diante, uma casa para cada míssil
// equipado, na ordem em que estão na nave: cada uma lança o míssil dela, com as cargas e a recarga dela.
// À direita, duas casas fixas de toda nave: flare e esquiva, com a roda da recarga. As teclas vêm de keys.ts.
// A moldura é uma imagem (public/ui/hotbar.png, 11 casas): as casas, a velocidade (no vão entre as asas) e as barras
// das asas (escudo em azul, vida em laranja) são posicionadas em cima dela, nas medidas da imagem (SLOT_X e BARS, em %).
import { MODS, MODEL_DIR, MISSILE_CD, MISSILE_CHARGES, FLARE, DODGE } from '../game/data.ts';
import type { ModKey, ModType } from '../game/data.ts';
import { p, best, save, stats } from '../game/state.ts';
import { iconOf } from '../view/ships3d.ts';
import { key, keyText, onKeys, SLOTS, type Action } from './keys.ts';

interface Slot {
  name: string;
  /** HTML do ícone; pode mudar com o equipamento (conferido a cada quadro) */
  icon: () => string;
  /** casas de ligar/desligar: está ligada? (acende em azul). Casas de acionar não têm. */
  active?: () => boolean;
  /** casas de acionar: [segundos que faltam, recarga total]; mostra a roda enquanto falta */
  cooldown?: () => [left: number, total: number];
  /** casas com cargas: quantas estão prontas (número no canto); null = não mostra */
  charges?: () => number | null;
  use: () => void;
}

const CANNON = `<svg viewBox="0 0 32 32" width="30" height="30"><g transform="rotate(-35 16 16)">
  <rect x="3" y="11" width="13" height="10" rx="2" fill="#55627a"/>
  <rect x="15" y="14" width="13" height="4" fill="#aab8cc"/>
  <rect x="27" y="13" width="2" height="6" fill="#4cf"/></g></svg>`;
const WRENCH = `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#5dff7a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2zM7 4l3 3-2 2-3-3"/></svg>`;
const MULTI = `<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="#ff7ad9" stroke-width="2">
  <circle cx="16" cy="9" r="5"/><circle cx="8" cy="22" r="5"/><circle cx="24" cy="22" r="5"/><path d="M16 4v10M11 9h10M8 17v10M3 22h10M24 17v10M19 22h10" stroke-width="1.2"/></svg>`;
const FLARE_ICON = `<svg viewBox="0 0 32 32" width="30" height="30"><g fill="#ffb347"><circle cx="9" cy="22" r="3"/><circle cx="17" cy="25" r="2.4"/><circle cx="24" cy="20" r="2"/></g>
  <path d="M16 4l3 7h-6z" fill="#cfd8e6"/><path d="M9 22Q12 14 16 11M17 25Q17 17 16 11M24 20Q20 14 16 11" fill="none" stroke="#ffb34799" stroke-width="1.4"/></svg>`;
const DODGE_ICON = `<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M20 8l6 8-6 8" stroke="#9ef" stroke-width="2.4"/><path d="M13 8l6 8-6 8" stroke="#9ef9" stroke-width="2"/><path d="M6 8l6 8-6 8" stroke="#9ef5" stroke-width="1.6"/></svg>`;
/** as casas fixas, depois das 9 numeradas; action = a ação de keys.ts cuja tecla usa a casa */
const ABILITIES: (Slot & { action: Action })[] = [
  {action: 'flare', name: `Flare: desvia os teleguiados já no ar (${FLARE.charges} por saída, repostas na base)`, icon: () => FLARE_ICON, charges: () => p.flares, cooldown: () => [p.flareCd, FLARE.cd], use: () => { p.flare = true; }},
  {action: 'dodge', name: 'Esquiva: meio segundo sem dano; no instante em que o míssil vai bater, a recarga zera', icon: () => DODGE_ICON, active: () => p.ghost > 0, cooldown: () => [p.dodgeCd, DODGE.cd], use: () => { p.dodge = true; }},
];
// foto de um módulo; sem ele (ou enquanto o modelo não carrega), o desenho reserva
const modIcon = (k: ModKey | undefined, fallback: string) => {
  const m = k && MODS[k], u = m && m.model && iconOf(`${MODEL_DIR[m.type]}/${m.model}`, false, 256, m.bots);
  return u ? `<img src="${u}" alt="">` : fallback;
};
const bestIcon = (type: ModType, fallback: string) => modIcon(best(type), fallback);

// As casas de agora: mudam quando o equipamento muda, por isso são montadas a cada uso. Casa i = tecla i+1.
function slots(): Slot[] {
  return [
    // acesa sempre que os lasers estão liberados para atirar: ligados aqui (casa 1: tecla 1 ou Espaço) ou pela mira automática (T)
    {name: 'Canhões', icon: () => bestIcon('laser', CANNON), active: () => p.firing || p.auto, use: () => { p.firing = !p.firing; }},
    // um por míssil equipado: o número no canto são as cargas prontas dele; sem nenhuma, a roda conta os segundos até
    // a próxima voltar
    ...save.mods.filter(k => MODS[k].type === 'missile').slice(0, 9).map((k, j): Slot => {
      // com mais de uma carga por míssil, o número no canto diz quantas estão prontas; com uma só, a roda basta
      return {name: MODS[k].name, icon: () => modIcon(k, CANNON), charges: () => MISSILE_CHARGES > 1 ? p.mis[j]?.n ?? 0 : null,
              cooldown: () => [p.mis[j]?.n === 0 ? p.mis[j].t : 0, MISSILE_CD],
              use: () => { p.launch = j; }};
    }),
    // chip de múltiplos alvos, depois dos mísseis e só com ele equipado: de ligar e desligar. É o único chip com casa:
    // o de dano é passivo, vale sempre que está equipado. O ícone é o do próprio Multialvo, não o do "melhor chip".
    ...(stats().multi ? [{name: `Múltiplos alvos (até ${stats().multi + 1})`, icon: () => modIcon(save.mods.find(k => MODS[k].chip === 'multi'), MULTI), active: () => p.multi, use: () => { p.multi = !p.multi; }}] : []),
    // robô de reparo: começa sozinho depois de uns segundos fora de combate; a casa o põe para consertar na hora.
    // Acende enquanto ele conserta.
    ...(stats().repair ? [{name: 'Robô de reparo: consertar agora', icon: () => modIcon(best('repair'), WRENCH), active: () => p.fixing, use: () => { p.fix = true; }}] : []),
  ];
}

const el = document.createElement('div');
el.id = 'hotbar';
/** Medidas da moldura, em pixels da imagem original (2172 x 724): onde começa cada casa (x), e a caixa de cada barra das
 *  asas [x, y, largura, altura]. Viram % no CSS da página, então valem em qualquer tamanho de interface. */
const IMG = {w: 2172, h: 724};
const SLOT_X = [122, 301, 478, 653, 830, 1007, 1186, 1364, 1540, 1716, 1893], SLOT_Y = 393, SLOT = 157;
const BARS = {shL: [480, 231, 428, 25], shR: [1264, 231, 428, 25], hpL: [531, 292, 382, 25], hpR: [1259, 292, 382, 25]};
const box = ([x, y, w, h]: number[]) => `left:${x / IMG.w * 100}%;top:${y / IMG.h * 100}%;width:${w / IMG.w * 100}%;height:${h / IMG.h * 100}%`;
/** a ação de keys.ts de cada casa: a tecla dela aparece no canto e no título */
const BIND: Action[] = [...SLOTS, ...ABILITIES.map(a => a.action)];
el.innerHTML = BIND.map((_, i) => `<button data-i="${i}" tabindex="-1" disabled style="${box([SLOT_X[i], SLOT_Y, SLOT, SLOT])}"><i></i><b></b><em></em><span></span></button>`).join('')
  // barras: a parte escura (<i>) cobre o que falta, a partir da ponta de fora; a velocidade, no vão entre as asas
  + Object.entries(BARS).map(([k, b]) => `<div class="bar ${k}" style="${box(b)}"><i></i></div>`).join('')
  + '<div class="spd"></div>';
document.body.append(el);
// rótulos das teclas: agora e a cada troca no menu de configurações (os títulos são refeitos no próximo quadro)
const relabel = () => { BIND.forEach((a, i) => { el.children[i].querySelector('span')!.textContent = key(a); }); named.length = 0; };
onKeys(relabel);
const spd = el.querySelector<HTMLElement>('.spd')!, shBars = el.querySelectorAll<HTMLElement>('.shL,.shR'), hpBars = el.querySelectorAll<HTMLElement>('.hpL,.hpR');

// sem foco no botão: senão o Espaço "clicaria" nele de novo além de alternar os lasers
el.addEventListener('mousedown', ev => ev.preventDefault());
el.addEventListener('click', ev => {
  const b = (ev.target as HTMLElement).closest('button');
  if (b?.dataset.i) useSlot(+b.dataset.i);
});

/** as 9 casas numeradas (vazias onde não há o que pôr) e as fixas */
const all = (): (Slot | undefined)[] => { const s = slots(); return [...Array.from({length: 9}, (_, i) => s[i]), ...ABILITIES]; };
export function useSlot(i: number) { all()[i]?.use(); }

// chamado a cada quadro: liga e desliga as casas conforme o equipamento, acende as ligadas, troca ícones e gira a roda
let shipLast = '';
const lit: boolean[] = [], shown: string[] = [], wheel: string[] = [], count: (number | null)[] = [], named: string[] = [];
relabel();
export function syncHotbar() {
  // velocidade: a de cruzeiro da nave enquanto ela vai para o destino (sim.ts, step); parada, zero
  const st = stats(), speed = Math.hypot(p.tx - p.x, p.ty - p.y) > 4 ? st.speed : 0;
  const sh = st.maxSh ? p.sh / st.maxSh : 0, hp = Math.max(0, p.hp) / st.maxHp, key = `${speed}|${sh.toFixed(3)}|${hp.toFixed(3)}`;
  if (key !== shipLast) {
    shipLast = key;
    spd.textContent = `${speed} m/s`;
    for (const b of shBars) b.style.setProperty('--v', String(sh));
    for (const b of hpBars) b.style.setProperty('--v', String(hp));
  }
  const now = all();
  for (let i = 0; i < now.length; i++) {
    const s: Slot | undefined = now[i], name = s?.name ?? '';
    if (name !== named[i]) { named[i] = name; const b = el.children[i] as HTMLButtonElement; b.disabled = !s; b.title = name && `${name} (${keyText(BIND[i])})`; }
    const on = !!s?.active?.(), icon = s?.icon() ?? '', [left, total] = s?.cooldown?.() ?? [0, 1];
    const cd = left > 0 ? `${Math.round(left / total * 360)}|${Math.ceil(left)}` : ''; // ângulo da roda | segundos
    if (on !== lit[i]) { lit[i] = on; el.children[i].classList.toggle('on', on); }
    if (icon !== shown[i]) { shown[i] = icon; el.children[i].querySelector('i')!.innerHTML = icon; }
    const n = s?.charges?.() ?? null;
    if (n !== count[i]) { count[i] = n; el.children[i].querySelector('em')!.textContent = n === null ? '' : String(n); }
    if (cd !== wheel[i]) {
      wheel[i] = cd;
      const b = el.children[i].querySelector('b')!, [deg, secs] = cd.split('|');
      b.textContent = secs ?? ''; b.style.background = cd ? `conic-gradient(#000c ${deg}deg, #0000 0)` : '';
    }
  }
}
