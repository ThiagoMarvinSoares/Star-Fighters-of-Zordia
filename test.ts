// Teste das regras do jogo, sem navegador: `npm test`. Só usa a simulação (sim.ts), nunca o desenho.
import assert from 'node:assert/strict';
import { ENEMY_MISSILE, BOSS_DROP, PICKUP_R, SHIPS, SHIP_XP, MAX_LEVEL, WEAK_XP, xpShare, MODS, ORES, ENEMIES, START, CLEAR, LEASH, COMBAT, REPAIR_DELAY, ACCURACY, MISSILE_CD, MISSILE_CHARGES, MINE_RANGE, PORTAL_R, BOSS, MAPS, HOME, DRONE_ELITE, FERRAO, FURIA, FLEET, NPCS, FURIA_PATROL, PET, PET_LEVELS, HAPPENINGS, SWARM, FLARE, DODGE } from './src/game/data.ts';
import type { EnemyKey, MapDef, MapKey, ModKey, ModType, ShipKey } from './src/game/data.ts';
import { npcs, parseSave, persist, world, best, drops, strikes, rocks, cargoUsed, cargoValue, sellOre, sellCargo, atBase, save, trim, stats, p, enemies, shots, parts, events, buyMod, sellMod, equip, unequip, useShip, autoEquip, texts, pets, levelOf, petAt, petXp, shipXp, earnXp, shipLevel, shipLevelOf, hull, renamePet, petLabel, PET_NAME } from './src/game/state.ts';
import type { Enemy, Strike } from './src/game/state.ts';
import { HARD, ENGINES, SCALE, PET_GUNS, mount } from './src/game/models.ts';
import { FURIA_TALKS } from './src/game/missions.ts';
import type { Line } from './src/game/missions.ts';
import { update, hit, explode, keepOut, travel, gate as guard, go, resume, guards, solid, happen, happening, news, calls, canMineRare } from './src/game/sim.ts';
import { journal, pin, MISSIONS, PLACES, mission, needsTalk, questNow, questGoal, questTarget, questRadio, progress, talkNow, talkDone, arrive, fieldTalk, fieldTalkNow, scenery, cue, replay, talkFor, questPlace, board, questCards, questOffers, NAMES } from './src/game/missions.ts';
import { keys, seed } from './src/game/util.ts';
import * as THREE from 'three';
import { TILT, COSV, minimap, toWorld, onScreen } from './src/view/camera.ts';
import { view, mouse } from './src/game/state.ts';
import { aimCamera, shipObject, modelObject, pose, adopt, parseModel, install, hasModel } from './src/view/ships3d.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { ACTIONS, keysOf, pressed, rebind, resetKeys, keyText, withKeys } from './src/ui/keys.ts';

// Sorteios fixos: o mesmo roteiro dá sempre o mesmo resultado. Para procurar casos raros, rode com outra semente:
//   SEED=7 node test.ts
seed(+(process.env.SEED ?? 20261113));

// o mapa inicial e os números dele que os testes usam
const M = MAPS[HOME], BASE = M.base!, W = M.w, POPULATION = M.population + (M.guards?.length ?? 0), KEEP_OUT = BASE.r + 250; // inimigos no mapa: os comuns e os guardas
// os Dreadnoughts e o Leviatã ficam nas Rotas Silenciosas: os blocos que lutam com eles vão até lá e voltam
const S = MAPS.silent, BOSS_AT = S.boss!, BOSS_RESPAWN = S.boss!.respawn;
assert.equal(keepOut(), KEEP_OUT);
happening.next = Infinity; // os eventos do setor (sorteados com o tempo) só rodam no bloco deles, para não mexer nas contagens dos outros
const frames = (n: number) => { for (let i = 0; i < n; i++) update(.016); };
const mine = () => shots.filter(q => q.src === p);
const nearest = (key: EnemyKey) => enemies.filter(e => e.t.key === key).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
const park = (e: Enemy, d: number) => { p.x = p.tx = e.x + d; p.y = p.ty = e.y; };
/** muda um inimigo de lugar, com casa e tudo (senão ele se acharia longe de casa e voltaria) */
const put = (e: Enemy, x: number, y: number) => { e.x = e.wx = e.hx = x; e.y = e.wy = e.hy = y; e.back = false; };
// Começo de cada bloco que roda a simulação: o jogador volta a um estado conhecido (parado onde está, inteiro, sem
// alvo, armas e feixe desligados) e somem tiros, partículas e perseguições deixados pelo bloco anterior.
const toSilent = () => { travel('silent', S.spawn.x, S.spawn.y); frames(1); };
const toHome = () => { travel(HOME, BASE.x, BASE.y); frames(1); p.hp = stats().maxHp; p.sh = stats().maxSh; };
const reset = () => {
  Object.assign(p, {tx: p.x, ty: p.y, target: null, firing: false, auto: false, launch: null, multi: false, extra: [], mining: null, beam: false, cd: 0, mis: [], mleft: true, hp: stats().maxHp, sh: stats().maxSh, lastHit: -99, lastShot: -99, fight: 0});
  shots.length = 0; parts.length = 0; strikes.length = 0;
  for (const e of enemies) e.hostile = false;
};

// escudo absorve primeiro
{ const e = {hp: 100, sh: 50, lastHit: 0}; assert(!hit(e, 80) && e.sh === 0 && e.hp === 70 && hit(e, 70)); }

// limites de slot por tipo e um ponto de fixação por slot de arma
assert.deepEqual(trim(['L1', 'L1', 'L1', 'L1', 'S1', 'S1', 'E1', 'A1', 'A2', 'zz', 'toString', 7], SHIPS.astraeus.levels[0].slots), ['L1', 'L1', 'L1', 'S1', 'E1', 'A1']);
for (const k of FLEET) assert.equal(HARD[k].length >= SHIPS[k].levels[MAX_LEVEL - 1].slots.laser, true, `${k}: um ponto de fixação por slot de arma, até o último nível`);

// níveis das naves: 20, com a experiência subindo; a cada nível nada diminui, e na nave de ataque cada nível destrava
// algo (um slot, ou ao menos casco e velocidade). Só a nave de ataque leva chip e mira.
{
  assert(SHIP_XP.length === 20 && SHIP_XP[0] === 0 && SHIP_XP.every((x, i) => !i || x > SHIP_XP[i - 1]));
  for (const k of FLEET) {
    const L = SHIPS[k].levels;
    assert.equal(L.length, MAX_LEVEL, k);
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i];
      assert(b.hp >= a.hp && b.speed >= a.speed && b.cargo >= a.cargo && keys(a.slots).every(t => b.slots[t] >= a.slots[t]), `${k} nível ${i + 1}: nada diminui`);
      if (k === 'astraeus') assert(keys(a.slots).some(t => b.slots[t] > a.slots[t]) || (b.hp > a.hp && b.speed > a.speed), `astraeus nível ${i + 1}: destrava algo`);
    }
  }
  assert(SHIPS.astraeus.levels.every(l => l.slots.chip === 1 && l.slots.aim === 1), 'um chip por vez na nave de ataque: Multialvo ou Dano');
  for (const k of ['cruiser', 'northstar'] as const) assert(SHIPS[k].levels.every(l => !l.slots.chip && !l.slots.aim), `${k}: sem chip e sem mira`);
  // a de defesa tem mais casco e escudo; a de mineração, mais porão e mineradores
  const top = (k: ShipKey) => SHIPS[k].levels[MAX_LEVEL - 1];
  assert(top('cruiser').hp > top('astraeus').hp && top('cruiser').slots.shield > top('astraeus').slots.shield, 'Cruiser: o tanque');
  assert(top('northstar').cargo > top('cruiser').cargo && top('northstar').slots.mining > top('astraeus').slots.mining, 'Northstar: a mineradora');
  assert(top('astraeus').slots.laser > top('cruiser').slots.laser && top('astraeus').slots.laser > top('northstar').slots.laser, 'Astraeus: o ataque');
  assert.deepEqual([0, 1999, 2000, 1e9].map(shipLevelOf), [0, 0, 1, MAX_LEVEL - 1]);
}

// inimigo fraco para o nível da nave rende menos experiência a ela (pouco, e com piso), sem mexer nos créditos nem no P.E.T.
{
  const drone = ENEMIES[0], prime = ENEMIES.at(-1)!;
  assert.deepEqual([1, 4, 5, 10, 14, 20].map(l => +xpShare(drone, l).toFixed(2)), [1, 1, .95, .7, WEAK_XP.min, WEAK_XP.min]);
  assert.equal(xpShare(prime, 20), 1, 'o Dreadnought Prime rende tudo até o nível 20');
  assert.equal(xpShare(BOSS, 20), 1, 'chefe nunca é fraco');
  assert(ENEMIES.every((e, i) => e.lv !== undefined && (!i || e.lv > ENEMIES[i - 1].lv!)), 'todo inimigo comum tem nível, crescendo com a força');
  const keep = {xp: {...save.xp}, mods: [...save.mods], petInfo: save.petInfo};
  save.xp = {astraeus: SHIP_XP[13]}; save.mods = ['P1']; save.petInfo = {mods: [{xp: 0, name: ''}], inv: []}; // nível 14, um P.E.T.
  earnXp(drone.reward, drone);
  assert.deepEqual([save.xp.astraeus, save.petInfo.mods[0].xp], [SHIP_XP[13] + drone.reward * WEAK_XP.min, drone.reward], 'a nave ganha metade; o P.E.T., tudo');
  earnXp(1000); assert.equal(save.xp.astraeus, SHIP_XP[13] + drone.reward * WEAK_XP.min + 1000, 'missão rende tudo');
  Object.assign(save, keep); if (!keep.petInfo) delete save.petInfo;
}

// cor da chama e da aura: a do melhor módulo do tipo; sem módulo, o azul padrão
{
  const keep = [...save.mods];
  assert.equal(stats().flame, '#66ccff');
  save.mods.push('E1'); assert.equal(stats().flame, '#f0902a');
  save.mods.push('E2'); assert.equal(stats().flame, '#35c8f5');
  assert.equal(stats().aura, '#35c8f5');
  save.mods.length = 0; save.mods.push(...keep);
}

// hangar: comprar, guardar, equipar, desequipar e vender
{
  const docked = () => save.docked; // (lido por função: o compilador acha que o delete abaixo o deixa sempre vazio)
  // as regras de troca, para quando as outras forem liberadas: destrava só enquanto f roda, mesmo se uma asserção falhar
  const unlocked = (f: () => void) => { try { SHIPS.cruiser.soon = SHIPS.northstar.soon = false; f(); } finally { SHIPS.cruiser.soon = SHIPS.northstar.soon = true; } };
  const count4 = () => save.mods.filter(k => MODS[k].type === 'laser').length === 4;
  const keep = {credits: save.credits, ship: save.ship, xp: {...save.xp}, mods: [...save.mods], inv: [...save.inv], docked: save.docked};
  Object.assign(save, {credits: 10000, ship: 'astraeus', xp: {}, mods: ['L1', 'L1', 'L1', 'S1'], inv: ['L1']}); delete save.docked; // nível 1: armas cheias (3/3)
  // fora da zona segura nada é permitido, e nada muda
  p.x = BASE.x + BASE.r + 50; p.y = BASE.y;
  assert(!atBase() && !buyMod('E1') && !sellMod('inv', 0) && !unequip(0) && !equip(0) && !useShip('cruiser'));
  assert.deepEqual([save.credits, save.mods.length, save.inv.length, save.ship], [10000, 4, 1, 'astraeus']);
  p.x = BASE.x; p.y = BASE.y; save.inv.length = 0; // na base
  let c = 10000 - MODS.E1.cost;
  assert(buyMod('E1') && save.mods.includes('E1') && save.credits === c);     // slot de motor livre: vai para a nave
  assert(buyMod('L2') && save.inv.join() === 'L2' && save.mods.length === 5); // armas cheias: vai para o inventário
  assert(!equip(0));                                                          // sem slot de arma livre
  assert(unequip(0) && save.inv.join() === 'L2,L1' && save.mods.join() === 'L1,L1,S1,E1');
  assert(equip(0) && save.mods.join() === 'L1,L1,S1,E1,L2' && save.inv.join() === 'L1');
  c += -MODS.L2.cost + MODS.L1.cost / 2;
  assert(sellMod('inv', 0) && !save.inv.length && save.credits === c);
  assert(sellMod('mods', 2) && stats().maxSh === 0 && !sellMod('inv', 5));
  save.credits = 100; assert(!buyMod('L1') && save.credits === 100); // sem créditos nada muda
  // naves: as três liberadas; cada uma com o seu equipamento e o seu inventário. Trocar guarda os da nave que estava em
  // uso, e a nave nova vem com os dela (na primeira vez, com o kit inicial)
  const worn = [...save.mods];
  save.inv = ['L2'];
  assert(!useShip('astraeus'), 'já está em uso');
  assert(!useShip('cruiser') && !useShip('northstar') && save.ship === 'astraeus', 'por enquanto só a Astraeus está liberada');
  unlocked(() => {
    assert(useShip('cruiser') && (save.ship as ShipKey) === 'cruiser' && save.mods.join() === START.mods.join() && !save.inv.length, 'o Cruiser vem com o kit inicial');
  assert.deepEqual(docked()?.astraeus, {mods: worn, inv: ['L2']}, 'o equipamento da Astraeus fica guardado com ela');
  assert(stats().maxHp === SHIPS.cruiser.levels[0].hp && p.hp === stats().maxHp, 'sai com o Cruiser inteiro');
  save.credits = 1000; assert(buyMod('S1') && save.mods.filter(k => k === 'S1').length === 2, 'segundo slot de escudo do Cruiser');
  assert(useShip('northstar') && useShip('astraeus') && save.mods.join() === worn.join() && save.inv.join() === 'L2', 'a Astraeus volta com o que era dela');
  });
  assert(docked()?.cruiser?.mods.filter(k => k === 'S1').length === 2 && docked()?.northstar, 'e o Cruiser e a Northstar guardam os seus');
  // nível: a experiência vai só para a nave em uso; o nível novo já traz os slots e o casco
  save.mods = ['L1', 'L1', 'L1']; save.inv = ['L1']; save.xp = {};
  assert(!equip(0), 'níveis 1 e 2: três armas');
  shipXp(SHIP_XP[2] - 1); assert.equal(shipLevel(), 1);
  const hp1 = stats().maxHp; shipXp(1);
  assert(shipLevel() === 2 && stats().maxHp > hp1 && texts.at(-1)!.s.includes('nível 3'), 'subiu para o nível 3 e avisou');
  assert(equip(0) && count4(), 'nível 3: a quarta arma');
  assert(!save.xp.cruiser && !save.xp.northstar, 'as outras naves não ganham nada');
  earnXp(100); assert.equal(save.xp.astraeus, SHIP_XP[2] + 100, 'inimigo e missão dão experiência à nave');
  // equipar o melhor: do mais caro para o mais barato até encher os slots; o Robô Básico perde para o Mk2 (mesmo com val
  // maior), e entre P.E.T.s iguais fica o de mais experiência, com a ficha junto
  const pets0 = save.petInfo;
  Object.assign(save, {ship: 'astraeus', xp: {astraeus: SHIP_XP[4]}, mods: ['R0', 'L1'], inv: ['L3', 'P1', 'L1', 'R2', 'P1', 'L2'], petInfo: {mods: [], inv: [{xp: 5, name: 'Novo'}, {xp: 900, name: 'Veterano'}]}});
  p.x = BASE.x + BASE.r + 50; assert(!autoEquip()); p.x = BASE.x;
  assert(autoEquip() && save.mods.join() === 'L3,R2,P1,L2,L1,L1' && save.inv.join() === 'P1,R0');
  assert(petAt('mods', 2)?.name === 'Veterano' && petAt('inv', 0)?.name === 'Novo', 'a ficha do P.E.T. vai junto');
  assert(!autoEquip(), 'já está no melhor: não muda nada');
  save.petInfo = pets0;
  Object.assign(save, keep); if (!keep.docked) delete save.docked;
}

