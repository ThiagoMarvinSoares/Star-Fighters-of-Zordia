// Hangar e inventário (HTML por cima do canvas), em três abas. Abre em qualquer lugar (tecla B ou o botão ao lado da
// barra de atalhos), mas fora da zona segura da base é só consulta: comprar, vender, equipar e trocar de nave ficam
// desligados. Abas: Equipamento: a nave à esquerda, as casas de equipamento por tipo no
// meio e o inventário (itens guardados) à direita. Naves: as três naves, o nível de cada uma e trocar de nave. Loja: comprar módulos, por categoria.
// As regras de compra, venda e equipar ficam em state.ts; aqui é só a tela.
import { SHIPS, FLEET, SHIP_XP, MAX_LEVEL, MODS, ORES, ORE_STACK, LABEL, SLOT, SLOT_ONE, MODEL_DIR, ACCURACY, PET_LEVELS } from '../game/data.ts';
import type { ModDef, ModKey, ModType, OreKey, ShipKey, ShipLevel } from '../game/data.ts';
import { save, stats, count, freeSlot, buyMod, sellMod, equip, unequip, autoEquip, useShip, hull, shipLevel, cargoUsed, cargoValue, sellOre, sellCargo, atBase, levelOf, petAt, petLabel, renamePet, PET_NAME } from '../game/state.ts';
import { keys } from '../game/util.ts';
import { TILT } from '../view/camera.ts';
import { createStage, iconOf, onModelLoaded } from '../view/ships3d.ts';
import { ui } from '../view/audio.ts';
import { accountHtml, accountAction } from './account.ts';
import { board, journal } from '../game/missions.ts';
import { journalHtml, journalClick, trackFolds, resetFolds } from './journal.ts';
import { key, onKeys } from './keys.ts';
import { corner } from './corner.ts';

const el = document.getElementById('shop')!;
// tipo sem slot na nave (o Scout não leva P.E.T.) não aparece
const slotText = (f: (t: ModType) => number) => keys(SLOT).filter(t => f(t) > 0).map(t => `${f(t)} ${f(t) === 1 ? SLOT_ONE[t] : SLOT[t]}`).join(' · ');
const cr = (n: number) => n.toLocaleString('pt-BR') + ' cr';

// ícones desenhados à mão: caminhos SVG de traço, viewBox 24x24
const I = {
  hangar: 'M2 20h20M4 20V11l8-6 8 6v9M8 20v-5h8v5',
  coin: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 8l3.5 2v4L12 16l-3.5-2v-4z',
  close: 'M6 6l12 12M18 6L6 18',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  ship: 'M12 2l2.5 7 7.5 5-7 1.5L12 22l-3-6.5L2 14l7.5-5z',
  chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  pet: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM8 12H3M16 12h5M3 9v6M21 9v6M12 11v2',
  repair: 'M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2zM7 4l3 3-2 2-3-3',
  left: 'M15 4l-8 8 8 8',
  right: 'M9 4l8 8-8 8',
  slots: 'M4 5h16v14H4zM4 12h16M12 5v14',
  cart: 'M2 4h3l2.5 11h11L21 7H6.5M9 20h1M17 20h1',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  target: 'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM12 2v5M12 17v5M2 12h5M17 12h5',
  speed: 'M4 6l6 6-6 6M12 6l6 6-6 6',
  laser: 'M4 20l3-3M7 17l10-10 3 3-10 10zM17 7l1-4 3 3-4 1',
  engine: 'M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z',
  missile: 'M20 4c0 5-2 8-5 11l-6-6c3-3 6-5 11-5zM9 9l-4 1-2 3 4 1M15 15l-1 4-3 2-1-4M5 19l3-3',
  mining: 'M4 20l9-9M9 5c5-2 9 0 11 4-3-2-6-2-8-1zM11 7l5 5',
  box: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2',
};
// texto do jogador (nome de P.E.T.) dentro do HTML da tela
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const svg = (d: string) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const ICON: Record<ModType, string> = {laser: I.laser, shield: I.shield, engine: I.engine, aim: I.target, missile: I.missile, mining: I.mining, chip: I.chip, repair: I.repair, pet: I.pet};
// ícone de um módulo: a foto do modelo 3D dele; enquanto o .glb não carrega (ou se não existe), o desenho do tipo
// (o P.E.T. aparece com o modelo do nível dele: xp = experiência daquele P.E.T.; na loja, 0)
const pic = (k: ModKey, xp = 0) => { const m = MODS[k], model = m.type === 'pet' ? PET_LEVELS[levelOf(xp)].model : m.model, u = model && iconOf(`${MODEL_DIR[m.type]}/${model}`, false, 256, m.bots); return u ? `<img src="${u}" alt="">` : svg(ICON[m.type]); };

