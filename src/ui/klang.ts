// Geräusche, selbst erzeugt im Browser (WebAudio). Keine fremden Tondateien.
// Benutzung: klang('horn'). Ton an/aus wird im Browser gemerkt.

export type KlangName = 'horn' | 'ablegen' | 'klirren' | 'pfeil' | 'treffer' | 'sieg' | 'niederlage' | 'flucht' | 'ruf' | 'klick' | 'muenzen' | 'glocke' | 'saga' | 'tippen';

const SPEICHER = 'wikinger.ton';
let ac: AudioContext | null = null;
let haupt: GainNode | null = null;
let rauschen: AudioBuffer | null = null;
const zuletzt: Partial<Record<KlangName, number>> = {};
/** Mindestabstand in Sekunden, damit es bei viel Getümmel nicht zu laut wird */
const ABSTAND: Partial<Record<KlangName, number>> = { klirren: 0.6, pfeil: 0.35, treffer: 0.5, klick: 0.03, ruf: 0.8, flucht: 0.8 };

export function tonAn(): boolean {
  try { return localStorage.getItem(SPEICHER) !== 'aus'; } catch { return true; }
}

export function tonSetzen(an: boolean): void {
  try { localStorage.setItem(SPEICHER, an ? 'an' : 'aus'); } catch { /* egal */ }
  if (!ac) return;
  if (an) void ac.resume(); else void ac.suspend();
}

function kontext(): AudioContext | null {
  if (!tonAn()) return null;
  if (!ac) {
    const K = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!K) return null;
    try { ac = new K(); } catch { return null; }
    const druck = ac.createDynamicsCompressor();
    druck.threshold.value = -18; druck.ratio.value = 6;
    haupt = ac.createGain(); haupt.gain.value = 0.55;
    haupt.connect(druck); druck.connect(ac.destination);
    const n = ac.sampleRate;
    rauschen = ac.createBuffer(1, n, n);
    const d = rauschen.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}

/** Spielt ein Geräusch. laut: 0 bis 1. */
export function klang(name: KlangName, laut = 1): void {
  const a = kontext();
  if (!a || !haupt) return;
  const jetzt = a.currentTime;
  const ab = ABSTAND[name];
  if (ab && jetzt - (zuletzt[name] ?? -9) < ab) return;
  zuletzt[name] = jetzt;
  const t0 = jetzt + 0.01;
  switch (name) {
    case 'horn': hornTon(a, t0, 196, 0.35, 0.7 * laut); hornTon(a, t0 + 0.45, 233, 0.9, 0.8 * laut, true); break;
    case 'ablegen': ruderschlaege(a, t0, laut); break;
    case 'ruf': hornTon(a, t0, 147, 0.22, 0.45 * laut); hornTon(a, t0 + 0.28, 165, 0.5, 0.5 * laut, true); break;
    case 'flucht': hornTon(a, t0, 98, 0.9, 0.5 * laut, false, -14); break;
    case 'sieg':
      hornTon(a, t0, 147, 0.28, 0.7 * laut); hornTon(a, t0 + 0.32, 147, 0.28, 0.7 * laut);
      hornTon(a, t0 + 0.64, 196, 0.35, 0.8 * laut); hornTon(a, t0 + 1.05, 220, 1.8, laut, true);
      break;
    case 'niederlage':
      hornTon(a, t0, 131, 0.8, 0.6 * laut); hornTon(a, t0 + 0.85, 123, 0.8, 0.6 * laut); hornTon(a, t0 + 1.7, 98, 2.0, 0.7 * laut, false, -6);
      break;
    case 'klirren': klirren(a, t0, laut); break;
    case 'pfeil': pfeil(a, t0, laut); break;
    case 'treffer': dumpf(a, t0, laut); break;
    case 'klick': piep(a, t0, 900, 0.035, 0.05 * laut); break;
    case 'tippen': zupfen(a, t0, 392, 0.25, 0.12 * laut); break;
    case 'muenzen': // Silber klimpert: viele kleine helle Schläge, zufällig verteilt
      for (let i = 0; i < 9; i++) muenze(a, t0 + i * 0.055 + Math.random() * 0.04, laut * (1 - i * 0.06));
      break;
    case 'glocke': for (const [f, v, l] of [[523, 0, 1], [784, 0.02, 0.5], [1046, 0.03, 0.3]] as const) zupfen(a, t0 + v, f, 1.6, 0.11 * l * laut); break;
    case 'saga': // aufsteigende Harfe: d, f, a, d
      [294, 349, 440, 587, 880].forEach((f, i) => zupfen(a, t0 + i * 0.11, f, 1.2, 0.14 * laut));
      break;
  }
}

