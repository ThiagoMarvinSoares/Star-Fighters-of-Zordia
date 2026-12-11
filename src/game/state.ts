// Estado do jogo: o que muda durante a partida. A simulação escreve aqui, o desenho só lê.
import { START, SHIPS, FLEET, SHIP_XP, xpShare, MODS, ORES, ACCURACY, MAPS, HOME, PET_LEVELS, FLARE } from './data.ts';
import type { EnemyDef, MapDef, MapKey, ModKey, ModType, OreKey, ShipKey, ShipLevel, NpcKey } from './data.ts';
import type { Vec3 } from './models.ts';
import type { Point } from './util.ts';

/** offer = a conversa de início está esperando na base; active = cumprindo o objetivo; ready = objetivo cumprido, falta
 *  entregar na base; done = não há mais missão na sequência */
export type QuestStage = 'offer' | 'active' | 'ready' | 'done';
export interface Save {
  credits: number;
  /** nave em uso (as três estão sempre liberadas) */
  ship: ShipKey;
  /** experiência de cada nave (data.ts, SHIP_XP); quem não aparece está no nível 1 */
  xp: Partial<Record<ShipKey, number>>;
  /** módulos equipados na nave em uso */
  mods: ModKey[];
  /** módulos comprados e guardados no inventário da nave em uso */
  inv: ModKey[];
  /** o equipamento das naves que não estão em uso (cada nave tem o seu); a que nunca foi usada não aparece */
  docked?: Partial<Record<ShipKey, Bay>>;
  /** minério no porão, por tipo (pode ter fração: o feixe extrai aos poucos) */
  cargo: Record<OreKey, number>;
  /** onde a nave estava, e com quanta vida e escudo, no último salvamento: ao voltar ao jogo ela reaparece ali, do
   *  jeito que estava (recarregar a página não cura nem teleporta para a base) */
  pos?: { map: MapKey; x: number; y: number; hp: number; sh: number };
  /** chefes destruídos: por mapa, o instante (relógio do mundo, em ms) em que cada um volta. Recarregar a página não
   *  traz o chefe de volta antes da hora. */
  boss?: Partial<Record<MapKey, number>>;
  /** missão atual (game/missions.ts): qual, em que fase e quanto do objetivo já foi feito */
  quest?: { id: string; stage: QuestStage; n: number };
  /** missão atual da sequência secundária (oferecida quando a principal termina), no mesmo formato */
  side?: { id: string; stage: QuestStage; n: number };
  /** missão atual da sequência de operações da base (calibração e contratos), oferecida quando o tutorial termina */
  ops?: { id: string; stage: QuestStage; n: number };
  /** missões cuja recompensa já foi paga: refazer uma delas (menu de missões) não paga de novo */
  paid?: string[];
  /** acontecimentos que só se dão uma vez por piloto: 'furia' = a Fúria já apareceu no setor da Poliveira (HAPPENINGS.furia) */
  seen?: string[];
  /** do tutorial antigo, de antes das missões: só lidos uma vez, para continuar do mesmo ponto (ver game/missions.ts) */
  tut?: number; tutN?: number;
  /** a ficha de cada P.E.T. (experiência e nome): mods[j] é a do j-ésimo P.E.T. de mods, na ordem da lista, e o mesmo
   *  para inv. Quem move itens entre as listas (as funções do hangar, abaixo) move a ficha junto. */
  petInfo?: { mods: PetInfo[]; inv: PetInfo[] };
}
/** o equipamento de uma nave guardada: os mesmos campos de Save (mods, inv e as fichas dos P.E.T.s) */
export interface Bay { mods: ModKey[]; inv: ModKey[]; petInfo?: Save['petInfo'] }
/** um P.E.T. do jogador: experiência (data.ts, PET_LEVELS) e o nome que o jogador deu ('' = sem nome) */
export interface PetInfo { xp: number; name: string }
export const PET_NAME = 16;
/** limpa um nome de P.E.T. vindo do jogador ou do progresso salvo: sem caracteres de controle, no máximo PET_NAME letras */
export const petName = (s: unknown) => typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, PET_NAME) : '';
export interface Stats {
  maxHp: number; maxSh: number; dmg: number; speed: number;
  /** chance de cada tiro acertar, de 0 a 1 */
  acc: number;
  /** minério por segundo do feixe (0 = sem minerador) e tamanho do porão */
  mine: number; cargo: number;
  /** nível do melhor minerador equipado (0 = nenhum): diz quais minérios dá para extrair */
  mineLevel: number;
  /** alvos além do principal que o chip de múltiplos alvos permite (0 = sem chip) */
  multi: number;
  /** multiplicador do dano de lasers e mísseis (1 = normal; 1.2 com o chip de dano). dmg já vem multiplicado. */
  boost: number; slots: Record<ModType, number>; r: number;
  /** robô de reparo: % do casco recuperado por segundo fora de combate, em qualquer lugar (0 = sem robô) */
  repair: number;
  /** cor da aura do escudo e da chama do motor: a do melhor módulo equipado de cada tipo */
  aura: string; flame: string;
}

