// Anzeige der Ereignisse: auffälliger Knopf, solange eine Entscheidung offen ist, und ein Fenster mit den Möglichkeiten.
import { type Daten, ort } from '../core/daten';
import { type EreignisMeldung, entscheiden, type Folgen, friedenBis, imFrieden, kannWaehlen, type Moeglichkeit, offeneEntscheidung } from '../core/ereignisse';
import type { Spielstand } from '../core/regeln';
import { t } from '../i18n/text';

export interface EreignisAnzeige {
  D: Daten;
  stand: () => Spielstand;
  blattOeffnen: (html: string, neuZeichnen: () => void) => void;
  blattSchliessen: () => void;
  blattOffen: () => boolean;
  /** Nach einer Entscheidung: Leiste neu zeichnen und speichern */
  fertig: () => void;
  dauerText: (ms: number) => string;
}

let A: EreignisAnzeige | null = null;
let knopf: HTMLButtonElement | null = null;
/** Welche Entscheidung zuletzt von selbst geöffnet wurde */
let gezeigt = '';

/** Einmal beim Start aufrufen: legt den Knopf an. */
export function ereignisseVerbinden(a: EreignisAnzeige): void {
  A = a;
  knopf = document.createElement('button');
  knopf.id = 'knopf-entscheidung';
  knopf.hidden = true;
  knopf.addEventListener('click', () => entscheidungZeigen());
  document.querySelector('main')?.appendChild(knopf);
}

/** Bei jedem Neuzeichnen: Knopf zeigen oder verstecken. Eine neue Entscheidung öffnet sich von selbst, wenn kein Fenster offen ist. */
export function entscheidungKnopf(): void {
  if (!A || !knopf) return;
  const offen = offeneEntscheidung(A.stand());
  knopf.hidden = !offen;
  if (!offen) return;
  knopf.textContent = t('knopf.entscheidung', { titel: t(`ereignis.${offen.ereignis}.titel`) });
  const schluessel = offen.ereignis + offen.zeit;
  if (gezeigt !== schluessel && !A.blattOffen()) entscheidungZeigen();
}

/** Das Fenster mit der offenen Entscheidung. "danach" wird nach dem Weiter-Knopf aufgerufen. */
export function entscheidungZeigen(danach?: () => void): boolean {
  if (!A) return false;
  const a = A;
  const st = a.stand();
  const offen = offeneEntscheidung(st);
  if (!offen) return false;
  gezeigt = offen.ereignis + offen.zeit;
  const werte = zielWerte(offen.ziel);
  const name = (w: string) => t(`ereignis.${offen.ereignis}.${w}`);
  const knoepfe = offen.wahl.map((m) => {
    const grund = kannWaehlen(st, m);
    return `<div class="entscheidung-wahl">
      <button class="haupt" data-wahl="${m.id}" ${grund ? 'disabled' : ''}>${name(m.id)}</button>
      <small>${wahlBeschreibung(m, offen.ziel)}${grund ? ` <b>${t(grund)}</b>` : ''}</small></div>`;
  }).join('');
  const html = `<h2>${t(`ereignis.${offen.ereignis}.titel`, werte)}</h2>
    <p>${t(`ereignis.${offen.ereignis}.text`, werte)}</p>
    ${knoepfe}
    <p class="hinweis">${t('ereignis.frist', { zeit: a.dauerText(Math.max(0, offen.frist - st.jetzt)), wahl: name(offen.standard) })}</p>
    <p class="fehler"></p>`;
  a.blattOeffnen(html, () => { if (offeneEntscheidung(a.stand())) entscheidungZeigen(danach); });
  document.querySelectorAll<HTMLButtonElement>('#blatt [data-wahl]').forEach((b) => b.addEventListener('click', () => {
    const r = entscheiden(a.D, a.stand(), b.dataset.wahl!);
    if (typeof r === 'string') { const f = document.querySelector('#blatt .fehler'); if (f) f.textContent = t(r); return; }
    a.fertig();
    entscheidungKnopf();
    ergebnisZeigen(r, danach);
  }));
  return true;
}

function ergebnisZeigen(m: EreignisMeldung, danach?: () => void): void {
  if (!A) return;
  const a = A;
  const werte = zielWerte(m.ziel);
  const glueck = m.ausgang ? `<p><b>${t('ereignis.' + m.ausgang)}</b> ${textOderLeer(`ereignis.${m.ereignis}.${m.wahl}.${m.ausgang}`, werte)}</p>` : '';
  const html = `<h2>${t(`ereignis.${m.ereignis}.titel`, werte)}</h2>
    <p>${t('ereignis.gewaehlt', { titel: t(`ereignis.${m.ereignis}.titel`, werte), wahl: t(`ereignis.${m.ereignis}.${m.wahl}`) })}</p>
    ${glueck}
    <p>${t('ereignis.ergebnis', { liste: folgenText(m.folgen ?? {}, m.ziel) })}</p>
    <button id="ereignis-weiter" class="haupt">${t('knopf.weiter')}</button>`;
  a.blattOeffnen(html, () => {});
  document.getElementById('ereignis-weiter')?.addEventListener('click', () => { if (danach) danach(); else a.blattSchliessen(); });
}

