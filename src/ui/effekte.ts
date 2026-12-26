// Freude und Leben auf der Karte: Zahlen zählen hoch, Silber fliegt heim, schöne Meldungen, Töne.
// Schalter: „effekte“ (alles Sichtbare) und „kartenKlang“ (Töne auf der Karte).
import werte from '../data/effekte.json';
import { type Daten, ort } from '../core/daten';
import { LAENDER, type Meldung } from '../core/regeln';
import { an } from '../core/schalter';
import { t } from '../i18n/text';
import { klang, type KlangName } from './klang';
import { titelName } from './anfuehrer';
import { ZIEL_RANG } from '../core/titel';
import type { Karte } from './karte';
import './effekte.css';

const W = werte as { hochzaehlenMs: number; leuchtenMs: number; schwelle: Record<string, number>; meldungDauerMs: number; meldungenHoechstens: number; muenzenFliegen: number; funken: number };

let D: Daten | null = null;
let karte: Karte | null = null;

export function effekteVerbinden(v: { D: Daten; karte: Karte }): void {
  D = v.D; karte = v.karte;
  karte.wellen = an('effekte');
  const alt = karte.onOrtGetippt;
  karte.onOrtGetippt = (id) => { ton('tippen', 0.8); alt(id); };
  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('nav button, #blatt button, #schiffe button')) ton('klick');
  }, { capture: true });
}

function ton(name: KlangName, laut = 1): void {
  if (an('kartenKlang')) klang(name, laut);
}

// ---------- Zahlen in der Kopfleiste ----------

interface Zahl { anzeige: number; von: number; ziel: number; t0: number; glanz: number; plus: boolean }
const zahlen: Record<string, Zahl> = {};
let zaehltLauf = false;

/** Ein Feld der Kopfleiste. Steigt ein Wert deutlich, zählt die Zahl hoch und leuchtet. */
export function leisteFeld(k: string, v: number, beschriftung: string): string {
  const jetzt = performance.now();
  let z = zahlen[k];
  if (!z || !an('effekte')) {
    z = zahlen[k] = { anzeige: v, von: v, ziel: v, t0: 0, glanz: 0, plus: true };
  } else {
    const schwelle = W.schwelle[k] ?? 5;
    if (v - z.ziel >= schwelle) {
      Object.assign(z, { von: z.anzeige, ziel: v, t0: jetzt, glanz: jetzt + W.leuchtenMs, plus: true });
      zaehlen();
    } else if (z.ziel - v >= schwelle) {
      Object.assign(z, { von: v, anzeige: v, ziel: v, t0: 0, glanz: jetzt + W.leuchtenMs / 2, plus: false });
      zaehlen();
    } else {
      z.ziel = v;
      if (!z.t0) z.anzeige = v;
    }
  }
  return `<div data-k="${k}"${stilFuer(z, jetzt)}><small>${beschriftung}</small><b>${Math.floor(z.anzeige)}</b></div>`;
}

function stilFuer(z: Zahl, jetzt: number): string {
  const rest = (z.glanz - jetzt) / W.leuchtenMs;
  if (rest <= 0) return '';
  const s = Math.min(1, rest * 1.6);
  return z.plus
    ? ` class="eff-steigt" style="--glanz:${s.toFixed(2)}"`
    : ` class="eff-sinkt" style="--glanz:${s.toFixed(2)}"`;
}

function zaehlen(): void {
  if (zaehltLauf) return;
  zaehltLauf = true;
  const schritt = () => {
    const jetzt = performance.now();
    let weiter = false;
    for (const [k, z] of Object.entries(zahlen)) {
      if (z.t0) {
        const a = Math.min(1, (jetzt - z.t0) / W.hochzaehlenMs);
        z.anzeige = z.von + (z.ziel - z.von) * (1 - Math.pow(1 - a, 3));
        if (a >= 1) { z.anzeige = z.ziel; z.t0 = 0; }
      }
      if (z.t0 || z.glanz > jetzt) weiter = true;
      const el = document.querySelector<HTMLElement>(`#leiste [data-k="${k}"]`);
      if (!el) continue;
      el.querySelector('b')!.textContent = String(Math.floor(z.anzeige));
      const rest = (z.glanz - jetzt) / W.leuchtenMs;
      if (rest > 0) { el.classList.add(z.plus ? 'eff-steigt' : 'eff-sinkt'); el.style.setProperty('--glanz', Math.min(1, rest * 1.6).toFixed(2)); }
      else { el.classList.remove('eff-steigt', 'eff-sinkt'); el.style.removeProperty('--glanz'); }
    }
    if (weiter) requestAnimationFrame(schritt); else zaehltLauf = false;
  };
  requestAnimationFrame(schritt);
}

