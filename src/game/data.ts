// Dados do jogo: todo o balanceamento mora aqui. Sem lógica.
// Os mapas ficam no fim do arquivo (MAPS): tamanho, base, inimigos, chefe e portais de cada um.
/** raio da estação da base, no mesmo sentido do r das naves (o modelo 3D mede 1,5x isso) */
export const STATION_R = 130;
export const RANGE = 600, SHOT_SPEED = 1100;
/** chance de um tiro do jogador (laser ou míssil) acertar sem computador de mira (0 a 1); os módulos de mira somam pontos percentuais */
export const ACCURACY = .75;
/** Mísseis: cada módulo equipado é uma casa da barra de atalhos, com MISSILE_CHARGES cargas só dele. Cada aperto lança
 *  uma, alternando o lado da nave (esquerda, direita). A recarga é sempre de MISSILE_CD segundos inteiros, contados do
 *  último lançamento daquele míssil, e devolve uma carga por vez. Voam bem mais devagar que o laser e erram como ele. */
export const MISSILE_CHARGES = 2, MISSILE_CD = 5, MISSILE_SPEED = 450;
/** raio do míssil em voo, na escala das naves: o modelo mede 3x isso de comprimento, com o centro na posição do tiro */
export const MISSILE_R = 11;
/** inimigos ficam a esta distância além da zona segura de uma base: com folga, e nunca voam por cima dela */
export const KEEP_MARGIN = 250;
/** Segundos "em combate" depois de o jogador atirar ou levar dano. Enquanto dura, a zona segura da base não o protege
 *  (os inimigos seguem atirando e a cura rápida não liga): entrar na base no meio da luta não salva ninguém. */
export const COMBAT = 10;
/** O robô de reparo começa sozinho depois destes segundos sem atirar nem levar dano; ou na hora, pela barra de atalhos.
 *  Nos dois casos, atirar ou levar dano interrompe o conserto. */
export const REPAIR_DELAY = 4;
/** Mísseis inimigos (EnemyDef.missile). Não são teleguiados: o inimigo mira onde o jogador está, um risco vermelho mostra
 *  a linha por warn segundos e então o míssil sai reto por ela, rápido, até o fim do risco. Quem sai da linha a tempo
 *  escapa. cd = segundos entre mísseis de um mesmo inimigo; mult = dano em relação a uma salva de lasers dele; reach =
 *  quanto o risco (e o voo do míssil) passa do alcance de tiro dele: 0 = o míssil vai exatamente até o alcance dele. */
// followWarn = aviso do segundo míssil (EnemyDef.followUp); cone = abertura do leque, em radianos, entre o míssil do
// meio e cada lateral; homing = o teleguiado: velocidade, curva máxima (rad/s), distância que voa antes de se apagar e aviso.
// Com velocidade 380 e curva de 1,6 rad/s, ele faz curvas de uns 240 de raio: quem corta para o lado na hora certa o
// faz passar direto, e quem foge em linha reta por 5 s o vê se apagar.
export const ENEMY_MISSILE = {cd: 4, warn: 1, speed: 1500, mult: 2.5, reach: 0, followWarn: .7, cone: .35,
                              homing: {speed: 380, turn: 1.6, reach: 2000, warn: .6},
                              // fragmentação ('burst'): mira à frente da nave, onde ela estará ao fim do aviso e do voo se
                              // seguir na mesma direção, e explode meio reach antes desse ponto (vindo do chefe): o lugar
                              // previsto fica dentro do anel, ainda fechado. Voa reto sem bater em ninguém e se parte em
                              // frags fragmentos, que saem em círculo a fragSpeed e voam reach. Quem segue reto entra
                              // neles; quem muda de direção escapa. Cada explosão acerta no máximo uma vez, com o dano de
                              // um míssil.
                              burst: {frags: 16, fragSpeed: 900, reach: 480},
                              // fúria (EnemyDef.enrage, com o escudo zerado): os avisos duram warn vezes o normal e o rodízio anda a cada cd s
                              rage: {warn: .5, cd: 2.5},
                              /** o risco pulsa uma vez a cada pulse segundos: num aviso de 1 s, duas vezes; furioso, uma */
                              pulse: .5,
                              // salva (EnemyDef.volley): com o casco a hp da vida cheia ou menos, n teleguiados, um a cada
                              // gap s, saindo alternados pela esquerda e pela direita de quem atira (abertos spread
                              // radianos para fora) e virando para o jogador; repete every s depois do último. Mais
                              // rápidos que qualquer nave e de curva fechada: não dá para fugir, só esquivar no instante do
                              // impacto (DODGE.perfect zera a recarga) ou soltar o flare. Durante a salva, o rodízio espera.
                              volley: {hp: .75, n: 6, gap: 1, every: 20, warn: .6, speed: 900, turn: 3, spread: .6}};
/** Flare (tecla F): solta iscas quentes; todo míssil teleguiado já no ar a até reach da nave perde a trava e sai torto
 *  (até veer radianos para um lado), seguindo reto dali em diante. Ainda no aviso, o míssil não tem trava para perder:
 *  soltar cedo gasta a isca à toa. Não faz nada contra os outros mísseis. A nave leva charges iscas, repostas a salvo
 *  na base; cd segundos entre uma e outra, para um aperto duplo não gastar as duas. */
export const FLARE = {charges: 2, cd: 2, reach: 1500, veer: 1};
/** Esquiva (tecla Shift): por time segundos, tiros e mísseis passam pela nave sem causar dano. A nave dá um impulso de
 *  dash unidades em dashTime segundos (forte no começo, freando no fim) para onde o piloto a guia (o mouse; sem ele, o
 *  destino da nave) e gira uma volta no próprio eixo para aquele lado. Recarga de cd segundos.
 *  Esquiva perfeita: um míssil inimigo já no ar ia bater na nave em até perfect segundos. A recarga zera na hora, e dá
 *  para esquivar também do segundo míssil da rajada (EnemyDef.followUp); quem esquiva cedo, no aviso, fica sem. */