// Economia: a progressão não pode travar. Um jogador na nave de ataque, que sempre caça o inimigo mais rentável que
// aguenta e compra a melhoria que mais aumenta a renda por crédito, entre as que consegue pagar em até 8 minutos, sempre
// tem algo a caminho: uma dessas compras ou o próximo nível da nave (que traz slots novos). Nunca passa 10 minutos sem
// nenhum dos dois, e a 1ª compra é imediata. A experiência é a renda (1 por crédito). Os níveis saem em poucos minutos
// no começo e cada vez mais devagar (sempre entre 2 e 10 minutos), e o 20 chega entre 90 e 140 minutos de jogo.
{
  type Kit = Record<ModType, ModKey[]> & { lv: number };
  const A = SHIPS.astraeus.levels, sum = (l: ModKey[]) => l.reduce((a, m) => a + MODS[m].val, 0);
  let prey = ENEMIES[0]; // o inimigo caçado na última conta de income (a experiência dele depende do nível da nave)
  const income = (k: Kit) => { // créditos por minuto (o P.E.T. soma uma parte do dano dos lasers)
    const dps = (sum(k.laser) * (1 + sum(k.pet) / 100) + sum(k.missile) / MISSILE_CD) * Math.min(1, ACCURACY + sum(k.aim) / 100), sh = sum(k.shield), hp = A[k.lv].hp, spd = A[k.lv].speed + sum(k.engine);
    const per = ENEMIES.map(e => {
      const fight = (e.hp + e.sh) / dps, taken = e.dmg / 1.3 * fight;
      if (taken > sh + .35 * hp) return 0; // não aguenta caçar esse em sequência
      return e.reward / (fight + 10 * 260 / spd + (sh ? 5 + taken / sh * 12 : 8)) * 60; // luta + viagem + regenerar o escudo
    });
    prey = ENEMIES[per.indexOf(Math.max(...per))];
    return Math.max(0, ...per);
  };
  const options = (k: Kit) => { // [custo líquido, kit resultante]
    const out: [number, Kit][] = [];
    for (const m of keys(MODS).filter(k => !MODS[k].drop)) { // itens de espólio não se compram
      const t = MODS[m].type, cur = k[t];
      if (cur.length < A[k.lv].slots[t]) out.push([MODS[m].cost, {...k, [t]: [...cur, m]}]);
      else {
        const worst = [...cur].sort((a, b) => MODS[a].val - MODS[b].val)[0];
        if (worst && MODS[worst].val < MODS[m].val) { const l = [...cur]; l.splice(l.indexOf(worst), 1, m); out.push([MODS[m].cost - MODS[worst].cost / 2, {...k, [t]: l}]); }
      }
    }
    return out;
  };
  const byType = (t: ModType) => START.mods.filter(m => MODS[m].type === t);
  let kit = {lv: 0, ...Object.fromEntries(keys(A[0].slots).map(t => [t, byType(t)]))} as Kit;
  let bank: number = START.credits, xp = 0, time = 0, last = 0, worst = 0, n = 0;
  const lvAt = [0]; // minuto em que chegou a cada nível
  for (;;) {
    const inc = income(kit), opts = options(kit), ehp = (k: Kit) => A[k.lv].hp + sum(k.shield);
    const waitFor = (cost: number) => Math.max(0, cost - bank) / inc;
    opts.sort((a, b) => (income(b[1]) - inc) / b[0] - (income(a[1]) - inc) / a[0] || (ehp(b[1]) - ehp(a[1])) / b[0] - (ehp(a[1]) - ehp(kit)) / a[0] || a[0] - b[0]);
    // a 1ª compra é a melhor entre as que os créditos iniciais já pagam (ninguém começa o jogo esperando)
    const buy = (n === 0 ? opts.find(o => waitFor(o[0]) === 0) : undefined) ?? opts.find(o => waitFor(o[0]) < 8) ?? opts[0];
    income(kit); const xpRate = inc * xpShare(prey, kit.lv + 1); // experiência por minuto: a do inimigo caçado, já com a redução de fraco
    assert(xpShare(prey, kit.lv + 1) === 1, `nível ${kit.lv + 1}: o melhor inimigo para caçar (${prey.name}) não pode contar como fraco`);
    const toLevel = kit.lv + 1 < MAX_LEVEL ? (SHIP_XP[kit.lv + 1] - xp) / xpRate : Infinity;
    if (!buy && toLevel === Infinity) break; // tudo no máximo
    if (n === 0) assert(buy && waitFor(buy[0]) === 0, 'a primeira compra tem de caber nos créditos iniciais');
    const dt = Math.min(buy ? waitFor(buy[0]) : Infinity, toLevel);
    time += dt; bank += dt * inc; xp += dt * xpRate; worst = Math.max(worst, time - last); last = time;
    if (dt === toLevel) { kit = {...kit, lv: kit.lv + 1}; lvAt.push(time); }
    else { bank -= buy![0]; kit = {...buy![1], lv: kit.lv}; n++; }
  }
  const gaps = lvAt.slice(1).map((t, i) => t - lvAt[i]);
  assert(n > 30 && worst < 10, `maior espera sem compra nem nível: ${worst.toFixed(1)} min em ${n} compras`);
  assert(lvAt.length === MAX_LEVEL && lvAt[MAX_LEVEL - 1] > 90 && lvAt[MAX_LEVEL - 1] < 140, `nível 20 aos ${lvAt.at(-1)!.toFixed(0)} min`);
  assert(gaps.every(g => g > 2 && g < 10) && gaps[0] < 5 && gaps.at(-1)! > 1.5 * gaps[0], `minutos entre níveis: ${gaps.map(g => g.toFixed(1)).join(' ')}`);
  for (let i = 1; i < ENEMIES.length; i++) assert(ENEMIES[i].reward > ENEMIES[i - 1].reward * 1.5 && ENEMIES[i].reward < ENEMIES[i - 1].reward * 3, ENEMIES[i].name);
}

// o mundo roda sem NaN
frames(300);
assert.equal(enemies.length, POPULATION); // sem chefe no mapa inicial
assert(Number.isFinite(p.x) && Number.isFinite(p.hp));

// voar até um Drone e matar rende a recompensa dele
{
  reset();
  const c0 = save.credits, prey = nearest('drone');
  p.firing = true; p.target = prey;
  for (let i = 0; i < 20000 && save.credits === c0; i++) { p.target ??= prey; p.tx = prey.x; p.ty = prey.y; update(.016); }
  assert.equal(save.credits, c0 + prey.t.reward);
}

// uma salva = um tiro por laser, cada um de um ponto de fixação diferente, e eles acertam
{
  reset();
  const e = nearest('raider'), lasers = save.mods.filter(m => m[0] === 'L').length, hp0 = e.hp + e.sh;
  park(e, 150); p.target = e; p.firing = true;
  frames(1);
  assert.equal(mine().length, lasers);
  assert.equal(new Set(mine().map(q => q.hard)).size, lasers);
  // a simulação registra tiro e impacto como eventos (é o que o áudio toca), e eles valem por um quadro
  const seen = new Set<string>();
  for (let i = 0; i < 600 && !(seen.has('shottrue') && seen.has('hit')); i++) { p.target = e; update(.016); for (const ev of events) if (ev.kind !== 'hit' || !ev.onPlayer) seen.add(ev.kind + (ev.kind === 'shot' ? ev.mine : '')); } // várias salvas: tiros podem errar; só vale acerto no inimigo
  assert(seen.has('shottrue') && seen.has('hit'));
  frames(1); p.cd = 0; frames(1); // nova salva: o tiro registra qual laser disparou (é o que escolhe o som)
  for (let i = 0; i < 70 && !events.some(ev => ev.kind === 'shot' && ev.mine); i++) frames(1);
  assert(events.some(ev => ev.kind === 'shot' && ev.mine && ev.mod === 'L1'));
  assert(e.hp + e.sh < hp0);
}

// P.E.T.s: um por P.E.T. equipado, atrás da nave, acima dela e lado a lado; cada um atira junto com cada salva, no
// mesmo alvo, com a parte dele do dano da nave
{
  reset();
  const keep = [...save.mods], e = nearest('raider');
  const xp0 = save.petInfo; delete save.petInfo;
  save.mods.push('P1', 'P1'); const st = stats();
  park(e, 150); frames(1);
  assert.equal(pets.length, 2);
  const c = Math.cos(p.a), s = Math.sin(p.a), at = pets.map(q => ({back: (q.x - p.x) * c + (q.y - p.y) * s, side: -(q.x - p.x) * s + (q.y - p.y) * c}));
  // dois: um de cada lado, fora do casco, quase na altura da nave, e acima dela
  for (const [i, q] of pets.entries()) assert(q.hp && q.h > 0 && Math.abs(at[i].side) > (st.r + PET.r) * SCALE && Math.abs(at[i].back) < (st.r + PET.r) * SCALE, `dos lados e acima: ${JSON.stringify(at[i])}`);
  assert(Math.abs(at[0].side + at[1].side) < 1, `um de cada lado: ${at[0].side} ${at[1].side}`);
  p.target = e; p.firing = true; p.cd = 0; frames(1);
  const volley = (lvs: number[]) => { // os tiros dos P.E.T.s numa salva, cada um com o dano do nível dele
    pets.forEach((q, j) => {
      const L = PET_LEVELS[lvs[j]], ours = shots.filter(x => x.src === q), guns = PET_GUNS[L.model], each = st.dmg * L.dmg / 100 / guns.length;
      assert.equal(ours.length, guns.length, 'um tiro por cano');
      for (const x of ours) assert(x.tgt === e && Math.abs(x.dmg - each) <= each * .16 + 1, `dano ${x.dmg}`);
    });
  };
  volley([0, 0]);
  // cada um sobe de nível com a experiência dele (recompensa de quem é destruído, pagamento das missões, para todos os
  // equipados): um P.E.T. novo começa no nível 1 ao lado de um veterano
  save.petInfo = {mods: [{xp: PET_LEVELS[3].xp - 10, name: 'Faísca'}, {xp: 0, name: ''}], inv: []};
  const n0 = texts.length;
  petXp(10); assert.deepEqual([levelOf(petAt('mods', save.mods.indexOf('P1'))!.xp), levelOf(save.petInfo.mods[1].xp)], [3, 0]);
  assert(texts.slice(n0).some(x => x.s === 'Faísca subiu para o nível 4!'), 'o aviso usa o nome do P.E.T.');
  shots.length = 0; p.cd = 0; frames(1); volley([3, 0]);
  const [first] = pets;
  save.mods.splice(0, save.mods.length, ...keep); frames(1);
  assert(!pets.length && !first.hp, 'sem P.E.T. equipado, nada voa');
  const before = JSON.stringify(save.petInfo!.mods); petXp(1e9); assert.equal(JSON.stringify(save.petInfo!.mods), before, 'sem P.E.T. equipado, ninguém ganha experiência');
  if (xp0 === undefined) delete save.petInfo; else save.petInfo = xp0;
  p.firing = false; shots.length = 0;
}
// formação: um P.E.T. fica logo atrás da nave; três, em triângulo: um atrás e dois dos lados. Andando em linha reta,
// vão junto, sem atraso
{
  reset();
  const keep = [...save.mods], xp0 = save.petInfo;
  save.mods.push('P1', 'P1', 'P1'); p.tx = p.x + 3000; p.ty = p.y; frames(30); // já virada e andando para a direita
  const rel = () => pets.map(q => { const dx = q.x - p.x, dy = q.y - p.y; return {back: -(dx * Math.cos(p.a) + dy * Math.sin(p.a)), side: -dx * Math.sin(p.a) + dy * Math.cos(p.a)}; });
  const hull = (stats().r + PET.r) * SCALE, [tail, l, r] = rel();
  assert(Math.abs(tail.side) < 1e-6 && tail.back > hull && Math.abs(l.back - r.back) < 1e-6 && l.back < tail.back - hull
         && Math.abs(l.side + r.side) < 1e-6 && r.side > hull, `triângulo: ${JSON.stringify(rel())}`);
  // quatro: em arco em volta da traseira, simétrico: dois dos lados e dois atrás, lado a lado, e ninguém em fila
  save.mods.push('P1'); frames(1);
  const four = rel().map(o => [+o.back.toFixed(3), +o.side.toFixed(3)]).sort((a, b) => a[1] - b[1]);
  assert(four.length === 4 && four.every((o, i) => Math.abs(o[0] - four[3 - i][0]) < 1e-6 && Math.abs(o[1] + four[3 - i][1]) < 1e-6)
         && four[1][0] > four[0][0] && Math.abs(four[1][1]) > 1, `quatro em arco: ${JSON.stringify(four)}`);
  save.mods.pop(); frames(1);
  save.mods.splice(save.mods.length - 2, 2); frames(1);
  const [one] = rel(); assert(Math.abs(one.side) < 1e-6 && one.back > hull, `um, logo atrás: ${JSON.stringify(one)}`);
  save.mods.push('P1', 'P1'); frames(1);
  const before = JSON.stringify(rel().map(o => [o.back.toFixed(3), o.side.toFixed(3)])), x0 = p.x;
  frames(10);
  assert(p.x > x0 + 30 && JSON.stringify(rel().map(o => [o.back.toFixed(3), o.side.toFixed(3)])) === before, 'em linha reta, a formação não fica para trás');
  save.mods.splice(0, save.mods.length, ...keep); if (xp0) save.petInfo = xp0; else delete save.petInfo; frames(1);
}
// a experiência acompanha cada P.E.T.: ao desequipar, equipar, trocar de nave e no progresso salvo
{
  const keep = {ship: save.ship, xp: {...save.xp}, mods: [...save.mods], inv: [...save.inv], petInfo: save.petInfo, docked: save.docked};
  p.x = BASE.x; p.y = BASE.y; frames(1);
  save.ship = 'astraeus'; save.xp = {astraeus: SHIP_XP[10]}; save.mods = ['L1', 'P1', 'P1']; save.inv = ['P1', 'S1']; delete save.docked; // nível 11: 2 P.E.T.s
  save.petInfo = {mods: [{xp: 100, name: 'A'}, {xp: 200, name: 'B'}], inv: [{xp: 300, name: 'C'}]};
  const xpAt = (from: 'mods' | 'inv', i: number) => petAt(from, i)!.xp;
  const all = () => [...save.mods.flatMap((k, i) => k === 'P1' ? [xpAt('mods', i)] : []), ...save.inv.flatMap((k, i) => k === 'P1' ? [xpAt('inv', i)] : [])];
  assert(unequip(1)); assert.deepEqual(all(), [200, 300, 100], 'o desequipado vai para o fim do inventário com a experiência dele');
  assert(equip(save.inv.indexOf('P1'))); assert.deepEqual(all(), [200, 300, 100]);
  assert.deepEqual([xpAt('mods', 1), xpAt('mods', 2)], [200, 300]);
  assert.deepEqual([petAt('mods', 1)!.name, petAt('mods', 2)!.name], ['B', 'C'], 'o nome vai junto com a experiência');
  // nome: só em P.E.T.s; sem caracteres de controle, com espaço nas pontas cortado e no máximo PET_NAME letras; vazio volta a "P.E.T."
  assert(!renamePet('mods', 0, 'x'), 'um laser não tem nome');
  assert(renamePet('mods', 2, '  Faís\nca  ')); assert.equal(petAt('mods', 2)!.name, 'Faísca');
  renamePet('mods', 2, 'x'.repeat(40)); assert.equal(petAt('mods', 2)!.name.length, PET_NAME);
  renamePet('mods', 2, '   '); assert.equal(petLabel(petAt('mods', 2)!), 'P.E.T.');
  renamePet('mods', 2, 'C');
  assert(sellMod('mods', 1)); assert.deepEqual(all(), [300, 100], 'vendido, leva a experiência embora');
  // trocar de nave: os P.E.T.s ficam guardados com a nave deles, com a ficha, e voltam com ela
  try { SHIPS.cruiser.soon = false; assert(useShip('cruiser') && !save.petInfo && useShip('astraeus')); } finally { SHIPS.cruiser.soon = true; } assert.deepEqual(all(), [300, 100]);
  // progresso salvo de antes das três naves, numa Corvette (vira a nave de ataque no nível 5: 1 slot) com 2 P.E.T.s equipados: o que sobra vai para o inventário com a experiência dele
  // (o nome que chega do progresso salvo passa pela mesma limpeza)
  const got = parseSave({credits: 0, ship: 'corvette', mods: ['P1', 'L1', 'P1'], inv: ['P1'],
                         petInfo: {mods: [{xp: 5, name: 'Um'}, {xp: 7, name: 'Dois\u0007'}], inv: [{xp: 9, name: 42}]}})!;
  assert.deepEqual([got.mods, got.inv, got.petInfo], [['P1', 'L1'], ['P1', 'P1'], {mods: [{xp: 5, name: 'Um'}], inv: [{xp: 9, name: ''}, {xp: 7, name: 'Dois'}]}]);
  Object.assign(save, keep); if (!keep.petInfo) delete save.petInfo; if (!keep.docked) delete save.docked;
}
// slots de P.E.T. na nave de ataque: nenhum no começo, o primeiro no nível 5 e quatro no fim
assert.deepEqual([1, 4, 5, 20].map(n => SHIPS.astraeus.levels[n - 1].slots.pet), [0, 0, 1, 4]);
// todo P.E.T. tem os pontos de tiro do modelo dele
for (const l of PET_LEVELS) assert(PET_GUNS[l.model]?.length, l.model);
assert.deepEqual(keys(MODS).filter(k => MODS[k].type === 'pet'), ['P1'], 'só se compra o P.E.T. do nível 1');

// precisão: sem mira, cerca de 75% dos tiros acertam; com a Mira Mk3, todos. Tiro que erra não causa dano
{
  reset();
  const keep = [...save.mods], e = nearest('drone');
  const rate = () => { // fração de acertos em ~200 tiros contra um alvo que não morre
    let fired = 0, hits = 0;
    shots.length = 0; p.firing = true;
    for (let i = 0; i < 7000; i++) {
      e.hp = p.hp = 1e9; park(e, 150); p.target = e;
      update(.016);
      for (const ev of events) { if (ev.kind === 'shot' && ev.mine) fired++; if (ev.kind === 'hit' && !ev.onPlayer) hits++; }
    }
    assert(fired > 150, `só ${fired} tiros`);
    return hits / fired;
  };
  assert.equal(stats().acc, ACCURACY);
  const base = rate();
  assert(Math.abs(base - ACCURACY) < .15, `sem mira: ${base}`);
  save.mods.push('A3'); assert.equal(stats().acc, ACCURACY + MODS.A3.val / 100);
  const aimed = rate();
  assert.equal(aimed, 1, 'a Mira Mk3 acerta sempre');
  save.mods.length = 0; save.mods.push(...keep);
  e.hp = e.t.hp; p.hp = stats().maxHp; p.firing = false; p.target = null; shots.length = 0;
}

// mísseis: cada módulo equipado é uma casa com 2 cargas só dele; um aperto lança uma, contra o alvo travado, alternando
// esquerda e direita; a recarga devolve uma carga por vez; causam o dano cheio quando acertam e erram como os lasers
{
  reset();
  const keep = [...save.mods], e = nearest('raider'), flying = () => shots.filter(q => q.missile);
  const wait = (n: number) => { for (let i = 0; i < n; i++) { park(e, 560); p.target = e; p.hp = 1e9; update(.016); } }; // de longe: os mísseis ficam mais de 1 s no ar
  const press = (slot = 0) => { p.launch = slot; wait(1); }; // slot = qual dos mísseis equipados
  e.hp = 1e9; e.sh = e.t.sh; p.target = e;
  press();
  assert(!flying().length && p.launch === null && !p.mis.length, 'sem míssil equipado não lança');
  save.mods.push('M1', 'A3'); assert.equal(best('missile'), 'M1'); assert.equal(best('laser'), 'L1'); // a Mira Mk3 garante o acerto
  const tot0 = e.hp + e.sh;
  press();
  assert.deepEqual([flying().length, p.mis[0].n], [1, 1], 'um aperto, uma carga');
  press();
  assert.deepEqual([flying().length, p.mis[0].n], [2, 0], 'segunda carga');
  assert(Math.abs(p.mis[0].t - MISSILE_CD) < .05, 'usada a última carga, a espera é a recarga inteira, não o que sobrava da primeira');
  { const [a, b] = flying(); assert(a.hard[2] < 0 && b.hard[2] > 0 && a.lane! < 0 && b.lane! > 0, 'o primeiro sai da esquerda, o segundo da direita'); }
  press();
  assert.equal(flying().length, 2, 'sem carga pronta não lança');
  for (let i = 0; i < 200 && flying().length; i++) wait(1);
  assert.equal(e.hp + e.sh, tot0 - 2 * MODS.M1.val, 'os dois acertam com o dano cheio');
  // recarga: uma carga por vez, MISSILE_CD segundos cada, contados do último lançamento
  for (let i = 0; i < (MISSILE_CD - 3) / .05; i++) { park(e, 560); update(.05); }
  assert.equal(p.mis[0].n, 0, 'ainda recarregando');
  for (let i = 0; i < 3.2 / .05; i++) { park(e, 560); update(.05); }
  assert.equal(p.mis[0].n, 1, 'voltou a primeira carga');
  for (let i = 0; i < (MISSILE_CD + .5) / .05; i++) { park(e, 560); update(.05); }
  assert.deepEqual([p.mis[0].n, p.mis[0].t], [2, 0], 'e depois a segunda');
  // dois módulos: cada um é uma casa, com as cargas e a recarga dele; usar um não gasta o outro
  { const xp0 = save.xp.astraeus; save.xp.astraeus = SHIP_XP[7]; save.mods.push('M2'); press(1); // nível 8: dois mísseis
    assert.equal(p.mis.length, 2); assert.equal(flying()[0].mod, 'M2');
    assert.deepEqual(p.mis.map(c => c.n), [2, 1], 'só o segundo míssil gastou uma carga');
    press(1); press(1); press(0);
    assert.deepEqual(flying().map(q => q.mod), ['M2', 'M2', 'M1'], 'o segundo esgota sozinho; o primeiro segue pronto');
    press(5); assert.equal(flying().length, 3, 'casa sem míssil não lança');
    save.mods.splice(save.mods.indexOf('M2'), 1); if (xp0 === undefined) delete save.xp.astraeus; else save.xp.astraeus = xp0; shots.length = 0; wait(1); }
  save.mods.pop(); // sem a mira: em 40 lançamentos, alguns erram e alguns acertam
  let hits = 0;
  for (let n = 0; n < 40; n++) {
    e.hp = 1e9; const before = e.hp + e.sh; for (const c of p.mis) { c.n = MISSILE_CHARGES; c.t = 0; } p.launch = 0; // vida + escudo: o acerto pode parar no escudo
    for (let i = 0; i < 200 && (i < 2 || flying().length); i++) { park(e, 300); p.target = e; update(.016); }
    if (e.hp + e.sh < before) hits++;
  }
  assert(hits > 18 && hits < 40, `acertos sem mira: ${hits}/40`);
  e.hp = e.t.hp;
  save.mods.length = 0; save.mods.push(...keep);
  p.hp = stats().maxHp; p.target = null; shots.length = 0;
}

