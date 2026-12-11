// Ponto de entrada: ajusta o tamanho da tela, carrega o que o mapa precisa (tela de carregamento) e roda o loop
// entrada -> simulação -> desenho.
import { view, world, map } from './game/state.ts';
import { MODS, MODEL_DIR, ORES, MAPS, FLEET, NPCS, PET_LEVELS } from './game/data.ts';
import { keys } from './game/util.ts';
import { pathOf, preload } from './view/ships3d.ts';
import { PROPS } from './game/missions.ts';
import { applyInput } from './ui/input.ts';
import { update, resume } from './game/sim.ts';
import { draw, preloadImages, IMAGES, BOT_MODEL } from './view/render.ts';
import { ui } from './view/camera.ts';
import { pressed } from './ui/keys.ts';
import { syncHotbar } from './ui/hotbar.ts';
import { playEvents, preloadSounds } from './view/audio.ts';
import { syncHud } from './ui/hud.ts';
import { enter } from './ui/account.ts';
import { syncMissions } from './ui/missions.ts';
import { syncPortal } from './ui/portal.ts';
import './ui/settings.ts'; // menu de configurações (teclas): só se registra
/** tamanho fixo do hangar, em px CSS antes da escala (igual a width e height do #shop em style.css) */
const SHOP_W = 1200, SHOP_H = 720, UI_MAX = 2;

const cv = document.getElementById('c') as HTMLCanvasElement;
// O canvas tem os pixels reais da tela (até 2x), para as naves saírem nítidas em monitores de alta densidade; o jogo
// continua pensando em pixels CSS (view.w x view.h) e o desenho aplica a escala view.dpr.
const resize = () => {
  view.w = innerWidth; view.h = innerHeight; view.dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = Math.round(view.w * view.dpr); cv.height = Math.round(view.h * view.dpr);
  cv.style.width = view.w + 'px'; cv.style.height = view.h + 'px';
  // Tamanho da interface: cresce com a janela (numa tela grande, painéis do tamanho de 1280x720 ficam miúdos) e com a
  // preferência do jogador. O zoom do navegador já amplia tudo sozinho: com ele a janela "encolhe" em pixels CSS, a
  // parte automática volta para 1 e a interface não é ampliada duas vezes.
  ui.scale = Math.min(UI_MAX, Math.min(1.8, Math.max(1, Math.min(view.w / 1280, view.h / 720))) * ui.pref);
  const root = document.documentElement.style;
  root.setProperty('--ui', String(ui.scale));
  // o hangar tem tamanho fixo (SHOP_W x SHOP_H, style.css): amplia com a interface, mas só até caber na tela
  root.setProperty('--ui-shop', String(Math.min(ui.scale, view.w * .98 / SHOP_W, view.h * .96 / SHOP_H)));
};
// preferência de tamanho da interface: teclas + e - (configuráveis, ui/keys.ts), de 80% a 130%, lembrada neste navegador.
// Com a parte automática, a interface nunca passa de UI_MAX (2x): mais que isso cobria a tela de jogo.
const UI_KEY = 'star-fighters-of-zordia:ui', PREF_MIN = .8, PREF_MAX = 1.3;
try { const v = +(localStorage.getItem(UI_KEY) ?? ''); if (v > 0) ui.pref = Math.min(PREF_MAX, Math.max(PREF_MIN, v)); } catch {}
addEventListener('keydown', ev => {
  if (ev.target instanceof HTMLInputElement || ev.ctrlKey || ev.metaKey) return; // Ctrl + e Ctrl - são o zoom do navegador
  const step = pressed(ev, 'uiUp') ? .1 : pressed(ev, 'uiDown') ? -.1 : 0;
  if (!step) return;
  ui.pref = Math.round(Math.min(PREF_MAX, Math.max(PREF_MIN, ui.pref + step)) * 10) / 10;
  try { localStorage.setItem(UI_KEY, String(ui.pref)); } catch {}
  resize();
});
addEventListener('resize', resize); resize();