export const DODGE = {cd: 6, time: .5, dash: 240, dashTime: .3, perfect: .25};
/** raio de um portal: encostar nele pergunta se a nave vai para outro mapa (gate e go, em sim.ts) */
export const PORTAL_R = 70;
/** Até onde um inimigo se afasta do ponto onde nasceu, vagando ou perseguindo. Passando disso ele desiste, se recupera
 *  e volta: é o que impede um inimigo forte de vir parar perto da base, sozinho ou atraído por um jogador. */
export const LEASH = 1300;
/** inimigos não renascem a menos disto do jogador: a área que ele limpou fica vazia enquanto ele estiver nela */
export const CLEAR = 1400;

export type ModType = 'laser' | 'shield' | 'engine' | 'aim' | 'missile' | 'mining' | 'chip' | 'repair' | 'pet';
/** as três naves do jogador, uma por papel: ataque, defesa e mineração */
export type ShipKey = 'astraeus' | 'cruiser' | 'northstar';
export type ModKey = 'L1' | 'L2' | 'L3' | 'S1' | 'S2' | 'S3' | 'E1' | 'E2' | 'A1' | 'A2' | 'A3' | 'M1' | 'M2' | 'M3' | 'M4' | 'D1' | 'D2' | 'D3' | 'C1' | 'C2' | 'R0' | 'R1' | 'R2' | 'R3' | 'P1';
export type EnemyKey = 'drone' | 'raider' | 'dreadnought' | 'boss' | 'ferrao' | 'furia';
/** Toda nave ou inimigo precisa de um modelo 3D e pontos de tiro com esta chave em models.ts. */
export type ModelKey = ShipKey | EnemyKey | 'station' | 'unsa';

/** a nave num nível: atributos de fábrica (sem módulos) e o limite de módulos por tipo */
export interface ShipLevel {
  hp: number; speed: number;
  /** porão: quanto minério a nave carrega */
  cargo: number;
  slots: Record<ModType, number>;
}
export interface ShipDef {
  name: string;
  /** o papel da nave, como aparece no hangar */
  role: string;
  /** tamanho (raio), o mesmo em todos os níveis */
  r: number;
  /** levels[0] é o nível 1; a experiência para chegar a cada um está em SHIP_XP */
  levels: ShipLevel[];
  /** ainda não liberada: aparece no hangar, apagada, mas não dá para usar */
  soon?: boolean;
}
export interface ModDef {
  name: string; type: ModType; val: number; cost: number;
  /** arquivo do modelo 3D: public/models/<MODEL_DIR do tipo>/<model>.glb. Só vira o ícone no hangar (sem o arquivo,
   *  aparece o desenho do tipo); o equipamento não é mostrado na nave. */
  model?: string;
  /** escudo: cor da aura em volta da nave; motor: cor da chama. Sempre '#rrggbb', combinando com o modelo. */
  color?: string;
  /** minerador: nível (1 = Mk1...). Cada minério exige um nível mínimo (OreDef.level). */
  level?: number;
  /** chip: o que o val significa. 'multi' = alvos além do principal; 'damage' = % a mais de dano (não acumula). */
  chip?: 'multi' | 'damage';
  /** como o efeito aparece no hangar, quando não é o "+val" seguido do rótulo do tipo */
  effect?: string;
  /** não está à venda: só se consegue como espólio (o preço serve só para a revenda) */
  drop?: boolean;
  /** robô de reparo: val é vida por segundo, fixa, em vez de % do casco (rende igual em qualquer nave) */
  flat?: boolean;
  /** robô de reparo: quantos drones saem para consertar (e aparecem no ícone); padrão 1 */
  bots?: number;
}
export interface EnemyDef {
  key: EnemyKey; name: string;
  hp: number; sh: number; dmg: number; speed: number; reward: number;
  r: number; color: string;
  /** ataca ao ver o jogador (senão só reage se for atacado) */
  aggro: boolean;
  /** o nível da nave para o qual ele é feito: acima disso (com folga), destruí-lo rende menos experiência à nave
   *  (WEAK_XP). Sem lv (chefes, eventos), nunca conta como fraco. */
  lv?: number;
  /** alienígena sem motor: não solta chama */
  organic?: boolean;
  /** distância de tiro (padrão 500); também é até onde vai o risco dos mísseis dele */
  range?: number;
  /** quanto se afasta de casa perseguindo (padrão LEASH) e a que distância perde o jogador de vista (padrão 1400) */
  leash?: number; sight?: number;
  /** também lança mísseis (ENEMY_MISSILE): um risco vermelho avisa, depois o míssil sai reto */
  missile?: boolean;
  /** ao lançar um míssil, já mira um segundo para onde o jogador foi (quem desviou do primeiro), com aviso mais curto */
  followUp?: boolean;
  /** ataques de míssil, um a cada ENEMY_MISSILE.cd, sorteados entre estes sem repetir o anterior (sem isto, sempre 'line'). O
   *  primeiro é o da lista. 'line' = um reto; 'cone' = três
   *  retos em leque, o do meio no jogador; 'homing' = um teleguiado, lento e de curva aberta, que dá para despistar;
   *  'burst' = um de fragmentação, mirado à frente do jogador, que explode em círculo no fim (ENEMY_MISSILE.burst) */
  attacks?: ('line' | 'cone' | 'homing' | 'burst')[];
  /** sem escudo, fica furioso: avisos pela metade (o risco pulsa uma vez em vez de duas) e ataques mais seguidos (ENEMY_MISSILE.rage) */
  enrage?: boolean;
  /** com o casco baixo, salvas de teleguiados rápidos (ENEMY_MISSILE.volley) */
  volley?: boolean;
}