// teto das barras: o máximo que qualquer nave liberada alcança, no último nível, com os melhores módulos (as trancadas,
// com números provisórios, não entram: senão a nave de ataque pareceria fraca)
const best = (t: ModType) => Math.max(...keys(MODS).filter(k => MODS[k].type === t).map(k => MODS[k].val));
const top = (f: (s: ShipLevel) => number) => Math.max(...FLEET.filter(k => !SHIPS[k].soon).map(k => f(SHIPS[k].levels[MAX_LEVEL - 1])));
const pct = (acc: number) => Math.round(acc * 100);
const CAP = {hp: top(s => s.hp), sh: top(s => s.slots.shield * best('shield')),
             dmg: top(s => s.slots.laser * best('laser')), speed: top(s => s.speed + s.slots.engine * best('engine')), cargo: top(s => s.cargo)};

type Tab = 'gear' | 'ships' | 'store' | 'missions';
let tab: Tab = 'gear';
let shown: ShipKey = save.ship;            // aba Naves: nave escolhida (a prévia grande mostra ela)
let cat: ModType = 'laser', pick: ModKey = 'L1'; // aba Loja: categoria aberta e item escolhido
// aba Equipamento: item selecionado, da nave ('mods') ou do inventário ('inv')
type From = 'mods' | 'inv';
let sel: { from: From; i: number } | null = null;
let asking = false; // vender um P.E.T. pede confirmação (Sim/Não): a experiência e o nome dele se perdem
let lastClick = {key: '', t: 0}; // para reconhecer o duplo clique mesmo com a tela sendo redesenhada entre os dois
const TYPE_NAME: Record<ModType, string> = {laser: 'Arma', shield: 'Gerador de escudo', engine: 'Motor', aim: 'Computador de mira', missile: 'Míssil', mining: 'Módulo de mineração', chip: 'Chip', repair: 'Robô de reparo', pet: 'P.E.T. (drone de combate)'};

// motivo para desligar tudo que mexe no equipamento ou nos créditos: vazio na base, preenchido fora dela.
// É só o aviso na tela: quem barra de verdade são as regras em state.ts.
const away = () => atBase() ? '' : 'Só na zona segura da base';
// o efeito de um item, como aparece nas fichas: "+25 de dano", ou o texto próprio do item
const effect = (m: ModDef, xp = 0) => m.type === 'pet' ? petText(xp) : m.effect ?? `+${m.val}${LABEL[m.type]}`;
// P.E.T.: o nível, o dano dele e quanto falta para o próximo
function petText(xp: number) {
  const i = levelOf(xp), l = PET_LEVELS[i], next = PET_LEVELS[i + 1];
  return `Nível ${i + 1} · ${l.dmg}% do dano da nave · ` + (next ? `${Math.floor(xp).toLocaleString('pt-BR')}/${next.xp.toLocaleString('pt-BR')} de experiência` : 'nível máximo');
}
// atributo disabled com o motivo no tooltip; why vazio = liberado
const off = (why: string) => why ? `disabled title="${why}"` : '';

// nave atual: atributos com módulos (stats()); outras: valores de fábrica no nível em que estão
function bars(k: ShipKey) {
  const h = hull(k), s = k === save.ship ? stats() : {maxHp: h.hp, maxSh: 0, dmg: 0, speed: h.speed, acc: ACCURACY, cargo: h.cargo};
  const rows: [string, string, number, number][] = [[I.heart, 'Vida', s.maxHp, CAP.hp], [I.shield, 'Escudo', s.maxSh, CAP.sh],
                                                    [I.laser, 'Dano', s.dmg, CAP.dmg], [I.target, 'Precisão (%)', pct(s.acc), 100], [I.speed, 'Velocidade', s.speed, CAP.speed], [I.box, 'Porão', s.cargo, CAP.cargo]];
  return rows.map(([ic, n, v, c]) => `<div class="st">${svg(ic)}<span>${n}</span><b>${v.toLocaleString('pt-BR')}</b><div class="bar"><i style="width:${Math.min(100, v / c * 100)}%"></i></div></div>`).join('');
}