/** o que jogador e inimigos têm em comum */
export interface Body {
  x: number; y: number;
  /** direção, em radianos */
  a: number;
  hp: number; sh: number;
  /** tempo até o próximo disparo */
  cd: number;
  /** quando levou dano pela última vez (relógio do jogo) */
  lastHit: number;
}
export interface Player extends Body {
  /** destino do movimento */
  tx: number; ty: number;
  target: Enemy | null;
  firing: boolean; auto: boolean;
  /** múltiplos alvos ligado (só faz efeito com o chip equipado); extra = os alvos além do principal, neste quadro */
  multi: boolean; extra: Enemy[];
  /** quando atirou pela última vez (relógio do jogo), e quantos segundos de combate ainda restam (0 = fora de combate) */
  lastShot: number; fight: number;
  /** pedido de lançar um míssil (barra de atalhos): qual dos mísseis equipados, 0 = o primeiro; a simulação atende e apaga */
  launch: number | null;
  /** robô de reparo: fix = pedido de consertar já (barra de atalhos), que a simulação atende e apaga; fixAt = quando foi
   *  o último pedido; fixing = está consertando neste quadro */
  fix: boolean; fixAt: number; fixing: boolean;
  /** um por míssil equipado, na ordem em que estão na nave: n = cargas prontas, t = segundos até a próxima voltar.
   *  mleft = o próximo míssil sai do lado esquerdo da nave. */
  mis: { n: number; t: number }[]; mleft: boolean;
  /** asteroide escolhido para minerar (clique), e se o feixe está ligado neste quadro */
  mining: Rock | null; beam: boolean;
  /** pedidos de flare e de esquiva (teclas F e Shift), que a simulação atende e apaga; flareCd e dodgeCd = segundos até
   *  poder usar de novo; flares = iscas que restam (repostas na base); ghost = segundos de esquiva que restam (sem dano
   *  enquanto > 0) */
  flare: boolean; dodge: boolean; flareCd: number; dodgeCd: number; flares: number; ghost: number;
  /** para onde o piloto guiava a nave ao pedir a esquiva (o mouse, no mundo); null = o destino da nave */
  dodgeTo: Point | null;
  /** algo já atravessou a nave nesta esquiva (a missão de calibração conta uma por esquiva) */
  dodged: boolean;
  /** o impulso da esquiva: segundos desde que começou (-1 = parado), a direção (unitária) e o lado do giro (1 ou -1) */
  dash: { t: number; x: number; y: number; side: number };
  deaths: number;
}
export interface Enemy extends Body {
  t: EnemyDef;
  /** ponto para onde está vagando */
  wx: number; wy: number;
  /** casa: onde nasceu. Ele vaga em volta dela e não se afasta mais que LEASH. back = voltando para casa, sem dar
   *  atenção ao jogador. */
  hx: number; hy: number; back: boolean;
  hostile: boolean;
  /** segundos até poder lançar o próximo míssil (só quem tem EnemyDef.missile); atk = vez de qual ataque do rodízio */
  mcd: number; atk: number;
  /** salva (EnemyDef.volley): n = mísseis que faltam nela, t = segundos até o próximo (ou até a próxima salva) */
  vol?: { n: number; t: number };
}
/** Míssil inimigo: enquanto warn > 0 é só o risco de aviso, saindo de quem atira (x, y acompanham o inimigo) na direção
 *  a, com len de comprimento; depois (live) voa reto por essa linha. flown = quanto já percorreu. */