// ---------- economia ----------
// Ideia da progressão: sempre há algo que dá para comprar em poucos minutos. Cada item custa de 2 a 7 minutos da renda
// de quem está naquele estágio, e cada degrau de inimigo paga cerca de 2x o anterior. Mk1 é dos primeiros níveis da
// nave de ataque, Mk2 do 5 ao 9, Mk3 do 10 em diante. Ao mexer nos números, confira a espera entre compras e níveis
// (o teste mede a maior delas).
export const START = {credits: 300, ship: 'astraeus', mods: ['L1', 'L1', 'S1', 'R0']} as const; // sobra um slot de arma: a 1ª compra é imediata

// ---------- naves e níveis ----------
// Três naves (por enquanto só a de ataque liberada: as outras têm soon), cada uma com o seu nível, a sua experiência e o seu equipamento (módulos
// equipados e inventário separados). Ninguém compra nave nova: a nave em uso ganha experiência destruindo inimigos e
// entregando missões (1 de experiência por crédito ganho; os bônus de evento, como escapar da Fúria, só contam
// para o P.E.T.) e, a cada nível, ganha casco, velocidade e
// slots. Os créditos ficam todos para os módulos.
// Só a nave de ataque leva chip (Multialvo e o Chip de Dano do Leviatã) e computador de mira.
/** experiência total para chegar a cada nível (SHIP_XP[0] = nível 1), a mesma escala para as três naves. Ritmo medido
 *  no modelo de economia do teste: os primeiros níveis em poucos minutos, o 20 por volta de 2 horas de caça (o teste mede;
 *  ritmo provisório, a ser balanceado). */
export const SHIP_XP = [0, 2000, 5000, 10000, 17000, 26000, 38000, 53000, 72000, 95000,
                        123000, 156000, 195000, 240000, 292000, 352000, 420000, 497000, 584000, 680000];
type Per = number | number[]; // um valor por nível, ou um só para todos
const at = (v: Per, i: number) => typeof v === 'number' ? v : v[i];
/** de a até b em SHIP_XP.length níveis, em linha reta (arredondado) */
const ramp = (a: number, b: number) => SHIP_XP.map((_, i) => Math.round(a + (b - a) * i / (SHIP_XP.length - 1)));
/** monta a tabela de níveis a partir de uma lista por atributo */
function levels(t: { hp: Per; speed: Per; cargo: Per; slots: Record<ModType, Per> }): ShipLevel[] {
  return SHIP_XP.map((_, i) => ({hp: at(t.hp, i), speed: at(t.speed, i), cargo: at(t.cargo, i),
                                 slots: Object.fromEntries(Object.entries(t.slots).map(([k, v]) => [k, at(v, i)])) as Record<ModType, number>}));
}
export const SHIPS: Record<ShipKey, ShipDef> = {
  // Ataque: o jogo todo é balanceado em volta dela. Nível 1 = o antigo Scout; 20 = a antiga Astraeus de tier 5 (é
  // contra ela que o Leviatã está calibrado). Cada nível destrava algo, e o salto do 10 ao 20 é maior que o do 1 ao 10:
  // casco +3.700 e +9.100, lasers +4 e +7, P.E.T.s +1 e +3.
  //          nível:  1     2     3     4     5     6     7     8     9     10     11     12     13     14     15     16     17     18     19     20
  astraeus: {name: 'Astraeus', role: 'Ataque', r: 30, levels: levels({
    hp:      [1200, 1500, 1800, 2100, 2500, 2900, 3300, 3800, 4300, 4900,  5600,  6300,  7100,  7900,  8800,  9700,  10700, 11700, 12800, 14000],
    speed:   [260,  263,  266,  269,  272,  275,  278,  281,  284,  287,   290,   293,   296,   300,   305,   310,   315,   320,   325,   330],
    cargo:   ramp(60, 180),
    slots: {
      laser:   [3,    3,    4,    4,    5,    5,    5,    6,    6,    7,     7,     8,     8,     9,     10,    10,    11,    12,    13,    14],
      shield:  [1,    1,    1,    1,    2,    2,    2,    2,    2,    2,     3,     3,     3,     4,     4,     4,     4,     5,     5,     5],
      engine:  [1,    1,    1,    1,    1,    1,    2,    2,    2,    2,     2,     2,     2,     2,     3,     3,     3,     3,     3,     3],
      missile: [1,    1,    1,    1,    1,    1,    1,    1,    1,    2,     2,     2,     2,     2,     2,     3,     3,     3,     3,     3],
      pet:     [0,    0,    0,    0,    1,    1,    1,    1,    1,    1,     2,     2,     2,     3,     3,     3,     3,     4,     4,     4],
      aim: 1, chip: 1, mining: 1, repair: 1,
    }})},
  // Defesa (números provisórios): muito casco e muitos escudos, pouco fogo e lenta. Sem chip nem mira.
  cruiser: {name: 'Cruiser', role: 'Defesa', r: 28, soon: true, levels: levels({
    hp: ramp(2000, 30000), speed: ramp(220, 240), cargo: ramp(120, 400),
    slots: {laser: ramp(2, 8), shield: ramp(2, 8), engine: ramp(1, 3), missile: ramp(1, 2), pet: ramp(0, 2), aim: 0, chip: 0, mining: 1, repair: 1}})},
  // Mineração (números provisórios): porão grande e mais mineradores; luta pouco. Sem chip nem mira.
  northstar: {name: 'Northstar', role: 'Mineração', r: 30, soon: true, levels: levels({
    hp: ramp(1500, 12000), speed: ramp(250, 300), cargo: ramp(200, 1200),
    slots: {laser: ramp(2, 6), shield: ramp(1, 4), engine: ramp(1, 3), missile: 1, pet: ramp(0, 1), aim: 0, chip: 0, mining: ramp(1, 3), repair: 1}})},
};
/** as naves no hangar, na ordem: ataque, defesa, mineração */
export const FLEET = Object.keys(SHIPS) as ShipKey[];
/** o nível mais alto */
export const MAX_LEVEL = SHIP_XP.length;
// NPCs: naves que existem na história e no cenário, mas não lutam nem se compram; o mapa diz onde cada uma fica
// (MapDef.npcs). São sólidas: nada voa através delas. O casco é uma cápsula ao longo da proa, com a largura w em fração
// do comprimento, cobrindo o trecho span do modelo (-1 = popa, 1 = proa; ver solid() em sim.ts). Ficam um pouco abaixo
// do plano de voo (h, negativo). O modelo mede 3r de comprimento no mundo.
// Cruzador UNSA: r 520 (uns 1.560 de comprimento, a largura da tela). Guardado: não está em nenhum mapa agora.
// Fúria, a nave da Poliveira: 1,5x o cruzador (uns 2.300 de comprimento). Também guardada (ver FURIA_PATROL). Só o casco central é sólido:
// as asas soltas, que flutuam em volta dele, deixam passar.
export const NPCS = {
  unsa: {name: 'Cruzador UNSA', model: 'ships/unsa', r: 520, h: -85, w: .2, span: [-1, 1]},
  furia: {name: 'Fúria', model: 'ships/furia', r: 780, h: -90, w: .26, span: [-.47, .88]},
} satisfies Record<string, { name: string; model: string; r: number; h: number; w: number; span: [number, number] }>;
export type NpcKey = keyof typeof NPCS;
/** A ronda da Fúria em Outer Space, pronta para quando ela entrar no jogo (em MAPS.outer.npcs): aparece no meio do setor
 *  e dá voltas lentas por ali, longe da base e do portal. Por enquanto nenhum mapa tem NPC. */