// mineração: asteroides no mapa, fora da base; o feixe só liga com minerador, ao alcance e com espaço no porão;
// extrai no ritmo do módulo, esgota o asteroide (outro nasce longe) e a carga é vendida pelo preço de cada minério
{
  reset();
  const keep = {mods: [...save.mods], credits: save.credits, cargo: {...save.cargo}};
  assert.equal(rocks.length, M.asteroids);
  for (const k of rocks) assert(Math.hypot(k.x - BASE.x, k.y - BASE.y) >= BASE.r + 150 && k.left > 0 && Object.hasOwn(ORES, k.ore), 'asteroide mal colocado');
  for (const k of keys(ORES)) save.cargo[k] = 0;
  const free = () => rocks.find(o => !solid({x: o.x, y: o.y}, 700, false))!; // longe do casco da Fúria, que empurraria a nave
  const k = free(); k.left = 10; k.ore = 'purple'; p.target = null; p.firing = false; // Ametista: qualquer minerador, dureza 1
  const near = (o = k) => { p.x = p.tx = o.x + 100; p.y = p.ty = o.y; p.hp = 1e9; }; // ao lado do asteroide, e sem morrer para quem passar atirando
  near(); p.mining = k; frames(1);
  assert(!p.mining && !p.beam && k.left === 10, 'sem minerador não minera');
  save.mods.push('D2'); assert.equal(stats().mine, MODS.D2.val);
  p.x = p.tx = k.x + (k.x > W / 2 ? -1 : 1) * (MINE_RANGE + 200); p.hp = 1e9; p.mining = k; frames(10); // para o lado de dentro do mapa
  assert(p.mining === k && !p.beam && k.left === 10, 'longe demais: escolhido, mas o feixe não liga');
  for (let i = 0; i < 100; i++) { near(); update(.01); } // 1 segundo ao alcance
  assert(p.beam && Math.abs(save.cargo[k.ore] - MODS.D2.val) < 1e-6 && Math.abs(k.left - (10 - MODS.D2.val)) < 1e-6, `1 s de feixe: ${save.cargo[k.ore]}`);
  for (let i = 0; i < 1000 && rocks.includes(k); i++) { near(); update(.01); } // até esgotar
  assert(!rocks.includes(k) && !p.mining && !p.beam && Math.abs(save.cargo[k.ore] - 10) < 1e-6);
  frames(1);
  assert.equal(rocks.length, M.asteroids);
  assert(Math.hypot(rocks.at(-1)!.x - p.x, rocks.at(-1)!.y - p.y) >= CLEAR - 5, 'o asteroide de reposição nasce longe do jogador');
  // porão cheio: o feixe desliga e a carga não passa do limite da nave
  // minério valioso é mais difícil: a Safira só sai com o Mk3, e mais devagar (dureza 3)
  const kb = free(); kb.ore = 'blue'; kb.left = 30; near(kb); p.mining = kb; frames(2);
  assert(!p.mining && !p.beam && kb.left === 30 && stats().mineLevel === 2, 'o Mk2 não extrai Safira');
  save.mods[save.mods.indexOf('D2')] = 'D3'; assert.equal(stats().mineLevel, 3);
  const blue0 = save.cargo.blue; p.mining = kb; for (let i = 0; i < 100; i++) { near(kb); update(.01); }
  assert(p.beam && Math.abs(save.cargo.blue - blue0 - MODS.D3.val / ORES.blue.hard) < 1e-6, `1 s de Mk3 em Safira: ${save.cargo.blue - blue0}`);
  for (const o of keys(ORES)) save.cargo[o] = 0;
  p.mining = null; kb.ore = 'purple'; save.mods[save.mods.indexOf('D3')] = 'D2';
  const k2 = free(); k2.left = 50; save.cargo[k2.ore] += stats().cargo - cargoUsed() - 1;
  p.mining = k2; for (let i = 0; i < 300; i++) { near(k2); update(.01); }
  assert(Math.abs(cargoUsed() - stats().cargo) < 1e-6 && !p.mining && !p.beam && Math.abs(k2.left - 49) < 1e-6, `porão: ${cargoUsed()}`);
  // venda: só unidades inteiras, pelo preço de cada minério
  for (const o of keys(ORES)) save.cargo[o] = 0;
  save.cargo.purple = 10.5; save.cargo.blue = 3; save.credits = 100;
  assert(!atBase() && sellOre('purple', 4) === 0 && sellCargo() === 0 && save.credits === 100, 'fora da base não vende');
  p.x = p.tx = BASE.x; p.y = p.ty = BASE.y; assert(atBase());
  const worth = 10 * ORES.purple.price + 3 * ORES.blue.price;
  assert.equal(cargoValue(), worth);
  assert(sellOre('purple', 4) === 4 * ORES.purple.price && save.cargo.purple === 6.5 && save.credits === 100 + 4 * ORES.purple.price, 'vende um pack');
  assert(sellOre('blue', 99) === 3 * ORES.blue.price && save.cargo.blue === 0 && sellOre('blue', 5) === 0, 'não vende mais do que há');
  assert.equal(sellCargo(), 6 * ORES.purple.price);
  assert.deepEqual([save.credits, save.cargo.purple, sellCargo()], [100 + worth, .5, 0]);
  save.mods.length = 0; save.mods.push(...keep.mods); save.credits = keep.credits; Object.assign(save.cargo, keep.cargo);
  p.mining = null; parts.length = 0; p.hp = stats().maxHp;
}

// chama dos motores: toda nave com motor tem bocais definidos, na metade de trás do modelo, e ao se mover solta uma
// partícula por bocal, saindo exatamente de lá; alienígena orgânico não tem bocal nem chama
{
  reset();
  for (const k of keys(SHIPS)) assert(ENGINES[k].length && ENGINES[k].every(e => e[0] < -.5), `${k}: bocais na traseira`);
  for (const e of ENEMIES) assert.equal(!ENGINES[e.key].length, !!e.organic, e.name);
  assert(BOSS.organic && !ENGINES.boss.length);
  parts.length = 0; shots.length = 0; p.target = null; p.firing = false;
  p.x = p.tx = 3000; p.y = p.ty = 2000; p.tx = 3500; update(.016);
  const mineFlames = parts.filter(q => q.c === stats().flame && q.life === .3), r = stats().r;
  assert.equal(mineFlames.length, ENGINES[save.ship].length);
  for (const e of ENGINES[save.ship]) { const at = mount(p, r, e); assert(mineFlames.some(q => Math.hypot(q.x - at.x, q.y - at.y) < r * .35), 'chama fora do bocal'); }
  p.tx = p.x; p.ty = p.y;
}

// múltiplos alvos: com o chip equipado e ligado, os lasers se dividem entre o alvo travado e até 2 inimigos ao alcance;
// desligado ou sem chip, todos os tiros vão no alvo travado
{
  reset();
  const keep = [...save.mods], all = [...enemies], [a, b, c, d] = enemies.filter(e => e.t === ENEMIES[0]);
  enemies.length = 0; enemies.push(a, b, c, d); // só estes quatro no mapa durante o bloco (os de reposição nascem longe)
  save.mods.length = 0; save.mods.push('L1', 'L1', 'L1', 'A3');
  const volley = () => { shots.length = 0; p.cd = 0; p.x = p.tx = a.x + 150; p.y = p.ty = a.y; p.target = a; p.firing = true; p.hp = 1e9; update(.016); return mine().map(q => q.tgt); };
  put(b, a.x + 300, a.y + 100); put(c, a.x + 300, a.y - 100); put(d, a.x + 150, a.y + 400); // b e c mais perto do jogador que d
  for (const e of [a, b, c, d]) { e.hp = 1e9; e.hostile = false; }
  p.multi = true;
  assert.deepEqual(volley(), [a, a, a], 'sem o chip, ligar não muda nada');
  save.mods.push('C1'); assert.equal(stats().multi, 2);
  p.multi = false;
  assert.deepEqual(volley(), [a, a, a], 'chip equipado mas desligado: foco no alvo travado');
  p.multi = true;
  const got = volley();
  assert(got[0] === a && new Set(got).size === 3 && got.includes(b) && got.includes(c) && !got.includes(d), 'ligado: principal mais os dois mais próximos');
  assert(b.hostile && c.hostile && p.extra.length === 2, 'os alvos extras passam a reagir');
  put(c, a.x + 5000, a.y); put(d, a.x + 5000, a.y + 300); b.hostile = false;
  assert.deepEqual(volley(), [a, b, a], 'com um só extra ao alcance, os lasers se revezam entre os dois');
  p.multi = false; p.firing = false; p.target = null; shots.length = 0;
  enemies.length = 0; enemies.push(...all); // de volta os de antes, sem os que nasceram durante o bloco
  for (const e of [a, b, c, d]) { e.hp = e.t.hp; e.hostile = false; }
  put(b, b.hx - 300 + 0, b.hy); put(c, c.hx - 5000 + 0, c.hy); put(d, d.hx - 5000, d.hy - 300);
  save.mods.length = 0; save.mods.push(...keep);
}

// mísseis inimigos: risco de aviso, depois voo reto e rápido; dão mais dano que uma salva de lasers e não são
// teleguiados (quem sai da linha durante o aviso escapa)
{
  reset();
  const all = [...enemies], e = enemies.find(o => o.t.name === 'Raider')!, home = {x: e.hx, y: e.hy};
  enemies.length = 0; enemies.push(e); // só ele no mapa: nada de outros tiros no meio
  const mods0 = [...save.mods]; save.mods.splice(0, save.mods.length, ...mods0.filter(m => MODS[m].type !== 'shield')); // sem escudo regenerando no meio da conta
  const life = () => p.hp + p.sh;
  const duel = (dodge: boolean) => {
    put(e, 3000, 2000); p.x = p.tx = 3400; p.y = p.ty = 2000; p.hp = 1e6; p.sh = 0;
    e.hostile = true; e.mcd = 0; e.cd = 1e9; strikes.length = 0; shots.length = 0; // e.cd: sem lasers, só o míssil
    const hp0 = life();
    frames(1);
    assert(strikes.length === 1 && !strikes[0].live, 'o risco aparece antes do míssil');
    const s = strikes[0];
    assert(s.dmg > e.t.dmg, 'um míssil dói mais que uma salva de lasers');
    if (dodge) { p.y = p.ty = 2000 + 150; } // sai da linha durante o aviso
    for (let i = 0; i < 200 && strikes.length; i++) { e.cd = 1e9; put(e, 3000, 2000); e.hostile = true; e.mcd = 99; frames(1); }
    return hp0 - life();
  };
  const took = duel(false);
  assert.equal(took, Math.round(e.t.dmg * ENEMY_MISSILE.mult), 'parado na linha, leva o míssil');
  assert.equal(duel(true), 0, 'saiu da linha durante o aviso: o míssil passa reto, sem perseguir');
  save.mods.splice(0, save.mods.length, ...mods0);
  enemies.length = 0; enemies.push(...all); e.hostile = false; p.hp = stats().maxHp; p.sh = stats().maxSh; strikes.length = 0;
  put(e, home.x, home.y); // de volta à casa dele, para os blocos seguintes
}

// Dreadnought Prime: ao soltar o primeiro míssil, mira um segundo para onde o jogador desviou
{
  reset(); toSilent();
  const all = [...enemies], e = enemies.find(o => o.t.name === 'Dreadnought Prime')!, home = {x: e.hx, y: e.hy};
  enemies.length = 0; enemies.push(e);
  const mods0 = [...save.mods]; save.mods.splice(0, save.mods.length, ...mods0.filter(m => MODS[m].type !== 'shield'));
  put(e, 3000, 2000); p.x = p.tx = 3400; p.y = p.ty = 2000; p.hp = 1e6; p.sh = 0;
  e.hostile = true; e.mcd = 0; e.cd = 1e9; strikes.length = 0; shots.length = 0;
  frames(1);
  p.y = p.ty = 2150; // desvia do primeiro durante o aviso
  const hp0 = p.hp;
  for (let i = 0; i < 200 && strikes.length; i++) { e.cd = 1e9; e.mcd = 99; put(e, 3000, 2000); e.hostile = true; frames(1); if (strikes.some(s => s.second)) break; }
  const second = strikes.find(s => s.second)!;
  assert(second && !second.live, 'o segundo risco aparece quando o primeiro sai');
  assert(Math.abs(second.a - Math.atan2(150, 400)) < .01, 'e aponta para onde o jogador foi');
  for (let i = 0; i < 200 && strikes.length; i++) { e.cd = 1e9; e.mcd = 99; put(e, 3000, 2000); e.hostile = true; frames(1); }
  assert.equal(hp0 - p.hp, Math.round(e.t.dmg * ENEMY_MISSILE.mult), 'quem ficou parado no lado novo leva o segundo; o primeiro passou longe');
  save.mods.splice(0, save.mods.length, ...mods0);
  void all; void home; strikes.length = 0; toHome();
}

// Leviatã: quatro ataques de míssil, sorteados sem repetir o anterior. Reto; leque de três (o do meio no jogador); um teleguiado de curva aberta,
// que acerta quem fica parado mas não vira mais que a curva máxima e se apaga depois de voar o alcance dele; e um de
// fragmentação, mirado à frente de quem anda, que explode em círculo no fim do voo
{
  reset(); toSilent();
  const b = enemies.find(o => o.t === BOSS)!, H = ENEMY_MISSILE.homing;
  enemies.length = 0; enemies.push(b);
  const mods0 = [...save.mods]; save.mods.splice(0, save.mods.length, ...mods0.filter(m => MODS[m].type !== 'shield'));
  // parado, sem lasers e sem novo míssil; e sozinho no mapa (a reposição repovoa a cada quadro, e os recém-nascidos saem antes de agir)
  const hold = () => { enemies.length = 0; enemies.push(b); b.cd = 1e9; b.mcd = 99; put(b, 3000, 2000); b.hostile = true; };
  const launch = () => { strikes.length = 0; hold(); b.mcd = 0; frames(1); return [...strikes]; };
  p.x = p.tx = 3500; p.y = p.ty = 2000; p.hp = 1e6; p.sh = 0; b.atk = 0;
  const a0 = 0; // jogador bem à direita do chefe
  assert.deepEqual(launch().map(s => [s.homing ?? false, +s.a.toFixed(3)]), [[false, a0]], '1: um reto');
  b.atk = 1; assert.deepEqual(launch().map(s => +s.a.toFixed(3)), [-ENEMY_MISSILE.cone, a0, ENEMY_MISSILE.cone].map(v => +v.toFixed(3)), '2: leque de três, o do meio no jogador');
  b.atk = 2; const [h] = launch();
  assert(h.homing && h.speed < ENEMY_MISSILE.speed && strikes.length === 1, '3: um teleguiado, mais lento');
  // parado: o teleguiado acerta
  let hp0 = p.hp;
  for (let i = 0; i < 400 && strikes.length; i++) { hold(); frames(1); }
  assert.equal(hp0 - p.hp, Math.round(BOSS.dmg * ENEMY_MISSILE.mult), 'quem fica parado leva o teleguiado');
  // a curva é limitada: com o jogador aparecendo de repente atrás dele, num quadro ele vira no máximo turn * dt
  b.atk = 2; launch(); for (let i = 0; i < 200 && !strikes[0].live; i++) { hold(); frames(1); }
  const m = strikes[0], before = m.a; p.x = p.tx = m.x - 300; p.y = p.ty = m.y; hold(); update(.05);
  assert(Math.abs(m.a - before) <= H.turn * .05 + 1e-9, 'não vira de uma vez');
  // longe demais para alcançar: voa o alcance dele e se apaga, sem dano
  hp0 = p.hp; p.x = p.tx = 8500; p.y = p.ty = 5500;
  for (let i = 0; i < 800 && strikes.length; i++) { hold(); update(.05); }
  assert(!strikes.length && p.hp === hp0, 'se apagou sem alcançar o jogador');
  // sorteio: em 200 ataques saem os quatro, e nunca o mesmo duas vezes seguidas
  { const kind = (l: Strike[]) => l.length === 3 ? 'cone' : l[0].homing ? 'homing' : l[0].burst ? 'burst' : 'line', seen: string[] = [];
    p.x = p.tx = 3500; p.y = p.ty = 2000; b.atk = 0; for (let i = 0; i < 200; i++) seen.push(kind(launch()));
    assert.deepEqual(new Set(seen), new Set(BOSS.attacks), 'saem todos');
    assert(seen.every((k, i) => i === 0 || k !== seen[i - 1]), 'nunca o mesmo duas vezes seguidas'); }
  // 4: fragmentação. Com a nave andando, mira à frente dela, e explode meio alcance de fragmento antes do ponto previsto
  const B = ENEMY_MISSILE.burst;
  p.x = 3500; p.y = 2000; p.tx = 3500; p.ty = 9000; // descendo pelo mapa (y crescente), de lado para o chefe
  b.atk = 3; const [f] = launch();
  const fx = f.x + Math.cos(f.a) * f.len, fy = f.y + Math.sin(f.a) * f.len;
  assert(f.burst && fy > p.y + 100 && f.len <= BOSS.range! + 1e-6, `explode à frente de quem anda: ${fx.toFixed(0)}, ${fy.toFixed(0)} (nave em ${p.x}, ${p.y.toFixed(0)})`);
  // quem segue reto entra nos fragmentos
  hp0 = p.hp;
  for (let i = 0; i < 400 && strikes.length; i++) { hold(); frames(1); }
  assert.equal(hp0 - p.hp, Math.round(BOSS.dmg * ENEMY_MISSILE.mult), 'seguiu reto: levou os fragmentos');
  // destino curto: a previsão para onde a nave para, e ela leva os fragmentos lá
  p.x = 3500; p.y = 2000; p.tx = 3500; p.ty = 2120;
  b.atk = 3; launch(); hp0 = p.hp;
  for (let i = 0; i < 400 && strikes.length; i++) { hold(); frames(1); }
  assert(Math.abs(p.y - 2120) < 5 && hp0 - p.hp === Math.round(BOSS.dmg * ENEMY_MISSILE.mult), `parou no destino: levou os fragmentos (${hp0 - p.hp})`);
  // parado: explode meio alcance de fragmento antes dele; o míssil não bate, se parte em todos os fragmentos e só um acerta
  p.x = p.tx = 3500; p.y = p.ty = 2000;
  b.atk = 3; const [g] = launch();
  assert(g.burst && Math.abs(g.len - (500 - B.reach / 2)) < 1, `parado: explode antes dele (${g.len.toFixed(0)})`);
  hp0 = p.hp; let most = 0;
  for (let i = 0; i < 400 && strikes.length; i++) { hold(); frames(1); most = Math.max(most, strikes.filter(s => s.frag).length); }
  assert.equal(most, B.frags, 'se parte em todos os fragmentos');
  assert.equal(hp0 - p.hp, Math.round(BOSS.dmg * ENEMY_MISSILE.mult), 'uma explosão acerta uma vez só');
  // quem estava andando e muda de direção quando vê o aviso escapa (o ataque é para isso)
  p.x = 3500; p.y = 2000; p.tx = 3500; p.ty = 9000;
  b.atk = 3; launch(); p.ty = -9000; // vira para o outro lado
  hp0 = p.hp;
  for (let i = 0; i < 400 && strikes.length; i++) { hold(); frames(1); }
  assert.equal(p.hp, hp0, 'mudou de direção: escapou dos fragmentos');
  // sem escudo, fica furioso: aviso pela metade e o próximo ataque mais cedo; com escudo, volta ao normal
  p.x = p.tx = 3500; p.y = p.ty = 2000; // de volta ao alcance do chefe
  b.atk = 0; b.sh = 0; b.lastHit = Infinity; const [r] = launch(); // lastHit: o escudo não começa a voltar no meio da conta
  assert(Math.abs(r.warn0 - ENEMY_MISSILE.warn * ENEMY_MISSILE.rage.warn) < 1e-9 && b.mcd === ENEMY_MISSILE.rage.cd, 'furioso: aviso curto e rodízio rápido');
  b.sh = BOSS.sh; b.lastHit = -99; b.atk = 0; const [n] = launch(); // (o ataque é sorteado: fixa o reto, de aviso normal)
  assert(n.warn0 === ENEMY_MISSILE.warn && b.mcd === ENEMY_MISSILE.cd, 'com escudo: normal');
  save.mods.splice(0, save.mods.length, ...mods0);
  strikes.length = 0; toHome();
}