export interface Strike { src: Enemy; a: number; len: number; warn: number; /** quanto o aviso durava ao começar */ warn0: number; dmg: number; x: number; y: number; flown: number; live: boolean;
  /** velocidade de voo; homing = teleguiado (vira para o jogador, até a curva máxima) */
  speed: number; homing?: boolean;
  /** curva máxima do teleguiado, em radianos por segundo (padrão: ENEMY_MISSILE.homing.turn); side = no aviso, sai deste
   *  tanto para o lado de quem atira (> 0, à direita de para onde ele aponta) */
  turn?: number; side?: number;
  /** é o segundo míssil de quem tem EnemyDef.followUp (não puxa um terceiro) */
  second?: boolean;
  /** míssil de fragmentação: não bate em ninguém no caminho; ao fim do voo, se parte em fragmentos (ENEMY_MISSILE.burst) */
  burst?: boolean;
  /** fragmento: os de uma mesma explosão dividem este objeto, e só o primeiro que acertar causa dano */
  frag?: { hit: boolean } }
/** espólio no mapa (cubo): passar por cima recolhe o item para o inventário */
export interface Drop { x: number; y: number; item: ModKey }
/** asteroide: parado no mapa, some quando o minério (left) acaba */
export interface Rock { ore: OreKey; x: number; y: number; a: number; r: number; left: number }
/** um NPC no mapa atual (MapDef.npcs): onde está, para onde aponta e a próxima parada da rota */
export interface Npc { id: NpcKey; x: number; y: number; a: number; next: number }
/** um P.E.T. em voo (módulo mod, do tipo 'pet'), h acima do plano; hp 0 = fora (desequipado, ou acabou de trocar de mapa
 *  ou de renascer: reaparece já no lugar) */
export interface Pet { x: number; y: number; a: number; h: number; hp: number; mod: ModKey }
export interface Shot {
  src: Player | Enemy | Pet; tgt: Player | Enemy;
  /** raio da nave que atirou e ponto de fixação de onde sai */
  r: number; hard: Vec3;
  dmg: number; c: string;
  /** laser do jogador que disparou (define o som) */
  mod?: ModKey;
  /** segundos até sair do cano; live = já está voando */
  delay: number; live: boolean;
  x: number; y: number; a: number;
  /** altura do cano acima do plano */
  h: number;
  /** míssil: voa devagar, deixa rastro e explode ao chegar */
  missile?: boolean;
  /** míssil de uma salva de vários: faixa em que ele voa, em distância para o lado da linha até o alvo (com sinal) */
  lane?: number;
  /** tiro que vai errar: passa a esta distância do alvo e some sem causar dano */
  off?: { x: number; y: number };
}
export interface Particle { x: number; y: number; vx: number; vy: number; t: number; life: number; r: number; c: string; ring?: boolean; /** altura acima do plano */ h?: number;
  /** chamas: para onde aponta quem a soltou (o desenho usa para saber se ela fica à frente ou atrás do casco) */ a?: number }
export interface FloatText { x: number; y: number; s: string; c: string; t: number }

// ---------- nível das naves ----------
/** nível (índice em SHIP_XP: 0 = nível 1) para uma experiência */
export const shipLevelOf = (xp: number) => SHIP_XP.filter(x => xp >= x).length - 1;
/** nível da nave k (índice: 0 = nível 1) */
export const shipLevel = (k: ShipKey = save.ship) => shipLevelOf(save.xp[k] ?? 0);
/** a nave k no nível em que ela está: casco, velocidade, porão e slots de fábrica */
export const hull = (k: ShipKey = save.ship): ShipLevel => SHIPS[k].levels[shipLevel(k)];

// descarta módulos desconhecidos ou que passam do limite do tipo na nave
export const trim = (mods: unknown[], slots: Record<ModType, number>): ModKey[] => {
  const n: Record<ModType, number> = {laser: 0, shield: 0, engine: 0, aim: 0, missile: 0, mining: 0, chip: 0, repair: 0, pet: 0};
  return mods.filter((m): m is ModKey =>
    typeof m === 'string' && Object.hasOwn(MODS, m) && ++n[MODS[m as ModKey].type] <= slots[MODS[m as ModKey].type]);
};