export const FURIA_PATROL = {id: 'furia' as NpcKey, speed: 20, turn: .03, route: [{x: 4800, y: 3000}, {x: 6000, y: 2600}, {x: 6400, y: 3400}, {x: 5200, y: 3600}]};
export const MODS: Record<ModKey, ModDef> = {
  L1: {name: 'Laser Mk1',  type: 'laser',  val: 25,   cost: 300,  model: 'mp1'},
  L2: {name: 'Laser Mk2',  type: 'laser',  val: 55,   cost: 1500, model: 'mp2'},
  L3: {name: 'Laser Mk3',  type: 'laser',  val: 120,  cost: 7000, model: 'mk3'},
  S1: {name: 'Escudo Mk1', type: 'shield', val: 300,  cost: 300,  model: 'shield1', color: '#35c8f5'},
  S2: {name: 'Escudo Mk2', type: 'shield', val: 750,  cost: 1500, model: 'shield2', color: '#a838f0'},
  S3: {name: 'Escudo Mk3', type: 'shield', val: 1800, cost: 7000, model: 'shield3', color: '#f5962a'},
  E1: {name: 'Motor Mk1',  type: 'engine', val: 40,   cost: 400,  model: 'engine1', color: '#f0902a'},
  E2: {name: 'Motor Mk2',  type: 'engine', val: 90,   cost: 2000, model: 'engine2', color: '#35c8f5'},
  // mira: val = pontos percentuais somados a ACCURACY. Um slot por nave; a Mk3 completa os 100%: acerta sempre.
  A1: {name: 'Mira Mk1',   type: 'aim',    val: 7,    cost: 400,  model: 'mira1'},
  A2: {name: 'Mira Mk2',   type: 'aim',    val: 13,   cost: 2000, model: 'mira2'},
  A3: {name: 'Mira Mk3',   type: 'aim',    val: 25,   cost: 7000, model: 'mira3'},
  // míssil: val = dano de cada míssil. Lançado à mão pela barra de atalhos (tecla 2), uma carga por aperto. O teste de
  // economia conta esse dano supondo que o jogador lança sempre que uma carga volta.
  M1: {name: 'Míssil Mk1', type: 'missile', val: 200,  cost: 600,   model: 'missil1'},
  M2: {name: 'Míssil Mk2', type: 'missile', val: 500,  cost: 3000,  model: 'missil2'},
  M3: {name: 'Míssil Mk3', type: 'missile', val: 1100, cost: 10000, model: 'missil3'},
  M4: {name: 'Míssil Mk4', type: 'missile', val: 2400, cost: 25000, model: 'missil4'},
  // minerador: val = minério extraído por segundo pelo feixe. Sem um equipado, a nave não minera.
  D1: {name: 'Minerador Mk1', type: 'mining', val: 3,  cost: 500,  level: 1},
  D2: {name: 'Minerador Mk2', type: 'mining', val: 7,  cost: 2500, level: 2},
  D3: {name: 'Minerador Mk3', type: 'mining', val: 15, cost: 8000, level: 3},
  // chip de múltiplos alvos: val = quantos alvos além do principal. Ligado na barra de atalhos, os lasers se dividem
  // entre o alvo travado e os inimigos mais próximos ao alcance; desligado, todos focam o alvo travado.
  C1: {name: 'Chip Multialvo', type: 'chip', val: 2, cost: 4000, model: 'chip1', chip: 'multi'},
  // chip de dano: +20% no dano de lasers e mísseis. Não se compra: o chefe solta um ao ser destruído (BOSS_DROP).
  // Cada nave tem um slot de chip só: é este ou o Multialvo, um de cada vez.
  // Robô de reparo: conserta o casco em qualquer lugar, depois de REPAIR_DELAY segundos sem atirar nem levar dano (ou na
  // hora, pela barra de atalhos). Sem ele, o casco só se recupera na base (20% por segundo). Mk1 a Mk3: val = % do casco
  // por segundo, então o tempo para encher é o mesmo em qualquer nave (60, 45 e 33 s; mesma escala dos robôs do
  // DarkOrbit, num ritmo mais rápido). O Básico vem com toda nave nova e não se vende: conserta uma vida fixa por
  // segundo (flat), o que enche a nave de ataque no nível 1 em 80 s, mas fica lento com o casco maior
  // (nível 10: 12 min). Preço pela regra da economia: Mk1 dos primeiros níveis, Mk2 do 5 ao 9, Mk3 do 10 em diante.
  R0: {name: 'Robô de Reparo Básico', type: 'repair', val: 15, cost: 0, model: 'drone', flat: true, drop: true, effect: '+15 de casco por segundo'},
  R1: {name: 'Robô de Reparo Mk1', type: 'repair', val: 100 / 60, cost: 1500, model: 'drone', effect: 'Casco cheio em 60 s'},
  R2: {name: 'Robô de Reparo Mk2', type: 'repair', val: 100 / 45, cost: 6000, model: 'drone', bots: 2, effect: 'Casco cheio em 45 s'},
  R3: {name: 'Robô de Reparo Mk3', type: 'repair', val: 100 / 33, cost: 18000, model: 'drone', bots: 3, effect: 'Casco cheio em 33 s'},
  C2: {name: 'Chip de Dano', type: 'chip', val: 20, cost: 10000, model: 'chip2', chip: 'damage', effect: '+20% de dano (lasers e mísseis)', drop: true},
  // P.E.T.: um drone de combate que voa atrás da nave e atira junto com ela, no mesmo alvo e na mesma cadência dos
  // lasers; erra como eles. Cada P.E.T. equipado voa e atira por conta própria. Slots: chegam com o nível da nave
  // (na de ataque, o primeiro no nível 5 e quatro no fim). Só existe este, que começa no nível 1 e sobe sozinho (PET_LEVELS); val = dano do nível 1.
  P1: {name: 'P.E.T.', type: 'pet', val: 8, cost: 2000, model: 'pet1', effect: 'Atira junto com a nave; sobe de nível destruindo inimigos e cumprindo missões'},
};
/** P.E.T.s em voo: acima da nave, em formação. r = tamanho (como o r das naves), h = altura acima da nave, turn = quão
 *  rápido a formação acompanha a nave quando ela vira (por segundo; andando, eles vão junto, sem atraso).
 *  formation: o lugar de cada um, conforme quantos estão equipados, em [para trás, para a direita], medido em "folgas":
 *  uma folga é o raio da nave mais o do P.E.T., mais gap (1 para trás = logo atrás da popa; 1 para o lado = ao lado do
 *  casco, sem encostar). Um: atrás. Dois: um de cada lado, quase na altura da nave. Três: em triângulo, um atrás e dois
 *  dos lados. Quatro: em arco em volta da traseira, dois dos lados e dois atrás, lado a lado. */