// missões: a sequência do tutorial (Drones, laser, amostras) pelo motor genérico; o progresso de antes das missões
// (save.tut) continua do mesmo ponto; e todas as missões apontam para missões que existem
{
  reset();
  const keep = {quest: save.quest, side: save.side, ops: save.ops, credits: save.credits, mods: [...save.mods], inv: [...save.inv], cargo: {...save.cargo}};
  delete save.side;
  for (const m of MISSIONS) assert(!m.next || mission(m.next), `${m.id}: a próxima missão não existe`);
  const lines = () => talkNow()!.lines.map(l => l[0]);
  delete save.quest; delete save.tut;
  assert(needsTalk() && questNow().id === 'boas-vindas' && questNow().stage === 'offer', 'sem nada salvo: a primeira missão espera na base');
  assert(lines().every(w => w === 'huedro'));
  talkDone(); assert.equal(questGoal()!.goal, 'Destrua 3 Drones (0/3)');
  progress({kill: 'raider'}); progress({buy: 'laser'}); assert.equal(questNow().n, 0, 'o que a missão não pede não conta');
  for (let i = 0; i < 3; i++) progress({kill: 'drone'});
  assert(needsTalk() && questNow().stage === 'ready', 'três Drones: volta para conversar');
  assert(!talkNow()!.shop && lines().every(w => w === 'huedro'), 'a entrega é só a entrega: a próxima não começa sozinha');
  talkDone(); assert(questNow().id === 'primeiro-laser' && questNow().stage === 'offer' && needsTalk() && !questGoal(), 'a próxima fica disponível no hangar, sem cobrar no painel');
  assert(talkNow()!.shop, 'aceitar a do laser abre o hangar no fim da conversa');
  talkDone(); assert(questNow().id === 'primeiro-laser' && questNow().stage === 'active' && !needsTalk());
  p.x = BASE.x; p.y = BASE.y; save.credits = 1e6;
  assert(buyMod('S1') && questNow().stage === 'active', 'comprar outra coisa não conta');
  assert(buyMod('L1') && questNow().stage === 'ready', 'comprar um laser cumpre');
  assert(lines().every(w => w === 'huedro'), 'o Huedro entrega');
  talkDone(); assert.deepEqual([questNow().id, questNow().stage, [...new Set(lines())]], ['amostras', 'offer', ['fabricio']], 'e o Fabrício se apresenta quando o piloto aceita a dele');
  save.mods.splice(0, save.mods.length, ...save.mods.filter(k => MODS[k].type !== 'mining')); save.inv.length = 0;
  assert.deepEqual(talkDone().items, ['D1'], 'o Fabrício entrega o Minerador Mk1');
  assert(save.mods.includes('D1') && questGoal()!.who === 'Fabrício');
  progress({mine: 'cyan', amount: 50}); progress({mine: 'purple', amount: 19.5}); assert.equal(questNow().stage, 'active');
  progress({mine: 'purple', amount: .5}); assert.equal(questNow().stage, 'ready');
  save.cargo.purple = 25; const cr0 = save.credits;
  assert.equal(talkDone().credits, 300);
  assert(save.cargo.purple === 5 && save.credits === cr0 + 300 && questNow().stage === 'done', 'amostras entregues, pagamento, fim da sequência');
  assert(talkNow()?.track === 'ops' && talkNow()!.lines[0][0] === 'fabricio', 'acabado o tutorial, o Fabrício oferece as operações da base (a secundária não tem conversa na base)');
  // progresso de antes das missões: cada passo antigo vira o ponto equivalente
  for (const [tut, id, stage, n] of [[1, 'boas-vindas', 'active', 2], [4, 'primeiro-laser', 'ready', 0], [5, '', 'done', 0], [6, 'amostras', 'active', 7]] as const) {
    delete save.quest; save.tut = tut; save.tutN = 2;
    if (tut === 6) save.tutN = 7;
    assert.deepEqual([questNow().id, questNow().stage, questNow().n, save.tut], [id, stage, n, undefined], `tut ${tut}`);
  }
  assert.deepEqual(parseSave({credits: 0, ship: 'scout', mods: [], quest: {id: 'amostras', stage: 'active', n: 4}})!.quest, {id: 'amostras', stage: 'active', n: 4});
  assert.equal(parseSave({credits: 0, ship: 'scout', mods: [], quest: {id: 'x', stage: 'talvez', n: 1}})!.quest, undefined);
  save.quest = keep.quest; save.credits = keep.credits; Object.assign(save.cargo, keep.cargo);
  if (keep.side) save.side = keep.side; else delete save.side;
  if (keep.ops) save.ops = keep.ops; else delete save.ops;
  save.mods.splice(0, save.mods.length, ...keep.mods); save.inv.splice(0, save.inv.length, ...keep.inv);
}

// missão secundária "Wuthering Heights": começa por descoberta (a nave à deriva está nas Rotas Silenciosas desde o começo,

// operações da base: oferecidas quando o tutorial termina; a calibração ensina cada sistema (objetivos de usar a mira
// automática, os mísseis e o robô de reparo, e chegar a coordenadas sem marcador), e emenda nos contratos
{
  const keep = {quest: save.quest, ops: save.ops, side: save.side, credits: save.credits, mods: [...save.mods], inv: [...save.inv]};
  save.side = {id: '', stage: 'done', n: 0};
  save.quest = {id: 'amostras', stage: 'active', n: 0}; delete save.ops;
  assert(questNow('ops').stage === 'done' && !talkNow(), 'antes de o tutorial terminar, nada de operações');
  save.quest = {id: '', stage: 'done', n: 0};
  assert(needsTalk() && talkNow()!.track === 'ops', 'tutorial terminado (ou pulado): o Fabrício tem serviço na base');
  talkDone('ops');
  for (const [use, n] of [['auto', 3], ['missile', 3], ['repair', 1], ['dodge', 3]] as const) {
    assert.equal(questGoal()!.hint.length > 0, true);
    for (let i = 0; i < n; i++) progress({use: 'auto'}), progress({use: use}); // eventos de outro sistema não contam a mais
    assert(questNow('ops').stage === 'ready' && fieldTalk() === 'ops', `calibração de ${use}: a conversa abre ali mesmo`);
    talkDone('ops');
  }
  assert.equal(questNow('ops').id, 'calibracao-navegacao');
  assert(!questTarget() && questGoal()!.goal.includes(`X ${PLACES['baliza'].x}`), 'navegação: sem marcador, só as coordenadas');
  arrive(HOME, PLACES['baliza'].x, PLACES['baliza'].y); talkDone('ops'); arrive(HOME, 0, 0);
  assert(questNow('ops').id === 'patrulha' && questNow('ops').stage === 'offer' && board().some(b => b.track === 'ops' && b.kind === 'offer'), 'depois da calibração, os contratos ficam disponíveis no hangar');
  talkDone('ops'); assert.equal(questNow('ops').stage, 'active', 'aceito');
  for (let i = 0; i < 10; i++) progress({kill: 'drone'});
  assert(questNow('ops').stage === 'ready' && needsTalk(), 'contrato cumprido: entrega na base');
  const c0 = save.credits; talkDone('ops'); assert.equal(save.credits, c0 + 1200);
  assert.deepEqual(parseSave({credits: 0, ship: 'scout', mods: [], ops: {id: 'patrulha', stage: 'active', n: 3}})!.ops, {id: 'patrulha', stage: 'active', n: 3});
  save.quest = keep.quest; save.credits = keep.credits; save.mods.splice(0, save.mods.length, ...keep.mods); save.inv.splice(0, save.inv.length, ...keep.inv);
  if (keep.ops) save.ops = keep.ops; else delete save.ops;
  if (keep.side) save.side = keep.side; else delete save.side;
}

// e a primeira missão fica escondida até o piloto chegar nela); objetivos de chegar a um lugar; conversas de campo que
// abrem sozinhas; o cenário (nave de Elyra, estação) muda com o progresso; e a escolha da porta
{
  const keep = {quest: save.quest, side: save.side, ops: save.ops, credits: save.credits};
  save.ops = {id: '', stage: 'done', n: 0}; // só a secundária em jogo
  arrive('silent', 0, 0); // nenhum lugar "ocupado" de antes
  save.quest = {id: 'amostras', stage: 'active', n: 0}; delete save.side;
  const pl = (id: keyof typeof PLACES) => PLACES[id];
  assert.deepEqual([questNow('side').id, questNow('side').stage], ['o-sinal-perdido', 'active'], 'mesmo antes de a principal terminar, a secundária já está valendo');
  assert(talkNow()?.track !== 'side', 'ninguém fala dela na base');
  assert.equal(questGoal()!.who, 'Fabrício', 'o painel mostra a principal, não a secundária escondida');
  save.quest = {id: '', stage: 'done', n: 0};
  assert(!questGoal() && !questTarget() && !questTarget('outer') && journal().every(c => c.track !== 'side'), 'escondida: sem painel, marcador nem menu');
  delete save.side; save.side = {id: 'o-sinal-perdido', stage: 'offer', n: 0}; // progresso de antes, com a conversa na base esperando
  assert(!needsTalk() && questNow('side').stage === 'active', 'vira a descoberta: sem "!" na base');
  assert.equal(pl('nave-elyra').map, 'outer', 'a nave de Elyra fica no mapa inicial, no canto mais afastado');
  assert.deepEqual(scenery().map(pr => [pr.id, pr.map, pr.x, pr.y]), [['elyra', 'outer', pl('nave-elyra').x, pl('nave-elyra').y]], 'a nave à deriva está lá desde o começo');
  arrive('outer', pl('nave-elyra').x + pl('nave-elyra').r + 50, pl('nave-elyra').y); assert.equal(questNow('side').stage, 'active', 'perto, mas fora do raio');
  arrive('outer', pl('nave-elyra').x, pl('nave-elyra').y);
  assert(questNow('side').stage === 'ready' && fieldTalk() === 'side' && !needsTalk(), 'chegou: a conversa abre ali mesmo, sem "!" na base');
  const f1 = fieldTalkNow()!;
  assert(f1.lines.some(l => l[0] === 'elyra-log') && f1.lines.some(l => l[1] === '' && l[2] > 0), 'registros de Elyra e um silêncio');
  assert(f1.lines.some(l => l[0] === 'huedro') && f1.lines[0][1].includes('transponder'), 'achou a nave: o Fabrício capta o transponder, o Comandante se lembra');
  assert.equal(journal().find(c => c.track === 'side')!.items[0].status, 'ready', 'descoberta: a sequência aparece no menu');
  talkDone('side');
  assert(questNow('side').id === 'a-estacao' && questRadio()?.every(l => l[0] === 'elyra'), 'segunda parte, com transmissões soltas');
  arrive('silent', pl('estacao-abandonada').x, pl('estacao-abandonada').y);
  // na conversa da estação, a nave de Elyra só sai do lugar na fala do ALERTA, e vem até o lado da estação
  const f2 = fieldTalkNow()!, ship = () => scenery().find(pr => pr.id === 'elyra')!;
  assert(f2.lines[f2.cue!][1].startsWith('ALERTA'), 'a nave vem no ALERTA');
  assert.deepEqual([ship().map, ship().x, ship().y], ['outer', pl('nave-elyra').x, pl('nave-elyra').y], 'antes da fala, ainda à deriva em Outer Space');
  const gate = MAPS.silent.portals[0];
  cue(Date.now() - 5000); assert(ship().map === 'silent' && ship().x > gate.x && ship().x < pl('estacao-abandonada').x, 'a caminho: entrou pelo portal das Rotas Silenciosas');
  cue(Date.now() - 60_000); const near = [ship().x, ship().y];
  talkDone('side');
  assert.deepEqual([ship().x, ship().y], near, 'chegou: fica onde parou');
  assert.equal(questNow('side').id, 'o-ultimo-retorno');
  assert.deepEqual(scenery().find(pr => pr.id === 'elyra') && [scenery().find(pr => pr.id === 'elyra')!.x > pl('estacao-abandonada').x], [true], 'a nave de Elyra agora está ao lado da estação');
  arrive('silent', pl('sistema-central').x, pl('sistema-central').y);
  const last = fieldTalkNow()!;
  assert(last.ask && last.ask.then.some(l => l[1] === 'ACESSO CONCEDIDO.'), 'a pergunta da porta');
  assert(last.ask.then.at(-1)![0] === 'huedro' && last.ask.then.at(-1)![1].includes('volte para a base'), 'depois do sim, a próxima missão vem emendada');
  assert.equal([...last.lines, ...last.ask.then][last.cue!][1], '', 'a nave some no silêncio, quando a porta abre');
  assert(scenery().some(pr => pr.id === 'elyra')); cue(); assert(!scenery().some(pr => pr.id === 'elyra'), 'some na fala marcada');
  const cr0 = save.credits, atDoor = {...save.side!};
  assert(last.ask.otherwise && [...last.lines, ...last.ask.otherwise][last.cue!][1] === '', 'fechada: a nave também some no silêncio');
  assert.deepEqual(last.ask.otherwise.at(-1), last.ask.then.at(-1), 'as duas respostas levam à mesma continuação');
  talkDone('side', false); assert.equal(questNow('side').id, 'depois-do-silencio', 'manteve fechada: a história segue igual');
  save.side = atDoor; save.credits = cr0;
  const paid = mission('o-ultimo-retorno')!.reward!.credits!;
  assert.equal(talkDone('side', true).credits, paid);
  assert(questNow('side').id === 'depois-do-silencio' && save.credits === cr0 + paid, 'porta aberta: de volta à base');
  assert.deepEqual(scenery().map(pr => pr.id), ['station'], 'a nave de Elyra some; a estação fica, em silêncio');
  const door = MAPS.silent.portals.find(g => g.to === HOME)!;
  assert.deepEqual(questTarget('silent'), {x: door.x, y: door.y, r: 70}, 'nas Rotas, o marcador aponta o portal de volta');
  arrive(HOME, BASE.x, BASE.y);
  assert(fieldTalkNow()!.lines.some(l => l[0] === 'fabricio') && fieldTalkNow()!.lines.some(l => l[0] === 'huedro'), 'na base: Fabrício e o Comandante tentam entender');
  talkDone('side');
  assert.equal(questNow('side').id, 'o-farol');
  arrive('silent', pl('estacao-abandonada').x, pl('estacao-abandonada').y);
  assert(fieldTalkNow()!.lines.some(l => l[1] === 'FAROL: ATIVO.'));
  assert.equal(talkDone('side').credits, mission('o-farol')!.reward!.credits!);
  assert(questNow('side').stage === 'done' && !questTarget(), 'o farol: fim');
  assert.deepEqual(scenery().map(pr => pr.id), ['station']);
  arrive(HOME, 0, 0);
  assert.deepEqual(parseSave({credits: 0, ship: 'scout', mods: [], side: {id: 'a-estacao', stage: 'active', n: 0}})!.side, {id: 'a-estacao', stage: 'active', n: 0});
  // menu de missões: as duas sequências, tudo concluído; e acompanhar a secundária dá a vez a ela no painel
  assert.deepEqual(journal().map(c => [c.chain, c.items.map(i => i.status)]), [['Tutorial', ['done', 'done', 'done']], ['Operações da Base', MISSIONS.filter(m => m.id.startsWith('calibracao') || ['patrulha', 'cascos-contaminados', 'frequencias', 'sem-tripulacao', 'densidade', 'o-guardiao'].includes(m.id)).map(() => 'done')], ['Wuthering Heights', ['done', 'done', 'done', 'done', 'done']]]);
  save.side = {id: 'a-estacao', stage: 'active', n: 0}; save.quest = {id: 'amostras', stage: 'active', n: 7};
  assert.deepEqual(journal().find(c => c.track === 'side')!.items.map(i => [i.id, i.status, i.goal]), [['o-sinal-perdido', 'done', undefined], ['a-estacao', 'active', 'Vá até a estação abandonada']], 'missões futuras não aparecem');
  assert.equal(journal().find(c => c.track === 'main')!.items.at(-1)!.goal, 'Extraia 20 de Ametista para análise (7/20)');
  assert(questGoal()!.goal.startsWith('Extraia'), 'sem acompanhar: o painel mostra a principal');
  assert.deepEqual(questTarget(), PLACES['estacao-abandonada'], 'a estação tem marcador');
  assert.equal(questPlace(), 'estacao-abandonada');
  save.side = {id: 'o-farol', stage: 'active', n: 0};
  assert.deepEqual(questTarget(), PLACES['estacao-abandonada'], 'já achada: voltar a ela tem marcador');
  save.side = {id: 'depois-do-silencio', stage: 'active', n: 0};
  assert.deepEqual(questTarget(), PLACES.base, 'voltar à base tem marcador');
  save.side = {id: 'a-estacao', stage: 'active', n: 0};
  assert.equal(questCards()[0].track, 'main', 'sem acompanhar: a principal no topo dos cards');
  pin.track = 'side'; assert.equal(questGoal()!.goal, 'Vá até a estação abandonada', 'acompanhando a secundária: o painel mostra ela');
  assert.deepEqual(questCards().slice(0, 2).map(c => [c.track, c.kind, c.place]), [['side', 'reach', 'estacao-abandonada'], ['main', 'mine', undefined]], 'acompanhando: ela vai para o topo dos cards');
  pin.track = null;
  // oferta esperando na base: aparece como oferta, não como card de objetivo
  save.side = {id: 'a-estacao', stage: 'offer', n: 0};
  assert.deepEqual(questOffers(), [{title: mission('a-estacao')!.title, who: NAMES[mission('a-estacao')!.giver]}]);
  assert(!questCards().some(c => c.track === 'side'), 'a oferta não vira card');
  save.side = {id: 'a-estacao', stage: 'active', n: 0};
  // refazer uma missão: a sequência volta até ela e segue dali; o que já foi entregue não paga de novo, o resto sim
  const paid0 = save.paid;
  delete save.paid; save.side = {id: 'o-ultimo-retorno', stage: 'active', n: 0};
  replay('side', 'o-sinal-perdido');
  assert.deepEqual([save.side, save.paid], [{id: 'o-sinal-perdido', stage: 'offer', n: 0}, ['o-sinal-perdido', 'a-estacao']]);
  assert(!talkFor('side') && questNow('side').stage === 'active' && !questTarget('outer') && !questGoal()?.goal.includes('nave'), 'refeita: continua escondida; a nave precisa ser achada de novo');
  const c1 = save.credits;
  talkDone('side'); arrive('outer', pl('nave-elyra').x, pl('nave-elyra').y); talkDone('side'); // a primeira, de novo
  arrive('silent', pl('estacao-abandonada').x, pl('estacao-abandonada').y); talkDone('side'); arrive('silent', 0, 0);
  arrive('silent', pl('sistema-central').x, pl('sistema-central').y); talkDone('side'); // esta nunca tinha sido entregue
  assert.deepEqual([questNow('side').id, save.credits], ['depois-do-silencio', c1 + mission('o-ultimo-retorno')!.reward!.credits!]);
  replay('side', 'o-ultimo-retorno'); talkDone('side'); arrive('silent', 0, 0); arrive('silent', pl('sistema-central').x, pl('sistema-central').y); talkDone('side');
  assert.equal(save.credits, c1 + mission('o-ultimo-retorno')!.reward!.credits!, 'refeita: não paga de novo');
  save.side = {id: '', stage: 'done', n: 0};
  replay('side', 'nao-existe'); assert.equal(questNow('side').stage, 'done', 'missão de outra sequência ou inexistente: nada muda');
  assert.deepEqual(parseSave({credits: 0, ship: 'scout', mods: [], paid: ['amostras', 3]})!.paid, ['amostras']);
  if (paid0) save.paid = paid0; else delete save.paid;
  arrive('silent', 0, 0); save.quest = keep.quest; save.credits = keep.credits;
  if (keep.side) save.side = keep.side; else delete save.side;
  if (keep.ops) save.ops = keep.ops; else delete save.ops;
}

