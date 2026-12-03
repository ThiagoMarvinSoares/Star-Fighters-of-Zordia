// Áudio: toca o que a simulação registrou no quadro (events), com os arquivos de public/sfx/ (pacote
// "Sci-Fi Sounds" da Kenney, domínio público). Enquanto um arquivo não carregou (ou se o navegador não toca .ogg),
// cai num som sintetizado equivalente.
import { MODS } from '../game/data.ts';
import type { ModKey } from '../game/data.ts';
import { events, p } from '../game/state.ts';
import { clamp, rnd } from '../game/util.ts';

const HEAR = 1000; // distância até onde se ouve um evento; o volume cai até zero nela
const MAX_PER_FRAME = 8;
/** volume dos disparos (lasers e mísseis, do jogador e dos inimigos) em relação ao resto; 1 = como era no começo */
const GUNS = .65;

// grupos de sons: nome -> quantas variações existem (arquivos <nome>_000.ogg, _001.ogg, ...)
const BANK = {laserSmall: 5, laserLarge: 5, thrusterFire: 2, forceField: 5, impactMetal: 5,
              explosionCrunch: 5, lowFrequency_explosion: 2};
type Sfx = keyof typeof BANK;
// som de cada laser do jogador: [grupo, velocidade]. Velocidade menor = mais grave e pesado.
const SHOT: Record<string, [Sfx, number]> = {L1: ['laserSmall', .9], L2: ['laserLarge', 1.15], L3: ['laserLarge', .8]};
// Lançamento de míssil: som de rojão saindo. Um sopro curto de foguete (o começo do "thrusterFire" do pacote) com um
// assobio que sobe por cima. O número é a velocidade do sopro: os mísseis maiores soam mais graves.
const LAUNCH: Record<string, number> = {M1: 1.3, M2: 1.2, M3: 1.1, M4: 1};
const ENEMY_SHOT: [Sfx, number] = ['laserLarge', .65]; // o mesmo laser pesado, bem mais grave

let ac: AudioContext | undefined, master: GainNode, hiss: AudioBuffer;
const buffers: Partial<Record<Sfx, AudioBuffer[]>> = {};
let lastField = 0; // o som do escudo dura quase 1 s: não empilha um por tiro

async function loadBank(a: AudioContext) {
  for (const name of Object.keys(BANK) as Sfx[]) for (let i = 0; i < BANK[name]; i++) {
    try {
      const res = await fetch(`sfx/${name}_00${i}.ogg`);
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) continue;
      (buffers[name] ??= []).push(await a.decodeAudioData(await res.arrayBuffer()));
    } catch { /* arquivo ilegível neste navegador: fica o som sintetizado */ }
  }
}
/** Baixa de antemão os arquivos de som (tela de carregamento). Decodificar só é possível depois do primeiro gesto do
 *  jogador, mas aí os arquivos já estão no cache do navegador e loadBank os abre na hora. */
export const preloadSounds = () => Promise.all((Object.keys(BANK) as Sfx[]).flatMap(name =>
  Array.from({length: BANK[name]}, (_, i) => fetch(`sfx/${name}_00${i}.ogg`).then(r => r.arrayBuffer()).catch(() => undefined))));
// o navegador só libera áudio depois de um gesto do jogador
function unlock() {
  if (!ac) {
    ac = new AudioContext();
    master = ac.createGain(); master.gain.value = .3;
    master.connect(ac.createDynamicsCompressor()).connect(ac.destination); // segura o volume quando muitos sons somam
    hiss = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate); // ruído branco, base dos sons sintetizados
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    loadBank(ac);
  }
  if (ac.state === 'suspended') ac.resume();
}
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);

// ---------- arquivos ----------
// toca uma variação sorteada do grupo; devolve false se o grupo ainda não carregou
// dur = toca só os primeiros dur segundos, sumindo no fim (para tirar um som curto de um arquivo comprido)
function sample(a: AudioContext, name: Sfx, vol: number, pan: number, rate = 1, dur?: number) {
  const list = buffers[name];
  if (!list?.length) return false;
  const s = a.createBufferSource(), g = a.createGain(), pn = a.createStereoPanner();
  s.buffer = list[Math.random() * list.length | 0]; s.playbackRate.value = rate;
  g.gain.value = vol; pn.pan.value = pan;
  s.connect(g).connect(pn).connect(master); s.start();
  if (dur) { const t = a.currentTime; g.gain.setValueAtTime(vol, t + dur * .45); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.stop(t + dur); }
  return true;
}