export const PET = {r: 10, gap: 40, h: 40, turn: 8,
                    formation: [[[1.35, 0]], [[.45, -1], [.45, 1]], [[1.35, 0], [.45, -1], [.45, 1]], [[1.3, -.45], [1.3, .45], [.45, -1], [.45, 1]]] as [number, number][][]};
/** Níveis do P.E.T. O jogador ganha experiência de P.E.T. enquanto tem um equipado: cada inimigo destruído vale a
 *  recompensa dele, e cada missão entregue, o pagamento dela. O nível vale para todos os P.E.T.s do jogador.
 *  xp = experiência total para chegar ao nível; dmg = % do dano da nave (a soma dos lasers, já com o chip de dano) em
 *  cada salva de cada P.E.T.; model = public/models/pets/<model>.glb. Ritmo (medido no modelo de economia do teste, com
 *  o primeiro P.E.T. comprado no nível 5 da nave de ataque): nível 2 antes do 10 da nave, nível 3 por volta do 14, e o
 *  nível 4 é a meta do fim do jogo (cerca de 30 min de caça com a renda do nível 20). Com 4 P.E.T.s no nível 4, a nave ganha +80% de
 *  dano: eles pesam, mas não dobram a nave. */
export const PET_LEVELS = [
  {xp: 0,      dmg: 8,  model: 'pet1'},
  {xp: 20000,  dmg: 12, model: 'pet2'},
  {xp: 120000, dmg: 16, model: 'pet3'},
  {xp: 450000, dmg: 20, model: 'pet4'},
];
/** pasta de cada tipo de módulo dentro de public/models/ */
export const MODEL_DIR: Record<ModType, string> = {laser: 'weapons', shield: 'shields', engine: 'engines', aim: 'aim', missile: 'missiles', mining: 'mining', chip: 'chips', repair: 'pets', pet: 'pets'};
/** o que o valor do módulo soma; vem colado ao número: "+25 de dano", "+7% de precisão" */
export const LABEL: Record<ModType, string> = {laser: ' de dano', shield: ' de escudo', engine: ' de velocidade', aim: '% de precisão', missile: ' de dano por míssil', mining: ' de minério por segundo', chip: ' alvos além do principal', repair: '% do casco por segundo', pet: '% do dano da nave'};
/** nome do tipo de slot, no plural e no singular ("3 armas", "1 arma") */
export const SLOT: Record<ModType, string> = {laser: 'armas', shield: 'escudos', engine: 'motores', aim: 'miras', missile: 'mísseis', mining: 'mineradores', chip: 'chips', repair: 'robôs de reparo', pet: 'P.E.T.s'};
export const SLOT_ONE: Record<ModType, string> = {laser: 'arma', shield: 'escudo', engine: 'motor', aim: 'mira', missile: 'míssil', mining: 'minerador', chip: 'chip', repair: 'robô de reparo', pet: 'P.E.T.'};

