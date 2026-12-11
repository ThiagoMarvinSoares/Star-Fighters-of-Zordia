// Conversas das missões, o painel de objetivo e as transmissões soltas. O conteúdo das missões e as regras ficam em
// game/missions.ts; aqui é só a tela. As falas são de dentro do jogo (nada de teclas ou interface): os comandos aparecem só
// como dica no painel. A conversa de base abre ao clicar na estação (o "!"); a de campo abre sozinha.
import { MODS, ORES, MAPS } from '../game/data.ts';
import { persist, p, atBase, world } from '../game/state.ts';
import { NAMES, fieldTalkNow, talkDone, questCards, questOffers, PLACES, questRadio, skipAll, journal, pin, cue, talkFor, freeTalk } from '../game/missions.ts';
import type { Who, Talk, Track } from '../game/missions.ts';
import { float, happening, timeLeft, news, calls } from '../game/sim.ts';
import { toggleShop, shopOpen } from './hangar.ts';
import { journalHtml, journalClick, trackFolds, resetFolds, missionHooks } from './journal.ts';
import { radio } from '../view/audio.ts';
import { pressed, key, withKeys, onKeys } from './keys.ts';
import { corner } from './corner.ts';

// Retrato e função de cada personagem: a foto e o recorte (largura e deslocamento, para o rosto caber no quadro 120x140).
// Quem não tem rosto (transmissões, gravações, terminais) aparece como estática, com um rótulo (signal).
// Huedro é o Comandante Augusto; Fabrício, o supervisor de operações, cético e analítico, que questiona até o comandante.
const FACES: Record<Who, { role: string; img?: string; w?: number; x?: number; y?: number; signal?: string }> = {
  huedro: {role: 'Comandante · Aliança de Zordia', img: 'characters/huedro.jpg', w: 230, x: -55, y: -4},
  fabricio: {role: 'Supervisor de Operações · Oficial de Frota', img: 'characters/fabricio.jpg', w: 225, x: -51, y: -2},
  elyra: {role: 'Transmissão · origem desconhecida', signal: 'SINAL'},
  'elyra-log': {role: 'Registro de bordo', signal: 'REGISTRO'},
  heathcliff: {role: 'Gravação de voz', signal: 'GRAVAÇÃO'},
  bordo: {role: 'Nave de Elyra', signal: 'TERMINAL'},
  sistema: {role: 'Estação abandonada', signal: 'TERMINAL'},
};

const el = document.createElement('div');
el.id = 'talk'; el.hidden = true;
el.innerHTML = `<div class="face"><img alt=""><span class="sig"></span></div>
  <div class="body"><div class="who"><b></b><small></small></div>
  <p></p><div class="act"><button class="skip" type="button">Pular tutorial</button>
  <span class="btns"><button class="no" type="button"></button><button class="go" type="button"></button></span></div></div>`;
document.body.append(el);
const box = el.querySelector<HTMLElement>('.face')!, face = el.querySelector('img')!, sig = el.querySelector<HTMLElement>('.sig')!;
const who = el.querySelector('.who b')!, role = el.querySelector('.who small')!, text = el.querySelector('p')!;
const go = el.querySelector<HTMLButtonElement>('.go')!, no = el.querySelector<HTMLButtonElement>('.no')!, skip = el.querySelector<HTMLButtonElement>('.skip')!;
el.addEventListener('mousedown', ev => ev.preventDefault()); // sem foco nos botões: o Espaço continua sendo dos canhões