// ---------- reserva sintetizada ----------
function out(a: AudioContext, src: AudioNode, dur: number, vol: number, pan: number) {
  const t = a.currentTime, g = a.createGain(), pn = a.createStereoPanner();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
  pn.pan.value = pan;
  src.connect(g).connect(pn).connect(master);
}
// tom que escorrega de f0 para f1: o "piu" do laser
function tone(a: AudioContext, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, pan: number) {
  const t = a.currentTime, o = a.createOscillator();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  out(a, o, dur, vol, pan); o.start(t); o.stop(t + dur);
}
// ruído filtrado, com o filtro fechando de f0 para f1: impacto (curto) ou explosão (longo e grave)
function noise(a: AudioContext, f0: number, f1: number, dur: number, vol: number, pan: number) {
  const t = a.currentTime, s = a.createBufferSource(), f = a.createBiquadFilter();
  s.buffer = hiss; f.type = 'lowpass'; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  s.connect(f); out(a, f, dur, vol, pan); s.start(t, Math.random() * .5, dur);
}

// Sons de interface do hangar, sintetizados e baixos: duas notas suaves e curtas.
// Comprar = notas subindo (confirmação); vender = duas notas agudas rápidas (moeda caindo).
/** chiado de rádio: transmissões e registros das missões */
export function radio(vol = .12) {
  if (!ac || ac.state !== 'running') return;
  noise(ac, 2600, 900, .35, vol, 0); noise(ac, 1400, 600, .12, vol * .7, 0);
}
export function ui(kind: 'buy' | 'sell') {
  if (!ac || ac.state !== 'running') return;
  const notes = kind === 'buy' ? [523, 784] : [1319, 1760], gap = kind === 'buy' ? .09 : .06;
  notes.forEach((f, i) => {
    const t = ac!.currentTime + i * gap, o = ac!.createOscillator(), g = ac!.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.12, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + .22);
    o.connect(g).connect(master); o.start(t); o.stop(t + .23);
  });
}

// A buzina grave de trailer de cinema (o "BRAAAM"), quando a Fúria entra no setor. Afinada na página de teste, com a
// predefinição que o autor escolheu: tom 41 Hz, 4,2 s, inchar 0,6 s, brilho 1.100 Hz, peso 5, naipe 18 cents, sub-grave
// 70%, espaço 55%, uma batida. Cinco dente-de-serra desafinadas (o naipe de metais), oitava e quinta por cima, um
// sub-grave e um sopro de ruído, passando por distorção e por um filtro que abre e fecha (o "inchar"); o tom cai um pouco
// no fim, e um eco de sala grande dá o tamanho.
const BRAAM = {pitch: 41, dur: 4.2, swell: .6, open: 1100, drive: 5, spread: 18, sub: 70, space: 55, vol: 2.2};
let hall: ConvolverNode | undefined;
function braam(a: AudioContext) {
  const B = BRAAM, t0 = a.currentTime + .05, end = t0 + B.dur;
  if (!hall) { // eco: ruído que decai em 3,5 s, feito uma vez
    const len = a.sampleRate * 3.5, ir = a.createBuffer(2, len, a.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
    hall = a.createConvolver(); hall.buffer = ir; hall.connect(master);
  }
  const mix = a.createGain(); mix.gain.value = .22;
  const shaper = a.createWaveShaper(), n = 1024, curve = new Float32Array(n), k = 1 + B.drive * 1.6;
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k); }
  shaper.curve = curve; shaper.oversample = '4x';
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 5;
  lp.frequency.setValueAtTime(90, t0); lp.frequency.exponentialRampToValueAtTime(B.open, t0 + B.swell);
  lp.frequency.exponentialRampToValueAtTime(B.open * .45, t0 + B.swell + B.dur * .35); lp.frequency.exponentialRampToValueAtTime(80, end);
  const amp = a.createGain();
  amp.gain.setValueAtTime(0, t0); amp.gain.linearRampToValueAtTime(B.vol, t0 + Math.min(.12, B.swell * .5));
  amp.gain.setTargetAtTime(B.vol * .7, t0 + B.swell, B.dur * .25); amp.gain.setTargetAtTime(0, t0 + B.dur * .55, B.dur * .14);
  const dry = a.createGain(), wet = a.createGain(); dry.gain.value = 1 - B.space / 200; wet.gain.value = B.space / 100 * .7;
  mix.connect(shaper).connect(lp).connect(amp); amp.connect(dry).connect(master); amp.connect(wet).connect(hall);
  const osc = (type: OscillatorType, f: number, gain: number, cents = 0) => {
    const o = a.createOscillator(), g = a.createGain(); o.type = type; g.gain.value = gain; o.detune.value = cents;
    o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * .96, end);
    o.connect(g).connect(mix); o.start(t0); o.stop(end + .1);
  };
  for (const c of [-1, -.5, 0, .5, 1]) osc('sawtooth', B.pitch, .5, c * B.spread);
  osc('sawtooth', B.pitch * 2, .18, B.spread * .3); osc('square', B.pitch * 1.5, .08); osc('sine', B.pitch / 2, B.sub / 100 * 1.6);
  const s = a.createBufferSource(), bp = a.createBiquadFilter(), ng = a.createGain();
  s.buffer = hiss; bp.type = 'bandpass'; bp.frequency.value = B.pitch * 8; bp.Q.value = 1.5; ng.gain.value = .12;
  s.connect(bp).connect(ng).connect(mix); s.start(t0, 0, Math.min(B.dur, hiss.duration));
}