/** Text für den Bericht. */
export function ereignisMeldungText(m: EreignisMeldung): string {
  const werte = zielWerte(m.ziel);
  const titel = t(`ereignis.${m.ereignis}.titel`, werte);
  if (m.neu) return t('ereignis.neu', { titel });
  if (!m.wahl) {
    // Ereignis, das sofort wirkt
    return `${titel}: ${t(`ereignis.${m.ereignis}.text`, werte)} ${t('ereignis.ergebnis', { liste: folgenText(m.folgen ?? {}, m.ziel) })}`;
  }
  const wahl = t(`ereignis.${m.ereignis}.${m.wahl}`);
  const glueck = m.ausgang ? ' ' + (textOderLeer(`ereignis.${m.ereignis}.${m.wahl}.${m.ausgang}`, werte) || t('ereignis.' + m.ausgang)) : '';
  return `${t(m.auto ? 'ereignis.auto' : 'ereignis.gewaehlt', { titel, wahl })}${glueck} ${t('ereignis.ergebnis', { liste: folgenText(m.folgen ?? {}, m.ziel) })}`;
}

/** Hinweis bei einem Ort, mit dem man Frieden geschlossen hat (leer, wenn keiner). */
export function friedenHinweis(st: Spielstand, zielId: string): string {
  if (!A || !imFrieden(st, zielId)) return '';
  return `<br><b>${t('ort.frieden', { zeit: A.dauerText(friedenBis(st, zielId) - st.jetzt) })}</b>`;
}

// ---------- Texte bauen ----------

function zielWerte(ziel?: string): Record<string, string> {
  return ziel && A ? { ziel: ort(A.D, ziel).name } : {};
}

function textOderLeer(schluessel: string, werte: Record<string, string>): string {
  const x = t(schluessel, werte);
  return x === schluessel ? '' : x;
}

function wahlBeschreibung(m: Moeglichkeit, ziel?: string): string {
  const teile: string[] = [];
  const kosten = Object.entries(m.kosten).filter(([, n]) => n).map(([k, n]) => t('folge.' + k, { n: Math.round(n!) }));
  if (kosten.length) teile.push(t('ereignis.kosten', { liste: kosten.join(', ') }));
  const sicher = folgenText(m.folgen, ziel, false);
  if (sicher) teile.push(t('ereignis.folge', { liste: sicher }));
  if (m.wurf) {
    teile.push(t('ereignis.wurf', {
      prozent: Math.round(m.wurf.chance * 100),
      gut: folgenText(m.wurf.gut, ziel),
      schlecht: folgenText(m.wurf.schlecht, ziel),
    }));
  }
  return teile.join(' ') || t('ereignis.nichts');
}

const plus = (n: number) => (n > 0 ? '+' : '−') + Math.abs(Math.round(n));

/** Folgen als kurze Liste, z. B. „+120 Silber, −40 Nahrung“. */
export function folgenText(f: Folgen, ziel?: string, leerText = true): string {
  const z = zielWerte(ziel).ziel ?? '';
  const teile: string[] = [];
  for (const k of ['silber', 'nahrung', 'eisen', 'leute', 'krieger', 'ruhm'] as const) if (f[k]) teile.push(t('folge.' + k, { n: plus(f[k]!) }));
  for (const [w, n] of Object.entries(f.waren ?? {})) if (n) teile.push(t('folge.ware', { n: plus(n), ware: t('ware.' + w) }));
  if (f.schiff) teile.push(t('folge.schiff'));
  if (f.kriegerZuLeute) teile.push(t('folge.kriegerZuLeute', { n: f.kriegerZuLeute }));
  if (f.sturmStunden) teile.push(t('folge.sturm', { n: f.sturmStunden }));
  if (f.ladungVerlust) teile.push(t('folge.ladung', { n: Math.round(f.ladungVerlust * 100) }));
  if (f.mannschaftVerlust) teile.push(t('folge.mannschaft', { n: Math.round(f.mannschaftVerlust * 100) }));
  if (f.zielVerraten) teile.push(t('folge.zielVerraten', { ziel: z }));
  if (f.zielWache) teile.push(t('folge.zielWache', { ziel: z }));
  if (f.friedenTage) teile.push(t('folge.frieden', { n: f.friedenTage, ziel: z }));
  return teile.join(', ') || (leerText ? t('ereignis.nichts') : '');
}
