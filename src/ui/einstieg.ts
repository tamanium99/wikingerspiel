// Der Anfang: kurze Geschichte zum Volk (Jahr 793), danach geführte erste Schritte mit Hinweisen.
// Jeder Hinweis kommt nur einmal. Ganz abschaltbar: Schalter „einstieg“ und in den Einstellungen.
import { type Daten, ort } from '../core/daten';
import type { Spielstand } from '../core/regeln';
import { an } from '../core/schalter';
import { t } from '../i18n/text';
import { ZIEL_RANG, zielAn } from '../core/titel';
import { titelName } from './anfuehrer';
import { klang, tonAn, tonSetzen } from './klang';
import type { Karte } from './karte';
import './einstieg.css';

const SPEICHER = 'wikinger.einstieg';

interface Merken { erledigt: string[]; aus: boolean; geschichte: string[] }

function merken(): Merken {
  try {
    const roh = JSON.parse(localStorage.getItem(SPEICHER) ?? '{}') as Partial<Merken>;
    return { erledigt: roh.erledigt ?? [], aus: !!roh.aus, geschichte: roh.geschichte ?? [] };
  } catch { return { erledigt: [], aus: false, geschichte: [] }; }
}

function sichern(m: Merken): void {
  try { localStorage.setItem(SPEICHER, JSON.stringify(m)); } catch { /* egal */ }
}

/** Sind die Hilfen für den Anfang an? */
export function einstiegAktiv(): boolean {
  return an('einstieg') && !merken().aus;
}

interface Lage { st: Spielstand; blattOrt: string | null; blattTitel: string }

interface Schritt {
  id: string;
  /** Wann der Hinweis zu sehen ist */
  wann: (l: Lage) => boolean;
  /** Erledigt sich von selbst, wenn das eintritt */
  fertig?: (l: Lage) => boolean;
  /** Ort auf der Karte mit Ring */
  ort?: (d: Daten) => string;
  /** Knopf oder Bereich, auf den der Hinweis zeigt */
  ziel?: string | (() => HTMLElement | null);
  /** Ziel beim Erscheinen ins Bild rollen */
  rollen?: boolean;
  /** Blase immer über das Ziel setzen */
  oben?: boolean;
  text: (d: Daten, l: Lage) => string;
}

const unterwegs = (st: Spielstand) => st.schiffe.some((s) => s.zustand === 'hinfahrt');
const wartet = (st: Spielstand) => st.schiffe.some((s) => s.zustand === 'wartet');
const heim = (st: Spielstand) => st.schiffe.some((s) => s.zustand === 'heimfahrt');
const hatte = (st: Spielstand, art: string) => st.meldungen.some((m) => m.art === art);

/** Überschrift „Saga“ im Heimatfenster */
function sagaUeberschrift(): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>('#blatt h3')).find((h) => h.textContent === t('saga.titel')) ?? null;
}