const PW = 238, PH = 220; // tamanho da prévia na tela, em px CSS (igual ao do canvas no style.css)
// nível da nave e a experiência até o próximo: "Nível 3 · 6.200/9.000 de experiência"
const fmtN = (n: number) => Math.floor(n).toLocaleString('pt-BR');
function levelText(k: ShipKey) {
  const i = shipLevel(k), xp = save.xp[k] ?? 0;
  return `Nível ${i + 1} · ` + (i + 1 < MAX_LEVEL ? `${fmtN(xp)}/${fmtN(SHIP_XP[i + 1])} de experiência` : 'nível máximo');
}
// barra da experiência dentro do nível atual (cheia no nível máximo)
function xpBar(k: ShipKey) {
  const i = shipLevel(k), xp = save.xp[k] ?? 0, f = i + 1 < MAX_LEVEL ? (xp - SHIP_XP[i]) / (SHIP_XP[i + 1] - SHIP_XP[i]) : 1;
  return `<div class="bar xp"><i style="width:${Math.min(100, f * 100)}%"></i></div>`;
}
// o que o próximo nível traz: slots novos, casco, velocidade e porão a mais
function nextText(k: ShipKey) {
  const i = shipLevel(k);
  if (i + 1 >= MAX_LEVEL) return 'Nível máximo.';
  const a = SHIPS[k].levels[i], b = SHIPS[k].levels[i + 1], n = (d: number, one: string, many: string) => `+${d} ${d === 1 ? one : many}`;
  const got = [...keys(SLOT).filter(t => b.slots[t] > a.slots[t]).map(t => n(b.slots[t] - a.slots[t], SLOT_ONE[t], SLOT[t])),
               ...(b.hp > a.hp ? [`+${fmtN(b.hp - a.hp)} de casco`] : []), ...(b.speed > a.speed ? [`+${b.speed - a.speed} de velocidade`] : []),
               ...(b.cargo > a.cargo ? [`+${b.cargo - a.cargo} de porão`] : [])];
  return `Nível ${i + 2}: ${got.join(' · ')}`;
}
// painel da esquerda, igual em Equipamento e Naves: a nave grande girando, nome, papel, nível, slots e atributos
function shipPane(k: ShipKey) {
  const s = SHIPS[k], dpr = devicePixelRatio || 1;
  return `<div class="left"><canvas width="${Math.round(PW * dpr)}" height="${Math.round(PH * dpr)}"></canvas>
    <div class="nm">${svg(I.ship)}<div><b>${s.name} · ${s.role}</b><small>${levelText(k)}</small>${xpBar(k)}<small>${slotText(t => hull(k).slots[t])}</small></div></div>${bars(k)}</div>`;
}

// ---------- aba Equipamento ----------
// casa com um item: quadrado com o ícone, borda na cor do tipo; todas do mesmo tamanho, ocupadas ou vazias
const cell = (from: From, i: number, k: ModKey) => { const m = MODS[k], pet = petAt(from, i), xp = pet?.xp ?? 0;
  return `<button class="cell t-${m.type}${sel?.from === from && sel.i === i ? ' on' : ''}"
  data-from="${from}" data-i="${i}" title="${pet ? esc(petLabel(pet)) : m.name} · ${effect(m, xp)}">${pic(k, xp)}</button>`; };
const empties = (n: number) => '<span class="cell empty"></span>'.repeat(Math.max(0, n));
// Slots que a nave ainda não tem: um por slot que os próximos níveis trazem, até o último, com um cadeado e o nível
// que libera embaixo. Assim o jogador vê de uma vez tudo o que a nave vai ter.
const LEVELS = () => SHIPS[save.ship].levels;
const maxSlots = (t: ModType) => Math.max(...LEVELS().map(l => l.slots[t]));
const locks = (t: ModType, from: number) => Array.from({length: Math.max(0, maxSlots(t) - from)}, (_, j) => {
  const lv = LEVELS().findIndex(l => l.slots[t] > from + j) + 1;
  return `<span class="cell locked" title="Libera no nível ${lv} da nave">${svg(I.lock)}<em>Nv ${lv}</em></span>`;
}).join('');
// Grupos recolhíveis (nave e inventário): clicar no título esconde ou mostra as casas. Em cada lista (a coluna dos slots
// e o inventário, de cada subaba) só um grupo fica aberto por vez: abrir um fecha o outro. Cada lista começa com o
// primeiro aberto; openIn guarda o que o jogador escolheu ('' = todos fechados; não é salvo: ao recarregar a página,
// volta ao começo). id = 'mods-<tipo>', 'inv-<tipo>' ou 'inv-ore'; lock = título sem o que recolher (grupo vazio).
const openIn = new Map<string, string>();
const listOf = (id: string) => id.split('-')[0] + '-' + sub;
const shut = (id: string, first: boolean) => { const o = openIn.get(listOf(id)); return o === undefined ? !first : o !== id; };
const head = (id: string, t: ModType, n: string | number, first: boolean, lock = false) =>
  `<h4><button class="fold${shut(id, first) ? ' shut' : ''}" data-fold="${id}" ${lock ? 'disabled' : `title="${shut(id, first) ? 'Mostrar' : 'Recolher'}"`}>${svg(I.right)}${SLOT[t]}<em>${n}</em></button></h4>`;