// robô de reparo: fora da base, o casco só se recupera com ele: sozinho, REPAIR_DELAY s depois do último tiro ou dano, ou
// na hora, pela barra de atalhos; um tiro ou dano depois disso o interrompe
{
  reset();
  const keep = [...save.mods], hp = () => p.hp / stats().maxHp;
  assert(START.mods.includes('R0') && MODS.R0.drop, 'toda nave nova vem com o Básico, que não se vende');
  save.mods.splice(0, save.mods.length, ...keep.filter(k => MODS[k].type !== 'repair'));
  p.x = p.tx = BASE.x + BASE.r + 60; p.y = p.ty = BASE.y; // fora da zona segura
  p.hp = stats().maxHp / 2; frames(60); assert.equal(hp(), .5, 'sem robô: nada');
  save.mods.push('R0'); assert.equal(stats().repair, 15 / stats().maxHp * 100, 'o Básico: vida fixa por segundo');
  save.mods.pop(); save.mods.push('R2'); assert.equal(stats().repair, MODS.R2.val);
  p.lastHit = -99; frames(60); // 0,96 s
  assert(Math.abs(hp() - (.5 + MODS.R2.val / 100 * .96)) < 1e-6, `com robô: ${hp()}`);
  const h0 = p.hp; p.lastShot = Infinity; frames(30); assert.equal(p.hp, h0, 'em combate: o robô espera'); // "atirou agora", a cada quadro
  p.lastShot = -99; p.hp = stats().maxHp - 1; frames(60); assert.equal(p.hp, stats().maxHp, 'não passa do máximo');
  // atirou há pouco: sozinho, espera REPAIR_DELAY s; pela barra, começa na hora; um tiro depois do pedido interrompe
  const half = stats().maxHp / 2;
  p.fix = true; frames(1); const t = p.fixAt; // o relógio da simulação não é exportado: o pedido grava o "agora" em fixAt
  p.fixAt = -99; p.lastHit = -99; p.lastShot = t; p.hp = half; frames(60); // ~1 s depois do tiro
  assert.equal(p.hp, half, `atirou há ~1 s: ainda esperando os ${REPAIR_DELAY} s`);
  p.fix = true; frames(60); assert(p.hp > half && p.fixing, 'pela barra: começa na hora');
  p.lastShot = p.fixAt + .5; const h1 = p.hp; frames(30); assert(p.hp === h1 && !p.fixing, 'atirou depois do pedido: para');
  // só conserta com a nave parada: andando, pausa; parou, volta
  p.lastShot = -99; p.hp = stats().maxHp / 2; p.tx = p.x + 400; const h2 = p.hp; frames(20);
  assert(p.hp === h2 && !p.fixing, 'andando: o conserto pausa');
  p.tx = p.x; p.ty = p.y; frames(5); assert(p.fixing && p.hp > h2, 'parou: volta a consertar');
  save.mods.splice(0, save.mods.length, ...keep); reset();
}

// o bico da nave aponta para o alvo enquanto ela o ataca, mesmo voando para outro lado; sem atacar, aponta para onde vai
{
  reset();
  const e = enemies.find(o => o.t.key === 'drone' && !solid({x: o.x, y: o.y}, 700, false))!, aim = () => Math.atan2(e.y - p.y, e.x - p.x), near = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-6;
  const fly = () => Math.atan2(p.ty - p.y, p.tx - p.x); // direção do voo: rumo ao meio do mapa, longe de qualquer borda
  p.x = e.x + (e.x < M.w / 2 ? 200 : -200); p.y = e.y + (e.y < M.h / 2 ? 150 : -150); // ao lado do alvo, do lado de dentro do mapa
  p.tx = M.w / 2; p.ty = M.h / 2; p.target = e; e.hp = 1e9;
  frames(1);
  assert(near(p.a, fly()) && !near(p.a, aim()), 'lasers desligados: aponta para onde voa');
  p.firing = true; frames(3);
  assert(near(p.a, aim()), 'atacando: aponta para o alvo');
  const flames = parts.filter(q => q.a !== undefined && q.c === stats().flame).slice(-ENGINES[save.ship].length); // as do jogador, pela cor do motor
  assert(flames.length && flames.every(q => near(q.a!, p.a)), 'a chama acompanha para onde a nave está virada');
  p.firing = false; frames(1);
  assert(near(p.a, fly()), 'parou de atacar: volta a apontar para onde voa');
  e.hp = e.t.hp; p.tx = p.x; p.ty = p.y;
}

// mira automática: sem alvo e com lasers desligados, só atira depois de ligada
{
  reset();
  const e = nearest('drone');
  shots.length = 0; park(e, 200); p.target = null; p.firing = false; p.cd = 0;
  frames(1);
  assert(!p.target && !mine().length);
  p.auto = true; frames(1);
  assert(p.target && mine().length);
  p.auto = false;
}

// zona segura vale para os dois lados: da base o jogador não atira nem trava alvo sozinho
{
  reset();
  const e = nearest('drone');
  shots.length = 0; p.x = p.tx = BASE.x + 400; p.y = p.ty = BASE.y; p.target = null; p.cd = 0; p.auto = true;
  put(e, p.x + 200, p.y); e.hostile = false; // pode ter ficado hostil no teste anterior
  frames(5);
  assert(!p.target && !mine().length && !e.hostile);
  p.target = e; p.firing = true; frames(5);
  assert(!mine().length);
  p.auto = p.firing = false;
}

// combate: quem atirou não fica a salvo ao entrar na base. Enquanto dura o combate os inimigos seguem atirando e a cura
// rápida não liga; passado o tempo sem atirar nem apanhar, a zona protege de novo e o inimigo que desistiu volta inteiro
{
  reset();
  const e = nearest('raider');
  put(e, BASE.x + BASE.r + 260, BASE.y); e.hp = e.t.hp; e.sh = e.t.sh; e.cd = 0; // logo além da faixa onde inimigo não entra
  p.x = p.tx = BASE.x + BASE.r + 20; p.y = p.ty = BASE.y; p.target = e; p.firing = true; // um passo fora da base
  for (let i = 0; i < 600 && e.hp + e.sh >= e.t.hp + e.t.sh; i++) { p.hp = Math.max(p.hp, 500); frames(1); } // atira até ferir o inimigo (uma salva inteira pode errar)
  assert(e.hp + e.sh < e.t.hp + e.t.sh && e.hostile && p.fight > COMBAT - 2, 'o combate começa ao atirar');
  p.x = p.tx = BASE.x + BASE.r - 30; shots.length = 0; e.cd = 0; p.cd = 0; // volta para dentro da base, ainda mirando e atirando
  const hp0 = p.hp + p.sh, keepM = [...save.mods]; save.mods.push('M1');
  let fired = 0;
  for (let i = 0; i < 200; i++) { p.hp = Math.max(p.hp, 500); p.launch = 0; frames(1); fired += mine().length; } // ~3 s dentro da base, sem morrer
  save.mods.length = 0; save.mods.push(...keepM);
  assert.equal(fired, 0, 'de dentro da base o jogador não atira nem lança mísseis, mesmo em combate');
  p.firing = false; p.target = null;
  assert(atBase() && p.fight > 0 && e.hostile, 'dentro da base, ainda em combate');
  assert(p.hp + p.sh < hp0, 'o inimigo continua acertando quem entrou na base em combate');
  assert(e.hp + e.sh < e.t.hp + e.t.sh, 'e não se recupera enquanto a luta dura');
  // fora do alcance dele (fundo da base), sem atirar: o combate acaba, a zona volta a proteger e o inimigo se recupera
  p.x = p.tx = BASE.x; shots.length = 0;
  for (let i = 0; i < (COMBAT + 1) / .05 && p.fight > 0; i++) update(.05);
  frames(1);
  assert(p.fight === 0 && !e.hostile && e.hp === e.t.hp && e.sh === e.t.sh, 'fim do combate: inimigo inteiro de novo');
  const hurt = p.hp = stats().maxHp / 2; frames(30);
  assert(p.hp > hurt * 1.15, 'a salvo, a cura rápida liga');
  // sem robô de reparo, fora da base a vida não volta, por mais que o jogador espere; o escudo volta
  const mods0 = [...save.mods]; save.mods.splice(0, save.mods.length, ...mods0.filter(k => MODS[k].type !== 'repair'));
  p.x = p.tx = BASE.x + 1200; p.y = p.ty = BASE.y + 1200; p.hp = hurt; p.sh = 0; // fora da base, na faixa dos Drones, que não atacam sozinhos
  for (let i = 0; i < 600; i++) { for (const o of enemies) o.hostile = false; update(.05); if (p.hp < hurt) p.hp = hurt; } // 30 s; se alguém acertar, repõe
  assert.equal(p.hp, hurt, 'fora da base a vida não se recupera');
  assert(p.sh > 0 || stats().maxSh === 0, 'o escudo se recupera em qualquer lugar');
  save.mods.splice(0, save.mods.length, ...mods0);
  p.x = p.tx = BASE.x; p.y = p.ty = BASE.y; p.hp = stats().maxHp;
  // o chefe não se recupera ao desistir: a luta contra ele é em várias investidas
  toSilent();
  const b = enemies.find(o => o.t === BOSS)!; b.hp = 1000; b.hostile = true; frames(1);
  assert(!b.hostile && b.hp === 1000);
  toHome();
}

// inimigos não chegam perto da base: nem perseguindo o jogador que está logo fora da zona segura, nem vagando
{
  reset();
  const e = nearest('raider');
  p.x = p.tx = BASE.x; p.y = p.ty = BASE.y + BASE.r + 30; p.target = null; p.hp = 1e9; // jogador como isca, logo abaixo da zona segura, sem morrer
  put(e, BASE.x - 720, BASE.y); e.hostile = true; // ao lado da base: o caminho reto até o jogador passa por dentro da faixa proibida
  for (let i = 0; i < 1000; i++) { update(.016); for (const o of enemies) assert(Math.hypot(o.x - BASE.x, o.y - BASE.y) >= KEEP_OUT - 1e-6); }
  assert(Math.hypot(e.x - p.x, e.y - p.y) < 300); // contornou a base pela borda e chegou ao jogador
  // casa colada na base, sem nenhum ponto válido em volta para vagar: ele fica parado em casa, e a simulação não trava
  put(e, BASE.x - 720, BASE.y); e.hostile = false; p.x = p.tx = BASE.x; p.y = p.ty = BASE.y; frames(50);
  assert(e.x === BASE.x - 720 && e.y === BASE.y);
  p.hp = stats().maxHp; shots.length = 0;
}

// salva do Leviatã: com o casco a 75% ou menos, seis teleguiados rápidos, um por segundo, saindo alternados pela esquerda
// e pela direita dele; o rodízio espera, e a próxima salva só vem depois de every segundos. O teleguiado que atravessa
// a nave na esquiva perde a trava.
{
  reset(); toSilent();
  const b = enemies.find(o => o.t === BOSS)!, V = ENEMY_MISSILE.volley;
  const hold = () => { enemies.length = 0; enemies.push(b); b.cd = 1e9; put(b, 3000, 2000); b.a = 0; b.hostile = true; };
  p.x = p.tx = 3500; p.y = p.ty = 2000; p.hp = 1e6; p.sh = 0;
  const watch = (secs: number) => { const got: Strike[] = []; for (let i = 0; i < secs * 60; i++) { hold(); frames(1); got.push(...strikes.filter(s => !got.includes(s))); strikes.length = 0; } return got; };
  b.mcd = 99; assert(!watch(2).length, 'com o casco acima de 75%, nada de salva');
  b.hp = BOSS.hp * V.hp; b.mcd = 0;
  const salvo = watch(V.n * V.gap - .5);
  assert.deepEqual(salvo.map(s => Math.sign(s.side!)), [-1, 1, -1, 1, -1, 1].slice(0, V.n), 'seis, alternando esquerda e direita');
  assert(salvo.every(s => s.homing && s.speed > Math.max(...FLEET.map(k => SHIPS[k].levels[MAX_LEVEL - 1].speed)) + 3 * MODS.E2.val), 'teleguiados mais rápidos que qualquer nave, e o rodízio esperou');
  assert(!watch(V.every - 2).some(s => s.side), 'a próxima salva demora');
  // na esquiva, o teleguiado atravessa e perde a trava
  strikes.length = 0; enemies.length = 0; p.ghost = DODGE.time;
  const m: Strike = {src: b, a: 0, len: 2000, warn: 0, warn0: 0, dmg: 300, x: p.x - 200, y: p.y, flown: 0, live: true, speed: V.speed, homing: true, turn: V.turn};
  strikes.push(m); for (let i = 0; i < 20 && m.homing; i++) frames(1);
  assert(!m.homing, 'atravessou na esquiva: perdeu a trava');
  p.ghost = 0; strikes.length = 0; reset(); toHome();
}

// chefe, no papel: a nave de ataque no nível 20 com tudo Mk3 e os P.E.T.s no nível 3 vence sozinha numa investida, com
// folga curta; no nível 14, igualmente equipada, não consegue de uma vez. Mexeu na vida ou no dano do chefe, nos níveis
// da nave, nos itens Mk3 ou nos níveis do P.E.T.? Esta conta diz se ainda vale.
{
  const duel = (level: number, lv = 2) => { // quantas vezes o tempo que a nave aguenta cobre o tempo que ela leva para matar
    const h = SHIPS.astraeus.levels[level - 1], s = h.slots, acc = Math.min(1, ACCURACY + MODS.A3.val / 100), pets = 1 + s.pet * PET_LEVELS[lv].dmg / 100;
    const dps = (s.laser * MODS.L3.val * pets + s.missile * MODS.M3.val / MISSILE_CD) * acc; // lasers (e os P.E.T.s) + um míssil por recarga
    const burst = s.missile * MISSILE_CHARGES * MODS.M3.val * acc;                    // as cargas que já começam prontas
    const kill = (BOSS.hp + BOSS.sh - burst) / dps, last = (h.hp + s.shield * MODS.S3.val) / (BOSS.dmg / 1.3); // 1,3 s = ciclo de tiro dos inimigos
    return last / kill;
  };
  assert(duel(20) > 1.1 && duel(20) < 1.3, `nível 20 (P.E.T.s nível 3) contra o chefe tem de ter folga curta: aguenta ${duel(20).toFixed(2)}x o tempo de matar`);
  assert(duel(20, 3) > duel(20), 'P.E.T.s no nível 4 dão mais folga');
  assert(duel(14, 3) < 1, `no nível 14 não deveria vencer de uma vez, nem com P.E.T.s no nível 4: ${duel(14, 3).toFixed(2)}x`);
}