// Do mais fraco ao mais forte; quanto mais longe da base, mais alto na lista o inimigo que nasce.
// Os quatro primeiros caem rápido, para o combate do dia a dia ser ágil; os Dreadnoughts é que são a luta demorada.
// key = modelo 3D (as variantes Alfa, Elite e Prime usam o mesmo modelo, maior). A recompensa cresce menos que a
// vida: inimigo forte paga mais no total, mas um pouco menos por ponto de vida.
// Mísseis pelo nível: o Raider só lança o reto; o Raider Elite e o Dreadnought alternam reto e teleguiado (o que o flare
// desvia); o Dreadnought Prime soma o leque. Do Dreadnought para cima, cada ataque vem em rajada de dois (followUp).
// O dano de cada míssil é o do inimigo vezes ENEMY_MISSILE.mult.
/** Inimigo fraco para a nave rende menos experiência a ela (não mexe nos créditos nem na experiência do P.E.T.), para
 *  não compensar ficar caçando perto da base com a nave já forte. Até grace níveis acima do lv do inimigo, rende tudo;
 *  cada nível além disso tira step, até sobrar min. Ex.: Drone (lv 1) com a nave no nível 10: 6 níveis além da folga,
 *  70%; do nível 14 em diante, 50%. */
export const WEAK_XP = {grace: 3, step: .05, min: .5};
/** quanto da experiência de um inimigo vai para a nave no nível level (1 = primeiro) */
export const xpShare = (foe: EnemyDef, level: number) => foe.lv === undefined ? 1 : Math.max(WEAK_XP.min, Math.min(1, 1 - WEAK_XP.step * (level - foe.lv - WEAK_XP.grace)));
export const ENEMIES: EnemyDef[] = [
  {key: 'drone',       name: 'Drone',             hp: 150,   sh: 75,    dmg: 12,  speed: 170, reward: 90,  r: 14, color: '#ff8844', lv: 1, aggro: false, organic: true},
  {key: 'drone',       name: 'Drone Alfa',        hp: 350,   sh: 175,   dmg: 22,  speed: 180, reward: 195,  r: 19, color: '#ffbb44', lv: 2, aggro: false, organic: true},
  {key: 'raider',      name: 'Raider',            hp: 750,   sh: 450,   dmg: 45,  speed: 200, reward: 410,  r: 20, color: '#ff4444', lv: 4, aggro: true, missile: true},
  {key: 'raider',      name: 'Raider Elite',      hp: 1600,  sh: 1000,  dmg: 85,  speed: 210, reward: 825, r: 25, color: '#ff44aa', lv: 7, aggro: true, missile: true, attacks: ['line', 'homing']},
  {key: 'dreadnought', name: 'Dreadnought',       hp: 7500,  sh: 5000,  dmg: 160, speed: 120, reward: 1800, r: 34, color: '#cc44ff', lv: 12, aggro: true, missile: true, range: 650, leash: 2200, sight: 2000, followUp: true, attacks: ['line', 'homing']},
  {key: 'dreadnought', name: 'Dreadnought Prime', hp: 16000, sh: 11000, dmg: 450, speed: 110, reward: 3600, r: 44, color: '#8844ff', lv: 17, aggro: true, missile: true, followUp: true, range: 700, leash: 2600, sight: 2300, attacks: ['line', 'homing', 'cone']},
];
// Chefe: um só no mapa dele, rondando um ponto fixo; volta depois de destruído (posição e tempo ficam no mapa, em MAPS).
// Fica fora de ENEMIES: não nasce por sorteio nem entra na conta de renda do teste de economia. É o objetivo de fim de
// jogo: enorme, lento e com muita vida. Alcança mais longe que os lasers do jogador (RANGE), então não dá para vencê-lo
// só mantendo distância. Está calibrado para ser uma luta apertada no fim do jogo: a nave de ataque no nível 20 com tudo
// Mk3 e os P.E.T.s no nível 3 vence sozinha numa investida só, com uma folga curta; com os P.E.T.s no nível 4 sobra
// mais. No nível 14, igualmente equipada, não consegue de uma vez (o teste confere as contas).
/** o que o chefe solta ao ser destruído: um cubo laranja no lugar onde ele caiu, com este item dentro */
export const BOSS_DROP: ModKey = 'C2';
/** distância para recolher um espólio: é só passar por cima */
export const PICKUP_R = 60;
// Drone Elite: só nas Rotas Silenciosas, entre o Drone Alfa e o Raider. Fica fora de ENEMIES, como o chefe: não nasce
// em Outer Space nem entra nas contas de balanceamento de lá. Conta como 'drone' nos objetivos de missão.
export const DRONE_ELITE: EnemyDef = {key: 'drone', name: 'Drone Elite', hp: 600, sh: 300, dmg: 32, speed: 190, reward: 300, r: 22, color: '#ffe066', lv: 5, aggro: false, organic: true};
// Drone do enxame (HAPPENINGS.swarm): um Drone Alfa que ataca quem chega perto. Nasce só no evento, fora de ENEMIES e
// das cotas do mapa. Conta como 'drone' nos objetivos de missão.
export const SWARM: EnemyDef = {...ENEMIES[1], name: 'Drone do Enxame', aggro: true};
// Ferrão: o lacaio básico da Poliveira. Nave fina e comprida, de casco escuro. Só no setor dela (MAPS.poliveira); fica
// fora de ENEMIES, como o chefe. É o degrau depois do Dreadnought Prime: um pouco menos de vida, mais dano e bem mais
// rápido, e insiste na perseguição como os Dreadnoughts. Sem mísseis. A nave de ataque no nível 20 com tudo Mk3 leva uns 8 s em cada um e
// aguenta uns 9 seguidos; rende uns 30% a mais por minuto que o Prime. Números provisórios, até a fase 2 ter itens.
export const FERRAO: EnemyDef = {key: 'ferrao', name: 'Ferrão', hp: 14000, sh: 10000, dmg: 480, speed: 230, reward: 4200, r: 22, color: '#c86bff', aggro: true, leash: 2200, sight: 2000};
// Fúria: a nave da Poliveira. Casco em losango com asas soltas, flutuando em volta. No jogo, só no evento do setor
// (HAPPENINGS.furia, que troca vida, dano e velocidade); os números daqui são provisórios, de chefe, para quando for lutável.
export const FURIA: EnemyDef = {key: 'furia', name: 'Fúria', hp: 120000, sh: 40000, dmg: 500, speed: 60, reward: 45000, r: 140, color: '#ff4d6d', aggro: true, range: 750, missile: true, attacks: ['line', 'cone', 'homing'], enrage: true};
export const BOSS: EnemyDef = {key: 'boss', name: 'Leviatã', hp: 131000, sh: 29000, dmg: 560, speed: 45, reward: 48000, r: 120, color: '#7dff6a', aggro: true, organic: true, range: 700, missile: true, attacks: ['line', 'cone', 'homing', 'burst'], enrage: true, volley: true};