// porão zerado, ou com o que veio de um save (só tipos de minério conhecidos e quantidades válidas)
function emptyCargo(from?: unknown): Record<OreKey, number> {
  const c = {} as Record<OreKey, number>, f = (from ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(ORES) as OreKey[]) c[k] = typeof f[k] === 'number' && f[k] > 0 ? f[k] : 0;
  return c;
}
// progresso salvo no navegador (créditos, nave, módulos, carga). OLD_SAVE_KEY é a chave de quando o jogo se chamava
// Nebula Raiders: quem já tinha progresso continua de onde parou, e o próximo salvamento grava na chave nova.
const SAVE_KEY = 'star-fighters-of-zordia', OLD_SAVE_KEY = 'nebula-raiders';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const okQuest = (q: any) => !!q && typeof q.id === 'string' && ['offer', 'active', 'ready', 'done'].includes(q.stage) && Number.isFinite(q.n);
// Saves de antes das três naves: a nave comprada vira a de ataque, no nível equivalente (Scout 1, Corvette 5, Cruiser
// 10, Interceptor 14, tier 5 no 20), com o equipamento e o inventário que tinha. Os créditos gastos em naves não voltam.
const LEGACY: Record<string, number> = {scout: 1, corvette: 5, cruiser: 10, interceptor: 14, northstar: 20, astraeus: 20};
/** Confere o equipamento de uma nave vindo de fora. Módulos equipados além do que a nave comporta (um save de quando ela
 *  tinha mais slots daquele tipo) não se perdem: vão para o inventário, e cada P.E.T. leva a ficha junto. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseBay(s: any, slots: Record<ModType, number>): Bay {
  const raw: unknown[] = Array.isArray(s?.mods) ? s.mods : [];
  const mods = trim(raw, slots), left = [...mods];
  const spare: ModKey[] = [];
  const px = s?.petInfo && typeof s.petInfo === 'object' ? s.petInfo : {};
  const xp = (l: unknown, j: number): PetInfo => { const o = Array.isArray(l) && l[j] && typeof l[j] === 'object' ? l[j] : {};
                                                  return {xp: Number.isFinite(o.xp) && o.xp > 0 ? +o.xp : 0, name: petName(o.name)}; };
  const modsXp: PetInfo[] = [], spareXp: PetInfo[] = [];
  let pj = 0;
  for (const m of raw) if (typeof m === 'string' && Object.hasOwn(MODS, m)) {
    const i = left.indexOf(m as ModKey), pet = MODS[m as ModKey].type === 'pet';
    if (i >= 0) { left.splice(i, 1); if (pet) modsXp.push(xp(px.mods, pj)); }
    else { spare.push(m as ModKey); if (pet) spareXp.push(xp(px.mods, pj)); } // o que trim deixou de fora
    if (pet) pj++;
  }
  const inv: ModKey[] = Array.isArray(s?.inv) ? s.inv.filter((m: unknown) => typeof m === 'string' && Object.hasOwn(MODS, m)) : [];
  const invXp = [...inv.filter(m => MODS[m].type === 'pet').map((_, j) => xp(px.inv, j)), ...spareXp];
  return {mods, inv: [...inv, ...spare], ...([...modsXp, ...invXp].some(o => o.xp || o.name) && {petInfo: {mods: modsXp, inv: invXp}})};
}
/** Confere um progresso vindo de fora (do navegador ou da conta do piloto) e devolve só o que o jogo conhece;
 *  null se não serve. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseSave(s: any): Save | null {
    const old = s && (!s.xp || typeof s.xp !== 'object') && Object.hasOwn(LEGACY, s.ship); // save de antes das três naves
    if (s && (old || Object.hasOwn(SHIPS, s.ship) && s.xp && typeof s.xp === 'object') && Array.isArray(s.mods) && s.credits >= 0) {
      // a nave do save (old: a de ataque); se ela ainda não foi liberada, o piloto volta para a primeira liberada, e o
      // equipamento de cada uma fica com ela
      const want: ShipKey = old ? 'astraeus' : s.ship, ship = SHIPS[want].soon ? FLEET.find(k => !SHIPS[k].soon)! : want;
      const raw = (k: ShipKey) => k === want ? s : !old && s.docked?.[k] && typeof s.docked[k] === 'object' ? s.docked[k] : undefined;
      const xp: Partial<Record<ShipKey, number>> = old ? (LEGACY[s.ship] > 1 ? {astraeus: SHIP_XP[LEGACY[s.ship] - 1]} : {})
        : Object.fromEntries(FLEET.flatMap(k => Number.isFinite(s.xp[k]) && s.xp[k] > 0 ? [[k, +s.xp[k]]] : []));
      const slotsOf = (k: ShipKey) => SHIPS[k].levels[shipLevelOf(xp[k] ?? 0)].slots;
      const docked = Object.fromEntries(FLEET.flatMap(k => k !== ship && raw(k) ? [[k, parseBay(raw(k), slotsOf(k))]] : []));
      return {credits: +s.credits, ship, xp, ...parseBay(raw(ship) ?? {mods: START.mods}, slotsOf(ship)),
              ...(Object.keys(docked).length && {docked}),
              cargo: emptyCargo(s.cargo),
              ...(s.pos && Object.hasOwn(MAPS, s.pos.map) && [s.pos.x, s.pos.y, s.pos.hp, s.pos.sh].every(Number.isFinite)
                  && {pos: {map: s.pos.map, x: +s.pos.x, y: +s.pos.y, hp: +s.pos.hp, sh: +s.pos.sh}}),
              ...(s.boss && typeof s.boss === 'object'
                  && {boss: Object.fromEntries(Object.entries(s.boss).filter(([k, v]) => Object.hasOwn(MAPS, k) && Number.isFinite(v)))}),
              ...(okQuest(s.quest) && {quest: {id: s.quest.id, stage: s.quest.stage, n: +s.quest.n}}),
              ...(okQuest(s.side) && {side: {id: s.side.id, stage: s.side.stage, n: +s.side.n}}),
              ...(okQuest(s.ops) && {ops: {id: s.ops.id, stage: s.ops.stage, n: +s.ops.n}}),
              ...(Array.isArray(s.paid) && {paid: s.paid.filter((k: unknown) => typeof k === 'string').slice(0, 200)}),
              ...(Array.isArray(s.seen) && {seen: s.seen.filter((k: unknown) => typeof k === 'string').slice(0, 50)}),
              ...(Number.isInteger(s.tut) && s.tut >= 0 && {tut: s.tut}), ...(Number.isInteger(s.tutN) && s.tutN >= 0 && {tutN: s.tutN})};
    }
  return null;
}
function load(): Save {
  try { const got = parseSave(JSON.parse(localStorage.getItem(SAVE_KEY) ?? localStorage.getItem(OLD_SAVE_KEY) ?? 'null')); if (got) return got; } catch {}
  return {credits: START.credits, ship: START.ship, xp: {}, mods: [...START.mods], inv: [], cargo: emptyCargo()};
}
export const save = load();
// todo salvamento leva junto onde a nave está e como está (ver Save.pos)
const store = () => {
  save.pos = {map: world.map, x: p.x, y: p.y, hp: p.hp, sh: p.sh};
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {}
};
/** avisados a cada salvamento (a conta do piloto usa para mandar o progresso ao servidor) */
export const onPersist: (() => void)[] = [];
export const persist = () => { store(); for (const f of onPersist) f(); };
// fechar ou recarregar a aba no meio de um feixe não perde o minério já extraído (a simulação só salva quando ele desliga)
if (typeof addEventListener === 'function') addEventListener('pagehide', persist);

