// Simulação: as regras do jogo. Só altera o estado; não sabe nada de canvas, tela nem teclado.
import { NPCS, RANGE, SHOT_SPEED, MISSILE_CHARGES, MISSILE_CD, MISSILE_SPEED, MISSILE_R, KEEP_MARGIN, CLEAR, LEASH, COMBAT, REPAIR_DELAY, ENEMY_MISSILE, PORTAL_R, PICKUP_R, BOSS_DROP, PET, PET_LEVELS, MINE_RANGE, ROCK_ORE, MODS, ORES, MAPS, HOME, HAPPENINGS, SWARM, FURIA, FLARE, DODGE } from './data.ts';
import type { EnemyDef, MapDef, MapKey } from './data.ts';
import type { ModelKey, ModKey } from './data.ts';
import { save, persist, stats, cargoUsed, p, pets, levelOf, flying, petXp, earnXp, enemies, rocks, drops, strikes, shots, texts, parts, events, world, map, npcs } from './state.ts';
import type { Body, Enemy, Pet, Player, Rock } from './state.ts';
import type { Vec3 } from './models.ts';
import { clamp, dist, rnd, rand, keys } from './util.ts';
import type { Point } from './util.ts';
import { HARD, ENGINES, SCALE, PET_GUNS, mount } from './models.ts';
import { progress, arrive, FURIA_TALKS } from './missions.ts';
import type { Line } from './missions.ts';

type Heading = Point & { a: number };

let now = 0; // relógio do jogo, em segundos
const bossAt: Partial<Record<MapKey, number>> = {}; // quando o chefe de cada mapa (re)nasce; lembrado mesmo fora do mapa
let petA = 0; // para onde a formação dos P.E.T.s está virada (acompanha a direção da nave, girando aos poucos)
let seeded = false; // o mapa atual já recebeu a população inicial
/** guardas de um ponto fixo (MapDef.guards): ficam fora da cota do tipo deles e não são repostos */
export const guards = new WeakSet<Enemy>();

/** Casco sólido dos NPCs do mapa (MapDef.npcs): uma cápsula, o segmento a-b ao longo da proa com raio rad. */
function hulls() {
  return npcs.map(n => {
    const d = NPCS[n.id], half = d.r * SCALE, rad = d.w * half, c = Math.cos(n.a), s = Math.sin(n.a);
    const from = d.span[0] * half + rad, to = Math.max(from, d.span[1] * half - rad); // o trecho sólido, sem as pontas arredondadas
    return {ax: n.x + c * from, ay: n.y + s * from, bx: n.x + c * to, by: n.y + s * to, rad};
  });
}
/** Se o corpo o (raio pad) está dentro de um casco sólido, empurra para fora, para o ponto mais próximo da borda.
 *  Devolve true se estava dentro. Com push = false, só confere. */