// Flare, como nos jogos de guerra: uma rajada de estalos secos, um por isca ejetada, alternando os lados, cada um com um
// baque grave por baixo; e o chiado da queima, que dura um pouco mais e some. Os campos são os mesmos da página de teste
// do som ("Copiar valores" lá dá um objeto que entra direto aqui): pops = estalos, gap = ritmo (s), jitter =
// irregularidade (s), side = abertura entre os lados, tone = brilho do estalo (Hz), snap = secura (ms), thump = baque (%),
// burn = volume da queima (%), tail = duração da queima (s).
const FLARE_SND = {pops: 6, gap: .19, jitter: .025, side: .35, tone: 2500, snap: 55, thump: 60, burn: 12, tail: 1.4};
function flareSound(a: AudioContext, vol: number, pan: number) {
  const t0 = a.currentTime, F = FLARE_SND;
  for (let i = 0; i < F.pops; i++) {
    const t = t0 + i * F.gap + Math.random() * F.jitter, v = vol * Math.max(.1, 1 - i * .06), pn = a.createStereoPanner();
    pn.pan.value = clamp(pan + (i % 2 ? F.side : -F.side), -1, 1); pn.connect(master);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); // o estalo: ruído curtíssimo, em banda
    s.buffer = hiss; f.type = 'bandpass'; f.frequency.value = F.tone * rnd(.75, 1.25); f.Q.value = .9;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + F.snap / 1000);
    s.connect(f).connect(g).connect(pn); s.start(t, Math.random() * 2, F.snap / 1000 + .01);
    if (!F.thump) continue;
    const o = a.createOscillator(), og = a.createGain(); // o baque
    o.type = 'sine'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(55, t + .06);
    og.gain.setValueAtTime(v * F.thump / 100, t); og.gain.exponentialRampToValueAtTime(.001, t + .07);
    o.connect(og).connect(pn); o.start(t); o.stop(t + .08);
  }
  if (!F.burn) return;
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); // a queima
  s.buffer = hiss; f.type = 'highpass'; f.frequency.value = 3500;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol * F.burn / 100, t0 + .15); g.gain.exponentialRampToValueAtTime(.001, t0 + F.tail);
  s.connect(f).connect(g).connect(master); s.start(t0, Math.random(), Math.min(hiss.duration - 1, F.tail + .1));
}