/** Gezupfte Saite oder Glocke: Ton mit schnellem Anschlag und langem Ausklang. */
function zupfen(a: AudioContext, t0: number, f: number, dauer: number, laut: number): void {
  for (const [mal, anteil] of [[1, 1], [2, 0.35], [3, 0.12]] as const) {
    const o = a.createOscillator();
    o.type = mal === 1 ? 'triangle' : 'sine'; o.frequency.value = f * mal;
    const g = huelle(a, t0, 0.004, 0, dauer / mal, laut * anteil);
    o.connect(g); g.connect(ziel()); o.start(t0); o.stop(t0 + dauer + 0.1);
  }
}

/** Eine Silbermünze fällt auf andere. */
function muenze(a: AudioContext, t0: number, laut: number): void {
  const grund = 2600 + Math.random() * 1600;
  for (const [mal, dauer, anteil] of [[1, 0.12, 1], [1.52, 0.08, 0.6], [2.4, 0.05, 0.35]] as const) {
    const o = a.createOscillator();
    o.type = 'sine'; o.frequency.value = grund * mal;
    const g = huelle(a, t0, 0.001, 0, dauer, 0.05 * laut * anteil);
    o.connect(g); g.connect(ziel()); o.start(t0); o.stop(t0 + dauer + 0.05);
  }
}

function ziel(): GainNode { return haupt!; }

function huelle(a: AudioContext, t0: number, an: number, halten: number, aus: number, laut: number): GainNode {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, laut), t0 + an);
  g.gain.setValueAtTime(Math.max(0.0002, laut), t0 + an + halten);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + an + halten + aus);
  return g;
}

/** Ein tiefes Kriegshorn: zwei leicht verstimmte Sägezähne durch einen Filter, der sich beim Anblasen öffnet. */
function hornTon(a: AudioContext, t0: number, f: number, dauer: number, laut: number, zittern = false, fallen = 0): void {
  const ende = t0 + dauer + 0.45;
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass'; filter.Q.value = 0.8;
  filter.frequency.setValueAtTime(250, t0);
  filter.frequency.linearRampToValueAtTime(1300, t0 + 0.12);
  filter.frequency.linearRampToValueAtTime(800, t0 + 0.4);
  const g = huelle(a, t0, 0.06, dauer, 0.25, 0.3 * laut);
  filter.connect(g); g.connect(ziel());
  for (const verstimm of [1, 1.006, 0.5]) {
    const o = a.createOscillator();
    o.type = verstimm === 0.5 ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(f * verstimm * 0.93, t0);
    o.frequency.exponentialRampToValueAtTime(f * verstimm, t0 + 0.14);
    if (fallen) o.frequency.linearRampToValueAtTime(f * verstimm + fallen * verstimm, t0 + dauer + 0.3);
    if (zittern) {
      const lfo = a.createOscillator(), tiefe = a.createGain();
      lfo.frequency.value = 5.2; tiefe.gain.setValueAtTime(0, t0); tiefe.gain.linearRampToValueAtTime(f * 0.012, t0 + dauer);
      lfo.connect(tiefe); tiefe.connect(o.frequency); lfo.start(t0); lfo.stop(ende);
    }
    o.connect(filter); o.start(t0); o.stop(ende);
  }
}