// ---------- Einblendungen auf der Karte ----------

function seitenPunkt(id: string): [number, number] | null {
  const p = karte?.bildPunkt(id);
  const c = document.querySelector('#karte')?.getBoundingClientRect();
  if (!p || !c) return null;
  const x = c.left + p[0], y = c.top + p[1];
  if (x < c.left - 10 || y < c.top - 10 || x > c.right + 10 || y > c.bottom + 10) return null;
  return [x, y];
}

/** Text steigt über einem Ort auf, z. B. „+420 Silber“. */
export function aufsteigen(id: string, zeilen: string[], art: 'gold' | 'rot' = 'gold'): void {
  if (!an('effekte') || !zeilen.length) return;
  const p = seitenPunkt(id) ?? mitteDerKarte();
  const el = document.createElement('div');
  el.className = 'eff-aufstieg ' + art;
  el.innerHTML = zeilen.map((z, i) => `<span${i ? ' class="klein"' : ''}>${z}</span>`).join('');
  el.style.left = p[0] + 'px'; el.style.top = p[1] - 28 + 'px';
  document.body.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

function mitteDerKarte(): [number, number] {
  const c = document.querySelector('#karte')!.getBoundingClientRect();
  return [c.left + c.width / 2, c.top + c.height / 2];
}

/** Silbermünzen fliegen vom Ort zur Silberzahl oben. */
function muenzenFliegen(id: string): void {
  if (!an('effekte')) return;
  const von = seitenPunkt(id);
  const zielEl = document.querySelector('#leiste [data-k="res.silber"]');
  if (!von || !zielEl) return;
  const r = zielEl.getBoundingClientRect();
  const zu = [r.left + r.width / 2, r.top + r.height / 2];
  for (let i = 0; i < W.muenzenFliegen; i++) {
    const m = document.createElement('i');
    m.className = 'eff-muenze';
    document.body.appendChild(m);
    const streu = () => (Math.random() - 0.5) * 40;
    const mx = (von[0] + zu[0]) / 2 + streu() * 3, my = Math.min(von[1], zu[1]) - 60 + streu();
    const a = m.animate([
      { transform: `translate(${von[0] + streu()}px, ${von[1] + streu() / 2}px) scale(.6)`, opacity: 0 },
      { transform: `translate(${von[0] + streu()}px, ${von[1] - 20}px) scale(1)`, opacity: 1, offset: 0.15 },
      { transform: `translate(${mx}px, ${my}px) scale(1.1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${zu[0]}px, ${zu[1]}px) scale(.5)`, opacity: 0.2 },
    ], { duration: 1100 + i * 60, delay: i * 70, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' });
    a.onfinish = () => m.remove();
  }
}

/** Goldene Funken um einen Ort (Sieg, Eroberung). */
function funken(id: string): void {
  if (!an('effekte')) return;
  const p = seitenPunkt(id);
  if (!p) return;
  for (let i = 0; i < W.funken; i++) {
    const f = document.createElement('i');
    f.className = 'eff-funke';
    document.body.appendChild(f);
    const w = (i / W.funken) * Math.PI * 2 + Math.random() * 0.4, d = 30 + Math.random() * 30;
    const a = f.animate([
      { transform: `translate(${p[0]}px, ${p[1]}px) scale(1)`, opacity: 1 },
      { transform: `translate(${p[0] + Math.cos(w) * d}px, ${p[1] + Math.sin(w) * d + 10}px) scale(.2)`, opacity: 0 },
    ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'both' });
    a.onfinish = () => f.remove();
  }
}

// ---------- Meldungen (Toast) ----------

type ToastArt = 'sieg' | 'verlust' | 'gold' | 'titel' | 'warnung' | 'ruhig';

const BILD: Record<ToastArt, string> = {
  // selbst gezeichnete kleine Bilder
  sieg: `<svg viewBox="0 0 32 32"><path d="M6 26 L22 6 L26 6 L26 10 L8 28 Z" fill="#e9dcc0" stroke="#3b2a1a"/><path d="M26 26 L10 6 L6 6 L6 10 L24 28 Z" fill="#e9dcc0" stroke="#3b2a1a"/><rect x="4" y="23" width="9" height="3" transform="rotate(-45 8 24)" fill="#8c1c13"/><rect x="19" y="23" width="9" height="3" transform="rotate(45 24 24)" fill="#8c1c13"/></svg>`,
  verlust: `<svg viewBox="0 0 32 32"><path d="M16 3 L28 8 C28 18 23 25 16 29 C9 25 4 18 4 8 Z" fill="#6b7280" stroke="#2b2116" stroke-width="1.5"/><path d="M12 6 L18 14 L14 18 L20 27" stroke="#2b2116" stroke-width="2" fill="none"/></svg>`,
  gold: `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="22" rx="11" ry="5" fill="#b8860b"/><ellipse cx="16" cy="20" rx="11" ry="5" fill="#f2c14e" stroke="#7a5a10"/><ellipse cx="14" cy="13" rx="8" ry="4" fill="#f2c14e" stroke="#7a5a10"/><text x="16" y="23" font-size="7" text-anchor="middle" fill="#7a5a10" font-family="Georgia">ᛟ</text></svg>`,
  titel: `<svg viewBox="0 0 32 32"><path d="M4 24 L6 10 L12 16 L16 6 L20 16 L26 10 L28 24 Z" fill="#f2c14e" stroke="#7a5a10" stroke-width="1.5"/><rect x="4" y="24" width="24" height="4" fill="#d9a520" stroke="#7a5a10"/><circle cx="16" cy="18" r="2" fill="#8c1c13"/></svg>`,
  warnung: `<svg viewBox="0 0 32 32"><path d="M5 22 C10 18 22 18 27 22 L27 25 L5 25 Z" fill="#c9a25a" stroke="#3b2a1a"/><path d="M6 21 C8 10 24 10 26 21" fill="none" stroke="#3b2a1a" stroke-width="2"/><circle cx="16" cy="7" r="2" fill="#8c1c13"/></svg>`,
  ruhig: `<svg viewBox="0 0 32 32"><path d="M4 20 Q16 26 28 20 L25 25 Q16 29 7 25 Z" fill="#6b4423" stroke="#2f1d0e"/><path d="M16 4 L16 21" stroke="#2f1d0e" stroke-width="1.5"/><path d="M9 7 Q16 5 23 7 L22 17 Q16 18 10 17 Z" fill="#a8281d" stroke="#2f1d0e"/></svg>`,
};

/** Eine auffällige, aber schöne Meldung oben auf der Karte. */
export function toast(art: ToastArt, titel: string, text = ''): void {
  if (!an('effekte')) return;
  let kiste = document.getElementById('eff-toasts');
  if (!kiste) {
    kiste = document.createElement('div');
    kiste.id = 'eff-toasts';
    document.body.appendChild(kiste);
  }
  // unter die Textzeile oben auf der Karte, damit sich nichts überdeckt
  const k = kiste;
  const setzen = () => {
    const h = document.getElementById('hinweis'), m = document.querySelector('main');
    const oben = h && !h.hidden ? h.getBoundingClientRect().bottom + 8 : (m?.getBoundingClientRect().top ?? 50) + 10;
    k.style.top = Math.round(oben) + 'px';
  };
  setzen(); requestAnimationFrame(setzen);
  while (kiste.children.length >= W.meldungenHoechstens) kiste.firstElementChild!.remove();
  const el = document.createElement('div');
  el.className = 'eff-toast ' + art;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="eff-bild">${BILD[art]}</span><span class="eff-worte"><b>${titel}</b>${text ? `<small>${text}</small>` : ''}</span>`;
  kiste.appendChild(el);
  const weg = () => { el.classList.add('weg'); setTimeout(() => el.remove(), 350); };
  el.addEventListener('click', weg);
  setTimeout(weg, W.meldungDauerMs);
}

// ---------- Was bei welcher Meldung passiert ----------

function beuteZeilen(b: { silber: number; eisen: number; nahrung: number }): string[] {
  const z: string[] = [];
  if (b.silber >= 1) z.push(t('effekt.plusSilber', { n: Math.floor(b.silber) }));
  if (b.eisen >= 1) z.push(t('effekt.plusEisen', { n: Math.floor(b.eisen) }));
  if (b.nahrung >= 1) z.push(t('effekt.plusNahrung', { n: Math.floor(b.nahrung) }));
  return z;
}

const RANG: KlangName[] = ['sieg', 'niederlage', 'saga', 'horn', 'ablegen', 'muenzen', 'flucht', 'ruf', 'glocke', 'tippen'];

/** Neue Meldungen feiern (oder betrauern). nachSchlacht: die Schlacht wurde gerade selbst geführt, sie hatte schon Töne. */
export function feiern(ms: Meldung[], nachSchlacht = false): void {
  if (!D || !ms.length) return;
  const d = D;
  const name = (id: string) => ort(d, id).name;
  const toene: KlangName[] = [];
  for (const m of ms) {
    switch (m.art) {
      case 'sieg':
        if (!nachSchlacht) toene.push('sieg');
        toast('sieg', t('effekt.sieg', { ziel: name(m.ziel) }), beuteZeilen(m.beute).join(' · '));
        if (m.schatz) { toene.push('muenzen'); toast('gold', t('effekt.schatz', { n: m.schatz })); }
        funken(m.ziel);
        break;
      case 'knapp':
        if (!nachSchlacht) toene.push('flucht');
        toast('verlust', t('effekt.knapp', { ziel: name(m.ziel) }), t('effekt.verluste', { n: m.verluste }));
        break;
      case 'totalverlust':
        if (!nachSchlacht) toene.push('niederlage');
        toast('verlust', t('effekt.totalverlust', { ziel: name(m.ziel) }), t('effekt.keinerZurueck', { schiff: m.schiff }));
        break;
      case 'heimkehr': {
        const zeilen = beuteZeilen(m.ladung);
        if (m.ladung.silber >= 1) { toene.push('muenzen'); muenzenFliegen(d.heimat); }
        else toene.push('tippen');
        aufsteigen(d.heimat, zeilen.length ? zeilen : [t('effekt.daheim', { schiff: m.schiff })]);
        break;
      }
      case 'handel':
        if (m.erloes > 0) { toene.push('muenzen'); aufsteigen(m.ziel, [t('effekt.plusSilber', { n: Math.floor(m.erloes) })]); }
        break;
      case 'schutzgeld':
        toene.push('muenzen');
        aufsteigen(m.ziel, [t('effekt.plusSilber', { n: Math.floor(m.silber) })]);
        break;
      case 'eingenommen':
        toene.push('horn');
        toast('titel', t('effekt.eingenommen', { ziel: name(m.ziel) }), t('effekt.garnison', { n: m.garnison }));
        funken(m.ziel);
        break;
      case 'land':
        toene.push('saga');
        toast('titel', t('effekt.land'), LAENDER.find((l) => l.id === m.land)?.name ?? '');
        break;
      case 'saga':
        toene.push('saga');
        toast('gold', t('effekt.saga'), `${t('saga.' + m.aufgabe).split(':')[0]} · ${t('effekt.plusSilber', { n: m.silber })}`);
        break;
      case 'titel':
        toene.push('sieg');
        toast('titel', t('effekt.titel', { titel: titelName(m.rang) }), m.silber ? t('effekt.plusSilber', { n: m.silber }) : '');
        break;
      case 'reichsieg':
        toene.push('saga');
        toast('titel', t('effekt.reichsieg'), t('effekt.titel', { titel: titelName(ZIEL_RANG) }));
        break;
      case 'angriff':
        if (m.ausgang === 'verloren' || m.ausgang === 'aufgegeben') { toene.push('niederlage'); toast('verlust', t('effekt.verloren', { ziel: name(m.ziel) })); }
        else { toene.push('horn'); toast('sieg', t('effekt.gehalten', { ziel: name(m.ziel) })); }
        break;
      case 'warnung':
        toene.push('ruf');
        toast('warnung', t('effekt.warnung', { ziel: name(m.ziel) }), t('effekt.stunden', { n: m.stunden }));
        break;
      case 'bereit':
        toene.push('ruf');
        toast('ruhig', t('effekt.bereit', { schiff: m.schiff }), name(m.ziel));
        break;
      case 'schiffFertig':
        toene.push('glocke');
        toast('ruhig', t('effekt.schiffFertig', { schiff: m.schiff }));
        break;
      case 'ereignis':
        if (m.neu) toene.push('glocke');
        break;
      case 'anfuehrerTot':
        toene.push('flucht');
        break;
      case 'anfuehrerStufe':
        toene.push('saga');
        break;
    }
  }
  if (toene.length) ton(toene.sort((a, b) => RANG.indexOf(a) - RANG.indexOf(b))[0]);
}

/** Ein Schiff legt ab: Ruderschläge im Wasser. */
export function abfahrt(): void {
  // Peter: beim Ablegen kein Geräusch
}