// índices, na lista from, dos itens do tipo t (as casas guardam o índice original, que é o que equipar e vender usam)
const ofType = (from: From, t: ModType) => save[from].flatMap((m, i) => MODS[m].type === t ? [i] : []);
// Subabas do Equipamento: cada uma mostra os slots de alguns tipos (o inventário, ao lado, mostra tudo)
type Sub = 'ship' | 'drones' | 'pet';
const SUBS: Record<Sub, [name: string, types: ModType[]]> = {
  ship: ['Nave', ['laser', 'shield', 'engine', 'aim', 'missile', 'chip']],
  drones: ['Drones', ['repair', 'mining']],
  pet: ['P.E.T.', ['pet']],
};
let sub: Sub = 'ship';
const subOf = (t: ModType) => keys(SUBS).find(s => SUBS[s][1].includes(t)) ?? 'ship';
// um grupo por tipo da subaba, com uma casa por slot da nave; os itens equipados ocupam as primeiras
function slotGroups() {
  const st = stats();
  const types = keys(SLOT).filter(t => SUBS[sub][1].includes(t) && (maxSlots(t) || ofType('mods', t).length)); // (tipo que a nave nunca leva fica de fora)
  const groups = types.map((t, n) => {
    const idx = ofType('mods', t), id = 'mods-' + t, first = n === 0;
    return `<section class="t-${t}">${head(id, t, `${idx.length}/${st.slots[t]}`, first)}${shut(id, first) ? '' :
      `<div class="cells">${idx.map(i => cell('mods', i, save.mods[i])).join('')}${empties(st.slots[t] - idx.length)}${locks(t, Math.max(st.slots[t], idx.length))}</div>`}</section>`;
  });
  const tabs = `<nav class="tabs subs">${keys(SUBS).map(s => `<button data-sub="${s}"${s === sub ? ' class="on"' : ''}>${SUBS[s][0]}</button>`).join('')}</nav>`;
  return tabs + (groups.join('') || `<p class="none">A nave ${SHIPS[save.ship].name} não tem slots de ${SUBS[sub][0]}. ${sub === 'pet' ? 'Os slots de P.E.T. chegam com o nível da nave.' : ''}</p>`);
}
// detalhes e ações do item selecionado; a caixa tem altura fixa, com ou sem seleção
// minério do porão no inventário: empilhado em packs de ORE_STACK, uma casa por pack, com a quantidade no canto
let oreSel: { ore: OreKey; s: number; n: number } | null = null; // pack selecionado: minério, posição na pilha e quantidade
const orePic = (k: OreKey) => { const u = iconOf('asteroids/' + ORES[k].model); return u ? `<img src="${u}" alt="">` : svg(I.box); };
function oreGroup(first: boolean) {
  const id = 'inv-ore', cells = keys(ORES).flatMap(k => {
    const total = Math.floor(save.cargo[k]);
    return Array.from({length: Math.ceil(total / ORE_STACK)}, (_, s) => { const n = Math.min(ORE_STACK, total - s * ORE_STACK);
      return `<button class="cell ore${oreSel?.ore === k && oreSel.s === s ? ' on' : ''}" data-ore="${k}" data-s="${s}" data-n="${n}" style="--k:${ORES[k].color}" title="${ORES[k].name} · ${n}">${orePic(k)}<em>${n}</em></button>`; });
  });
  return `<div class="grp t-mining${cells.length ? '' : ' none'}"><h4><button class="fold${shut(id, first) ? ' shut' : ''}" data-fold="${id}" ${cells.length ? '' : 'disabled'}>${svg(I.right)}minérios<em>${Math.floor(cargoUsed())}/${stats().cargo}</em></button></h4>${
    shut(id, first) || !cells.length ? '' : `<div class="cells g4">${cells.join('')}</div>`}</div>`;
}
function oreDetail(o: NonNullable<typeof oreSel>) {
  const d = ORES[o.ore], total = Math.floor(save.cargo[o.ore]);
  return `<div class="det ore" style="--k:${d.color}"><span class="ic">${orePic(o.ore)}</span>
    <div><b>${d.name}</b><small>Pack de ${o.n} · ${total} no porão</small><small class="pr">${svg(I.coin)}${cr(d.price)} por unidade</small></div>
    <div class="btns"><button class="sell" data-do="sellpack" ${off(away())}>Vender pack · ${cr(o.n * d.price)}</button>
      <button class="sell" data-do="sellores" ${off(away())}>Vender tudo · ${cr(cargoValue())}</button></div></div>`;
}
function detail() {
  if (oreSel) return oreDetail(oreSel);
  const k = sel && save[sel.from][sel.i];
  if (!sel || !k) return '<div class="det hint">Clique num item para ver os detalhes.<br><br>Duplo clique: equipa ou desequipa.<br>Para comprar, use a aba Loja.</div>';
  const m = MODS[k];
  const move = sel.from === 'inv' ? `<button class="buy" data-do="equip" ${off(away() || (freeSlot(m.type) ? '' : `Sem slot livre de ${SLOT[m.type]}`))}>Equipar</button>`
                                  : `<button class="buy" data-do="unequip" ${off(away())}>Desequipar</button>`;
  // P.E.T.: no lugar do título, o nome dele, editável (Enter ou sair do campo grava)
  const pet = petAt(sel.from, sel.i), xp = pet?.xp ?? 0;
  if (pet && asking) return `<div class="det t-${m.type}"><span class="ic">${pic(k, xp)}</span>
    <div><b>Vender ${esc(petLabel(pet))}?</b><small>Tem certeza? O nível e o nome dele se perdem.</small><small class="pr">${svg(I.coin)}${cr(m.cost / 2)}</small></div>
    <div class="btns"><button class="sell" data-do="sellyes" ${off(away())}>Sim</button><button class="buy" data-do="sellno">Não</button></div></div>`;
  const title = pet ? `<input class="name" data-rename value="${esc(pet.name)}" placeholder="P.E.T. (dê um nome)" maxlength="${PET_NAME}" title="Nome do P.E.T.">` : `<b>${m.name}</b>`;
  return `<div class="det t-${m.type}"><span class="ic">${pic(k, xp)}</span>
    <div>${title}<small>${effect(m, xp)}</small><small class="pr">${svg(I.coin)}${cr(m.cost)}</small></div>
    <div class="btns">${move}<button class="sell" data-do="sell" ${off(away())}>Vender · ${cr(m.cost / 2)}</button></div></div>`;
}
// inventário: itens comprados e guardados, separados pelas mesmas categorias da loja. Todas aparecem, na mesma ordem,
// mesmo vazias (apagadas), para cada tipo ter sempre o seu lugar; a lista rola dentro de uma altura fixa.
function inventory() {
  // só o que dá para equipar na subaba aberta; o minério do porão (que não se equipa) fica em Drones, com a mineração
  const types = keys(SLOT).filter(t => SUBS[sub][1].includes(t)), ores = sub === 'drones';
  // o primeiro grupo com algo dentro começa aberto (o minério do porão vem antes de tudo)
  const top = ores && keys(ORES).some(k => save.cargo[k] >= 1) ? 'ore' : types.find(t => ofType('inv', t).length);
  const groups = types.map(t => {
    const idx = ofType('inv', t), id = 'inv-' + t, first = t === top;
    return `<div class="grp t-${t}${idx.length ? '' : ' none'}">${head(id, t, idx.length, first, !idx.length)}${shut(id, first) || !idx.length ? '' :
      `<div class="cells g4">${idx.map(i => cell('inv', i, save.inv[i])).join('')}</div>`}</div>`;
  }).join('');
  const n = save.inv.filter(k => types.includes(MODS[k].type)).length;
  return `<aside><h4>${svg(I.slots)}Inventário<em>${n}</em></h4><div class="inv">${ores ? oreGroup(top === 'ore') : ''}${groups}</div>${detail()}</aside>`;
}
// embaixo da nave: equipar o melhor de cada tipo de uma vez (autoEquip), para depois de trocar de nave ou de muitas compras
const autoBtn = () => `<button class="buy auto" data-auto ${atBase() ? 'title="Põe na nave os melhores itens de cada tipo, até encher os slots"' : off(away())}>Equipar o melhor</button>`;
const gearTab = () => `<div class="gear"><div>${shipPane(save.ship)}${autoBtn()}</div><div class="mid">${slotGroups()}</div>${inventory()}</div>`;