export function solid(o: Point, pad: number, push = true) {
  let hit = false;
  for (const h of hulls()) {
    const dx = h.bx - h.ax, dy = h.by - h.ay, t = clamp(((o.x - h.ax) * dx + (o.y - h.ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const cx = h.ax + dx * t, cy = h.ay + dy * t, ex = o.x - cx, ey = o.y - cy, d = Math.hypot(ex, ey), need = h.rad + pad;
    if (d >= need) continue;
    hit = true;
    if (!push) continue;
    const k = d > 1e-6 ? need / d : 0; // bem no eixo: sai pela lateral
    if (k) { o.x = cx + ex * k; o.y = cy + ey * k; } else { o.x = cx - dy / Math.hypot(dx, dy) * need; o.y = cy + dx / Math.hypot(dx, dy) * need; }
  }
  return hit;
}
/** raio em volta da base do mapa atual onde inimigos não entram (0 se o mapa não tem base) */
export const keepOut = () => { const b = map().base; return b ? b.r + KEEP_MARGIN : 0; };
/** Portal em que a nave está encostada (null fora de um). open: a pergunta "ir para lá?" está na tela (ui/portal.ts);
 *  quem responde não fecha a pergunta de novo só saindo do portal e voltando. */
export const gate: { at: MapDef['portals'][number] | null; open: boolean } = {at: null, open: false};
/** o piloto confirmou: atravessa o portal em que está */
export function go() { const g = gate.at; if (g) travel(g.to, g.tx, g.ty); }
/** Troca de mapa: a nave aparece em (x, y) de to. O mapa que ficou para trás é descartado (ao voltar, é repovoado). */
export function travel(to: MapKey, x: number, y: number) {
  world.map = to; seeded = false; gate.at = null; gate.open = false;
  enemies.length = rocks.length = drops.length = strikes.length = shots.length = parts.length = texts.length = npcs.length = 0; // espólio deixado para trás se perde
  Object.assign(p, {x, y, tx: x, ty: y, target: null, mining: null, beam: false});
  for (const q of pets) q.hp = 0; // os P.E.T.s reaparecem já atrás da nave
  // o evento do mapa ficou para trás; da Fúria, sair pelo portal é escapar (destruído, a nave também vem parar aqui)
  if (happening.now) happening.next = now + rnd(HAPPENINGS.every[0], HAPPENINGS.every[1]); // o próximo espera o intervalo de sempre
  if (happening.now?.kind === 'furia') {
    const B = HAPPENINGS.furia.bonus;
    if (p.hp > 0) { save.credits += B; petXp(B); persist(); float(p, `+${B} cr · escapou da Fúria`, '#fd4', 2.5); calls.push(FURIA_TALKS.escaped); }
    else calls.push(FURIA_TALKS.lost);
  }
  happening.now = null; heard.n = 0; heard.at = now - HAPPENINGS.furia.gap + 3; // no setor da Poliveira, a primeira fala do sinal vem uns segundos depois de chegar
}

// ---------- eventos do setor (HAPPENINGS) ----------
export type Happening = { kind: 'swarm' | 'rock' | 'furia'; x: number; y: number; r: number; until: number; swarm: Enemy[]; rock: Rock | null; foe: Enemy | null };
/** o evento em andamento (a tela desenha o marcador e o tempo) e quando começa o próximo (-1: ainda não sorteado) */
export const happening: { now: Happening | null; next: number } = {now: null, next: -1};
/** segundos até o evento em andamento acabar */
export const timeLeft = () => happening.now ? Math.max(0, happening.now.until - now) : 0;
/** o que o Fabrício disse pelo rádio neste quadro, sobre os eventos (vale por um quadro, como events) */
export const news: string[] = [];
/** conversas que abrem no painel das missões neste quadro (FURIA_TALKS); vale por um quadro, como events */
export const calls: Line[][] = [];
/** as falas do sinal (HAPPENINGS.furia.signals) já ditas nesta visita ao setor, e quando foi a última */
const heard = {n: 0, at: 0};
/** algo atravessou a nave na esquiva: conta uma vez por esquiva (missão de calibração) */
function slipped() { if (!p.dodged) { p.dodged = true; progress({use: 'dodge'}); } }
/** a nave está a menos de r do trecho que sai de (x, y) e anda (vx, vy)? */
function crosses(x: number, y: number, vx: number, vy: number, r: number) {
  const f = clamp(((p.x - x) * vx + (p.y - y) * vy) / (vx * vx + vy * vy || 1), 0, 1);
  return Math.hypot(p.x - x - vx * f, p.y - y - vy * f) < r;
}
/** tira um inimigo do mapa sem destruí-lo (vai embora); hp 0 para os tiros em voo contra ele se perderem */
function vanish(e: Enemy) { e.hp = 0; enemies.splice(enemies.indexOf(e), 1); if (p.target === e) p.target = null; }
/** Começa um evento: a simulação sorteia; o teste chama direto. */
export function happen(kind: Happening['kind']) {
  const H = HAPPENINGS, m = map(), o = m.base ?? m.spawn, none = {swarm: [] as Enemy[], rock: null, foe: null};
  if (kind === 'swarm') {
    const S = H.swarm, c = place(() => { const r = rnd(S.from, S.to), a = rnd(0, 6.2832); return {x: o.x + Math.cos(a) * r, y: o.y + Math.sin(a) * r}; },
                                 q => q.x > 300 && q.x < m.w - 300 && q.y > 300 && q.y < m.h - 300, 0);
    const swarm = Array.from({length: S.count}, () => born(SWARM, c.x + rnd(-S.spread, S.spread), c.y + rnd(-S.spread, S.spread)));
    enemies.push(...swarm);
    happening.now = {...none, kind, ...c, r: S.spread * 2, until: now + S.last, swarm};
    news.push('Um enxame de Drones se formou perto da base. Agressivos, fora do padrão. Disperse-os antes que se espalhem.');
  } else if (kind === 'furia') {
    const F = H.furia, st = stats(), {x, y} = F.lair; // sai do canto do setor, do outro lado do portal
    save.seen = [...save.seen ?? [], 'furia']; persist(); // uma vez por piloto: não volta, nem recarregando a página
    const foe = born({...FURIA, hp: 5e6, sh: 2e6, reward: 0, r: F.r, speed: st.speed * F.speed, dmg: Math.round(st.maxHp * F.dmg), sight: 1e9, leash: 1e9, enrage: false}, x, y);
    foe.hostile = true; enemies.push(foe);
    const exit = m.portals[0]; // o marcador aponta a saída, não ela
    happening.now = {...none, kind, x: exit.x, y: exit.y, r: PORTAL_R, until: Infinity, foe};
    events.push({kind: 'braam', x: p.x, y: p.y});
    calls.push(FURIA_TALKS.appear);
  } else {
    const R = H.rock, c = place(() => ({x: rnd(300, m.w - 300), y: rnd(300, m.h - 300)}),
                                q => dist(q, o) > R.from && !m.portals.some(g => dist(q, g) < PORTAL_R + 300) && !solid(q, 150, false), 0);
    const rock: Rock = {ore: R.ore, x: c.x, y: c.y, a: rnd(0, 6.28), r: R.r, left: R.left};
    rocks.push(rock);
    happening.now = {...none, kind, ...c, r: R.r * SCALE + 60, until: now + R.last, rock};
    news.push('Um asteroide de Safira entrou no setor, de passagem. Não vai ficar muito tempo.');
  }
}
/** o piloto tem (equipado ou no inventário) um minerador que tira o minério do asteroide raro: sem isso, ele não é sorteado */
export const canMineRare = () => [...save.mods, ...save.inv].some(k => MODS[k].type === 'mining' && (MODS[k].level ?? 1) >= ORES[HAPPENINGS.rock.ore].level);
function tickHappening() {
  const H = HAPPENINGS, h = happening.now, F = H.furia;
  if (!h && world.map === F.map) { // o setor da Poliveira: o sinal cresce conforme a nave se aproxima do canto, e de lá sai a Fúria
    if (save.seen?.includes('furia')) return; // ela já apareceu para este piloto: o setor fica só com os Ferrões
    const d = dist(p, F.lair), next = FURIA_TALKS.signals[heard.n];
    if (next && d < next.d && now - heard.at >= F.gap) { calls.push(next.lines); heard.n++; heard.at = now; }
    if (d < F.lair.r) happen('furia');
    return;
  }
  if (!h) {
    if (happening.next < 0) happening.next = now + rnd(H.first[0], H.first[1]);
    if (now < happening.next) return;
    // sorteio entre os eventos deste mapa que fazem sentido agora
    const kinds = (['swarm', 'rock'] as const).filter(k => H[k].map === world.map && (k !== 'rock' || canMineRare()));
    if (kinds.length) happen(kinds[Math.floor(rand() * kinds.length)]);
    return;
  }
  const over = now >= h.until;
  let said = '';
  if (h.kind === 'swarm') {
    h.swarm = h.swarm.filter(e => enemies.includes(e));
    if (!h.swarm.length) {
      save.credits += H.swarm.bonus; petXp(H.swarm.bonus); persist();
      float(p, `+${H.swarm.bonus} cr · enxame disperso`, '#fd4', 2.5);
      said = 'Enxame disperso. Nenhum Drone escapou. Registrado.';
    } else if (over) { // os que sobram vão embora
      h.swarm.forEach(vanish);
      said = 'O enxame se espalhou pelo setor. Não houve como contê-lo.';
    } else { h.x = h.swarm.reduce((s, e) => s + e.x, 0) / h.swarm.length; h.y = h.swarm.reduce((s, e) => s + e.y, 0) / h.swarm.length; } // o marcador acompanha o enxame
  } else if (h.kind === 'furia') { // só termina saindo do setor (travel): pelo portal, escapou; destruído, não
    if (!enemies.includes(h.foe!)) said = 'O contato sumiu dos sensores.';
  } else if (!h.rock || !rocks.includes(h.rock)) said = 'Asteroide esgotado. Até a última unidade.';
  else if (over) {
    rocks.splice(rocks.indexOf(h.rock), 1); if (p.mining === h.rock) { p.mining = null; p.beam = false; }
    said = 'O asteroide saiu do alcance dos sensores.';
  }
  if (said) { news.push(said); happening.now = null; happening.next = now + rnd(H.every[0], H.every[1]); }
}

/** Retoma de onde o progresso parou (ao abrir o jogo ou entrar com um piloto): a nave volta ao mapa, ao ponto, à vida e ao
 *  escudo do último salvamento, e os chefes destruídos continuam fora até a hora de cada um. Sem nada salvo, não muda nada. */
export function resume() {
  for (const k of Object.keys(MAPS) as MapKey[]) bossAt[k] = now + Math.max(0, ((save.boss?.[k] ?? 0) - Date.now()) / 1000);
  const q = save.pos, m = q && MAPS[q.map];
  if (!q || !m) return;
  travel(q.map, clamp(q.x, 0, m.w), clamp(q.y, 0, m.h));
  const st = stats(); p.hp = clamp(q.hp, 1, st.maxHp); p.sh = clamp(q.sh, 0, st.maxSh);
}

export const float = (o: Point, s: string, c: string, t = 1) => texts.push({x: o.x + rnd(-15, 15), y: o.y - 20, s, c, t});

// escudo absorve primeiro; retorna true se destruiu
export function hit(e: Pick<Body, 'hp' | 'sh' | 'lastHit'>, d: number) {
  const a = Math.min(e.sh, d);
  e.sh -= a; e.hp -= d - a; e.lastHit = now;
  return e.hp <= 0;
}

function step(o: Heading, gx: number, gy: number, s: number) {
  const dx = gx - o.x, dy = gy - o.y, d = Math.hypot(dx, dy);
  if (d > 4) { const m = Math.min(d, s); o.x += dx / d * m; o.y += dy / d * m; o.a = Math.atan2(dy, dx); }
  return d > 4; // moveu?
}

// Passo de um inimigo em direção a (gx, gy) sem entrar na área da base (raio keepOut()): se o caminho reto
// cruzaria a área, ele contorna pela borda, pelo lado mais curto, em vez de empurrar contra ela.
function approach(e: Enemy, gx: number, gy: number, s: number) {
  const BASE = map().base, KEEP_OUT = keepOut();
  if (!BASE) return step(e, gx, gy, s); // mapa sem base: caminho livre
  const rx = e.x - BASE.x, ry = e.y - BASE.y, rd = Math.hypot(rx, ry) || 1;
  if (rd < KEEP_OUT + 2 && (gx - e.x) * rx + (gy - e.y) * ry < 0) { // encostado na borda e querendo entrar
    const side = (gx - e.x) * -ry + (gy - e.y) * rx >= 0 ? 1 : -1;  // para que lado da borda o destino está
    gx = e.x - ry / rd * side * 100; gy = e.y + rx / rd * side * 100;
  }
  const moved = step(e, gx, gy, s), bd = dist(e, BASE);
  if (bd < KEEP_OUT) { e.x = BASE.x + (e.x - BASE.x) / (bd || 1) * KEEP_OUT; e.y = BASE.y + (e.y - BASE.y) / (bd || 1) * KEEP_OUT; }
  return moved;
}

// ---------- partículas: chama do motor e explosões ----------
// uma partícula de chama saindo do ponto at, para trás de quem aponta para a; size = raio dela, h = altura acima do plano
function flame(at: Point, a: number, size: number, c: string, h = 0) {
  const cx = Math.cos(a), sy = Math.sin(a), j = size * .4;
  parts.push({x: at.x + rnd(-j, j), y: at.y + rnd(-j, j), vx: -cx * 60 + rnd(-15, 15), vy: -sy * 60 + rnd(-15, 15), t: .3, life: .3, r: size, c, h, a});
}
// chama dos motores de uma nave: uma partícula por bocal do modelo (ENGINES), saindo de lá. Sem bocal, sem chama
// (alienígenas orgânicos). k < 1 = chama menor. Quanto mais bocais, menor cada chama, para o total não crescer.
const LANE = 44; // distância entre a faixa de voo do míssil da esquerda e a do da direita
const FLAME = .25; // raio da chama em relação ao raio da nave (com um bocal só)
function thrust(o: Heading, r: number, key: ModelKey, c: string, k = 1) {
  const noz = ENGINES[key];
  for (const e of noz) flame(mount(o, r, e), o.a, r * FLAME * k / Math.sqrt(noz.length), c, e[1] * r * SCALE);
}
export function explode(o: Point, r: number) {
  for (let i = 0; i < 14 + r; i++) {
    const a = rnd(0, 6.28), v = rnd(20, 60 + r * 6), life = rnd(.4, 1);
    parts.push({x: o.x, y: o.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: life, life, r: rnd(r * .2, r * .6), c: ['#fff', '#fd4', '#f84', '#f44'][i % 4]});
  }
  parts.push({x: o.x, y: o.y, vx: 0, vy: 0, t: .5, life: .5, r: r * 4, c: '#fff', ring: true}); // onda de choque
  events.push({kind: 'boom', x: o.x, y: o.y, r});
}

const born = (t: EnemyDef, x: number, y: number): Enemy => ({t, x, y, wx: x, wy: y, hx: x, hy: y, back: false, mcd: rnd(2, ENEMY_MISSILE.cd), atk: 0, a: 0, hp: t.hp, sh: t.sh, cd: 0, lastHit: -99, hostile: false});
// Sorteia com pick() um ponto que passe em ok() e fique a pelo menos far do jogador. Em mapa pequeno pode não existir
// ponto tão longe: depois de 40 candidatos válidos fica o mais distante deles, em vez de sortear para sempre. (Contam os
// válidos, não os sorteios: numa faixa em que a maior parte dos pontos cai fora do mapa, 40 sorteios eram poucos e às
// vezes um inimigo renascia perto do jogador mesmo havendo lugar longe.)
function place(pick: () => Point, ok: (q: Point) => boolean, far: number): Point {
  let best: Point | undefined, bd = -1;
  for (let i = 0, valid = 0; i < 400 && valid < 40; i++) {
    const q = pick();
    if (!ok(q)) continue;
    valid++;
    const d = dist(q, p);
    if (d >= far) return q;
    if (d > bd) { best = q; bd = d; }
  }
  return best ?? pick();
}
// asteroide novo: fora da base e dos portais; os de reposição (away) nascem longe do jogador, como os inimigos.
// Quanto mais longe da base, mais valioso o minério (mesma regra de distância dos inimigos).
function rock0(away: boolean): Rock {
  const m = map(), o = m.base ?? m.spawn, gap = m.base ? m.base.r + 150 : 0;
  const {x, y} = place(() => ({x: rnd(100, m.w - 100), y: rnd(100, m.h - 100)}),
                       q => dist(q, o) >= gap && !m.portals.some(g => dist(q, g) < PORTAL_R + 150) && !solid(q, 150, false), away ? CLEAR : 250);
  const far = clamp((dist({x, y}, o) / Math.hypot(m.w, m.h) - .1) / .6, 0, 1);
  const ore = m.ores[clamp(Math.round(far * (m.ores.length - 1) + rnd(-.6, .4)), 0, m.ores.length - 1)];
  return {ore, x, y, a: rnd(0, 6.28), r: rnd(28, 44), left: Math.round(rnd(ROCK_ORE[0], ROCK_ORE[1]))};
}
// ---------- população: cada tipo de inimigo na sua faixa ----------
// O mapa é dividido em faixas de distância a partir da base (ou do ponto de chegada, sem base), uma por tipo de inimigo:
// o mais fraco na primeira, o mais forte na última. Cada tipo tem uma cota fixa (MapDef.mix) e nasce só na faixa dele,
// e quem morre é reposto por outro do mesmo tipo. Assim a área perto da base sempre volta a ter inimigos fracos, e a
// proporção entre fracos e fortes não muda com o tempo.
const quotaOf = new Map<MapDef, number[]>();
/** quantos de cada tipo o mapa mantém: population repartida conforme mix, somando exatamente population */
function quotas(m: MapDef) {
  let q = quotaOf.get(m);
  if (!q) {
    const mix = m.enemies.map((_, i) => m.mix?.[i] ?? 1), total = mix.reduce((a, b) => a + b, 0), exact = mix.map(w => w / total * m.population);
    q = exact.map(Math.floor);
    for (const i of exact.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).map(v => v[1]).slice(0, m.population - q.reduce((a, b) => a + b, 0))) q[i]++;
    quotaOf.set(m, q);
  }
  return q;
}
/** faixa do tipo i: [de, até], em distância a partir da base. A primeira começa logo fora da base; a última vai até o fim. */
function band(m: MapDef, i: number): [number, number] {
  const n = m.enemies.length, diag = Math.hypot(m.w, m.h), gap = m.base ? m.base.r + 300 : 0;
  const at = (k: number) => (clamp(k / Math.max(1, n - 1), 0, 1) * .62 + .14) * diag; // distância onde a faixa k "centra"
  return [i === 0 ? gap : Math.max(gap, at(i - .5)), i === n - 1 ? diag : at(i + .5)];
}
// um inimigo do tipo i, num ponto da faixa dele. away = reposição de um destruído: nasce longe do jogador (a população
// inicial só evita nascer em cima dele, senão o começo ficaria vazio)
function spawn(i: number, away: boolean): Enemy {
  const m = map(), o = m.base ?? m.spawn, [r0, r1] = band(m, i);
  const {x, y} = place(() => { const r = rnd(r0, r1), a = rnd(0, 6.2832); return {x: o.x + Math.cos(a) * r, y: o.y + Math.sin(a) * r}; },
                       q => q.x >= 0 && q.x <= m.w && q.y >= 0 && q.y <= m.h && !solid(q, 150, false), away ? CLEAR : 600);
  return born(m.enemies[i], x, y);
}

// dispara o tiro i da nave src (modelo key), saindo do ponto de fixação i, depois de delay segundos
const shoot = (src: Player | Enemy | Pet, r: number, guns: Vec3[], i: number, tgt: Player | Enemy, dmg: number, c: string, delay: number, mod?: ModKey, miss = false, missile = false, lane = 0) => {
  const a = rnd(0, 6.28), m = ('t' in tgt ? tgt.t.r : 20) * 1.5 + rnd(25, 60); // quem erra passa ao lado do alvo, fora do casco
  shots.push({src, r, hard: guns[i % guns.length], tgt, dmg, c, delay, mod, live: false, x: 0, y: 0, a: 0, h: 0, missile, lane,
              off: miss ? {x: Math.cos(a) * m, y: Math.sin(a) * m} : undefined});
};

export function update(dt: number) {
  events.length = news.length = calls.length = 0; // eventos valem por um quadro
  now += dt;
  const st = stats();
  const parked = Math.hypot(p.tx - p.x, p.ty - p.y) <= 4; // parada no destino (antes de andar neste quadro)
  const moved = step(p, p.tx, p.ty, st.speed * dt); // vira a nave para onde ela vai; se estiver atacando, a mira corrige abaixo
  if (p.dash.t >= 0) { // esquiva: o impulso, forte no começo e freando no fim; parada, o destino vai junto (senão ela voltaria)
    const T = DODGE.dashTime, ease = (u: number) => 1 - (1 - Math.min(1, u)) ** 2, k = (ease((p.dash.t + dt) / T) - ease(p.dash.t / T)) * DODGE.dash;
    p.x += p.dash.x * k; p.y += p.dash.y * k;
    if (parked) { p.tx = p.x; p.ty = p.y; }
    p.dash.t += dt; if (p.dash.t >= T) p.dash.t = -1;
  }
  const m = map(), base = m.base, boss = m.boss;
  // NPCs: andam devagar pela rota, sem fim, virando aos poucos para a próxima parada (MapDef.npcs)
  npcs.forEach((n, i) => {
    const d = m.npcs?.[i], to = d?.route[n.next];
    if (!d || !to) return;
    const want = Math.atan2(to.y - n.y, to.x - n.x), turn = Math.atan2(Math.sin(want - n.a), Math.cos(want - n.a));
    n.a += clamp(turn, -d.turn * dt, d.turn * dt);
    n.x += Math.cos(n.a) * d.speed * dt; n.y += Math.sin(n.a) * d.speed * dt;
    if (Math.hypot(to.x - n.x, to.y - n.y) < 400) n.next = (n.next + 1) % d.route.length;
  });
  solid(p, st.r * SCALE); // não atravessa os NPCs: escorrega pela borda do casco (e é empurrada quando um passa)
  if (npcs.length) for (const k of rocks) solid(k, k.r * SCALE); // os asteroides no caminho são empurrados para o lado
  p.x = clamp(p.x, 0, m.w); p.y = clamp(p.y, 0, m.h);
  // portal: encostou, pergunta antes de ir (go() faz a viagem); saiu dele, a pergunta some
  const g = m.portals.find(g => dist(p, g) < PORTAL_R) ?? null;
  if (g !== gate.at) { gate.at = g; gate.open = !!g; }

  // Zona segura: dentro da base e fora de combate. Quem atirou ou levou dano há menos de COMBAT segundos continua em
  // combate mesmo dentro da base: os inimigos seguem atirando e a cura rápida não liga.
  p.fight = Math.max(0, COMBAT - (now - Math.max(p.lastHit, p.lastShot)));
  const inBase = !!base && dist(p, base) < base.r, safe = inBase && p.fight <= 0;
  // De dentro da base o jogador nunca atira, nem em combate. Os inimigos não entram na faixa em volta dela e os lasers
  // do jogador alcançam mais longe que os deles: atirando lá de dentro dava para acertar um inimigo preso na borda, sem
  // ele conseguir chegar nem responder.
  // Inimigo que desiste da luta volta inteiro: sem isso dava para ferir, fugir, curar e voltar até vencer qualquer um.
  // O chefe é a exceção: a luta contra ele é feita em várias investidas, e a vida dele fica entre uma e outra.
  const calm = (e: Enemy) => { if (e.hostile) { e.hostile = false; if (!boss || e.t !== boss.def) { e.hp = e.t.hp; e.sh = e.t.sh; } } };
  if (safe) { enemies.forEach(calm); p.flares = FLARE.charges; } // a salvo: quem o perseguia desiste, e as iscas são repostas
  if (now - p.lastHit > 5) p.sh = Math.min(st.maxSh, p.sh + st.maxSh * .08 * dt);
  // A vida se recupera a salvo na base; fora dela, só com um robô de reparo e com a nave parada: sozinho, depois de
  // REPAIR_DELAY segundos sem atirar nem levar dano, ou na hora, pedido pela barra de atalhos. Andando, o conserto pausa
  // (os drones voltam para dentro) e recomeça quando a nave parar. Atirar ou levar dano depois do pedido o
  // interrompe. Os drones, os feixes e as faíscas são só desenho (view/render.ts).
  if (p.fix) { p.fix = false; p.fixAt = now; }
  const busy = Math.max(p.lastHit, p.lastShot);
  p.fixing = !safe && !moved && !!st.repair && p.hp < st.maxHp && (now - busy >= REPAIR_DELAY || p.fixAt > busy); // só com a nave parada
  if (safe) p.hp = Math.min(st.maxHp, p.hp + st.maxHp * .2 * dt);
  else if (p.fixing) {
    p.hp = Math.min(st.maxHp, p.hp + st.maxHp * st.repair / 100 * dt);
    if (p.hp >= st.maxHp) progress({use: 'repair'}); // o robô encheu o casco (missão de calibração)
  }

  // ---------- flare e esquiva ----------
  p.flareCd = Math.max(0, p.flareCd - dt); p.dodgeCd = Math.max(0, p.dodgeCd - dt); p.ghost = Math.max(0, p.ghost - dt);
  if (p.flare && !p.flareCd && p.flares > 0) { // as iscas: os teleguiados no ar, por perto, perdem a trava e saem tortos, seguindo reto
    p.flareCd = FLARE.cd; p.flares--;
    let fooled = 0;
    for (const s of strikes) if (s.homing && s.live && dist(s, p) < FLARE.reach) { s.homing = false; s.a += (rand() < .5 ? -1 : 1) * rnd(FLARE.veer * .5, FLARE.veer); fooled++; }
    if (fooled) progress({use: 'flare'}); // missão de calibração
    for (let k = 0; k < 10; k++) { const a = p.a + Math.PI + rnd(-1.2, 1.2), v = rnd(80, 220); parts.push({x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 1.2, life: 1.2, r: 5, c: '#ffb347'}); }
    events.push({kind: 'flare', x: p.x, y: p.y});
  }
  if (p.dodge && !p.dodgeCd) {
    // perfeita: um míssil no ar ia bater na nave em até DODGE.perfect segundos (o teleguiado, contado como se fosse reto)
    const perfect = !safe && strikes.some(s => {
      const l = Math.min(s.speed * DODGE.perfect, s.len - s.flown);
      return s.live && !s.burst && !s.frag?.hit && crosses(s.x, s.y, Math.cos(s.a) * l, Math.sin(s.a) * l, st.r * SCALE * .7);
    });
    p.dodgeCd = perfect ? 0 : DODGE.cd; p.ghost = DODGE.time; p.dodged = false; events.push({kind: 'dodge', x: p.x, y: p.y, perfect});
    if (perfect) float(p, 'Esquiva perfeita!', '#7ff', 1.2);
    // o impulso vai para onde o piloto guia; com o mouse em cima da nave, de lado (direita de quem voa)
    const to = p.dodgeTo ?? {x: p.tx, y: p.ty}, dx = to.x - p.x, dy = to.y - p.y, d = Math.hypot(dx, dy);
    const [ux, uy] = d > 30 ? [dx / d, dy / d] : [-Math.sin(p.a), Math.cos(p.a)];
    const cross = Math.cos(p.a) * uy - Math.sin(p.a) * ux; // > 0: para a direita de quem voa (y do mapa cresce para baixo)
    p.dash = {t: 0, x: ux, y: uy, side: cross >= 0 ? 1 : -1};
  }
  p.flare = p.dodge = false; p.dodgeTo = null; // pedido na recarga não fica guardado para depois

  // ---------- armas do jogador ----------
  p.cd -= dt;
  // mira automática: sem alvo ao alcance, trava o inimigo mais próximo que estiver dentro do alcance
  if (p.auto && !inBase && !(p.target && dist(p, p.target) <= RANGE)) {
    let best = RANGE;
    for (const e of enemies) { const d = dist(p, e); if (d <= best) { best = d; p.target = e; } }
  }
  const t = p.target;
  p.extra = [];
  let volley = false; // os lasers dispararam neste quadro (o P.E.T. atira junto, logo abaixo)
  if (t) {
    const td = dist(p, t);
    if (td > 1500) p.target = null;
    // atacando (lasers liberados e alvo ao alcance): o bico da nave aponta para o alvo, mesmo voando para outro lado
    else if (!inBase && (p.firing || p.auto) && td <= RANGE && st.dmg) p.a = Math.atan2(t.y - p.y, t.x - p.x);
    // Múltiplos alvos (chip equipado e ligado na barra): além do alvo travado, até st.multi inimigos ao alcance, primeiro
    // os que já estão atacando o jogador, depois os mais próximos. Fica em p.extra para o desenho marcar.
    if (p.target && p.multi && st.multi && !inBase && td <= RANGE)
      p.extra = enemies.filter(e => e !== t && dist(p, e) <= RANGE).sort((a, b) => +b.hostile - +a.hostile || dist(p, a) - dist(p, b)).slice(0, st.multi);
    if (p.target && !inBase && (p.firing || p.auto) && td <= RANGE && p.cd <= 0 && st.dmg) {
      p.cd = 1; p.lastShot = now; volley = true;
      // um tiro por módulo de laser, cada um saindo do seu ponto de fixação e com o dano do seu módulo; com múltiplos
      // alvos, os lasers se revezam entre eles (o laser 0 no principal, o 1 no primeiro extra, e assim por diante)
      const tgts = [t, ...p.extra];
      for (const e of tgts) e.hostile = true;
      save.mods.filter(m => MODS[m].type === 'laser').forEach((m, i, l) =>
        shoot(p, st.r, HARD[save.ship], i, tgts[i % tgts.length], Math.round(MODS[m].val * st.boost * rnd(.85, 1.15)), '#4cf', i / l.length, m, rand() >= st.acc));
    }
  }

  // ---------- P.E.T.s ----------
  // Um por P.E.T. equipado. Voam PET.h acima da nave, em formação (PET.formation): atrás dela e dos lados.
  // Andam junto com a nave, sem atraso; só nas curvas a formação leva um instante para girar atrás dela. Apontam para o
  // alvo enquanto a nave ataca; senão, para onde ela aponta. Cada um atira a cada salva dos lasers, no alvo principal, com a % do dano da nave do nível dele
  // (PET_LEVELS) dividida pelos canos; erram como os lasers.
  const pks = save.mods.filter(k => MODS[k].type === 'pet');
  for (const q of pets.slice(pks.length)) q.hp = 0; // desequipado: os tiros que ainda não saíram dele se perdem
  pets.length = Math.min(pets.length, pks.length);
  if (!pets.some(q => q.hp)) petA = p.a; // formação nova (ou depois de trocar de mapa): já no lugar
  petA += Math.atan2(Math.sin(p.a - petA), Math.cos(p.a - petA)) * (1 - Math.exp(-PET.turn * dt)); // pelo lado mais curto
  const unit = (st.r + PET.r) * SCALE + PET.gap, c = Math.cos(petA), s = Math.sin(petA); // uma "folga" (ver PET)
  const aim = !!p.target && !inBase && (p.firing || p.auto) && dist(p, p.target) <= RANGE;
  const spots = PET.formation[Math.min(pks.length, PET.formation.length) - 1];
  pks.forEach((mod, i) => {
    const lv = PET_LEVELS[levelOf(flying(i).xp)]; // cada P.E.T. no nível dele
    const [b, r] = spots?.[i] ?? [2.2, 0], d = b * unit, side = r * unit; // (além dos lugares da formação: em fila atrás)
    const q = pets[i] ??= {x: 0, y: 0, a: p.a, h: PET.h, hp: 1, mod};
    Object.assign(q, {x: p.x - c * d - s * side, y: p.y - s * d + c * side, hp: 1, mod});
    q.a = aim && p.target ? Math.atan2(p.target.y - q.y, p.target.x - q.x) : p.a;
    if (volley && t) {
      const guns = PET_GUNS[lv.model] ?? [[1, 0, 0]];
      guns.forEach((_, g) => shoot(q, PET.r, guns, g, t, Math.round(st.dmg * lv.dmg / 100 / guns.length * rnd(.85, 1.15)), '#8f8', .3 + (i + g) * .1, mod, rand() >= st.acc));
    }
  });

  // a chama sai dos bocais na posição final da nave (depois de ela virar para o alvo) e tem a cor do motor equipado
  if (moved) thrust(p, st.r, save.ship, st.flame);

  arrive(world.map, p.x, p.y); // lugares de missão

  // espólio: passar por cima recolhe para o inventário
  for (let i = drops.length; i--;) if (dist(p, drops[i]) < PICKUP_R) {
    const [d] = drops.splice(i, 1);
    save.inv.push(d.item); persist(); float(p, MODS[d.item].name + ' recolhido', '#fa4', 3);
  }

  // ---------- mineração ----------
  // O feixe liga sozinho quando o asteroide escolhido (clique) está ao alcance, há minerador e sobra espaço no porão.
  // Longe demais, a escolha continua valendo: a nave pode estar a caminho. O progresso é salvo quando o feixe desliga.
  const was = p.beam, rock = p.mining;
  p.beam = false;
  if (rock) {
    const free = st.cargo - cargoUsed();
    if (!rocks.includes(rock)) p.mining = null;
    else if (!st.mine) { p.mining = null; float(p, 'Sem minerador equipado', '#fa4', 2); }
    else if (st.mineLevel < ORES[rock.ore].level) { p.mining = null; float(p, `${ORES[rock.ore].name} exige Minerador Mk${ORES[rock.ore].level}`, '#fa4', 2.5); }
    else if (free <= 1e-9) { p.mining = null; float(p, 'Porão cheio', '#fa4', 2); }
    else if (dist(p, rock) <= MINE_RANGE) {
      const got = Math.min(st.mine / ORES[rock.ore].hard * dt, rock.left, free); // minério mais duro sai mais devagar
      rock.left -= got; save.cargo[rock.ore] += got; p.beam = true; progress({mine: rock.ore, amount: got});
      if (rock.left <= 1e-9) { // esgotou: o asteroide se desfaz (outro nasce longe dali, mais abaixo)
        rocks.splice(rocks.indexOf(rock), 1); p.mining = null; p.beam = false;
        explode(rock, rock.r * .5); float(rock, ORES[rock.ore].name + ' esgotada', ORES[rock.ore].color, 1.5);
      }
    }
  }
  if (was && !p.beam) persist();

  // ---------- mísseis ----------
  // Cada míssil equipado é independente: tem as MISSILE_CHARGES cargas dele. A recarga devolve uma carga por vez e dura
  // sempre MISSILE_CD segundos inteiros, contados do último lançamento daquele míssil: lançar de novo reinicia a contagem.
  // Um aperto na casa dele (barra de atalhos) lança uma carga contra o alvo travado, alternando o lado da nave: esquerda,
  // direita. Erram como os lasers.
  const ms = save.mods.filter(m => MODS[m].type === 'missile'); // na ordem da nave: o míssil j é a casa j dos mísseis
  while (p.mis.length < ms.length) p.mis.push({n: MISSILE_CHARGES, t: 0}); // módulo recém-equipado: cargas prontas
  p.mis.length = ms.length;
  for (const c of p.mis) if (c.n < MISSILE_CHARGES && (c.t -= dt) <= 0) { c.n++; c.t = c.n < MISSILE_CHARGES ? MISSILE_CD : 0; }
  if (p.launch !== null) {
    const m = ms[p.launch], c = p.mis[p.launch];
    p.launch = null;
    if (m && c && c.n > 0 && t && p.target === t && !inBase && dist(p, t) <= RANGE) {
      const left = p.mleft;
      c.n--; c.t = MISSILE_CD; p.mleft = !left; t.hostile = true; p.lastShot = now; progress({use: 'missile'});
      // ponto de fixação 1 = lado esquerdo da nave, 0 = direito (os pares de HARD são espelhados); a faixa de voo
      // acompanha o lado, para dois mísseis seguidos irem lado a lado e não em fila
      shoot(p, st.r, HARD[save.ship], left ? 1 : 0, t, Math.round(MODS[m].val * st.boost), '#fa4', 0, m, rand() >= st.acc, true, (left ? -1 : 1) * LANE / 2);
    }
  }

  // ---------- IA dos inimigos ----------
  for (const e of enemies) {
    solid(e, e.t.r * SCALE); // nem os inimigos atravessam os NPCs
    const ed = dist(e, p);
    // perdeu o jogador de vista, ou foi longe demais de casa: desiste. Longe de casa ele ainda volta (back) sem dar
    // atenção ao jogador, até estar de novo bem dentro do território dele.
    const dh = Math.hypot(e.x - e.hx, e.y - e.hy);
    const leash = e.t.leash ?? LEASH;
    if (dh > leash) { calm(e); e.back = true; e.wx = e.hx; e.wy = e.hy; }
    else if (dh < leash * (e.hostile ? .85 : .5)) e.back = false; // atacado no caminho de volta, reage mais cedo
    if (ed > (e.t.sight ?? 1400)) calm(e);
    if (now - e.lastHit > 6) e.sh = Math.min(e.t.sh, e.sh + e.t.sh * .05 * dt);
    e.cd -= dt; e.mcd -= dt;
    if (!safe && !e.back && (e.hostile || e.t.aggro && ed < Math.max(450, e.t.range ?? 0))) {
      if (ed <= 280) e.a = Math.atan2(p.y - e.y, p.x - e.x);
      else if (approach(e, p.x, p.y, e.t.speed * dt)) thrust(e, e.t.r, e.t.key, e.t.color);
      if (ed < (e.t.range ?? 500) && e.cd <= 0) {
        e.cd = 1.3;
        const n = HARD[e.t.key].length;
        for (let i = 0; i < n; i++) shoot(e, e.t.r, HARD[e.t.key], i, p, Math.round(e.t.dmg / n), e.t.color, i / n * 1.3);
      }
      // salva: com o casco baixo, um teleguiado rápido por vez, alternando os lados (esquerda, direita, ...)
      const V = ENEMY_MISSILE.volley, v = e.t.volley && e.hp <= e.t.hp * V.hp ? e.vol ??= {n: 0, t: 0} : null;
      if (v && (v.t -= dt) <= 0 && (v.n || ed < (e.t.range ?? 500))) {
        if (!v.n) { v.n = V.n; float(e, 'Salva de mísseis!', '#ff5040', 2); }
        const side = (V.n - v.n) % 2 ? 1 : -1;
        v.n--; v.t = v.n ? V.gap : V.every;
        e.mcd = Math.max(e.mcd, V.gap); // o rodízio espera a salva acabar
        strikes.push({src: e, a: Math.atan2(p.y - e.y, p.x - e.x) + side * V.spread, len: ENEMY_MISSILE.homing.reach, warn: V.warn, warn0: V.warn,
                      dmg: Math.round(e.t.dmg * ENEMY_MISSILE.mult), x: e.x, y: e.y, flown: 0, live: false, homing: true, speed: V.speed, turn: V.turn,
                      side: side * e.t.r * SCALE * .8});
      }
      // míssil: mira onde o jogador está agora e avisa com o risco; não corrige a mira depois
      if (e.t.missile && e.mcd <= 0 && ed < (e.t.range ?? 500)) {
        const rage = e.t.enrage && e.sh <= 0, R = ENEMY_MISSILE.rage, wk = rage ? R.warn : 1; // furioso: avisos curtos, rodízio rápido
        e.mcd = rage ? R.cd : ENEMY_MISSILE.cd;
        const list = e.t.attacks ?? ['line'], kind = list[e.atk % list.length], a0 = Math.atan2(p.y - e.y, p.x - e.x), H = ENEMY_MISSILE.homing;
        // o próximo ataque é sorteado entre os outros: imprevisível, mas nunca o mesmo duas vezes seguidas
        if (list.length > 1) e.atk = (e.atk % list.length + 1 + Math.floor(rand() * (list.length - 1))) % list.length;
        const warn = ENEMY_MISSILE.warn * wk, m = {src: e, a: a0, len: (e.t.range ?? 500) + ENEMY_MISSILE.reach, warn, warn0: warn, speed: ENEMY_MISSILE.speed,
                   dmg: Math.round(e.t.dmg * ENEMY_MISSILE.mult), x: e.x, y: e.y, flown: 0, live: false};
        if (kind === 'cone') for (const d of [-ENEMY_MISSILE.cone, 0, ENEMY_MISSILE.cone]) strikes.push({...m, a: a0 + d});
        else if (kind === 'homing') strikes.push({...m, homing: true, speed: H.speed, len: H.reach, warn: H.warn * wk, warn0: H.warn * wk});
        else if (kind === 'burst') { // fragmentação: mira onde a nave estará, se seguir para onde está indo, quando ele explodir
          // a nave para no destino: a previsão não passa dele
          const v = moved ? st.speed : 0, go = Math.atan2(p.ty - p.y, p.tx - p.x), left = Math.hypot(p.tx - p.x, p.ty - p.y);
          let tx = p.x, ty = p.y;
          // quando o fragmento que sai na direção do míssil chega ao ponto: aviso + voo até a explosão (meio alcance de
          // fragmento antes do ponto) + o resto, no fragmento. O tempo depende do ponto e vice-versa: três passos bastam
          const R = ENEMY_MISSILE.burst.reach / 2;
          for (let k = 0; k < 3; k++) {
            const d = Math.hypot(tx - e.x, ty - e.y), t = warn + Math.max(0, d - R) / m.speed + Math.min(d, R) / ENEMY_MISSILE.burst.fragSpeed;
            const ahead = Math.min(v * t, left);
            tx = p.x + Math.cos(go) * ahead; ty = p.y + Math.sin(go) * ahead;
          }
          // explode meio alcance de fragmento antes do ponto previsto: ele fica dentro do anel, que ainda está fechado; e o
          // voo não passa do alcance do chefe (com os fragmentos, o ataque vai até m.len + reach)
          strikes.push({...m, burst: true, a: Math.atan2(ty - e.y, tx - e.x), len: clamp(Math.hypot(tx - e.x, ty - e.y) - ENEMY_MISSILE.burst.reach / 2, 0, m.len)});
        }
        else strikes.push(m);
      }
    } else {
      if (Math.hypot(e.wx - e.x, e.wy - e.y) < 10) { // chegou: sorteia outro ponto para vagar, fora da área da base
        // vaga em volta de casa, nunca a partir de onde está: senão, de ponto em ponto, ia parar em qualquer lugar do mapa
        // No máximo 40 sorteios por quadro, como em place(): se a casa estiver tão perto da base que nenhum ponto em volta
        // dela serve, ele fica onde está e tenta de novo no quadro seguinte, em vez de sortear para sempre e travar o jogo.
        for (let i = 0; i < 40; i++) {
          const q = {x: clamp(e.hx + rnd(-400, 400), 0, m.w), y: clamp(e.hy + rnd(-400, 400), 0, m.h)};
          if (!base || dist(q, base) >= keepOut() + 50) { e.wx = q.x; e.wy = q.y; break; }
        }
      }
      // vagando: devagar e com chama menor; voltando para casa: na velocidade normal
      if (approach(e, e.wx, e.wy, e.t.speed * (e.back ? 1 : .4) * dt)) thrust(e, e.t.r, e.t.key, e.t.color, e.back ? 1 : .6);
    }
  }

  // ---------- tiros em voo ----------
  for (let i = shots.length; i--;) {
    const q = shots[i];
    if ((q.delay -= dt) > 0) continue;
    if (q.tgt.hp <= 0 || !q.live && q.src.hp <= 0) { shots.splice(i, 1); continue; } // alvo ou atirador já morreu
    if (!q.live) { // nasce no ponto de fixação, na posição/rotação atual da nave
      const at = mount(q.src, q.r, q.hard);
      q.x = at.x; q.y = at.y; q.h = q.hard[1] * q.r * SCALE + ('h' in q.src ? q.src.h : 0); q.live = true; // P.E.T.: da altura em que ele voa
      events.push({kind: 'shot', x: q.x, y: q.y, h: q.h, c: q.c, mine: q.src === p || pets.includes(q.src as Pet), mod: q.mod});
    }
    let dx = q.tgt.x + (q.off?.x ?? 0) - q.x, dy = q.tgt.y + (q.off?.y ?? 0) - q.y;
    const d = Math.hypot(dx, dy), m = (q.missile ? MISSILE_SPEED : SHOT_SPEED) * dt;
    if (q.lane && d > 1) { // mira num ponto ao lado do alvo, cada vez mais perto dele: a faixa se fecha na chegada
      const side = q.lane * Math.min(1, d / 260);
      const ax = dx - dy / d * side, ay = dy + dx / d * side, al = Math.hypot(ax, ay) || 1;
      dx = ax / al * d; dy = ay / al * d;
    }
    q.a = Math.atan2(dy, dx);
    if (q.missile) { // rastro: sai da cauda do modelo (o centro dele fica na posição do tiro), na altura em que ele voa
      const tail = MISSILE_R * SCALE;
      flame({x: q.x - Math.cos(q.a) * tail, y: q.y - Math.sin(q.a) * tail}, q.a, 1.3, q.c, q.h + 3);
    }
    if (d > m) { q.x += dx / d * m; q.y += dy / d * m; continue; }
    shots.splice(i, 1);
    if (q.off) { float(q, 'Miss', '#9ab'); continue; }
    const tg = q.tgt;
    if (tg === p && p.ghost > 0) { float(p, 'Esquivou', '#9ef', .6); slipped(); continue; } // na esquiva, o tiro atravessa
    float(tg, '-' + q.dmg, q.c);
    if (q.missile) explode(q, 6);
    events.push({kind: 'hit', x: tg.x, y: tg.y, at: {x: q.x, y: q.y, h: q.h}, a: q.a, onPlayer: tg === p, shielded: tg.sh > 0});
    parts.push({x: tg.x + rnd(-8, 8), y: tg.y + rnd(-8, 8), vx: 0, vy: 0, t: .15, life: .15, r: 7, c: q.c}); // faísca do impacto
    if (hit(tg, q.dmg) && 't' in tg) { // inimigo destruído (a morte do jogador é tratada logo abaixo)
      enemies.splice(enemies.indexOf(tg), 1); if (p.target === tg) p.target = null; explode(tg, tg.t.r);
      if (boss && tg.t === boss.def) { // o chefe deixa o espólio dele, e a hora de voltar fica salva com o progresso
        bossAt[world.map] = now + boss.respawn; save.boss = {...save.boss, [world.map]: Date.now() + boss.respawn * 1000};
        drops.push({x: tg.x, y: tg.y, item: BOSS_DROP});
      }
      save.credits += tg.t.reward; earnXp(tg.t.reward, tg.t); progress({kill: tg.t.key}); if (p.auto) progress({use: 'auto'}); persist();
      float(tg, '+' + tg.t.reward + ' cr', '#fd4', 1.5);
    }
  }

  // ---------- mísseis inimigos ----------
  // Primeiro o risco (o início acompanha quem atira; se ele morre, o aviso some), depois o voo reto. Acerta se a nave
  // estiver na linha por onde ele passa neste quadro; a salvo na base, passa sem causar dano.
  for (let i = strikes.length; i--;) {
    const s = strikes[i];
    if (!s.live) {
      if (!enemies.includes(s.src)) { strikes.splice(i, 1); continue; }
      s.x = s.src.x - Math.sin(s.src.a) * (s.side ?? 0); s.y = s.src.y + Math.cos(s.src.a) * (s.side ?? 0);
      if ((s.warn -= dt) > 0) continue;
      s.live = true;
      events.push({kind: 'shot', missile: true, x: s.x, y: s.y, h: 10, c: '#ff5040', mine: false});
      // quem tem followUp, ao soltar o primeiro, já mira o segundo onde o jogador está agora: no lado para onde ele desviou
      if (s.src.t.followUp && !s.second)
        strikes.push({...s, a: Math.atan2(p.y - s.src.y, p.x - s.src.x), warn: ENEMY_MISSILE.followWarn, warn0: ENEMY_MISSILE.followWarn, flown: 0, live: false, second: true});
    }
    if (s.homing && !safe) { // teleguiado: vira para o jogador, no máximo turn por segundo (a curva aberta é o que permite despistá-lo)
      const d = Math.atan2(p.y - s.y, p.x - s.x) - s.a, turn = (s.turn ?? ENEMY_MISSILE.homing.turn) * dt;
      s.a += clamp(Math.atan2(Math.sin(d), Math.cos(d)), -turn, turn);
    }
    const cx = Math.cos(s.a), sy = Math.sin(s.a), step = Math.min(s.speed * dt, s.len - s.flown), x0 = s.x, y0 = s.y;
    s.x += cx * step; s.y += sy * step; s.flown += step;
    flame({x: s.x - cx * 14, y: s.y - sy * 14}, s.a, 2, '#ff7040', 10);
    // distância da nave até o trecho percorrido neste quadro (o de fragmentação passa por ela sem bater; dos fragmentos de
    // uma explosão, só o primeiro que acerta causa dano)
    const touch = !safe && !s.burst && !s.frag?.hit && crosses(x0, y0, s.x - x0, s.y - y0, st.r * SCALE * .7);
    if (touch && p.ghost > 0) { slipped(); s.homing = false; } // na esquiva, o míssil atravessa; o teleguiado perde a trava e segue reto
    if (touch && p.ghost <= 0) {
      strikes.splice(i, 1);
      if (s.frag) s.frag.hit = true;
      events.push({kind: 'hit', x: p.x, y: p.y, at: {x: s.x, y: s.y, h: 10}, a: s.a, onPlayer: true, shielded: p.sh > 0});
      hit(p, s.dmg); float(p, '-' + s.dmg, '#ff5040', 1.3); explode(s, 8);
      continue;
    }
    if (s.flown >= s.len - 1e-6) { // chegou ao fim sem acertar (o teleguiado se apaga com um estalo)
      strikes.splice(i, 1); if (s.homing) explode(s, 5);
      if (s.burst) { // fragmentação: se parte em círculo, a partir do ponto em que parou
        const B = ENEMY_MISSILE.burst, frag = {hit: false};
        explode(s, 12); events.push({kind: 'shot', missile: true, x: s.x, y: s.y, h: 10, c: '#ff5040', mine: false});
        for (let k = 0; k < B.frags; k++)
          strikes.push({src: s.src, a: s.a + k / B.frags * 2 * Math.PI, len: B.reach, warn: 0, warn0: 0, dmg: s.dmg, x: s.x, y: s.y, flown: 0, live: true, speed: B.fragSpeed, frag});
      }
    }
  }

  // ---------- morte do jogador ----------
  // perde todo o minério do porão e volta à base com 1 de casco e o escudo vazio (a base conserta: 20% por segundo)
  if (p.hp <= 0) {
    explode(p, st.r); shots.length = 0; strikes.length = 0;
    const SPAWN = MAPS[HOME].spawn; // renasce sempre na base do mapa inicial, esteja onde estiver
    if (world.map !== HOME) travel(HOME, SPAWN.x, SPAWN.y);
    for (const k of keys(save.cargo)) save.cargo[k] = 0;
    Object.assign(p, {x: SPAWN.x, y: SPAWN.y, tx: SPAWN.x, ty: SPAWN.y, hp: 1, sh: 0, target: null, firing: false, extra: [], launch: null, mis: [], mleft: true, mining: null, beam: false, lastHit: -99, lastShot: -99, fight: 0, fixAt: -99, fixing: false, ghost: 0, flare: false, dodge: false, dash: {t: -1, x: 0, y: 0, side: 1}});
    for (const q of pets) q.hp = 0;
    p.deaths++; // input.ts usa isso para soltar o botão do mouse
    persist(); // a posição salva passa a ser a da base: recarregar a página não devolve a nave ao lugar onde morreu
    enemies.forEach(calm);
    float(p, 'Nave destruída: o minério do porão se perdeu', '#fff', 3);
  }

  const cur = map(), cb = cur.boss; // de novo: a morte pode ter levado a nave de volta ao mapa inicial
  let alive = !!cb && enemies.some(e => e.t === cb.def);
  if (cb && !alive && now >= (bossAt[world.map] ?? 0)) { enemies.push(born(cb.def, cb.x, cb.y)); alive = true; }
  if (!seeded) for (const d of cur.npcs ?? []) { // NPCs: começam na primeira parada, apontando para a segunda
    const [a, b] = d.route; npcs.push({id: d.id, x: a.x, y: a.y, a: Math.atan2(b.y - a.y, b.x - a.x), next: 1});
  }
  if (!seeded) for (const g of cur.guards ?? []) { const e = born(g.def, g.x, g.y); guards.add(e); enemies.push(e); } // guardas: só ao povoar o mapa
  quotas(cur).forEach((want, i) => { // os comuns: cada tipo completa a cota dele, na faixa dele (os guardas não contam)
    for (let have = enemies.filter(e => e.t === cur.enemies[i] && !guards.has(e)).length; have < want; have++) enemies.push(spawn(i, seeded));
  });
  while (rocks.length < cur.asteroids) rocks.push(rock0(seeded));
  seeded = true;
  tickHappening();
  for (let i = parts.length; i--;) { const q = parts[i]; q.x += q.vx * dt; q.y += q.vy * dt; if ((q.t -= dt) <= 0) parts.splice(i, 1); }
  for (let i = texts.length; i--;) { texts[i].y -= 30 * dt; if ((texts[i].t -= dt) <= 0) texts.splice(i, 1); }
}