const SCHRITTE: Schritt[] = [
  {
    id: 'ziel', ort: (d) => d.volk.ersteFahrt,
    wann: (l) => l.st.fahrten === 0 && !l.blattOrt,
    fertig: (l) => l.st.fahrten > 0,
    text: (d) => t('einstieg.ziel', { ziel: ort(d, d.volk.ersteFahrt).name }),
  },
  {
    id: 'los', ziel: '#los',
    wann: (l) => l.st.fahrten === 0 && !!l.blattOrt && !!document.querySelector('#los'),
    fertig: (l) => l.st.fahrten > 0,
    text: () => t('einstieg.los'),
  },
  {
    id: 'unterwegs', ziel: '#schiffe .schiff.hinfahrt',
    wann: (l) => unterwegs(l.st) && !l.blattOrt && !l.blattTitel,
    fertig: (l) => l.st.fahrten > 0 && !unterwegs(l.st),
    text: () => t('einstieg.unterwegs'),
  },
  {
    id: 'schlacht', ziel: '#schiffe [data-schlacht]',
    wann: (l) => wartet(l.st) && !l.blattTitel,
    fertig: (l) => l.st.fahrten > 0 && !wartet(l.st) && !unterwegs(l.st),
    text: () => t('einstieg.schlacht'),
  },
  {
    id: 'beute', ziel: '#schiffe .schiff.heimfahrt',
    wann: (l) => heim(l.st) && hatte(l.st, 'sieg') && !l.blattTitel,
    fertig: (l) => hatte(l.st, 'heimkehr'),
    text: () => t('einstieg.beute'),
  },
  {
    id: 'bericht', ziel: '#knopf-bericht',
    wann: (l) => hatte(l.st, 'heimkehr') && !l.blattTitel,
    fertig: (l) => l.blattTitel === t('bericht.alle') || l.blattTitel === t('bericht.titel'),
    text: () => t('einstieg.bericht'),
  },
  {
    id: 'heimat', ziel: '#knopf-lejre', ort: (d) => d.heimat,
    wann: (l) => hatte(l.st, 'heimkehr') && !l.blattTitel,
    fertig: (l) => l.blattOrt === D.heimat,
    text: (d) => t('einstieg.heimat', { heimat: ort(d, d.heimat).name }),
  },
  {
    id: 'saga', ziel: sagaUeberschrift, rollen: true, oben: true,
    wann: (l) => an('saga') && l.blattOrt === D.heimat && !!sagaUeberschrift(),
    text: () => t('einstieg.saga'),
  },
  {
    id: 'ende',
    wann: (l) => hatte(l.st, 'heimkehr') && !l.blattTitel && !l.blattOrt && (!an('saga') || merken().erledigt.includes('saga')),
    text: () => t('einstieg.ende') + (zielAn() ? ' ' + t('einstieg.grossesZiel', { titel: titelName(ZIEL_RANG) }) : ''),
  },
];

let D: Daten;
let karte: Karte;
let stand: () => Spielstand;
let blase: HTMLDivElement | null = null;
let aktuell: Schritt | null = null;
let geschichteOffen = false;
let lauf = false;
/** Erst nach der Volkswahl gibt es Hinweise */
let volkGewaehlt = true;
let volkWahlGesehen = false;

/** Start: nach der Volkswahl die Geschichte zeigen, danach die Hinweise. */
export function einstiegVerbinden(v: { D: Daten; karte: Karte; stand: () => Spielstand; volkGewaehlt: boolean }): void {
  if (!an('einstieg')) return;
  D = v.D; karte = v.karte; stand = v.stand; volkGewaehlt = v.volkGewaehlt;
  const m = merken();
  // Wer schon länger spielt, bekommt keine Anfangshilfen mehr
  if (stand().fahrten > 2 && !m.erledigt.includes('ziel')) { m.erledigt = SCHRITTE.map((s) => s.id); sichern(m); }
  if (v.volkGewaehlt && stand().fahrten === 0 && !m.geschichte.includes(D.volk.id)) geschichteZeigen();
  const beob = new MutationObserver(() => pruefen());
  const blatt = document.getElementById('blatt');
  if (blatt) beob.observe(blatt, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
  setInterval(pruefen, 500);
  pruefen();
}

// ---------- Geschichte ----------

/** Wellenlinie von links außen bis rechts außen, damit beim Verschieben keine Lücke entsteht. */
function welle(y: number, hoch: number): string {
  let d = `M-60 ${y} Q-45 ${y - hoch} -30 ${y}`;
  for (let x = 0; x <= 330; x += 30) d += ` T${x} ${y}`;
  return d + ` L330 120 L-60 120 Z`;
}

const SCHIFF_BILD = `<svg class="ein-schiff" viewBox="0 0 240 120" aria-hidden="true">
  <defs><linearGradient id="ein-meer" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#5d7f8a"/><stop offset="1" stop-color="#2f4a55"/></linearGradient></defs>
  <g class="ein-wiegen">
    <path d="M120 8 L120 78" stroke="#3b2412" stroke-width="3"/>
    <clipPath id="ein-segel"><path d="M78 16 Q120 10 162 16 L156 68 Q120 74 84 68 Z"/></clipPath>
    <g clip-path="url(#ein-segel)">
      ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${76 + i * 11}" y="8" width="11" height="70" fill="${i % 2 ? '#efe4c8' : '#a8281d'}"/>`).join('')}
    </g>
    <path d="M78 16 Q120 10 162 16 L156 68 Q120 74 84 68 Z" fill="none" stroke="#2f1d0e" stroke-width="2"/>
    <path d="M40 78 Q44 98 120 98 Q196 98 200 78 Q206 62 214 54 Q220 48 213 46 L196 76 L46 76 Q34 62 24 52 Q30 66 40 78 Z" fill="#5b3a1e" stroke="#2f1d0e" stroke-width="2"/>
    <circle cx="213" cy="47" r="1.8" fill="#f2c14e"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<circle cx="${62 + i * 15}" cy="80" r="6" fill="${['#c9a227', '#9c1f14', '#e9dcc0', '#2f5d50'][i % 4]}" stroke="#2f1d0e"/>`).join('')}
  </g>
  <path class="ein-welle" d="${welle(96, 8)}" fill="url(#ein-meer)" opacity=".95"/>
  <path class="ein-welle zwei" d="${welle(104, 6)}" fill="#2f4a55"/>
</svg>`;