/** o melhor módulo equipado de um tipo (o de maior valor), se houver */
export const best = (type: ModType): ModKey | undefined => save.mods.filter(m => MODS[m].type === type).sort((a, b) => MODS[b].val - MODS[a].val)[0];
export const count = (type: ModType) => save.mods.filter(m => MODS[m].type === type).length;
// atributos da nave atual somados aos módulos equipados
export function stats(): Stats {
  const s = hull(), t: Record<ModType, number> = {laser: 0, shield: 0, engine: 0, aim: 0, missile: 0, mining: 0, chip: 0, repair: 0, pet: 0};
  for (const m of save.mods) t[MODS[m].type] += MODS[m].val;
  const chips = save.mods.map(m => MODS[m]).filter(m => m.type === 'chip');
  const multi = chips.filter(m => m.chip === 'multi').reduce((a, m) => a + m.val, 0);
  const boost = 1 + Math.max(0, ...chips.filter(m => m.chip === 'damage').map(m => m.val)) / 100; // o maior vale; não somam
  const color = (type: ModType) => { const k = best(type); return k && MODS[k].color || '#66ccff'; };
  return {maxHp: s.hp, maxSh: t.shield, dmg: Math.round(t.laser * boost), speed: s.speed + t.engine, acc: Math.min(1, ACCURACY + t.aim / 100), mine: t.mining, cargo: s.cargo, mineLevel: Math.max(0, ...save.mods.map(m => MODS[m].level ?? 0)), multi, boost, repair: save.mods.reduce((a, k) => a + (MODS[k].type !== 'repair' ? 0 : MODS[k].flat ? MODS[k].val / s.hp * 100 : MODS[k].val), 0), slots: s.slots, r: SHIPS[save.ship].r, aura: color('shield'), flame: color('engine')};
}