function rauschQuelle(a: AudioContext, t0: number, dauer: number): AudioBufferSourceNode {
  const q = a.createBufferSource();
  q.buffer = rauschen;
  q.start(t0, Math.random() * 0.5, dauer + 0.05);
  return q;
}

/** Metall auf Metall: ein kurzer Schlag und ein paar unharmonische Obertöne. */
function klirren(a: AudioContext, t0: number, laut: number): void {
  // dumpfer Schlag auf Holzschild, dazu leiser Metallklang
  const q0 = rauschQuelle(a, t0, 0.12);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
  const g0 = huelle(a, t0, 0.003, 0, 0.12, 0.22 * laut);
  q0.connect(lp); lp.connect(g0); g0.connect(ziel());
  const grund = 500 + Math.random() * 500;
  const l = 0.04 * laut;
  for (const [mal, dauer, anteil] of [[1, 0.22, 1], [2.76, 0.14, 0.7], [5.4, 0.08, 0.5], [8.9, 0.05, 0.3]] as const) {
    const o = a.createOscillator();
    o.type = 'sine'; o.frequency.value = grund * mal * (0.98 + Math.random() * 0.04);
    const g = huelle(a, t0, 0.002, 0, dauer, l * anteil);
    o.connect(g); g.connect(ziel()); o.start(t0); o.stop(t0 + dauer + 0.05);
  }
  const q = rauschQuelle(a, t0, 0.05);
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3500; bp.Q.value = 1.2;
  const g = huelle(a, t0, 0.001, 0, 0.05, l * 0.6);
  q.connect(bp); bp.connect(g); g.connect(ziel());
}

/** Ein Pfeil zischt vorbei: Rauschen, dessen Tonhöhe fällt. */
function pfeil(a: AudioContext, t0: number, laut: number): void {
  const dauer = 0.32 + Math.random() * 0.12;
  const q = rauschQuelle(a, t0, dauer);
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 4;
  bp.frequency.setValueAtTime(2600 + Math.random() * 600, t0);
  bp.frequency.exponentialRampToValueAtTime(650, t0 + dauer);
  const g = huelle(a, t0, 0.06, 0.05, dauer - 0.1, 0.16 * laut);
  q.connect(bp); bp.connect(g); g.connect(ziel());
}

/** Dumpfer Aufprall, wenn Trupps zusammenstoßen. */
function dumpf(a: AudioContext, t0: number, laut: number): void {
  const o = a.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(130, t0); o.frequency.exponentialRampToValueAtTime(50, t0 + 0.18);
  const g = huelle(a, t0, 0.004, 0, 0.22, 0.35 * laut);
  o.connect(g); g.connect(ziel()); o.start(t0); o.stop(t0 + 0.3);
  const q = rauschQuelle(a, t0, 0.12);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const g2 = huelle(a, t0, 0.003, 0, 0.12, 0.25 * laut);
  q.connect(lp); lp.connect(g2); g2.connect(ziel());
}

function piep(a: AudioContext, t0: number, f: number, dauer: number, laut: number): void {
  const o = a.createOscillator();
  o.type = 'triangle'; o.frequency.value = f;
  const g = huelle(a, t0, 0.003, 0, dauer, laut);
  o.connect(g); g.connect(ziel()); o.start(t0); o.stop(t0 + dauer + 0.05);
}

/** Ablegen: Wasser plätschert, drei Ruderschläge. Kein Horn. */
function ruderschlaege(a: AudioContext, t0: number, laut: number): void {
  for (let i = 0; i < 3; i++) {
    const t = t0 + i * 0.55;
    const q = rauschQuelle(a, t, 0.5);
    const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(500, t); bp.frequency.linearRampToValueAtTime(1400, t + 0.35);
    const g = huelle(a, t, 0.08, 0.1, 0.3, 0.18 * laut);
    q.connect(bp); bp.connect(g); g.connect(ziel());
  }
}