function geschichteZeigen(): void {
  geschichteOffen = true;
  const el = document.createElement('div');
  el.id = 'ein-geschichte';
  el.innerHTML = `<div class="ein-karte" role="dialog" aria-modal="true">
    <div class="ein-jahr">${t('einstieg.jahr')}</div>
    <h1>${t('einstieg.ueberschrift.' + D.volk.id)}</h1>
    ${SCHIFF_BILD}
    <p class="ein-satz">${t('einstieg.geschichte.' + D.volk.id)}</p>
    <p class="ein-satz zwei">${t('einstieg.auftrag', { ziel: ort(D, D.volk.ersteFahrt).name })}</p>
    <button class="haupt ein-los">${t('einstieg.knopf')}</button>
    <button class="ein-ohne">${t('einstieg.ohneHilfe')}</button>
  </div>`;
  document.body.appendChild(el);
  const zu = (ohneHilfe: boolean) => {
    const m = merken();
    m.geschichte.push(D.volk.id);
    if (ohneHilfe) m.aus = true;
    sichern(m);
    if (an('kartenKlang')) klang('ablegen', 0.9);
    el.classList.add('weg');
    setTimeout(() => el.remove(), 450);
    geschichteOffen = false;
    pruefen();
  };
  el.querySelector('.ein-los')!.addEventListener('click', () => zu(false));
  el.querySelector('.ein-ohne')!.addEventListener('click', () => zu(true));
}

// ---------- Hinweise ----------

function lage(): Lage {
  const offen = !document.getElementById('blatt')?.hidden;
  const titel = offen ? (document.querySelector('#blatt h2')?.textContent ?? '').trim() : '';
  let blattOrt: string | null = null;
  if (titel) {
    const o = D.orte.find((x) => x.name === titel);
    if (o) blattOrt = o.id;
  }
  return { st: stand(), blattOrt, blattTitel: blattOrt ? '' : titel };
}