// Esquiva perfeita: um "tching" metálico e brilhante (sol, ré e a oitava do sol, a segunda e a terceira um instante
// depois), um brilho curto de ruído e um baque grave por baixo, para ter peso. Toca junto do sopro da esquiva.
function perfectSound(a: AudioContext, vol: number, pan: number) {
  const t0 = a.currentTime, pn = a.createStereoPanner();
  pn.pan.value = pan; pn.connect(master);
  for (const [f, d, v] of [[1568, 0, 1], [2349, .045, .7], [3136, .045, .3]]) {
    const t = t0 + d, o = a.createOscillator(), g = a.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * v * .5, t + .005); g.gain.exponentialRampToValueAtTime(.001, t + .8);
    o.connect(g).connect(pn); o.start(t); o.stop(t + .82);
  }
  noise(a, 9000, 2500, .12, vol * .25, pan);
  tone(a, 'sine', 150, 45, .2, vol * .7, pan);
}

// chamado a cada quadro, depois da simulação
export function playEvents() {
  if (!ac || ac.state !== 'running') return;
  let n = 0;
  for (const e of events) {
    if (e.kind === 'braam') { braam(ac); continue; } // ouvida no mapa todo, sem distância
    const dx = e.x - p.x, near = 1 - Math.hypot(dx, e.y - p.y) / HEAR; // 1 = em cima do jogador, 0 = fora de alcance
    if (near <= 0 || ++n > MAX_PER_FRAME) continue;
    const pan = clamp(dx / 700, -1, 1), k = rnd(.94, 1.06); // k varia o tom para sons seguidos não soarem idênticos
    if (e.kind === 'shot') {
      if (e.missile || e.mine && e.mod && MODS[e.mod].type === 'missile') { // míssil, do jogador ou de inimigo
        const rate = (e.mod && LAUNCH[e.mod] || .9) * k;
        if (!sample(ac, 'thrusterFire', .55 * GUNS * near, pan, rate, .75)) noise(ac, 900, 3200, .6, .3 * GUNS * near, pan); // sopro
        tone(ac, 'sine', 480 * rate, 1350 * rate, .5, .05 * GUNS * near, pan); // assobio subindo, baixinho
        continue;
      }
      const [name, rate] = e.mine ? SHOT[e.mod as ModKey] ?? SHOT.L1 : ENEMY_SHOT;
      if (sample(ac, name, (e.mine ? .5 : .32) * GUNS * near, pan, rate * k)) { // + um grave curto por baixo, para o tiro ter peso
        tone(ac, 'sine', 170 * k, 50, .13, (e.mine ? .3 : .26) * GUNS * near, pan);
        continue;
      }
      if (e.mine) tone(ac, 'sawtooth', 1100 * k, 200 * k, .14, .22 * GUNS * near, pan);
      else tone(ac, 'square', 520 * k, 110 * k, .18, .12 * GUNS * near, pan);
    }
    else if (e.kind === 'hit') {
      if (e.shielded) { // tiro absorvido pelo escudo
        if (ac.currentTime - lastField < .15) continue;
        lastField = ac.currentTime;
        if (sample(ac, 'forceField', .22 * near, pan, k)) continue;
      } else if (sample(ac, 'impactMetal', .3 * near, pan, k)) continue; // tiro no casco
      noise(ac, 3000, 800, .07, .18 * near, pan);
    }
    else if (e.kind === 'flare') flareSound(ac, .9 * near, pan);
    else if (e.kind === 'dodge') { noise(ac, 500, 3500, .22, .3 * near, pan); if (e.perfect) perfectSound(ac, near, pan); } // um sopro rápido, subindo
    else { // explosão em camadas: estouro (arquivo tocado devagar, para ficar grave e longo), grave de arquivo,
           // um sub-grave sintetizado que desce e uma cauda de ruído que demora a sumir. Nave maior = mais lento e longo.
      const big = e.r >= 30, vol = Math.min(1, .6 + e.r / 50) * near, tail = big ? 2.2 : 1.4;
      sample(ac, 'explosionCrunch', vol, pan, k * (big ? .45 : .6));
      sample(ac, 'lowFrequency_explosion', vol, pan, big ? .7 : .9);
      tone(ac, 'sine', big ? 80 : 100, 26, tail * .6, vol * .8, pan);
      noise(ac, 900, 40, tail, vol * .45, pan);
    }
  }
}