/** a nave está na zona segura de uma base? (só lá se compra, vende e equipa; mapa sem base não tem isso) */
export const atBase = () => { const b = map().base; return !!b && Math.hypot(p.x - b.x, p.y - b.y) < b.r; };
/** em que mapa o jogador está; tudo que depende do mapa lê map() */
export const world: { map: MapKey } = {map: HOME};
export const map = (): MapDef => MAPS[world.map];

const SPAWN = MAPS[HOME].spawn;
export const p: Player = {x: SPAWN.x, y: SPAWN.y, tx: SPAWN.x, ty: SPAWN.y, a: -Math.PI / 2, hp: stats().maxHp, sh: stats().maxSh,
                          target: null, firing: false, auto: false, multi: false, extra: [], launch: null, fix: false, fixAt: -99, fixing: false, mis: [], mleft: true, mining: null, beam: false, cd: 0, lastHit: -99, lastShot: -99, fight: 0, flare: false, dodge: false, flareCd: 0, dodgeCd: 0, flares: FLARE.charges, ghost: 0, dodgeTo: null, dodged: false, dash: {t: -1, x: 0, y: 0, side: 1}, deaths: 0};
// ---------- fichas dos P.E.T.s (experiência e nome) ----------
type From = 'mods' | 'inv';
const isPet = (k: ModKey) => MODS[k].type === 'pet';
const blank = (): PetInfo => ({xp: 0, name: ''});
/** a ficha do j-ésimo P.E.T. da lista from (criada vazia se faltar) */
const info = (from: From, j: number) => (save.petInfo ??= {mods: [], inv: []})[from][j] ??= blank();
const nth = (from: From, i: number) => save[from].slice(0, i).filter(isPet).length;
/** nível (índice em PET_LEVELS: 0 = nível 1) para uma experiência */
export const levelOf = (xp: number) => PET_LEVELS.filter(l => xp >= l.xp).length - 1;
/** a ficha do item i da lista from (undefined se não for um P.E.T.) */
export const petAt = (from: From, i: number): PetInfo | undefined => { const k = save[from][i]; return k && isPet(k) ? save.petInfo?.[from][nth(from, i)] ?? blank() : undefined; };
/** a ficha do j-ésimo P.E.T. equipado (os P.E.T.s em voo, pets[j]) */
export const flying = (j: number): PetInfo => save.petInfo?.mods[j] ?? blank();
/** como um P.E.T. é chamado na tela: o nome que o jogador deu, ou "P.E.T." */
export const petLabel = (o: PetInfo) => o.name || 'P.E.T.';
/** dá nome ao P.E.T. que está no item i da lista from (vazio = volta a ser só "P.E.T."). Vale em qualquer lugar. */
export function renamePet(from: From, i: number, name: string) {
  const k = save[from][i];
  if (!k || !isPet(k)) return false;
  info(from, nth(from, i)).name = petName(name); persist();
  return true;
}
/** Experiência para os P.E.T.s equipados (inimigo destruído, missão entregue): cada um ganha n. Quem sobe de nível, avisa. */
export function petXp(n: number) {
  const l = save.mods.filter(isPet);
  if (!n || !l.length) return;
  l.forEach((_, j) => {
    const o = info('mods', j), was = levelOf(o.xp);
    o.xp += n;
    if (levelOf(o.xp) > was) texts.push({x: p.x, y: p.y - 50 - 18 * j, s: `${o.name || 'P.E.T.' + (l.length > 1 ? ' ' + (j + 1) : '')} subiu para o nível ${levelOf(o.xp) + 1}!`, c: '#8f8', t: 3});
  });
}
/** Experiência para a nave em uso (inimigo destruído, missão entregue). Ao subir de nível, avisa: o casco e os slots
 *  novos já valem na hora (a vida máxima cresce, a atual fica onde estava). */
export function shipXp(n: number) {
  if (!(n > 0)) return;
  const was = shipLevel();
  save.xp[save.ship] = (save.xp[save.ship] ?? 0) + n;
  const now = shipLevel();
  // o aviso fica acima dos avisos dos P.E.T.s (petXp: um por P.E.T., de 18 em 18 a partir de 50)
  if (now > was) texts.push({x: p.x, y: p.y - 50 - 18 * save.mods.filter(isPet).length - 10, s: `${SHIPS[save.ship].name} subiu para o nível ${now + 1}!`, c: '#6ef', t: 3.5});
}
/** Experiência de um inimigo destruído (foe) ou de uma missão entregue: para a nave em uso e para os P.E.T.s equipados.
 *  Inimigo fraco para o nível da nave rende menos a ela (data.ts, WEAK_XP); os P.E.T.s ganham tudo. */