// ---------- mineração ----------
// Asteroides espalhados pelo mapa guardam minério. Clicar num deles, com um minerador equipado e a nave a até
// MINE_RANGE, liga o feixe: o minério passa aos poucos para o porão, até o asteroide se esgotar ou o porão encher.
// A carga é vendida no hangar. Quanto mais valioso o minério, mais difícil: exige um minerador de nível maior (level:
// a Safira só sai com o Mk3) e é mais duro (hard divide a velocidade do feixe). Com o feixe ligado, cada minerador no
// melhor minério que ele alcança rende: Mk1 em Ametista ~900 cr/min, Mk2 em Turquesa ~2.900, Mk3 em Safira ~12.000.
// Na prática pesam o porão da nave, o voo entre asteroides (são poucos: cada um guarda bastante, e um costuma encher o
// porão) e as idas à base para vender: sobra cerca de metade disso no começo e um terço no fim, abaixo do combate,
// mas sem risco. A Safira só existe nas Rotas Silenciosas, sem base: vender exige voltar pelo portal.
export type OreKey = 'purple' | 'cyan' | 'blue';
export interface OreDef {
  name: string;
  /** créditos por unidade vendida */
  price: number;
  /** cor do feixe, do minimapa e dos textos */
  color: string;
  /** modelo do asteroide: public/models/asteroids/<model>.glb */
  model: string;
  /** nível mínimo do minerador para extrair este minério (1 = qualquer um, 3 = só o Mk3) */
  level: number;
  /** dureza: o feixe extrai val / hard por segundo. Minério mais valioso é mais duro. */
  hard: number;
}
export const ORES: Record<OreKey, OreDef> = {
  purple: {name: 'Ametista', price: 5,  color: '#b56cff', model: 'asteroide2', level: 1, hard: 1},
  cyan:   {name: 'Turquesa', price: 14, color: '#4fe3e3', model: 'asteroide3', level: 2, hard: 2},
  blue:   {name: 'Safira',   price: 40, color: '#5a8dff', model: 'asteroide4', level: 3, hard: 3},
};
/** alcance do feixe de mineração, e quanto minério um asteroide guarda (sorteado entre os dois valores) */
export const MINE_RANGE = 260, ROCK_ORE = [100, 200] as const;
/** no inventário, o minério se empilha em packs deste tamanho (uma casa por pack) */
export const ORE_STACK = 50;