// ---------- aba Naves ----------
// mesmo desenho da aba Equipamento: a nave escolhida grande à esquerda; à direita as três naves, cada uma com o papel e
// o nível dela. Todas estão liberadas: trocar é só usar (na base). Cada nave tem o seu equipamento e o seu inventário.
function shipsTab() {
  const rows = FLEET.map(k => `<button class="srow${k === shown ? ' on' : ''}${SHIPS[k].soon ? ' soon' : ''}" data-ship-pick="${k}"><img class="shp" src="${iconOf(`ships/${k}`, true)}" alt="">
    <span><b>${SHIPS[k].name}</b><small>${SHIPS[k].role} · nível ${shipLevel(k) + 1}</small>${xpBar(k)}</span>
    ${k === save.ship ? '<span class="badge">Em uso</span>' : SHIPS[k].soon ? '<span class="badge off">Em breve</span>' : '<span class="badge has">No hangar</span>'}</button>`).join('');
  const next = `<br><em class="next">${nextText(shown)}</em>`;
  const use = SHIPS[shown].soon ? `<span>${SHIPS[shown].name} · ${SHIPS[shown].role}: ainda não liberada. Por enquanto, só a Astraeus voa.</span>`
    : shown === save.ship ? `<span>Esta é a nave em uso: ganha experiência destruindo inimigos e entregando missões. Os atributos ao lado já contam os módulos equipados.${next}</span>`
    : `<span>${SHIPS[shown].name} · atributos do nível atual, sem módulos. Cada nave guarda o seu equipamento e o seu inventário.${next}</span><button class="buy" data-use="${shown}" ${off(away())}>Usar esta nave</button>`;
  return `<div class="gear two">${shipPane(shown)}<div class="mid"><section><h4>${svg(I.ship)}Naves</h4><div class="slist">${rows}</div></section>
    <div class="buybox">${use}</div></div></div>`;
}