export function earnXp(n: number, foe?: EnemyDef) { shipXp(Math.round(n * (foe ? xpShare(foe, shipLevel() + 1) : 1))); petXp(n); }
// tirar e pôr um item numa lista, levando a ficha junto quando é um P.E.T.
function take(from: From, i: number) {
  const k = save[from][i], o = isPet(k) ? save.petInfo?.[from].splice(nth(from, i), 1)[0] ?? blank() : blank();
  save[from].splice(i, 1);
  return {k, o};
}
function put(to: From, k: ModKey, o = blank()) { if (isPet(k)) (save.petInfo ??= {mods: [], inv: []})[to][save[to].filter(isPet).length] = o; save[to].push(k); }
/** os P.E.T.s em voo, um por P.E.T. equipado, na ordem da nave (sim.ts) */
export const pets: Pet[] = [];
export const rocks: Rock[] = [], drops: Drop[] = [], strikes: Strike[] = [], npcs: Npc[] = [];
/** Troca o progresso atual pelo que veio de fora (o da conta, ao entrar) e conserta a nave para ele; false se não serve.
 *  Grava no navegador, mas não avisa onPersist: o servidor acabou de mandar esse mesmo progresso. */
export function adopt(raw: unknown) {
  const got = parseSave(raw);
  if (!got) return false;
  delete save.pos; delete save.docked; delete save.boss; delete save.quest; delete save.side; delete save.ops; delete save.paid; delete save.seen; // o que o progresso novo não trouxer não pode sobrar do antigo
  Object.assign(save, got);
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} // sem passar por store(): a posição é a do progresso, não a de agora
  const st = stats(); p.hp = st.maxHp; p.sh = st.maxSh; // quem chama segue com resume() (sim.ts), que põe a nave onde ela estava
  return true;
}
/** apaga o progresso guardado neste navegador (ao sair de uma conta: ele continua no servidor) */
export const forget = () => { try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(OLD_SAVE_KEY); } catch {} };
export const enemies: Enemy[] = [], shots: Shot[] = [], texts: FloatText[] = [], parts: Particle[] = [];

// ---------- hangar: comprar, vender, equipar (as regras; a tela fica em hangar.ts) ----------
// Toda operação devolve false, sem mudar nada, quando não é permitida. Nenhuma é permitida fora da zona segura de uma
// base (atBase): a regra mora aqui, e a tela (hangar.ts) só a consulta para desligar botões e dizer o motivo.
const settle = () => { const st = stats(); p.hp = Math.min(p.hp, st.maxHp); p.sh = Math.min(p.sh, st.maxSh); persist(); };
export const freeSlot = (type: ModType) => count(type) < hull().slots[type];
/** avisados a cada módulo comprado (as missões usam, para objetivos do tipo "compre um laser") */
export const onBought: ((k: ModKey) => void)[] = [];
const bought = (k: ModKey) => { for (const f of onBought) f(k); };
/** compra um módulo: vai direto para a nave se houver slot livre do tipo, senão fica no inventário */
export function buyMod(k: ModKey) {
  if (!atBase() || save.credits < MODS[k].cost) return false;
  save.credits -= MODS[k].cost; put(freeSlot(MODS[k].type) ? 'mods' : 'inv', k); bought(k); settle();
  return true;
}
/** dá um módulo de presente (missão): vai para a nave se houver slot livre do tipo, senão para o inventário */
export function giveMod(k: ModKey) { put(freeSlot(MODS[k].type) ? 'mods' : 'inv', k); settle(); }
/** vende por metade do preço o módulo i da nave ('mods') ou do inventário ('inv') */
export function sellMod(from: 'mods' | 'inv', i: number) {
  const k = save[from][i];
  if (!atBase() || !k) return false;
  take(from, i); save.credits += MODS[k].cost / 2; settle();
  return true;
}
/** inventário -> nave, se houver slot livre do tipo */
export function equip(i: number) {
  const k = save.inv[i];
  if (!atBase() || !k || !freeSlot(MODS[k].type)) return false;
  const it = take('inv', i); put('mods', it.k, it.o); settle();
  return true;
}
/** nave -> inventário */
export function unequip(i: number) {
  const k = save.mods[i];
  if (!atBase() || !k) return false;
  const it = take('mods', i); put('inv', it.k, it.o); settle();
  return true;
}
/** Equipa o melhor de cada tipo: tudo sai da nave e os itens voltam do mais caro para o mais barato (no P.E.T., do de
 *  mais experiência), cada um na nave se ainda houver slot do tipo, senão no inventário. O preço ordena porque o val não
 *  serve para todos (o Robô Básico conserta vida fixa, os outros um percentual). false se não mudou nada. */