// chefe: um só, rondando o ponto dele; destruído, paga a recompensa e só volta depois de BOSS_RESPAWN segundos
{
  reset(); toSilent();
  const bosses = () => enemies.filter(e => e.t === BOSS), b = bosses()[0], c0 = save.credits;
  assert.equal(bosses().length, 1);
  assert(Math.hypot(b.x - BOSS_AT.x, b.y - BOSS_AT.y) < 600, 'o chefe se afastou do ponto dele');
  b.hp = 1; b.sh = 0; b.lastHit = Infinity; // sem regenerar o escudo enquanto os tiros não chegam
  for (let i = 0; i < 3000 && bosses().length; i++) { park(b, 150); p.target = b; p.firing = true; p.hp = 1e9; update(.016); } // vida reposta a cada quadro: o chefe não pode matar o jogador antes
  assert(!bosses().length && save.credits === c0 + BOSS.reward);
  // espólio: o chefe deixa um cubo com o chip de dano; passar por cima leva para o inventário
  assert.deepEqual(drops.map(d => d.item), [BOSS_DROP]);
  const inv0 = save.inv.length, cube = drops[0];
  p.x = p.tx = cube.x + PICKUP_R + 40; p.y = p.ty = cube.y; frames(1);
  assert(drops.length === 1 && save.inv.length === inv0, 'de longe não recolhe');
  p.tx = cube.x; for (let i = 0; i < 100 && drops.length; i++) frames(1);
  assert(!drops.length && save.inv.at(-1) === BOSS_DROP && save.inv.length === inv0 + 1, 'recolhido ao passar por cima');
  // o chip de dano: +20% em lasers e mísseis; dois equipados não somam
  { const mods0 = [...save.mods], base0 = stats();
    save.mods.push(save.inv.pop()!);
    assert(stats().boost === 1.2 && stats().dmg === Math.round(base0.dmg * 1.2));
    save.mods.push('C2'); assert.equal(stats().boost, 1.2, 'dois chips de dano não somam');
    save.mods.length = 0; save.mods.push(...mods0); }
  p.firing = false; p.target = null; p.x = p.tx = S.spawn.x; p.y = p.ty = S.spawn.y; // espera na chegada, entre os Drones Elite (passivos)
  const wait = BOSS_RESPAWN / .05;
  for (let i = 0; i < wait - 20; i++) { p.hp = 1e9; update(.05); }
  assert.equal(bosses().length, 0);
  for (let i = 0; i < 40; i++) { p.hp = 1e9; update(.05); }
  assert.equal(bosses().length, 1);
  shots.length = 0; toHome();
}

// população por faixas: cada tipo tem a cota dele (mix) e vive na faixa de distância dele, os fracos perto da base;
// quem morre é reposto por outro do mesmo tipo, na mesma faixa
{
  reset();
  const count = (t: typeof ENEMIES[number]) => enemies.filter(e => e.t === t && !guards.has(e)).length, fromBase = (e: {hx: number; hy: number}) => Math.hypot(e.hx - BASE.x, e.hy - BASE.y);
  assert.deepEqual(M.enemies.map(count), M.mix, 'a cota de cada tipo');
  assert(!enemies.some(e => e.t.key === 'dreadnought' || e.t === BOSS), 'no mapa inicial não há Dreadnoughts nem o Leviatã');
  const avg = M.enemies.map(t => { const l = enemies.filter(e => e.t === t).map(fromBase); return l.reduce((a, b) => a + b, 0) / l.length; });
  for (let i = 1; i < avg.length; i++) assert(avg[i] > avg[i - 1], `tipo ${i} mais longe da base que o ${i - 1}: ${avg.map(Math.round)}`);
  assert(enemies.filter(e => e.t === ENEMIES[0]).every(e => fromBase(e) < 2700), 'os mais fracos nascem perto da base');
  // limpar os fracos perto da base: voltam os mesmos tipos, na mesma faixa
  p.x = p.tx = 3000; p.y = p.ty = 3000;
  for (let i = enemies.length; i--;) if (enemies[i].t === ENEMIES[0]) enemies.splice(i, 1);
  frames(1);
  assert.deepEqual(M.enemies.map(count), M.mix, 'os destruídos foram repostos pelo mesmo tipo');
  assert(enemies.filter(e => e.t === ENEMIES[0]).every(e => fromBase(e) < 2700));
  // Rotas Silenciosas: o mesmo padrão, a partir da chegada pelo portal; Drones Elite perto, Dreadnoughts Prime no fundo
  toSilent();
  const fromGate = (e: {hx: number; hy: number}) => Math.hypot(e.hx - S.spawn.x, e.hy - S.spawn.y);
  assert.deepEqual(S.enemies.map(count), S.mix);
  const far = S.enemies.map(t => { const l = enemies.filter(e => e.t === t).map(fromGate); return l.reduce((a, b) => a + b, 0) / l.length; });
  for (let i = 1; i < far.length; i++) assert(far[i] > far[i - 1], `rotas: tipo ${i} mais longe da chegada: ${far.map(Math.round)}`);
  assert(enemies.filter(e => e.t.key === 'dreadnought').every(e => fromGate(e) > 3000), 'os Dreadnoughts nascem longe da chegada');
  assert.equal(enemies.filter(e => e.t === BOSS).length, 1, 'o Leviatã mora aqui');
  toHome();
}
// casa: um inimigo forte atraído em direção à base desiste ao se afastar LEASH de casa, se recupera e volta
{
  reset();
  const e = enemies.find(o => o.t.name === 'Raider Elite')!, h = {x: e.hx, y: e.hy}, dir = Math.atan2(BASE.y - h.y, BASE.x - h.x);
  put(e, h.x, h.y); e.hp = e.t.hp / 2; e.hostile = true;
  let far = 0;
  for (let i = 0; i < 4000; i++) { // o jogador foge na direção da base, sempre 350 à frente dele, como isca
    p.x = p.tx = e.x + Math.cos(dir) * 350; p.y = p.ty = e.y + Math.sin(dir) * 350; p.hp = 1e9;
    update(.05); far = Math.max(far, Math.hypot(e.x - h.x, e.y - h.y));
  }
  const leash = e.t.leash ?? LEASH;
  assert(far > leash * .8 && far < leash + 80, `foi até ${Math.round(far)} de casa`);
  assert(Math.hypot(e.x - BASE.x, e.y - BASE.y) > 3000, 'não chegou nem perto da base');
  assert.equal(e.hp, e.t.hp, 'desistiu e se recuperou');
  p.x = p.tx = BASE.x; p.y = p.ty = BASE.y; p.hp = stats().maxHp; shots.length = 0; // o jogador some: ele volta para casa e fica por lá
  for (let i = 0; i < 2000; i++) update(.05);
  assert(Math.hypot(e.x - h.x, e.y - h.y) < 600, 'voltou para perto de casa');
  // (quem mora no caminho de um NPC é empurrado pelo casco dele: esses ficam de fora da conta)
  const shoved = (o: Enemy) => npcs.some(n => Math.hypot(o.hx - n.x, o.hy - n.y) < NPCS[n.id].r * 1.5 + 2000);
  for (const o of enemies) if (!shoved(o)) assert(Math.hypot(o.x - o.hx, o.y - o.hy) < (o.t.leash ?? LEASH) + 80, `${o.t.name} longe de casa`);
}

// reposição: quem substitui os inimigos destruídos nasce longe do jogador, nunca na área que ele está limpando
{
  reset();
  p.x = p.tx = 3000; p.y = p.ty = 2000; p.target = null; shots.length = 0;
  const old = new Set([...enemies.filter(e => guards.has(e)), ...enemies.filter(e => e.t !== BOSS && !guards.has(e)).slice(15)]); // guardas não são repostos: ficam fora
  for (let i = enemies.length; i--;) if (enemies[i].t !== BOSS && !old.has(enemies[i])) enemies.splice(i, 1); // 15 destruídos de uma vez
  frames(1);
  const fresh = enemies.filter(e => e.t !== BOSS && !old.has(e));
  assert.equal(fresh.length, 15);
  for (const e of fresh) assert(Math.hypot(e.x - p.x, e.y - p.y) >= CLEAR - 5, 'inimigo renasceu perto do jogador');
}

// as três naves, na ordem do hangar: ataque, defesa, mineração. O Cruzador UNSA (NPC) já está no código, mas fora do jogo
assert.deepEqual(FLEET, ['astraeus', 'cruiser', 'northstar']);
assert(NPCS.unsa.r > MAPS.silent.boss!.def.r * 2, 'o Cruzador UNSA é enorme');
// NPCs: o Cruzador UNSA anda bem devagar pela rota dele em Outer Space, longe da base; é sólido: não deixa nada passar
// por dentro (nem a nave do jogador, nem inimigos) e nada nasce dentro dele
{
  reset();
  assert(!keys(MAPS).some(k => MAPS[k].npcs?.length), 'por enquanto, nenhum NPC no jogo: o cruzador e a Fúria estão só no código');
  M.npcs = [FURIA_PATROL]; toSilent(); toHome(); // a Fúria na ronda dela, só durante este teste
  const d = M.npcs!.find(o => o.id === 'furia')!, n = npcs.find(o => o.id === 'furia')!, side = NPCS.furia.w * NPCS.furia.r * 1.5 + 300;
  const far = {x: n.x - Math.sin(n.a) * side, y: n.y + Math.cos(n.a) * side};
  assert(NPCS.furia.r === NPCS.unsa.r * 1.5, 'a Fúria tem 1,5x o tamanho do cruzador');
  assert(d.route.every(q => Math.hypot(q.x - BASE.x, q.y - BASE.y) > BASE.r + NPCS.furia.r * 1.5 + 100) && d.route.every(q => Math.hypot(q.x - M.portals[0].x, q.y - M.portals[0].y) > NPCS.furia.r * 1.5 + 100), 'a rota passa longe da base e do portal');
  const n0 = {x: n.x, y: n.y}; frames(60);
  const went = Math.hypot(n.x - n0.x, n.y - n0.y);
  assert(went > d.speed * .9 && went < d.speed * 1.1, `anda devagar: ${went.toFixed(1)} em 1 s`);
  assert(solid({x: n.x, y: n.y}, 0, false) && !solid({x: n.x - Math.sin(n.a) * side, y: n.y + Math.cos(n.a) * side}, 0, false), 'o casco ocupa o centro e não o lado de fora');
  // atravessar pelo meio: sai do outro lado? não; a nave fica sempre fora do casco
  p.x = p.tx = far.x; p.y = p.ty = far.y; p.hp = 1e9;
  p.tx = n.x + Math.sin(n.a) * side; p.ty = n.y - Math.cos(n.a) * side;
  let inside = false;
  for (let i = 0; i < 600; i++) { frames(1); p.hp = 1e9; if (solid({x: p.x, y: p.y}, 0, false)) inside = true; }
  assert(!inside, 'a nave do jogador não entra no casco');
  assert(!enemies.some(e => solid({x: e.x, y: e.y}, 0, false)) && !rocks.some(k => solid(k, 0, false)), 'nenhum inimigo ou asteroide dentro do casco');
  delete M.npcs; toSilent(); toHome(); reset();
}
// o Ferrão (lacaio da Poliveira) só existe no setor dela; a Fúria (a nave dela) já tem modelo e pontos de tiro, mas ainda não está em nenhum mapa
for (const [key, def] of [['ferrao', FERRAO], ['furia', FURIA]] as const)
  assert.deepEqual([HARD[key].length > 0 && ENGINES[key].length > 0, ...keys(MAPS).filter(k => [...MAPS[k].enemies, ...(MAPS[k].guards ?? []).map(g => g.def), ...(MAPS[k].boss ? [MAPS[k].boss!.def] : [])].includes(def))], key === 'ferrao' ? [true, 'poliveira'] : [true], key);
{ // o setor da Poliveira: chega-se pelas Rotas Silenciosas, fora do alcance do Leviatã, e lá só há Ferrões, que pagam mais que o Dreadnought Prime
  const P = MAPS.poliveira, gate = S.portals.find(g => g.to === 'poliveira')!;
  assert(Math.hypot(gate.x - BOSS_AT.x, gate.y - BOSS_AT.y) > BOSS.range! + 200 && Math.hypot(P.portals[0].tx - BOSS_AT.x, P.portals[0].ty - BOSS_AT.y) > BOSS.range! + 200, 'o portal do setor fica fora do alcance do Leviatã');
  reset(); toSilent(); p.x = p.tx = gate.x; p.y = p.ty = gate.y; frames(1);
  assert(world.map === 'silent' && guard.open && guard.at === gate, 'no portal, pergunta antes de ir'); go(); frames(1);
  assert.equal(world.map, 'poliveira', 'o portal das Rotas leva ao setor');
  assert(enemies.length === P.population && enemies.every(e => e.t === FERRAO), 'só Ferrões no setor');
  assert(FERRAO.reward > ENEMIES[5].reward && FERRAO.reward / (FERRAO.hp + FERRAO.sh) > ENEMIES[5].reward / (ENEMIES[5].hp + ENEMIES[5].sh), 'o Ferrão compensa mais que o Dreadnought Prime');
  toHome(); reset();
}
// flare e esquiva: o flare tira a trava só dos teleguiados por perto, e tem recarga; a esquiva deixa passar mísseis e
// lasers por meio segundo, e depois o dano volta. Os mísseis dos inimigos acompanham o nível deles.
{
  reset(); toHome(); p.x = p.tx = 3000; p.y = p.ty = 3000; frames(1);
  const ops = save.ops; save.ops = {id: 'calibracao-flare', stage: 'active', n: 0}; // as calibrações contam pela simulação
  const src = enemies[0], missile = (o: Partial<Strike>): Strike => ({src, a: 0, len: 2000, warn: 0, warn0: 0, dmg: 300, x: p.x - 600, y: p.y, flown: 0, live: true, speed: 380, ...o});
  const near = missile({homing: true}), far = missile({homing: true, x: p.x - FLARE.reach - 400}), straight = missile({});
  strikes.push(near, far, straight); p.flare = true; frames(1);
  assert(!near.homing && far.homing && near.a !== 0 && straight.a === 0, 'o flare desvia só os teleguiados ao alcance');
  assert(p.flareCd > FLARE.cd - 1 && events.some(e => e.kind === 'flare'), 'e entra na recarga');
  const again = missile({homing: true}); strikes.push(again); p.flare = true; frames(1);
  assert(again.homing && !p.flare, 'na recarga, apertar de novo não faz nada (nem fica guardado)');
  assert.equal(save.ops!.n, 1, 'o flare que tirou a trava de um teleguiado conta na calibração');
  assert.equal(p.flares, FLARE.charges - 1, 'cada flare gasta uma isca');
  for (let n = p.flares; n > 0; n--) { // ainda no aviso não há trava para perder: a isca se gasta à toa
    const warned = missile({homing: true, live: false, warn: 5}); strikes.push(warned); p.flareCd = 0; p.flare = true; frames(1);
    assert(warned.homing && p.flares === n - 1, 'o teleguiado ainda no aviso não perde a trava');
  }
  p.flareCd = 0; p.flare = true; frames(1);
  assert(!events.some(e => e.kind === 'flare') && p.flareCd === 0, 'sem iscas, o flare não sai');
  p.x = p.tx = BASE.x; p.y = p.ty = BASE.y; p.lastHit = p.lastShot = -99; frames(1);
  assert.equal(p.flares, FLARE.charges, 'a salvo na base, as iscas são repostas');
  p.x = p.tx = 3000; p.y = p.ty = 3000; frames(1);
  save.ops = {id: 'calibracao-esquiva', stage: 'active', n: 0};
  strikes.length = 0; enemies.length = 0;
  p.dodge = true; frames(1);
  assert(p.ghost > 0 && p.dodgeCd > DODGE.cd - 1, 'a esquiva começa, com recarga');
  for (let i = 0; i < 60 && p.dash.t >= 0; i++) frames(1); // o impulso termina antes da esquiva: o míssil vem na linha da nave já parada
  const life = () => p.hp + p.sh, l0 = life();
  strikes.push(missile({x: p.x - 60, y: p.y, speed: ENEMY_MISSILE.speed}));
  frames(5); assert(life() >= l0 && strikes.length === 1, 'na esquiva, o míssil atravessa a nave');
  assert.equal(save.ops!.n, 1, 'e conta na calibração uma vez por esquiva, não por quadro em que o míssil passa');
  strikes.length = 0;
  for (let i = 0; i < 60 && p.ghost > 0; i++) frames(1);
  assert(p.ghost === 0, 'a esquiva dura meio segundo');
  p.dodge = true; frames(1); assert(p.ghost === 0, 'e não volta antes da recarga');
  const l1 = life(); strikes.push(missile({x: p.x - 60, speed: ENEMY_MISSILE.speed})); frames(5);
  assert(life() < l1, 'fora da esquiva, o míssil acerta');
  // o impulso: para onde o mouse aponta, a distância certa, girando para o lado da curva; parada, fica onde chegou
  const dash = (to: { x: number; y: number }) => {
    reset(); toHome(); enemies.length = 0; p.x = p.tx = 3000; p.y = p.ty = 3000; p.a = -Math.PI / 2; p.dodgeCd = 0; frames(1); // apontando para cima
    p.a = -Math.PI / 2; p.dodge = true; p.dodgeTo = to; frames(1);
    const side = p.dash.side; for (let i = 0; i < 60 && p.dash.t >= 0; i++) frames(1);
    return {side, dx: p.x - 3000, dy: p.y - 3000};
  };
  let d = dash({x: 4000, y: 3000});
  assert(Math.abs(d.dx - DODGE.dash) < 1 && Math.abs(d.dy) < 1 && d.side === 1, `impulso para a direita, girando para a direita: ${d.dx.toFixed(1)}`);
  for (let i = 0; i < 60; i++) frames(1);
  assert(Math.abs(p.x - 3000 - DODGE.dash) < 1, 'parada, fica onde o impulso a deixou');
  d = dash({x: 2000, y: 3000}); assert(d.dx < -DODGE.dash + 1 && d.side === -1, 'para a esquerda, girando para a esquerda');
  reset(); toHome(); enemies.length = 0; p.x = 3000; p.y = 3000; p.tx = 3000; p.ty = 1000; p.dodgeCd = 0; frames(1);
  p.dodge = true; p.dodgeTo = {x: 4000, y: 3000}; frames(1);
  assert(p.tx === 3000 && p.ty === 1000, 'voando para um destino, ele continua o mesmo depois do impulso');
  p.dodgeCd = p.ghost = 0; p.dash.t = -1;
  // laser: um Raider colado, já atirando; na esquiva os tiros passam, depois voltam a acertar
  reset(); toHome(); p.x = p.tx = 3000; p.y = p.ty = 3000; frames(1); enemies.length = 0;
  p.dodgeCd = 0; p.dodge = true; frames(1); // a recarga da esquiva de antes ainda corria
  enemies.push({t: ENEMIES[2], x: p.x + 120, y: p.y, wx: p.x, wy: p.y, hx: p.x, hy: p.y, back: false, mcd: 99, atk: 0, a: 0, hp: ENEMIES[2].hp, sh: ENEMIES[2].sh, cd: 0, lastHit: -99, hostile: true});
  const l2 = life(); for (let i = 0; i < 25; i++) frames(1); // 0,4 s
  assert(life() >= l2, 'na esquiva, os lasers atravessam');
  for (let i = 0; i < 180; i++) frames(1);
  assert(life() < l2, 'depois, voltam a acertar');
  // esquiva perfeita: um míssil no ar ia bater em até DODGE.perfect segundos, e a recarga zera; cedo demais, recarga cheia
  reset(); toHome(); p.x = p.tx = 3000; p.y = p.ty = 3000; frames(1); enemies.length = 0; strikes.length = 0; p.dodgeCd = p.ghost = 0;
  const fly = (dx: number) => missile({x: p.x - dx, y: p.y, speed: ENEMY_MISSILE.speed});
  strikes.push(fly(ENEMY_MISSILE.speed * DODGE.perfect * .6)); p.dodge = true; frames(1);
  assert(p.ghost > 0 && p.dodgeCd === 0 && events.some(e => e.kind === 'dodge' && e.perfect), 'no instante do impacto: esquiva perfeita, sem recarga');
  strikes.length = 0; strikes.push(fly(ENEMY_MISSILE.speed * DODGE.perfect * 3)); p.dodge = true; frames(1);
  assert(p.dodgeCd > DODGE.cd - 1 && events.some(e => e.kind === 'dodge' && !e.perfect), 'cedo demais: recarga cheia');
  p.flareCd = p.dodgeCd = p.ghost = 0; strikes.length = 0; reset();
  if (ops) save.ops = ops; else delete save.ops;
}
assert(!ENEMIES[3].followUp && ENEMIES[4].followUp && ENEMIES[5].followUp, 'do Dreadnought para cima, os mísseis vêm em rajada de dois');
assert(!ENEMIES[2].attacks?.includes('homing') && ['line', 'homing'].every(k => ENEMIES[3].attacks!.includes(k as 'line')) && ENEMIES[4].attacks!.includes('homing')
       && ['line', 'homing', 'cone'].every(k => ENEMIES[5].attacks!.includes(k as 'line')), 'mísseis pelo nível: Raider reto; Elite e Dreadnought com teleguiado; Prime também em leque');