// ---------- aba Loja ----------
// categorias à esquerda, itens da categoria no meio e, à direita, o item escolhido em destaque com dados e compra
function storeTab() {
  const list = keys(MODS).filter(k => MODS[k].type === cat && !MODS[k].drop); // itens de espólio não estão à venda
  if (!list.includes(pick)) pick = list[0];
  const m = MODS[pick], st = stats();
  const cats = keys(SLOT).map(t => `<button class="t-${t}${t === cat ? ' on' : ''}" data-cat="${t}">${svg(ICON[t])}${SLOT[t]}</button>`).join('');
  const tiles = list.map(k => `<button class="tile t-${cat}${k === pick ? ' on' : ''}" data-item="${k}">
    <b>${MODS[k].name}</b><span class="im">${pic(k)}</span><span class="pr">${cr(MODS[k].cost)}</span></button>`).join('');
  return `<div class="store"><div class="cats">${cats}</div><div class="tiles">${tiles}</div>
    <div class="show t-${m.type}"><h3>${m.name}</h3><small>${TYPE_NAME[m.type]}</small><div class="big">${pic(pick)}</div>
      <dl><dt>Efeito</dt><dd>${effect(m)}</dd>
        <dt>Valor de revenda</dt><dd>${cr(m.cost / 2)}</dd>
        <dt>Equipados na nave</dt><dd>${save.mods.filter(x => x === pick).length}</dd>
        <dt>No inventário</dt><dd>${save.inv.filter(x => x === pick).length}</dd>
        <dt>Slots de ${SLOT[m.type]} em uso</dt><dd>${count(m.type)}/${st.slots[m.type]}</dd></dl>
      <div class="price">${cr(m.cost)}</div>
      <button class="buy" data-buy="${pick}" ${off(away() || (save.credits < m.cost ? 'Créditos insuficientes' : ''))}>Comprar</button>
      <small class="note">${freeSlot(m.type) ? 'Há slot livre: vai direto para a nave.' : 'Slots deste tipo cheios: vai para o inventário.'}</small></div></div>`;
}
// Aba Missões: a mesma lista do menu de missões (J), com Aceitar/Entregar nas que dá para pegar ou entregar aqui.
const missionsTab = () => journalHtml('jr-shop');
const TABS: Record<Tab, [name: string, body: () => string]> = {gear: ['Equipamento', gearTab], ships: ['Naves', shipsTab], store: ['Loja', storeTab], missions: ['Missões', missionsTab]};