function pruefen(): void {
  if (!D) return;
  const m = merken();
  // Keine Blase über dem Fenster „Volk wählen“ (sie verdeckt sonst am Handy den Text)
  const volkWahlOffen = !!document.querySelector('#blatt:not([hidden]) .volk-wahl');
  if (volkWahlOffen) volkWahlGesehen = true;
  else if (!volkGewaehlt && volkWahlGesehen) {
    // Fenster ohne Neustart geschlossen (dasselbe Volk gewählt): jetzt geht es los
    volkGewaehlt = true;
    if (stand().fahrten === 0 && !m.geschichte.includes(D.volk.id)) { geschichteZeigen(); return; }
  }
  if (m.aus || !volkGewaehlt || volkWahlOffen || geschichteOffen || document.getElementById('schlacht')) { zeigen(null); return; }
  const l = lage();
  let neu: Schritt | null = null;
  for (const s of SCHRITTE) {
    if (m.erledigt.includes(s.id)) continue;
    if (s.fertig?.(l)) { m.erledigt.push(s.id); sichern(m); continue; }
    if (s.wann(l)) { neu = s; break; }
  }
  zeigen(neu);
}

function zeigen(s: Schritt | null): void {
  if (s === aktuell) return;
  aktuell = s;
  document.querySelectorAll('.ein-ziel').forEach((e) => e.classList.remove('ein-ziel'));
  karte?.hervorheben(s?.ort ? s.ort(D) : null);
  if (s?.ort) {
    // liegt der Ort außerhalb, schwenkt die Karte sanft hin
    const id = s.ort(D), p = karte.bildPunkt(id), c = document.getElementById('karte')!;
    if (!p || p[0] < 30 || p[1] < 30 || p[0] > c.clientWidth - 100 || p[1] > c.clientHeight - 30) karte.hinfahren([D.heimat, id]);
  }
  if (!s) { blase?.classList.add('weg'); const b = blase; setTimeout(() => b?.remove(), 300); blase = null; return; }
  blase?.remove();
  blase = document.createElement('div');
  blase.id = 'ein-tipp';
  blase.innerHTML = `<div class="ein-tipp-text">${s.text(D, lage())}</div>
    <div class="ein-tipp-knoepfe"><button class="klein ein-ok">${t(s.id === 'ende' ? 'einstieg.danke' : 'einstieg.verstanden')}</button>
    <button class="klein ein-aus" aria-label="${t('einstieg.alleAus')}">${t('einstieg.alleAus')}</button></div>`;
  document.body.appendChild(blase);
  if (an('kartenKlang')) klang('tippen', 0.6);
  blase.querySelector('.ein-ok')!.addEventListener('click', () => {
    const m = merken(); m.erledigt.push(s.id); sichern(m); pruefen();
  });
  blase.querySelector('.ein-aus')!.addEventListener('click', () => {
    const m = merken(); m.aus = true; sichern(m); pruefen();
  });
  if (s.rollen && s.ziel) {
    const el = typeof s.ziel === 'string' ? document.querySelector<HTMLElement>(s.ziel) : s.ziel();
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (!lauf) { lauf = true; requestAnimationFrame(platzieren); }
}

/** Die Blase neben ihr Ziel setzen, jedes Bild neu (die Karte kann sich bewegen). */
function platzieren(): void {
  if (!blase || !aktuell) { lauf = false; return; }
  const b = blase, s = aktuell;
  const bw = b.offsetWidth, bh = b.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight;
  let x: number | null = null, y = 0, oben = true, frei = false;
  // Ist ein Fenster offen und das Ziel liegt nicht darin, wartet die Blase unsichtbar (sie läge sonst über Text oder ✕)
  const fensterOffen = !document.getElementById('blatt')!.hidden;
  const zielEl = s.ziel ? (typeof s.ziel === 'string' ? document.querySelector<HTMLElement>(s.ziel) : s.ziel()) : null;
  const verstecken = fensterOffen && !zielEl?.closest('#blatt');
  b.style.visibility = verstecken ? 'hidden' : '';
  if (verstecken) { requestAnimationFrame(platzieren); return; }
  if (s.ziel) {
    const el = zielEl;
    if (el && el.offsetParent) {
      el.classList.add('ein-ziel');
      const r = el.getBoundingClientRect();
      const mitteY = r.top + r.height / 2;
      const sichtbar = r.bottom > 0 && r.top < vh && verdeckt(el, r) === false;
      if (sichtbar) {
        x = r.left + r.width / 2;
        // lieber darunter, wenn Platz ist, damit nichts Wichtiges verdeckt wird
        oben = s.oben ? r.top - 14 - bh > 8 : r.bottom + 14 + bh > vh - 8 && mitteY > vh / 2;
        y = oben ? r.top - 14 : r.bottom + 14;
        // im Fenster und unten kein Platz (Handy): Blase ganz nach oben, der Knopf leuchtet
        const bt = document.getElementById('blatt')!.getBoundingClientRect().top;
        // reicht der Platz über dem Fenster nicht, dann ganz oben (deckt höchstens die Kopfzeile, nicht Regler und Knöpfe)
        if (oben && el.closest('#blatt') && (bt > bh + 16 || !s.oben)) { x = null; frei = true; y = Math.max(bt - 8, bh + 8); }
      }
    }
  }
  if (x === null && !frei && s.ort) {
    const p = karte.bildPunkt(s.ort(D));
    const c = document.getElementById('karte')!.getBoundingClientRect();
    if (p && p[0] >= 0 && p[1] >= 0 && p[0] <= c.width && p[1] <= c.height) {
      x = c.left + p[0];
      oben = c.top + p[1] - 70 - bh > 8;
      y = oben ? c.top + p[1] - 66 : c.top + p[1] + 30;
    }
  }
  let pfeil = true;
  if (x === null && frei) { x = vw / 2; oben = true; pfeil = false; }
  if (x === null) {
    // ohne Ziel: unten über der Schiffsliste
    const c = document.getElementById('karte')!.getBoundingClientRect();
    x = c.left + c.width / 2; y = c.bottom - 12; oben = true; pfeil = false;
  }
  const links = Math.max(8, Math.min(vw - bw - 8, x - bw / 2));
  const top = oben ? Math.max(8, y - bh) : Math.min(vh - bh - 8, y);
  b.style.transform = `translate(${Math.round(links)}px, ${Math.round(top)}px)`;
  b.style.setProperty('--pfeil', `${Math.round(Math.max(16, Math.min(bw - 16, x - links)))}px`);
  b.classList.toggle('unten', !oben);
  b.classList.toggle('ohne-pfeil', !pfeil);
  requestAnimationFrame(platzieren);
}

/** Liegt etwas anderes (z. B. das Fenster) über dem Ziel? */
function verdeckt(el: HTMLElement, r: DOMRect): boolean {
  const x = Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(window.innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 20)));
  const oben = document.elementFromPoint(x, y);
  return !!oben && !el.contains(oben) && !(oben as HTMLElement).closest?.('#ein-tipp');
}

// ---------- Einstellungen im Bericht ----------

export function einstellungenHtml(): string {
  let html = '';
  if (an('kartenKlang') || an('schlachtKlang')) html += `<label class="haken"><input type="checkbox" id="ein-ton" ${tonAn() ? 'checked' : ''}> ${t('einstellung.ton')}</label>`;
  if (an('einstieg')) html += `<label class="haken"><input type="checkbox" id="ein-hilfen" ${merken().aus ? '' : 'checked'}> ${t('einstellung.hilfen')}</label>`;
  return html;
}

export function einstellungenVerbinden(): void {
  document.getElementById('ein-ton')?.addEventListener('change', (e) => {
    const jetztAn = (e.target as HTMLInputElement).checked;
    tonSetzen(jetztAn);
    if (jetztAn) klang('glocke', 0.7);
  });
  document.getElementById('ein-hilfen')?.addEventListener('change', (e) => {
    const m = merken();
    m.aus = !(e.target as HTMLInputElement).checked;
    if (!m.aus) m.erledigt = [];
    sichern(m);
  });
}