// ---------- mapas ----------
// Para criar um mapa: some a chave em MapKey, descreva-o em MAPS e ligue-o a outro com um portal de cada lado.
// Só o mapa em que o jogador está existe na simulação: ao sair, ele é descartado, e ao voltar é repovoado do zero.
export type MapKey = 'outer' | 'silent' | 'poliveira';
export interface MapDef {
  name: string;
  w: number; h: number;
  /** imagem de fundo, em public/bg/ */
  bg: string;
  /** base aliada: zona segura (raio r), estação e hangar. Mapa sem base não tem zona segura nem hangar. */
  base?: { x: number; y: number; r: number };
  /** onde a nave aparece ao começar o jogo ou renascer aqui (só usado no mapa HOME) */
  spawn: { x: number; y: number };
  /** inimigos comuns vivos no mapa (o chefe é contado à parte) */
  population: number;
  /** Quantos de cada inimigo, em proporção (mesma ordem de enemies); sem isto, partes iguais. A proporção é mantida:
   *  quem morre é reposto por outro do mesmo tipo, na faixa de distância daquele tipo. */
  mix?: number[];
  /** do mais fraco ao mais forte: quanto mais longe da base (ou do spawn, se não há base), mais alto na lista */
  enemies: EnemyDef[];
  /** asteroides no mapa, e os minérios deles: do mais comum (perto da base) ao mais valioso (longe) */
  asteroids: number;
  ores: OreKey[];
  /** chefe do mapa: ronda (x, y) e volta respawn segundos depois de destruído */
  boss?: { def: EnemyDef; x: number; y: number; respawn: number };
  /** guardas: inimigos parados em volta de um ponto fixo. Nascem quando o mapa é povoado e não voltam enquanto a nave
   *  estiver nele; ao sair e voltar, o mapa é repovoado e eles também. */
  guards?: { def: EnemyDef; x: number; y: number }[];
  /** NPCs do mapa (NPCS): cenário sólido que anda devagar pela rota (route, em volta, sem fim), a speed por segundo,
   *  virando aos poucos (turn, radianos por segundo). Não atacam nem são atacados. */
  npcs?: { id: NpcKey; route: { x: number; y: number }[]; speed: number; turn: number }[];
  /** portais: em (x, y) deste mapa; levam ao ponto (tx, ty) do mapa to, que deve ficar longe dos portais de lá */
  portals: { x: number; y: number; to: MapKey; tx: number; ty: number }[];
}
/** mapa onde o jogo começa e para onde a nave volta ao ser destruída; precisa ter base */
export const HOME: MapKey = 'outer';
export const MAPS: Record<MapKey, MapDef> = {
  outer: {
    name: 'Outer Space', w: 9000, h: 6000, bg: 'mapa-1.png',
    base: {x: 600, y: 600, r: 450},
    spawn: {x: 600, y: 910}, // em frente à estação, não dentro dela
    // Drones perto da base, Raiders no fundo. Os Dreadnoughts e o Leviatã ficam nas Rotas Silenciosas.
    population: 32, enemies: ENEMIES.slice(0, 4),
    mix: [10, 8, 8, 6], // mais inimigos fracos, perto da base, do que fortes, no fundo do mapa
    asteroids: 10, ores: ['purple', 'cyan'], // poucos, para valer a pena procurar; a Safira só nas Rotas Silenciosas
    // a nave de Elyra, à deriva no canto mais afastado (PLACES['nave-elyra'] em game/missions.ts, em 8300, 5400), com
    // dois Raiders Elite de guarda: mudar as duas juntas
    guards: [{def: ENEMIES[3], x: 8050, y: 5250}, {def: ENEMIES[3], x: 8550, y: 5650}],
    // portal no canto inferior esquerdo: leva às Rotas Silenciosas (onde fica a história de Wuthering Heights)
    portals: [{x: 600, y: 5400, to: 'silent', tx: 700, ty: 700}],
  },
  // Rotas Silenciosas: espaço profundo e escuro, sem base; o fim de jogo. Mesmo padrão do primeiro mapa, contado a partir
  // da chegada pelo portal: Drones Elite (passivos, até alguém atirar) perto dela, Dreadnoughts no meio, Dreadnoughts
  // Prime no fundo e o Leviatã no canto oposto. Minério: Turquesa perto, Safira longe. Também a estação abandonada de
  // Heathcliff (cenário das missões, em game/missions.ts).
  // Fundo: o skybox "Billions stars", escurecido.
  silent: {
    name: 'Rotas Silenciosas', w: 9000, h: 6000, bg: 'rotas.jpg',
    spawn: {x: 700, y: 700},
    population: 14, enemies: [DRONE_ELITE, ENEMIES[4], ENEMIES[5]], mix: [8, 4, 2], // poucos Dreadnoughts: cada um é uma luta
    asteroids: 8, ores: ['cyan', 'blue'],
    boss: {def: BOSS, x: 8200, y: 5300, respawn: 300}, // no canto oposto à chegada
    // o segundo portal, no fundo do mapa e fora do alcance do Leviatã, leva ao setor da Poliveira. O primeiro tem de
    // continuar sendo o de Outer Space (a história de Wuthering Heights usa portals[0]).
    portals: [{x: 420, y: 420, to: 'outer', tx: 900, ty: 5150}, {x: 8600, y: 4300, to: 'poliveira', tx: 700, ty: 700}],
  },
  // O setor da Poliveira: a área depois do Leviatã, só de máquinas. Ferrões espalhados pelo mapa todo, e a Fúria uma vez
  // por piloto (HAPPENINGS.furia). Nome e fundo provisórios (o fundo é o das Rotas Silenciosas). Um pouco de Safira.
  poliveira: {
    name: 'Setor Desconhecido', w: 9000, h: 6000, bg: 'rotas.jpg',
    spawn: {x: 700, y: 700},
    population: 14, enemies: [FERRAO],
    asteroids: 6, ores: ['blue'],
    portals: [{x: 420, y: 420, to: 'silent', tx: 8300, ty: 4300}],
  },
};

// ---------- eventos do setor ----------
// De tempos em tempos, sem missão, acontece algo no mapa: o Fabrício avisa pelo rádio, e um marcador (anel, seta na borda
// e ponto no minimapa) leva até lá, com o tempo que resta no painel. Um evento por vez, sorteado entre os do mapa em que o
// piloto está (map de cada um). Sair do mapa encerra o evento em andamento.
export const HAPPENINGS = {
  /** segundos até o primeiro (depois de abrir o jogo) e entre o fim de um e o começo do próximo */
  first: [90, 150], every: [240, 360],
  /** Enxame: Drones do Enxame juntos, na faixa dos Drones. Destruir todos antes do fim paga o bônus; os que sobram vão
   *  embora. ponytail: Drones Alfa, fáceis para a nave de ataque do nível 10 em diante; escalar pela nave do piloto se ficar sem graça. */
  swarm: {map: 'outer' as MapKey, last: 150, count: 8, spread: 160, from: 1600, to: 2600, bonus: 2000},
  /** Asteroide raro: Safira em Outer Space, maior e mais cheio que os comuns, longe da base. Só é sorteado para quem tem
   *  um minerador que a tira (Mk3, equipado ou no inventário). Some no fim; o que já foi para o porão fica. */
  rock: {map: 'outer' as MapKey, last: 120, ore: 'blue' as OreKey, left: 400, r: 60, from: 3000},
  /** Fúria: no setor da Poliveira, não é sorteada. Ao entrar no setor, o Fabrício começa a captar um sinal estranho, em
   *  conversas no painel das missões (FURIA_TALKS, em game/missions.ts: cada uma uma vez por visita, quando a nave fica a
   *  menos de d do canto, com pelo menos gap segundos entre uma e outra; nenhuma manda sair). Quando a nave chega a lair.r do canto inferior direito (lair), a Fúria sai
   *  de lá caçando o piloto, com a buzina grave (audio.ts, braam). Não dá para vencê-la: a única saída é deixar o setor
   *  pelo portal, do outro lado do mapa. Anda speed vezes a velocidade da nave do piloto (um pouco mais rápida: a
   *  distância diminui devagar), e o dano é uma fração dmg da vida da nave por rajada de laser (o míssil, 2,5x), para
   *  pesar igual em qualquer nave. Sair pelo portal paga o bônus; ser destruído, não. Uma vez por piloto (save.seen):
   *  depois, nem ela nem as conversas do sinal voltam, e o setor fica só com os Ferrões. r =
   *  tamanho do modelo (o NPC parado, NPCS.furia, é bem maior). */
  furia: {map: 'poliveira' as MapKey, lair: {x: 8300, y: 5300, r: 1800}, speed: 1.05, dmg: .07, bonus: 2500, r: 220, gap: 8},
} as const;