// prévia 3D girando sobre um anel brilhante: a nave em uso ou, na aba Naves, a nave escolhida
let ang = .7, raf = 0, stage: ReturnType<typeof createStage> | undefined; // palco 3D só da prévia, criado ao abrir
function drawPreview() {
  const cv = el.querySelector('canvas');
  if (!cv) return;
  const g = cv.getContext('2d')!, cx = PW / 2, cy = PH * .6, k = cv.width / PW;
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, PW, PH);
  g.save(); g.translate(cx, cy); g.scale(1, TILT);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 104);
  gr.addColorStop(0, 'rgba(60,220,255,.25)'); gr.addColorStop(1, 'rgba(60,220,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 104, 0, 7); g.fill();
  g.strokeStyle = '#3cdcff'; g.lineWidth = 2.5; g.shadowColor = '#3cdcff'; g.shadowBlur = 12; g.stroke();
  g.restore();
  stage ??= createStage();
  // câmera um pouco acima da nave, para ela aparecer em (cx, cy), sobre o anel
  const key = tab === 'ships' ? shown : save.ship;
  stage.render([{id: el, o: {x: 0, y: 0, a: ang}, r: 52, key}],
               {x: 0, y: (PH / 2 - cy) / TILT}, PW, PH, cv.width, cv.height);
  g.drawImage(stage.canvas, 0, 0, PW, PH);
}
// Atualização em tempo real: a cada quadro com a janela aberta, se algo que ela mostra mudou por fora (minério
// entrando no porão, créditos de um abate, a nave entrando ou saindo da base), a tela é refeita. Não durante um
// clique: trocar o botão entre apertar e soltar faria o clique se perder.
let sig = '', pressed = false;
const signature = () => `${save.credits}|${save.ship}|${FLEET.map(k => shipLevel(k))}|${save.mods}|${save.inv}|${keys(ORES).map(k => Math.floor(save.cargo[k]))}|${atBase()}|${tab === 'missions' ? JSON.stringify(journal()) : board().length}`;
el.addEventListener('pointerdown', () => { pressed = true; });
// nome de P.E.T.: grava ao apertar Enter ou sair do campo. Sem refazer a tela aqui: sair do campo clicando noutra casa
// dispara isto no meio do clique, e trocar a tela nessa hora faria o clique se perder (o clique refaz a tela depois)
el.addEventListener('change', ev => {
  const t = ev.target as HTMLInputElement;
  if (t.dataset.rename !== undefined && sel) renamePet(sel.from, sel.i, t.value);
});
el.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.target as HTMLElement).dataset.rename !== undefined) { (ev.target as HTMLInputElement).blur(); renderShop(); } }); // Enter: grava e já mostra o nome limpo
const typing = () => document.activeElement instanceof HTMLInputElement && el.contains(document.activeElement); // não refaz a tela no meio da digitação
addEventListener('pointerup', () => { pressed = false; });
function spin(ts: number) {
  ang = ts / 2500;
  if (!pressed && !typing() && signature() !== sig) renderShop(); else drawPreview();
  raf = requestAnimationFrame(spin);
}

export function renderShop() {
  sig = signature();
  if (oreSel) { // o pack selecionado acompanha a carga: muda de tamanho, ou some se foi vendido por outro caminho
    const n = Math.min(ORE_STACK, Math.floor(save.cargo[oreSel.ore]) - oreSel.s * ORE_STACK);
    oreSel = n > 0 ? {...oreSel, n} : null;
  }
  const y = el.querySelector('main')?.scrollTop ?? 0, iy = el.querySelector('.inv')?.scrollTop ?? 0; // re-renderizar não volta a rolagem ao topo
  el.innerHTML = `<div class="frame"><header class="hd">${svg(I.hangar)}<h2>HANGAR</h2>
    ${accountHtml()}<span class="cr">${svg(I.coin)}${cr(save.credits)}</span><button class="x" data-close title="Fechar (B ou Esc)">${svg(I.close)}</button></header>
    <nav class="tabs">${keys(TABS).map(k => `<button data-tab="${k}"${k === tab ? ' class="on"' : ''}>${TABS[k][0]}${k === 'missions' && board().length ? `<i class="badge">${board().length}</i>` : ''}</button>`).join('')}</nav>
    ${atBase() ? '' : '<div class="away">Fora da base: só consulta. Comprar, vender, equipar e trocar de nave só na zona segura.</div>'}
    <main>${TABS[tab][1]()}</main></div>`;
  el.querySelector('main')!.scrollTop = y;
  const inv = el.querySelector('.inv'); if (inv) inv.scrollTop = iy;
  drawPreview();
}

// segundo clique rápido no mesmo lugar = duplo clique
function twice(key: string) {
  const t = performance.now(), dbl = lastClick.key === key && t - lastClick.t < 400;
  lastClick = {key: dbl ? '' : key, t};
  return dbl;
}
// ação sobre o item selecionado no Equipamento; como o item muda de lugar, a seleção deixa de valer
function act(what: string) {
  if (!sel) return;
  if (what === 'sellno') { asking = false; return; }
  if (what === 'sell' && petAt(sel.from, sel.i)) { asking = true; return; } // P.E.T.: pergunta antes
  if (what === 'sellyes') what = 'sell';
  const ok = what === 'equip' ? equip(sel.i) : what === 'unequip' ? unequip(sel.i) : what === 'sell' && sellMod(sel.from, sel.i);
  if (!ok) return;
  if (what === 'sell') ui('sell');
  sel = null;
}
const buy = (k: ModKey) => { if (buyMod(k)) ui('buy'); };