// eventos do setor: o enxame paga o bônus só se for destruído inteiro e não mexe na população comum; o que sobra dele
// vai embora no fim, sem pagar; o asteroide raro some no fim; sair do mapa encerra o evento
{
  reset(); toHome();
  happening.next = -1; frames(1);
  assert(!happening.now && happening.next > 0 && happening.next < Infinity, 'o primeiro evento fica marcado para daqui a pouco');
  happening.next = Infinity; frames(1);
  const common = enemies.length;
  happen('swarm'); const h = happening.now!;
  assert(news.length === 1 && h.swarm.length === HAPPENINGS.swarm.count && h.swarm.every(e => e.t === SWARM), 'o enxame nasce junto, com aviso');
  frames(1); assert.equal(enemies.length, common + HAPPENINGS.swarm.count, 'o enxame não entra na cota do mapa');
  const c0 = save.credits;
  for (const e of h.swarm) enemies.splice(enemies.indexOf(e), 1); // destruídos (a recompensa de cada um é a de sempre)
  frames(1);
  assert(save.credits === c0 + HAPPENINGS.swarm.bonus && !happening.now && happening.next > 0 && news.length === 1, 'enxame destruído inteiro: bônus e fim');
  happening.next = Infinity; happen('swarm'); const left = [...happening.now!.swarm]; happening.now!.until = 0;
  const c1 = save.credits; frames(1);
  assert(!happening.now && save.credits === c1 && !enemies.some(e => left.includes(e)) && left.every(e => e.hp <= 0), 'no fim, o resto do enxame vai embora sem bônus');
  happening.next = Infinity; happen('rock'); const rock = happening.now!.rock!;
  assert(rocks.includes(rock) && rock.ore === 'blue' && Math.hypot(rock.x - BASE.x, rock.y - BASE.y) > HAPPENINGS.rock.from, 'o asteroide raro aparece longe da base');
  happening.now!.until = 0; frames(1); assert(!rocks.includes(rock) && !happening.now, 'e some no fim');
  happening.next = Infinity; happen('swarm'); toSilent(); assert(!happening.now, 'sair do mapa encerra o evento');
  toHome(); assert(!happening.now && happening.next < Infinity, 'e voltar não puxa outro na hora: espera o intervalo');
  happening.next = Infinity;
  { // a Fúria, no setor da Poliveira: sai do canto inferior direito com a buzina, caçando, um pouco mais rápida que a nave;
    // só termina saindo do setor: pelo portal paga o bônus, destruído não. Antes, o Fabrício capta o sinal, sem mandar sair.
    const P = MAPS.poliveira, exit = P.portals[0], st = stats();
    const here = () => world.map, ev = () => happening.now; // lidos por função: o TypeScript não guarda o que as asserções de antes concluíram
    const away = () => { reset(); delete save.seen; travel('poliveira', 4500, 3000); p.lastHit = p.lastShot = -99; frames(1); happening.next = Infinity; happen('furia'); return happening.now!.foe!; };
    let foe = away();
    assert(events.some(e => e.kind === 'braam') && enemies.includes(foe) && foe.hostile, 'chega com a buzina, já caçando');
    assert(Math.hypot(foe.x - exit.x, foe.y - exit.y) > Math.hypot(p.x - exit.x, p.y - exit.y), 'do lado oposto ao portal');
    assert.deepEqual([happening.now!.x, happening.now!.y], [exit.x, exit.y], 'o marcador aponta a saída');
    assert(foe.t.speed > st.speed && foe.t.dmg === Math.round(st.maxHp * HAPPENINGS.furia.dmg), 'um pouco mais rápida que a nave, com dano pela vida dela');
    const d0 = Math.hypot(foe.x - p.x, foe.y - p.y); frames(60); p.hp = stats().maxHp;
    assert(Math.hypot(foe.x - p.x, foe.y - p.y) < d0 && happening.now, 'vem atrás do piloto, e o tempo não acaba com a caçada');
    let c0 = save.credits; p.x = p.tx = exit.x; p.y = p.ty = exit.y; frames(1); go();
    assert(here() === 'silent' && !ev() && save.credits === c0 + HAPPENINGS.furia.bonus && calls[0] === FURIA_TALKS.escaped, 'saiu pelo portal: escapou, com bônus e a conversa');
    foe = away(); c0 = save.credits; p.hp = -1e6; frames(1); // bem negativa: o robô de reparo ainda conserta um pouco neste quadro
    assert(here() === HOME && !ev() && save.credits === c0 && calls[0] === FURIA_TALKS.lost, 'destruído: volta à base, sem bônus');
    const F = HAPPENINGS.furia, said: Line[][] = [], text = (ls: Line[]) => ls.map(l => typeof l === 'string' ? l : l[1]).join(' ');
    const listen = (x: number, y: number, n: number) => { p.x = p.tx = x; p.y = p.ty = y; for (let i = 0; i < n && !ev(); i++) { frames(1); p.hp = 1e9; said.push(...calls); } };
    reset(); delete save.seen; travel('poliveira', P.spawn.x, P.spawn.y); happening.next = 0;
    listen(P.spawn.x, P.spawn.y, 60 * 20);
    assert.deepEqual(said, [FURIA_TALKS.signals[0].lines], 'ao chegar, só a primeira conversa do sinal, e nenhum evento sorteado');
    listen(F.lair.x - 5000, F.lair.y - 2000, 60 * 10); listen(F.lair.x - 2500, F.lair.y - 1500, 60 * 10);
    assert.deepEqual(said, FURIA_TALKS.signals.map(c => c.lines), 'o sinal cresce, conversa por conversa, conforme a nave se aproxima do canto');
    assert(!ev() && said.every(c => !/portal|saia|volte/i.test(text(c))), 'sem a Fúria ainda, e ninguém manda sair');
    listen(F.lair.x - F.lair.r + 100, F.lair.y, 1);
    assert(ev()?.kind === 'furia' && calls[0] === FURIA_TALKS.appear && /portal/.test(text(FURIA_TALKS.appear)), 'perto do canto, ela sai de lá, e só então mandam sair');
    assert.deepEqual(parseSave(JSON.parse(JSON.stringify(save)))?.seen, ['furia'], 'ela aparecer fica salvo com o progresso');
    said.length = 0; travel('silent', 700, 700); travel('poliveira', P.spawn.x, P.spawn.y);
    listen(P.spawn.x, P.spawn.y, 60 * 20); listen(F.lair.x, F.lair.y, 60 * 20);
    assert(!ev() && !said.length, 'uma vez por piloto: na visita seguinte, nem ela nem as conversas do sinal');
    delete save.seen;
    happening.next = Infinity; toHome(); reset();
  }
  { // o asteroide raro só é sorteado para quem tem o Minerador Mk3 (equipado ou guardado)
    const mods = [...save.mods], inv = [...save.inv], draws = (n: number) => { let rock = 0; for (let i = 0; i < n; i++) { happening.next = 0; frames(1); if (happening.now?.kind === 'rock') rock++; happening.now!.until = 0; frames(1); } return rock; };
    save.mods = save.mods.filter(k => MODS[k].type !== 'mining'); save.inv = [];
    assert(!canMineRare() && draws(20) === 0, 'sem o Mk3, só enxame');
    save.inv = ['D3']; assert(canMineRare() && draws(20) > 0, 'com o Mk3 no inventário, o asteroide entra no sorteio');
    save.mods = mods; save.inv = inv; happening.next = Infinity;
  }
  toHome(); reset();
}
// dados dos mapas: o inicial tem base, e todo portal leva a um ponto dentro do mapa de destino, longe dos portais de lá
assert(M.base, 'o mapa inicial precisa de base');
for (const k of keys(MAPS)) for (const g of MAPS[k].portals) {
  const to = MAPS[g.to];
  assert(to && g.tx >= 0 && g.tx <= to.w && g.ty >= 0 && g.ty <= to.h, `${k}: portal leva para fora de ${g.to}`);
  for (const o of to.portals) assert(Math.hypot(o.x - g.tx, o.y - g.ty) > PORTAL_R * 2, `${k}: quem chega em ${g.to} cai em cima de um portal`);
}
// troca de mapa (com um mapa de teste, sem base nem chefe, ligado ao inicial por um portal de cada lado)
{
  reset();
  const all = MAPS as Record<string, MapDef>, T = 'teste' as MapKey;
  all.teste = {name: 'Teste', w: 2000, h: 1500, bg: 'mapa-1.png', spawn: {x: 1000, y: 750}, population: 5, enemies: [ENEMIES[0]], asteroids: 3, ores: ['blue'],
               portals: [{x: 300, y: 300, to: HOME, tx: 3000, ty: 2300}]};
  M.portals.push({x: 3000, y: 2000, to: T, tx: 1000, ty: 750});
  p.x = p.tx = 3000 - PORTAL_R - 40; p.y = p.ty = 2000; p.target = null; p.hp = stats().maxHp;
  frames(1); assert.equal(world.map, HOME, 'ainda fora do portal');
  p.tx = 3000; for (let i = 0; i < 200 && !guard.open; i++) frames(1); // voa até o portal
  assert(world.map === HOME && guard.at?.to === T, 'encostou: pergunta, e só vai com o sim');
  guard.open = false; frames(5); assert(world.map === HOME && !guard.open, 'disse não: fica, e não pergunta de novo parado ali');
  p.tx = 2800; for (let i = 0; i < 200 && guard.at; i++) frames(1); p.tx = 3000; for (let i = 0; i < 200 && !guard.open; i++) frames(1);
  assert(guard.open, 'saiu e voltou: pergunta de novo'); go();
  assert.equal(world.map, T);
  assert.deepEqual([p.x, p.y, p.tx, enemies.length, shots.length], [1000, 750, 1000, 0, 0]);
  frames(1);
  assert.equal(enemies.length, 5); // povoado com os inimigos do mapa novo, sem chefe
  assert(rocks.length === 3 && rocks.every(k => k.ore === 'blue' && k.x <= 2000 && k.y <= 1500), 'asteroides do mapa novo');
  assert(enemies.every(e => e.t === ENEMIES[0] && e.x <= 2000 && e.y <= 1500 && Math.hypot(e.x - p.x, e.y - p.y) >= 600));
  // mapa menor que CLEAR: não existe ponto "longe o bastante" do jogador; a reposição fica com o mais longe que achar, sem travar
  enemies.pop(); rocks.pop(); frames(1);
  assert.deepEqual([enemies.length, rocks.length], [5, 3]);
  p.tx = 5000; frames(600); assert.equal(p.x, 2000, 'a nave não sai do mapa menor'); // limites do mapa atual
  // sem base não há zona segura: dá para atirar em qualquer lugar; e quem morre volta para a base do mapa inicial
  const e = enemies.find(o => Math.hypot(o.x + 150 - 300, o.y - 300) > PORTAL_R + 100)!; // longe do portal, para estacionar ao lado sem cair nele
  park(e, 150); p.target = e; p.firing = true; p.cd = 0; frames(1);
  assert(mine().length, 'atira em mapa sem base');
  // morrer: perde o minério do porão e volta com 1 de casco e o escudo vazio; os créditos, o equipamento e a experiência ficam
  const had = {credits: save.credits, mods: save.mods.join(), xp: JSON.stringify(save.xp)};
  save.cargo.purple = 30; save.cargo.blue = 5;
  p.firing = false; p.hp = -1e6; frames(1);
  assert.equal(world.map, HOME); assert.deepEqual([p.x, p.y, p.hp, p.sh], [M.spawn.x, M.spawn.y, 1, 0]);
  assert(Object.values(save.cargo).every(n => n === 0), 'o porão volta vazio');
  assert.deepEqual({credits: save.credits, mods: save.mods.join(), xp: JSON.stringify(save.xp)}, had, 'o resto fica');
  frames(Math.ceil(5.5 / .016)); assert.equal(p.hp, stats().maxHp, 'a base conserta o casco em uns 5 s');
  frames(1); assert.equal(enemies.filter(o => o.t !== BOSS).length, POPULATION);
  // o portal de volta, e a limpeza
  travel(T, 300 + PORTAL_R + 30, 300); p.tx = 300; for (let i = 0; i < 200 && !guard.open; i++) frames(1); go();
  assert.equal(world.map, HOME); assert.deepEqual([p.x, p.y], [3000, 2300]);
  M.portals.pop(); delete all.teste; // só o portal de teste: o portal de verdade do setor fica
  frames(1);
}
// Guardas: dois Raiders Elite perto da nave de Elyra, em Outer Space. Guarda destruído não volta enquanto a nave estiver
// no mapa; ao sair e voltar, sim. E os Drones Elite pelas Rotas Silenciosas.
{
  reset();
  const ship = PLACES['nave-elyra'], posted = () => enemies.filter(e => guards.has(e));
  assert(ship.map === HOME && M.guards!.every(g => Math.hypot(g.x - ship.x, g.y - ship.y) < 400), 'os guardas ficam perto da nave, no mapa inicial');
  toSilent(); assert.equal(enemies.filter(e => e.t === DRONE_ELITE).length, S.mix![0], 'Drones Elite nas Rotas Silenciosas');
  toHome();
  assert(posted().length === 2 && posted().every(e => e.t === ENEMIES[3]), 'dois Raiders Elite de guarda');
  enemies.splice(enemies.indexOf(posted()[0]), 1); frames(1);
  assert.equal(posted().length, 1, 'guarda destruído não volta na hora');
  toSilent(); toHome();
  assert.equal(posted().length, 2, 'voltou ao mapa: os dois de novo');
}

// retomada: o progresso guarda onde a nave estava e como estava, e a hora de cada chefe voltar; recarregar a página
// (resume) não cura, não leva para a base e não ressuscita o chefe antes da hora
{
  reset(); toSilent();
  const boss0 = save.boss, isBoss = () => enemies.some(e => e.t === BOSS), crowd = S.population + (S.guards?.length ?? 0);
  p.x = p.tx = 4321; p.y = p.ty = 1234; p.hp = 77; p.sh = 5; persist();
  assert.deepEqual(save.pos, {map: 'silent', x: 4321, y: 1234, hp: 77, sh: 5}, 'todo salvamento leva a posição e o estado da nave');
  assert.deepEqual(parseSave(JSON.parse(JSON.stringify(save)))!.pos, save.pos, 'e isso sobrevive a ser gravado e lido');
  assert.equal(parseSave({credits: 0, ship: 'scout', mods: [], pos: {map: 'mapa-que-nao-existe', x: 1, y: 1, hp: 1, sh: 1}})!.pos, undefined);
  save.boss = {silent: Date.now() + 60_000}; // chefe destruído há pouco: só volta daqui a um minuto
  travel(HOME, BASE.x, BASE.y); p.hp = stats().maxHp; // "recarrega a página": a nave começaria na base, inteira
  resume();
  assert.deepEqual([p.x, p.y, p.hp, p.sh, world.map], [4321, 1234, 77, 5, 'silent'], 'volta ao mapa e ao ponto, com a vida e o escudo que tinha');
  for (let i = 0; i < 5; i++) { p.hp = 77; frames(1); }
  assert(!isBoss() && enemies.length === crowd, 'o chefe continua fora até a hora dele');
  save.boss = {silent: Date.now() - 1}; resume(); frames(1);
  assert(isBoss(), 'passada a hora, ele volta');
  save.boss = boss0; toHome(); persist();
}