// Título do mapa: surge e some sozinho (animação no style.css), ao carregar a página e a cada troca de mapa.
function showMapTitle(name: string) {
  const el = document.createElement('div');
  document.getElementById('map-title')?.remove(); // trocou de mapa antes de o título anterior sumir: fica só o de agora
  el.id = 'map-title'; el.textContent = name;
  el.addEventListener('animationend', () => el.remove());
  document.body.append(el);
}
let titled: string | undefined; // mapa cujo título já foi mostrado

// contador de quadros por segundo, ligado pela tecla ` (crase, configurável): serve para medir o desempenho em máquinas diferentes
const fps = document.createElement('div');
fps.id = 'fps'; fps.hidden = true; document.body.append(fps);
addEventListener('keydown', ev => { if (pressed(ev, 'fps') && !(ev.target instanceof HTMLInputElement)) fps.hidden = !fps.hidden; });
let frames = 0, since = 0;

// ---------- tela de carregamento ----------
// O jogo só aparece depois que chega TUDO: os modelos do mapa (estação, inimigos, chefe, asteroides), todas as naves e
// todos os itens do hangar, o fundo, as imagens de efeito e os arquivos de som. Assim nada surge aos poucos durante a
// partida nem na primeira vez que o hangar é aberto. Se a rede travar, o jogo abre mesmo assim após WAIT segundos, e o
// que faltar entra quando chegar (até lá aparece o casco genérico).
const WAIT = 90;
const all = Object.values(MAPS); // de todos os mapas: passar por um portal não mostra nada aparecendo aos poucos
const models = [...new Set([pathOf('station'), ...FLEET.map(k => pathOf(k)), ...all.flatMap(m => m.enemies.map(e => pathOf(e.key))),
                            ...all.flatMap(m => [...(m.npcs ?? []).map(n => NPCS[n.id].model), ...(m.boss ? [pathOf(m.boss.def.key)] : []), ...(m.guards ?? []).map(g => pathOf(g.def.key)), ...m.ores.map(o => 'asteroids/' + ORES[o].model)]),
                            ...Object.values(PROPS).map(o => o.model), ...keys(MODS).flatMap(k => MODS[k].model ? [`${MODEL_DIR[MODS[k].type]}/${MODS[k].model}`] : []), BOT_MODEL,
                            ...PET_LEVELS.map(l => `${MODEL_DIR.pet}/${l.model}`)])]; // os modelos de cada nível do P.E.T.
const screen = document.getElementById('loading'), total = models.length + IMAGES + 1; // + 1 = os sons, contados juntos
let done = 0;
const tick = () => {
  done++;
  if (!screen) return;
  screen.querySelector<HTMLElement>('i')!.style.width = `${done / total * 100}%`;
  screen.querySelector('p')!.textContent = `Carregando ${done} de ${total}`;
};
const assets = Promise.race([Promise.all([preload(models, tick), preloadImages(tick), preloadSounds().then(tick)]), new Promise(ok => setTimeout(ok, WAIT * 1000))]);
await enter(screen); // conta do piloto: entra, cria ou segue sem conta, enquanto os arquivos carregam por trás
resume(); // a nave volta para onde estava, e chefe destruído continua destruído até a hora dele
await assets;
if (screen) { screen.classList.add('done'); screen.addEventListener('transitionend', () => screen.remove()); }

let last = 0;
requestAnimationFrame(function loop(ts) {
  if (++frames && ts - since >= 500) { fps.textContent = `${Math.round(frames * 1000 / (ts - since))} fps`; frames = 0; since = ts; }
  if (titled !== world.map) { titled = world.map; showMapTitle(map().name); }
  applyInput();
  update(Math.min(.05, (ts - last) / 1000)); last = ts;
  draw();
  syncHotbar();
  syncHud();
  syncMissions();
  syncPortal();
  playEvents();
  requestAnimationFrame(loop);
});