// os data-* vêm dos botões gerados acima, então as chaves são sempre válidas
el.onclick = ev => {
  const b = (ev.target as Element).closest('button'), d = b?.dataset;
  if (!b || b.disabled || !d) return;
  if (d.close !== undefined) return toggleShop(false);
  if (d.account) return void accountAction(d.account);
  if (journalClick(b)) return void (shopOpen() && renderShop()); // a lista de missões (aba Missões)
  if (d.tab) tab = d.tab as Tab;
  else if (d.from) { // casa do Equipamento: um clique seleciona; duplo clique equipa ou desequipa
    const from = d.from as From, i = +d.i!;
    sel = {from, i}; oreSel = null; asking = false;
    if (from === 'inv') sub = subOf(MODS[save.inv[i]].type); // item do inventário: mostra os slots onde ele entra
    if (twice(from + i)) act(from === 'inv' ? 'equip' : 'unequip');
  }
  else if (d.ore) { oreSel = {ore: d.ore as OreKey, s: +d.s!, n: +d.n!}; sel = null; }
  else if (d.do === 'sellpack' || d.do === 'sellores') {
    if (oreSel && (d.do === 'sellpack' ? sellOre(oreSel.ore, oreSel.n) : sellCargo())) { ui('sell'); oreSel = null; }
  }
  else if (d.sub) { sub = d.sub as Sub; sel = null; oreSel = null; asking = false; } // o item selecionado pode não estar na lista nova
  else if (d.auto !== undefined) { if (autoEquip()) ui('buy'); sel = null; asking = false; }
  else if (d.fold) openIn.set(listOf(d.fold), b.classList.contains('shut') ? d.fold : ''); // estava fechado: abre (e fecha o outro aberto)
  else if (d.do) act(d.do);
  else if (d.shipPick) shown = d.shipPick as ShipKey;
  else if (d.use) { if (useShip(d.use as ShipKey)) { ui('buy'); sel = null; oreSel = null; asking = false; } }
  else if (d.cat) cat = d.cat as ModType;
  else if (d.item) { pick = d.item as ModKey; if (twice('item' + pick)) buy(pick); } // loja: duplo clique compra
  else if (d.buy) buy(d.buy as ModKey);
  else return;
  renderShop();
};

export const shopOpen = () => el.style.display === 'block';
trackFolds(el);
onModelLoaded(() => { if (shopOpen()) renderShop(); }); // um ícone ficou pronto: mostra sem precisar reabrir
// a nave da prévia só gira enquanto o hangar está aberto
// Um menu por vez: quem abre avisa ('menu', com o nome dele) e os outros fecham.
addEventListener('menu', ev => { if ((ev as CustomEvent).detail !== 'shop' && shopOpen()) toggleShop(false); });
// Abrir o hangar sempre começa do começo: a aba pedida (ou Equipamento), a subaba Nave, os grupos de casas no padrão
// (o primeiro aberto: armas), a Loja na primeira categoria e no primeiro item, a nave em uso na aba Naves e, na aba
// Missões, a sequência da vez. Fechar e abrir não volta onde estava.
export const toggleShop = (on: boolean, at?: Tab) => {
  if (on && !shopOpen()) { tab = at ?? 'gear'; sub = 'ship'; openIn.clear(); resetFolds(); cat = 'laser'; pick = 'L1'; dispatchEvent(new CustomEvent('menu', {detail: 'shop'})); }
  else if (at) tab = at;
  el.style.display = on ? 'block' : 'none';
  cancelAnimationFrame(raf); raf = 0;
  if (on) { sel = null; oreSel = null; shown = save.ship; renderShop(); raf = requestAnimationFrame(spin); }
};

// botão no canto superior direito: abre e fecha o inventário/hangar em qualquer lugar (o mesmo que a tecla B)
const bag = document.createElement('button');
bag.id = 'bag'; bag.tabIndex = -1;
const bagTitle = () => { bag.title = `Inventário e hangar (${key('shop')})`; }; bagTitle(); onKeys(bagTitle);
bag.innerHTML = svg('M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6') + '<span>Hangar</span>'; // casa: a base
bag.addEventListener('mousedown', ev => ev.preventDefault()); // sem foco: senão o Espaço "clicaria" nele
bag.onclick = () => toggleShop(!shopOpen());
corner.append(bag);