// partículas nascem e somem
{
  reset();
  const n = parts.length; explode({x: 0, y: 0}, 20);
  assert(parts.length > n && events.some(ev => ev.kind === 'boom'));
  frames(1); assert(!events.some(ev => ev.kind === 'boom'));
  p.target = null; frames(200);
  assert(parts.every(q => Number.isFinite(q.x)));
}

// zoom da câmera: o ponto do mundo sob o mouse e o que conta como "na tela" acompanham o zoom
{
  p.x = 3000; p.y = 2000; mouse.x = view.w / 2 + 200; mouse.y = view.h / 2 + 110;
  assert.deepEqual(toWorld(), {x: 3200, y: 2000 + 110 / TILT});
  view.zoom = 2;
  assert.deepEqual(toWorld(), {x: 3100, y: 2000 + 55 / TILT});
  assert(!onScreen({x: 3000 + view.w / 2, y: 2000}, 0) && onScreen({x: 3000 + view.w / 4 - 1, y: 2000}, 0), 'de perto, cabe metade do mundo na tela');
  view.zoom = 1; assert(onScreen({x: 3000 + view.w / 2 - 1, y: 2000}, 0));
}

// minimapa: cabe o mapa inteiro, na mesma proporção, no canto inferior direito da tela, com folga para a moldura (1280x720 no teste)
{ const m = minimap(), w = 260, k = w / W, h = M.h * k; assert.deepEqual([m.w, m.h, m.x, m.y], [w, h, view.w - w - 20, view.h - h - 20]); assert.equal(m.k, k); }

// 3D: a câmera do three.js projeta igual à conta 2D do jogo (senão naves e anéis/barras desalinham)
{
  const cam = new THREE.OrthographicCamera(), w = 800, h = 600, c = {x: 500, y: 300};
  aimCamera(cam, c, w, h); cam.updateMatrixWorld();
  for (const [x, alt, y] of [[620, 40, 250], [130, 0, 590], [500, 12, 300]]) {
    const v = new THREE.Vector3(x, alt, y).project(cam);
    assert(Math.abs((v.x + 1) / 2 * w - (w / 2 + x - c.x)) < 1e-6);
    assert(Math.abs((1 - v.y) / 2 * h - (h / 2 + (y - c.y) * TILT - alt * COSV)) < 1e-6);
  }
}
// 3D: a frente do modelo segue o ângulo da nave, e o ponto de onde o tiro sai (mount) acompanha o casco desenhado
{
  const o = {x: 100, y: 100, a: 1}, r = 20, g = shipObject('astraeus');
  pose(g, {id: g, o, r, key: 'astraeus'}); g.updateMatrixWorld(true);
  const a = g.getWorldPosition(new THREE.Vector3()), b = g.localToWorld(new THREE.Vector3(1, 0, 0));
  assert(Math.abs(Math.atan2(b.z - a.z, b.x - a.x) - o.a) < 1e-9);
  for (const h of HARD.astraeus) { const w = g.localToWorld(new THREE.Vector3(...h)), m = mount(o, r, h); assert(Math.abs(w.x - m.x) < 1e-9 && Math.abs(w.z - m.y) < 1e-9); }
}
// míssil em voo: item da biblioteca ampliado 10x (de .2 para 2 de comprimento), na altura pedida; sem o .glb, vem vazio
{
  assert(!hasModel('missiles/teste') && !modelObject('missiles/teste').children.length);
  install('missiles/teste', new THREE.Mesh(new THREE.BoxGeometry(.2, .02, .02)));
  const g = modelObject('missiles/teste');
  pose(g, {id: g, o: {x: 5, y: 7, a: 0}, r: 1, model: 'missiles/teste', h: 30}); g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g);
  assert(hasModel('missiles/teste') && Math.abs(b.max.x - b.min.x - 2 * 1.5) < 1e-6 && g.position.y === 30 && g.position.x === 5 && g.position.z === 7);
}
// biblioteca de modelos: um .glb no padrão glTF (frente em +Z, qualquer tamanho, fora do centro) é encaixado
// nas convenções do jogo (frente em +X, medindo 2, centrado) e os vazios gun_N viram pontos de fixação
{
  const scene = new THREE.Group(), hull = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 8)), nose = new THREE.Object3D();
  hull.position.set(5, 2, 10); nose.name = 'gun_1'; nose.position.set(6, 2.5, 14); // ponta da frente, à direita de quem pilota
  scene.add(hull, nose);
  const {object, guns} = adopt(scene, 'ship'), box = new THREE.Box3().setFromObject(object);
  const near = (a: number, b: number) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
  near(box.min.x, -1); near(box.max.x, 1); near(box.min.z, -.375); near(box.max.z, .375); near(box.getCenter(new THREE.Vector3()).y, 0);
  near(guns[0][0], 1); near(guns[0][1], .125); near(guns[0][2], -.25);
  // arma no padrão (+Y para cima) com o cano em -Z e a peça "mount" fora da origem: o encaixe vai para a origem,
  // a base para y = 0, o cano para +X e o comprimento para GUN_LEN (.46)
  const part = (name: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); m.name = name; m.position.set(x, y, z); return m; };
  const gun = new THREE.Group().add(part('barrel', 1, 1, 4, 3, 0, -1.5), part('mount_foot', 1, .2, 1, 3, -.6, 0));
  const gb = new THREE.Box3().setFromObject(adopt(gun, 'weapon').object), k = .46 / 4;
  near(gb.min.y, 0); near(gb.min.x, -.5 * k); near(gb.max.x, 3.5 * k); near(gb.max.z, .5 * k);
  // arma "deitada" (+Z para cima, como o mk3): cano em +X, encaixe embaixo em -Z, uma aleta de lado em +Y
  const lying = new THREE.Group().add(part('barrel', 4, 1, 1, 1.5, 0, 0), part('ship mount', 1, 1, .2, 0, 0, -.6), part('fin', 1, .2, 1, 0, .6, 0));
  const lb = new THREE.Box3().setFromObject(adopt(lying, 'weapon').object);
  near(lb.min.y, 0); near(lb.max.y, 1.2 * k); near(lb.min.x, -.5 * k); near(lb.max.x, 3.5 * k); // em pé, cano para a frente
  near(lb.min.z, -.7 * k); near(lb.max.z, .5 * k);                                              // a aleta fica de lado (só de um), não em cima
}
// módulo (gerador de escudo) deitado: caixa com o trilho "mount" embaixo em -Z -> em pé, apoiado em y = 0, medindo .2
{
  const near = (a: number, b: number) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
  const part = (name: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); m.name = name; m.position.set(x, y, z); return m; };
  const box3 = new THREE.Group().add(part('chassis', 1, .8, 1.2, 0, 0, 0), part('mounting rail', .8, .6, .2, 0, 0, -.7));
  const mb = new THREE.Box3().setFromObject(adopt(box3, 'module').object), ms = mb.getSize(new THREE.Vector3());
  near(mb.min.y, 0); near(ms.y, 1.4 * .2); near(ms.x, .2); near(ms.z, .8 * .2); near(mb.min.x, -.1);
}
// todo .glb da biblioteca abre e encaixa: naves medindo 2; armas com .46 de cano, para a frente e em pé;
// escudos e motores (só ícones) com .2 de lado e em pé
const FOLDERS = {ships: 'ship', weapons: 'weapon', shields: 'module', engines: 'module', aim: 'module', missiles: 'module', chips: 'module', pets: 'ship', asteroids: 'rock', bases: 'base'} as const;
// fora do navegador não há como decodificar imagens: um substituto basta para os modelos com textura abrirem
Object.assign(globalThis, {self: globalThis, createImageBitmap: async () => ({width: 1, height: 1, close() {}})});
for (const dir of keys(FOLDERS)) for (const f of readdirSync(`public/models/${dir}`).filter(f => f.endsWith('.glb'))) {
  const buf = readFileSync(`public/models/${dir}/${f}`);
  const {object} = await parseModel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, FOLDERS[dir]);
  const b = new THREE.Box3().setFromObject(object), s = b.getSize(new THREE.Vector3());
  assert(Number.isFinite(s.x) && s.x > 0, f);
  // mísseis têm dezenas de materiais, mas só viram ícone (uma foto), então o limite de malhas não vale para eles
  // o Cruzador UNSA (NPC, um só na tela, quando aparecer) tem 14 materiais: fica com 14 malhas
  assert((dir === 'missiles' || object.children.length <= (f === 'unsa.glb' ? 14 : 12)) && object.children.every(n => n instanceof THREE.Mesh), `${f}: peças não foram juntadas (uma malha por material)`);
  // acabamento: as naves do jogador vêm com o material completo (relevo/metal); todo o resto é fosco, mais leve
  const rich = object.children.some(n => ((n as THREE.Mesh).material as THREE.Material).type === 'MeshStandardMaterial');
  // (os NPCs, enormes na tela, podem vir com o completo quando o arquivo traz relevo: sem ele, o casco vira uma chapa lisa)
  if (f === 'furia.glb') assert(rich, 'a Fúria com o material completo (metal polido), senão o casco vira uma chapa lisa');
  // (o Scout saiu da frota, mas o modelo continua: é a nave de Elyra, nas missões)
  if (!Object.hasOwn(NPCS, f.replace('.glb', ''))) assert.equal(rich, dir === 'ships' && (Object.hasOwn(SHIPS, f.replace('.glb', '')) || f === 'scout.glb'), `${f}: material ${rich ? 'completo' : 'fosco'} no lugar errado`);
  if (dir === 'ships' || dir === 'bases' || dir === 'pets') assert(Math.abs(Math.max(s.x, s.z) - 2) < 1e-6 && s.y < 2, f);
  else if (dir === 'asteroids') assert(Math.abs(Math.max(s.x, s.y, s.z) - 2) < 1e-6, f);
  else if (dir === 'weapons') assert(Math.abs(s.x - .46) < 1e-6 && b.max.x > -b.min.x && b.max.y > -b.min.y && s.y < s.x, f);
  else assert(Math.abs(Math.max(s.x, s.z) - .2) < 1e-6 && b.max.y > -b.min.y, f);
}

// conta do piloto (api/pilot.ts), com um Redis de mentira em memória no lugar do Upstash: criar, sessão por cookie,
// gravar e ler o progresso, login com código certo e errado, limite de tentativas, login repetido e cookie forjado
{
  const db = new Map<string, string>();
  const run = ([op, key, a, b]: (string | number)[]) => {
    const k = String(key);
    if (op === 'GET') return db.get(k) ?? null;
    if (op === 'SET') { if (b === 'NX' && db.has(k)) return null; db.set(k, String(a)); return 'OK'; }
    if (op === 'INCR') { db.set(k, String(+(db.get(k) ?? 0) + 1)); return +db.get(k)!; }
    return 1; // EXPIRE
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => new Response(JSON.stringify((JSON.parse(String(init!.body)) as (string | number)[][]).map(c => ({result: run(c)}))))) as typeof fetch;
  const api = await import('./api/pilot.ts');
  const req = (method: string, body?: unknown, cookie = '') => new Request('https://jogo.test/api/pilot', {method, body: body ? JSON.stringify(body) : undefined, headers: {cookie, 'x-forwarded-for': '1.2.3.4'}});
  const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0];

  assert.equal((await api.GET(req('GET'))).status, 503, 'sem banco e sem segredo: contas indisponíveis, não erro');
  Object.assign(process.env, {KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', SESSION_SECRET: 'x'.repeat(32)});
  assert.equal(api.pilotId('  Zé  da Órbita!! '), 'ze-da-orbita');
  assert.equal((await api.GET(req('GET'))).status, 401, 'sem sessão');
  assert.equal((await api.POST(req('POST', {action: 'create', login: 'zé', code: 'segredo-longo', save}))).status, 400, 'login curto demais');
  assert.equal((await api.POST(req('POST', {action: 'create', login: 'Zé Piloto', code: 'curto', save}))).status, 400, 'código curto demais');
  const made = await api.POST(req('POST', {action: 'create', login: 'Zé Piloto', code: 'segredo-longo', save: {...save, credits: 777}}));
  assert.equal(made.status, 201); assert.equal((await made.json()).pilot, 'ze-piloto');
  assert(!db.get('pilot:ze-piloto:code')!.includes('segredo-longo'), 'o código nunca vai para o banco, só o hash');
  const jar = cookieOf(made);
  const mine2 = await (await api.GET(req('GET', undefined, jar))).json();
  assert(mine2.pilot === 'ze-piloto' && mine2.save.credits === 777, 'a sessão lê o progresso');
  assert.equal((await api.PUT(req('PUT', {save: {...save, credits: 999}}, jar))).status, 200);
  assert.equal((await (await api.GET(req('GET', undefined, jar))).json()).save.credits, 999);
  assert.equal((await api.PUT(req('PUT', {save: {...save, credits: 5}}))).status, 401, 'sem sessão não grava');
  assert.equal((await api.PUT(req('PUT', {save: 'x'.repeat(20000)}, jar))).status, 400, 'progresso inválido');
  assert.equal((await api.GET(req('GET', undefined, jar.replace(/\w{6}$/, 'abcdef')))).status, 401, 'cookie com assinatura trocada');
  assert.equal((await api.POST(req('POST', {action: 'create', login: 'ze-piloto', code: 'outro-segredo', save}))).status, 409, 'login já em uso');
  const wrong = await api.POST(req('POST', {action: 'login', login: 'Zé Piloto', code: 'errado-errado'}));
  const nobody = await api.POST(req('POST', {action: 'login', login: 'ninguem', code: 'errado-errado'}));
  assert(wrong.status === 401 && nobody.status === 401 && (await wrong.json()).message === (await nobody.json()).message, 'código errado e login inexistente respondem igual');
  const back = await api.POST(req('POST', {action: 'login', login: 'ZÉ PILOTO', code: 'segredo-longo'}));
  assert(back.status === 200 && (await back.json()).save.credits === 999, 'entrar devolve o progresso');
  for (let i = 0; i < 4; i++) await api.POST(req('POST', {action: 'login', login: 'ze-piloto', code: 'errado-errado'}));
  assert.equal((await api.POST(req('POST', {action: 'login', login: 'ze-piloto', code: 'segredo-longo'}))).status, 429, 'depois de 5 tentativas, nem o código certo entra');
  assert((await api.DELETE()).headers.get('set-cookie')!.includes('Max-Age=0'));
  globalThis.fetch = realFetch;
  // o progresso que volta do servidor passa pelo mesmo filtro do progresso local
  assert.equal(parseSave({credits: 5, ship: 'nave-que-nao-existe', mods: []}), null);
  // equipado além do que a nave comporta (save de quando havia dois slots de chip): o excedente vai para o inventário.
  // Save de antes das três naves: a nave comprada vira a de ataque, no nível equivalente
  assert.deepEqual(parseSave({credits: 0, ship: 'scout', mods: ['L1', 'C1', 'C2', 'L1'], inv: ['S1']}), {credits: 0, ship: 'astraeus', xp: {}, mods: ['L1', 'C1', 'L1'], inv: ['S1', 'C2'], cargo: {purple: 0, cyan: 0, blue: 0}});
  assert.deepEqual(parseSave({credits: 5, ship: 'scout', mods: ['L1', 'zz'], owned: ['scout'], inv: ['L2', 'xx'], cargo: {purple: 3, ouro: 9}}),
                   {credits: 5, ship: 'astraeus', xp: {}, mods: ['L1'], inv: ['L2'], cargo: {purple: 3, cyan: 0, blue: 0}});
  for (const [old, lv] of [['corvette', 5], ['cruiser', 10], ['interceptor', 14], ['northstar', 20], ['astraeus', 20]] as const)
    assert.deepEqual(parseSave({credits: 0, ship: old, mods: []})!.xp, {astraeus: SHIP_XP[lv - 1]}, old);
  // save novo: o nível de cada nave e o equipamento das guardadas, conferidos como o da nave em uso (o cruiser não leva chip)
  const got = parseSave({credits: 0, ship: 'northstar', xp: {astraeus: 5000, cruiser: 'x', northstar: -3}, mods: ['L1'],
                         docked: {cruiser: {mods: ['C1', 'L1', 'zz'], inv: []}, astraeus: {mods: ['C2'], inv: ['L3']}, nave: {mods: []}}})!;
  // (a Northstar ainda não foi liberada: o piloto volta para a Astraeus, com o equipamento dela, e o da Northstar fica guardado)
  assert.deepEqual([got.ship, got.xp, got.mods, got.inv, got.docked], ['astraeus', {astraeus: 5000}, ['C2'], ['L3'], {cruiser: {mods: ['L1'], inv: ['C1']}, northstar: {mods: ['L1'], inv: []}}]);
  // xp que não é objeto não quebra a leitura: save antigo vira a nave de ataque; nave nova sem xp não serve
  assert.deepEqual(parseSave({credits: 0, ship: 'corvette', xp: null, mods: []})!.xp, {astraeus: SHIP_XP[4]});
  assert.equal(parseSave({credits: 0, ship: 'astraeus', xp: null, mods: []})?.ship, 'astraeus', 'astraeus também é chave antiga: vira save antigo');
  { const l = parseSave({credits: 0, ship: 'northstar', xp: {}, mods: ['L1']})!; assert.deepEqual([l.ship, l.mods, l.docked?.northstar?.mods], ['astraeus', [...START.mods], ['L1']], 'trancada e sem equipamento da Astraeus: kit inicial'); }
}

// teclas configuráveis (ui/keys.ts): padrões sem conflito, troca tira a tecla da outra ação, Esc/Enter não entram
{
  for (const m of MISSIONS) assert(!withKeys(m.hint).includes('{'), `${m.id}: dica cita uma ação que não existe: ${m.hint}`);
  const all = ACTIONS.flatMap(a => keysOf(a.id));
  assert.equal(new Set(all).size, all.length, 'nenhuma tecla padrão serve a duas ações');
  assert(pressed({code: 'ShiftRight'}, 'dodge') && keyText('dodge') === 'Shift', 'os dois Shift esquivam, com um nome só');
  rebind('auto', 'KeyF', 'f');
  assert.deepEqual([keysOf('auto'), keysOf('flare')], [['KeyF'], []], 'F vai para a mira automática e sai do flare');
  assert.equal(keyText('flare'), '—');
  assert.equal(withKeys('{auto} liga a mira · {nada} fica'), 'F liga a mira · {nada} fica');
  assert.equal(keyText('slot1'), '1 ou Espaço', 'canhões: uma ação só, no 1 e no Espaço');
  rebind('slot1', 'Escape'); rebind('slot1', 'Enter');
  assert.deepEqual(keysOf('slot1'), ['Digit1', 'Space'], 'Esc e Enter são fixos');
  resetKeys();
  assert.deepEqual([keysOf('auto'), keysOf('flare')], [['KeyT'], ['KeyF']], 'padrões de volta');
}

console.log('ok');