export function autoEquip() {
  if (!atBase()) return false;
  const was = save.mods.join(), all: ReturnType<typeof take>[] = [];
  for (const from of ['mods', 'inv'] as const) while (save[from].length) all.push(take(from, 0));
  all.sort((a, b) => MODS[b.k].cost - MODS[a.k].cost || b.o.xp - a.o.xp);
  for (const it of all) put(freeSlot(MODS[it.k].type) ? 'mods' : 'inv', it.k, it.o);
  settle();
  return save.mods.join() !== was;
}
/** Passa a usar outra nave. Cada nave tem o seu equipamento: o da nave que estava em uso fica guardado com ela, e a
 *  nova vem com o dela (na primeira vez, com o kit inicial). Só na base. */
export function useShip(k: ShipKey) {
  if (!atBase() || k === save.ship || !Object.hasOwn(SHIPS, k) || SHIPS[k].soon) return false;
  const bay = save.docked?.[k] ?? {mods: [...START.mods], inv: []};
  (save.docked ??= {})[save.ship] = {mods: save.mods, inv: save.inv, ...(save.petInfo && {petInfo: save.petInfo})};
  delete save.docked[k];
  save.ship = k; save.mods = bay.mods; save.inv = bay.inv;
  if (bay.petInfo) save.petInfo = bay.petInfo; else delete save.petInfo;
  const st = stats(); p.hp = st.maxHp; p.sh = st.maxSh; // sai da base com a outra nave inteira
  persist();
  return true;
}

// ---------- carga ----------
/** minério no porão, somando todos os tipos */
export const cargoUsed = () => Object.values(save.cargo).reduce((a, b) => a + b, 0);
/** quanto a carga vale: só unidades inteiras de cada minério contam */
export const cargoValue = () => (Object.keys(ORES) as OreKey[]).reduce((v, k) => v + Math.floor(save.cargo[k]) * ORES[k].price, 0);
/** vende até n unidades inteiras de um minério, só na base; devolve os créditos recebidos, 0 se nada foi vendido */
export function sellOre(k: OreKey, n: number) {
  n = Math.min(Math.floor(n), Math.floor(save.cargo[k])); // a fração fica no porão
  if (!atBase() || !(n > 0)) return 0;
  save.cargo[k] -= n; save.credits += n * ORES[k].price; persist();
  return n * ORES[k].price;
}
/** vende toda a carga; devolve os créditos recebidos */
export const sellCargo = () => (Object.keys(ORES) as OreKey[]).reduce((v, k) => v + sellOre(k, save.cargo[k]), 0);

/** O que aconteceu no último quadro da simulação. Ela só registra; quem toca som (audio.ts) lê daqui. */
export type GameEvent =
  | { kind: 'shot'; /** lançamento de míssil inimigo (o som é o de míssil) */ missile?: boolean; x: number; y: number; /** altura do cano e cor do tiro (para o clarão do disparo) */ h: number; c: string; /** tiro do jogador (senão, de inimigo) */ mine: boolean; /** laser que disparou, nos tiros do jogador */ mod?: ModKey }
  | { kind: 'hit'; x: number; y: number; /** onde o tiro estava ao acertar, e a altura dele (para o clarão do impacto) */ at: { x: number; y: number; h: number }; /** direção em que o tiro vinha */ a: number; /** acertou o jogador */ onPlayer: boolean; /** o escudo absorveu (senão, pegou no casco) */ shielded: boolean }
  | { kind: 'boom'; x: number; y: number; /** raio da nave que explodiu */ r: number }
  | { kind: 'braam'; x: number; y: number } // a buzina grave da Fúria entrando no setor (ouvida no mapa todo)
  | { kind: 'flare'; x: number; y: number } // o jogador soltou o flare
  | { kind: 'dodge'; x: number; y: number; /** esquiva perfeita (DODGE.perfect) */ perfect: boolean }; // o jogador esquivou
export const events: GameEvent[] = [];

export const mouse = {x: 0, y: 0, held: false}; // escrito por input.ts
/** tela: tamanho em pixels CSS e pixels reais por pixel CSS (escritos por main.ts); zoom da câmera sobre a nave (roda do mouse, input.ts) */
export const view = {w: 1280, h: 720, dpr: 1, zoom: 1};