let talk: Talk | null = null, page = 0, asked = false, hold = 0;
const last = () => page === talk!.lines.length - 1;
function show() {
  const [k, t, wait] = talk!.lines[page], f = FACES[k];
  box.classList.toggle('static', !f.img); sig.textContent = f.signal ?? '';
  if (f.img && face.getAttribute('src') !== f.img) { face.src = f.img; Object.assign(face.style, {width: f.w + 'px', margin: `${f.y}px 0 0 ${f.x}px`}); }
  face.alt = NAMES[k]; who.textContent = t ? NAMES[k] : ''; role.textContent = t ? f.role : ''; text.textContent = t;
  el.classList.toggle('quiet', !t); // silêncio: só a moldura
  if (page === talk!.cue) cue(); // o cenário da missão começa a se mexer
  if (!f.img && t) radio(.08);
  const choose = last() && !!talk!.ask && !asked; // a pergunta: dois botões
  go.textContent = choose ? talk!.ask!.yes : last() ? 'Entendido' : 'Próximo';
  no.hidden = !choose; no.textContent = choose ? talk!.ask!.no : '';
  skip.hidden = talk!.track !== 'main' || !!talk!.free;
  // espera: o botão só libera depois dos segundos da fala
  clearTimeout(hold); go.disabled = no.disabled = wait > 0;
  if (wait > 0) hold = window.setTimeout(() => { go.disabled = no.disabled = false; if (!t) go.click(); }, wait * 1000);
}
function open(t: Talk) {
  if (shopOpen()) toggleShop(false);
  talk = t; page = 0; asked = false; el.hidden = false; show();
}
function finish(answer = true) {
  const shop = !!talk?.shop, track = talk!.track, free = !!talk!.free;
  el.hidden = true; talk = null; clearTimeout(hold);
  if (free) return; // conversa solta: não há missão para avançar
  const got = talkDone(track, answer); persist();
  got.items.forEach((k, i) => float(p, MODS[k].name + ' recebido', '#ffd45a', 3 + i * .3));
  if (got.credits) float(p, `+${got.credits} cr`, '#fd4', 2);
  if (shop) toggleShop(true);
}
go.onclick = () => {
  if (!talk || go.disabled) return;
  if (last() && talk.ask && !asked) { asked = true; talk = {...talk, lines: [...talk.lines, ...talk.ask.then]}; } // respondeu sim: tocam as falas seguintes
  if (++page < talk.lines.length) show(); else finish(true);
};
no.onclick = () => {
  if (!talk || no.disabled) return;
  if (!talk.ask?.otherwise) return finish(false);
  asked = true; talk = {...talk, lines: [...talk.lines, ...talk.ask.otherwise]}; page++; show(); // a outra resposta, com falas próprias
};
skip.onclick = () => { el.hidden = true; talk = null; clearTimeout(hold); skipAll(); persist(); };
addEventListener('keydown', ev => { if (talk && ev.code === 'Enter') go.click(); });

// Aceitar, entregar ou refazer uma missão (na lista de missões, no J ou no hangar): abre a conversa dela, e os menus fecham
missionHooks.open = track => { if (talk) return; const t = talkFor(track); if (t) { toggleBook(false); open(t); } };
export const talking = () => !!talk;

// ---------- menu de missões (tecla J ou o botão à direita do inventário) ----------
// Lista cada sequência liberada: as missões concluídas, a atual (em andamento, esperando conversa ou entrega). Clicar
// numa sequência em andamento passa a acompanhá-la: o objetivo dela tem a vez no painel e no marcador do mapa.
const book = document.createElement('div');
book.id = 'quests'; book.hidden = true;
document.body.append(book);
function renderBook() {
  book.innerHTML = `<div class="frame"><header><h2>Missões</h2><button class="x" data-close title="Fechar (J ou Esc)">×</button></header>${journalHtml('jr-book')}</div>`;
}
let bookKey = '';
const toggleBook = (on = book.hidden) => { if (on && book.hidden) dispatchEvent(new CustomEvent('menu', {detail: 'quests'})); book.hidden = !on; if (on) { bookKey = ''; resetFolds(); renderBook(); } };
addEventListener('menu', ev => { if ((ev as CustomEvent).detail !== 'quests' && !book.hidden) toggleBook(false); }); // um menu por vez
book.addEventListener('mousedown', ev => ev.preventDefault());
book.onclick = ev => {
  const b = (ev.target as Element).closest('button');
  if (!b || b.disabled) return;
  ev.preventDefault(); // botão dentro do título: não abre nem fecha a sequência
  if (b.dataset.close !== undefined) toggleBook(false);
  else if (journalClick(b) && !book.hidden) renderBook();
};
trackFolds(book);
addEventListener('keydown', ev => {
  if (ev.target instanceof HTMLInputElement) return;
  if (pressed(ev, 'quests')) toggleBook();
  else if (ev.code === 'Escape' && !book.hidden) toggleBook(false);
});
const bookBtn = document.createElement('button');
bookBtn.id = 'questsbtn'; bookBtn.tabIndex = -1;
const bookTitle = () => { bookBtn.title = `Missões (${key('quests')})`; }; bookTitle(); onKeys(bookTitle);
bookBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4v10M12 19.5v.5" stroke-width="2.8"/></svg><span>Missões</span>'; // exclamação
bookBtn.addEventListener('mousedown', ev => ev.preventDefault());
bookBtn.onclick = () => toggleBook();
corner.append(bookBtn);

// Painel de missões, abaixo do painel do jogador (moldura em imagem: public/ui/missions.png). Em cima, as ativas: um cartão
// por sequência em andamento, o primeiro (o do marcador) em dourado, com a distância até o lugar ou a barra de progresso.
// Embaixo, recolhidas, as disponíveis no hangar. Cada título abre e fecha a sua lista. Clicar num cartão (ou no botão
// Acompanhar dele) passa a acompanhar aquela sequência: ela vai para o topo e fica com o marcador do mapa.
const goal = document.createElement('div');
goal.id = 'goal'; goal.hidden = true;
document.body.append(goal);
const fold = {act: true, offer: false}; // listas abertas
// no aperto, não no click: o painel é refeito enquanto a nave anda (a distância muda), e o click só chega se o botão
// apertado e o solto forem o mesmo elemento
goal.addEventListener('mousedown', ev => {
  ev.preventDefault();
  const t = ev.target as Element, k = t.closest<HTMLElement>('[data-fold]')?.dataset.fold as keyof typeof fold | undefined;
  const track = t.closest<HTMLElement>('[data-pin]')?.dataset.pin as Track | undefined;
  if (k) fold[k] = !fold[k];
  else if (track) pin.track = track;
  else return;
  lastGoal = '';
});
const ico = (d: string, c = 'currentColor') => `<svg viewBox="0 0 24 24" style="color:${c}"><path d="${d}"/></svg>`;
const ICON = {
  kill: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10z', mine: 'M12 3l6 6-6 12-6-12zM6 9h12M9.5 9L12 21l2.5-12',
  buy: 'M4 6h16l-2 9H6zM8 19.5h.5M16 19.5h.5', reach: 'M12 3l7 9-7 9-7-9zM12 10.5v3', use: 'M13 3L5 13h6l-1 8 8-10h-6z',
  ready: 'M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6',
  head: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3',
  box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
};
const COLOR = {kill: '#ff6a6a', buy: 'var(--c)', reach: 'var(--gold)', use: 'var(--c)', ready: 'var(--hp)'};
const chev = (open: boolean) => `<i class="chev">${ico(open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6')}</i>`;
/** o lado direito do cartão: a distância até o lugar (no mesmo mapa e com marcador), o mapa dele, ou a contagem com a barra */
function where(q: ReturnType<typeof questCards>[number]) {
  if (q.count > 1) return `<span class="n">${q.n} / ${q.count}</span><span class="pb"><i style="width:${q.n / q.count * 100}%"></i></span>`;
  const pl = q.place && !q.find ? PLACES[q.place] : null;
  if (!pl) return '';
  if (pl.map !== world.map) return `<span class="d">${MAPS[pl.map].name}</span>`;
  return `<span class="d">${ico(ICON.reach)}${(Math.round(Math.hypot(pl.x - p.x, pl.y - p.y) / 10) * 10).toLocaleString('pt-BR')} m</span>`;
}
function goalHtml() {
  const cards = questCards(), offers = questOffers(), ev = eventHtml();
  if (!cards.length && !offers.length && !ev) return '';
  const act = cards.map((q, i) => {
    const c = q.kind === 'mine' ? ORES[q.ore!].color : COLOR[q.kind];
    const follow = i ? `<button class="pin" title="O marcador do mapa passa a ser o desta missão">Acompanhar</button>` : '<small class="pin">Acompanhando</small>';
    return `<div class="card${i ? '' : ' on'}"${i ? ` data-pin="${q.track}"` : ''}><span class="ic">${ico(ICON[q.kind], c)}</span><div class="tx"><b>${q.title}</b>${q.goal}${i ? '' : `<em>${withKeys(q.hint)}</em>`}</div><div class="rt">${where(q)}${follow}</div></div>`;
  }).join('');
  return `<button class="hd" data-fold="act">${ico(ICON.head, 'var(--c)')}Missões ativas (${cards.length})${chev(fold.act)}</button>
    ${fold.act ? ev + act : ''}
    ${offers.length ? `<button class="hd sub" data-fold="offer">${ico(ICON.box, 'var(--c)')}Missões disponíveis (${offers.length})${chev(fold.offer)}</button>
    ${fold.offer ? `<ul>${offers.map(o => `<li><b>${o.title}</b>${o.who} · aceite no hangar</li>`).join('')}</ul>` : ''}` : ''}`;
}
// transmissões soltas (Mission.radio): uma legenda que chia e some, de tempos em tempos
const sub = document.createElement('div');
sub.id = 'radio'; sub.hidden = true;
document.body.append(sub);
let lastGoal = '', nextRadio = 0, radioOff = 0, newsOff = 0;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** o evento do setor em andamento, no painel, abaixo do objetivo da missão: o que fazer e quanto tempo resta */
function eventHtml() {
  const h = happening.now;
  if (!h) return '';
  const [what, hint] = h.kind === 'swarm' ? [`Disperse o enxame de Drones (${h.swarm.length} restantes)`, 'Destrua todos para o bônus · siga o marcador ciano']
                    : h.kind === 'rock' ? ['Extraia a Safira do asteroide raro', 'Exige Minerador Mk3 · siga o marcador ciano']
                    : ['Fuja da Fúria: saia do setor', 'Pelo portal · o marcador vermelho é a saída'];
  return `<div class="card ev ${h.kind}"><div class="tx"><small>Evento${h.kind === 'furia' ? '' : ' · ' + clock(timeLeft())}</small>${what}<em>${hint}</em></div></div>`;
}
const queue: Talk[] = []; // conversas soltas (sim.ts, calls) esperando a que está aberta terminar
export function syncMissions() {
  for (const c of calls) queue.push(freeTalk(c));
  if (!talk && queue.length) open(queue.shift()!);
  if (!talk) { const f = fieldTalkNow(); if (f) open(f); } // conversa de campo: abre na hora
  if (!book.hidden) { const k = JSON.stringify(journal()) + pin.track + atBase(); if (k !== bookKey) { bookKey = k; renderBook(); } } // menu aberto acompanha o progresso
  const html = talk ? '' : goalHtml(); // durante uma conversa o painel some
  if (html !== lastGoal) { lastGoal = html; goal.hidden = !html; goal.innerHTML = html; }
  const now = performance.now();
  for (const t of news) { sub.innerHTML = `<small>${NAMES.fabricio} · rádio da base</small>${t}`; sub.hidden = false; radio(.1); newsOff = now + 7000; } // eventos do setor
  if (now < newsOff) return; // o aviso do evento fica na tela antes das transmissões soltas
  const lines = talk ? null : questRadio();
  if (!lines) { nextRadio = 0; sub.hidden = true; return; }
  if (!nextRadio) nextRadio = now + 8000; // a primeira chega uns segundos depois de a missão começar
  if (now >= nextRadio) {
    const [k, t] = lines[Math.floor(Math.random() * lines.length)];
    sub.innerHTML = `<small>${FACES[k].role}</small>${t}`; sub.hidden = false; radio(.1);
    radioOff = now + 4500; nextRadio = now + 22000 + Math.random() * 14000;
  }
  if (!sub.hidden && now >= radioOff) sub.hidden = true;
}
