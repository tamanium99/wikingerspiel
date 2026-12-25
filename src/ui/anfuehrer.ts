// Anzeige für Anführer und Titel: Heimatfenster, Auswahl beim Losfahren, Meldungen.
import { t } from '../i18n/text';
import { an } from '../core/schalter';
import type { Meldung, Spielstand } from '../core/regeln';
import {
  type Anfuehrer, anfuehrerVon, anwerben, anwerbKosten, entlassen, freieAnfuehrer, hoechstensAnfuehrer, naechsteStufeBei, stufe, wirkung,
} from '../core/anfuehrer';
import { rang, titelStufe, titelVorteil, wasFehlt } from '../core/titel';

/** "Björn Eisenseite" aus einem Anführer oder aus "Björn|eisenseite" in einer Meldung */
export function anfuehrerText(a: Anfuehrer | string): string {
  const [name, beiname] = typeof a === 'string' ? a.split('|') : [a.name, a.beiname];
  return `${name} ${t('beiname.' + beiname)}`;
}

const prozent = (f: number) => Math.round(Math.abs(f - 1) * 100);

/** Was die Gabe gerade bewirkt, in Worten */
export function gabeText(a: Anfuehrer): string {
  const art = a.eigenschaft;
  const wert = art === 'seefahrer' ? prozent(wirkung(a, 'fahrt')) : art === 'haendler' ? prozent(wirkung(a, 'preis'))
    : art === 'vorsichtig' ? prozent(wirkung(a, 'verluste')) : prozent(wirkung(a, 'kraft'));
  return `<b>${t('eigenschaft.' + art)}</b>: ${t('eigenschaft.' + art + '.text', { wert, verluste: prozent(wirkung(a, 'verluste')) })}`;
}

function stufeText(a: Anfuehrer): string {
  const bis = naechsteStufeBei(a);
  return t('anfuehrer.zeile', { stufe: stufe(a), erfahrung: a.erfahrung, bis: bis === null ? '' : t('anfuehrer.bis', { n: bis }) });
}

/** „1 Schiff(e) und 1 Anführer“, ohne Teile mit 0 */
function vorteilListe(v: { schiffe: number; anfuehrer: number }): string {
  const teile: string[] = [];
  if (v.schiffe) teile.push(t('vorteil.schiffe', { n: v.schiffe }));
  if (v.anfuehrer) teile.push(t('vorteil.anfuehrer', { n: v.anfuehrer }));
  return teile.join(t('vorteil.und'));
}

export function titelName(r: number): string {
  const s = titelStufe(r);
  const name = t('titel.' + s.id);
  return s.ehre ? t('titel.ehre', { titel: name, n: s.ehre + 1 }) : name;
}

/** Texte für die neuen Meldungen (null: keine von hier) */
export function anfuehrerMeldung(m: Meldung): string | null {
  switch (m.art) {
    case 'anfuehrerTot': return t('meldung.anfuehrerTot', { name: anfuehrerText(m.name) });
    case 'anfuehrerStufe': return t('meldung.anfuehrerStufe', { name: anfuehrerText(m.name), stufe: m.stufe });
    case 'titel': {
      const s = titelStufe(m.rang);
      return t('meldung.titel', { titel: titelName(m.rang), silber: m.silber })
        + (s.schiffe || s.anfuehrer ? ' ' + t('meldung.titelVorteil', { liste: vorteilListe(s) }) : '');
    }
    default: return null;
  }
}

/** Kurz für die Kopfleiste */
export function titelKurz(st: Spielstand): string {
  return an('titel') ? titelName(rang(st)) : '';
}

/** Abschnitt Titel im Heimatfenster */
export function titelTafel(st: Spielstand): string {
  if (!an('titel')) return '';
  const fehlt = wasFehlt(st);
  const zeilen = ([['ruhm', 'titel.fehltRuhm'], ['volk', 'titel.fehltVolk'], ['besitz', 'titel.fehltBesitz'], ['laender', 'titel.fehltLaender']] as const)
    .filter(([k]) => fehlt[k]).map(([k, text]) => `<li>${t(text, { n: fehlt[k]! })}</li>`);
  const v = titelVorteil(st);
  return `<h3>${t('titel.abschnitt', { titel: titelName(rang(st)) })}</h3>
    <p class="hinweis">${t('titel.text')}</p>
    <p>${t('titel.naechster', { titel: titelName(rang(st) + 1) })}</p>
    ${zeilen.length ? `<ul class="saga">${zeilen.join('')}</ul>` : `<p>${t('titel.allesDa')}</p>`}
    ${v.schiffe || v.anfuehrer ? `<p class="hinweis">${t('titel.vorteil', { liste: vorteilListe(v) })}</p>` : ''}`;
}

/** Abschnitt Anführer im Heimatfenster */
export function anfuehrerTafel(st: Spielstand, dauerText: (ms: number) => string): string {
  const a = st.anfuehrer;
  if (!an('anfuehrer') || !a) return '';
  const schiffName = (id?: number) => st.schiffe.find((s) => s.id === id)?.name ?? '';
  const eigene = a.liste.map((x) => `<li><b>${anfuehrerText(x)}</b> · ${stufeText(x)} · ${x.schiff !== undefined ? t('anfuehrer.unterwegs', { schiff: schiffName(x.schiff) }) : t('anfuehrer.daheim')}<br>
      <small>${gabeText(x)}</small>${x.schiff === undefined ? ` <button class="klein anf-weg" data-id="${x.id}">${t('knopf.entlassen')}</button>` : ''}</li>`);
  const voll = a.liste.length >= hoechstensAnfuehrer(st);
  const bewerber = a.bewerber.map((x) => `<li><b>${anfuehrerText(x)}</b> · ${t('anfuehrer.zeile', { stufe: stufe(x), erfahrung: x.erfahrung, bis: '' })}<br>
      <small>${gabeText(x)}</small> <button class="klein anf-neu" data-id="${x.id}" ${voll || st.silber < anwerbKosten(x) ? 'disabled' : ''}>${t('knopf.anwerben', { silber: anwerbKosten(x) })}</button></li>`);
  return `<h3>${t('anfuehrer.titel', { n: a.liste.length, max: hoechstensAnfuehrer(st) })}</h3>
    <p class="hinweis">${t('anfuehrer.text')}</p>
    ${eigene.length ? `<ul class="saga">${eigene.join('')}</ul>` : `<p>${t('anfuehrer.keine')}</p>`}
    <h3>${t('anfuehrer.bewerber')}</h3>
    <p class="hinweis">${t('anfuehrer.bewerberText', { zeit: dauerText(Math.max(0, a.erneuern - st.jetzt)) })}</p>
    <ul class="saga">${bewerber.join('')}</ul>
    ${voll ? `<p class="hinweis">${t('fehler.genugAnfuehrer')}</p>` : ''}`;
}

/** Knöpfe im Abschnitt Anführer verbinden. fehler zeigt einen Fehlertext, fertig zeichnet neu. */
export function anfuehrerKnoepfe(st: Spielstand, fehler: (grund: string | null) => boolean, fertig: () => void): void {
  document.querySelectorAll<HTMLButtonElement>('#blatt .anf-neu').forEach((b) => b.addEventListener('click', () => {
    if (fehler(anwerben(st, Number(b.dataset.id)))) return;
    fertig();
  }));
  document.querySelectorAll<HTMLButtonElement>('#blatt .anf-weg').forEach((b) => b.addEventListener('click', () => {
    if (fehler(entlassen(st, Number(b.dataset.id)))) return;
    fertig();
  }));
}

/** Auswahl des Anführers im Fahrtformular */
export function anfuehrerWahl(st: Spielstand): string {
  const frei = freieAnfuehrer(st);
  if (!frei.length) return '';
  return `<label>${t('anfuehrer.wahl')} <select id="wahl-anfuehrer">
    <option value="">${t('anfuehrer.ohne')}</option>
    ${frei.map((x, i) => `<option value="${x.id}" ${i === 0 ? 'selected' : ''}>${anfuehrerText(x)} (${t('eigenschaft.' + x.eigenschaft)}, ${t('anfuehrer.stufe', { stufe: stufe(x) })})</option>`).join('')}
    </select></label>`;
}

/** Gewählter Anführer im Fahrtformular (undefined: keiner) */
export function gewaehlterAnfuehrer(): number | undefined {
  const v = (document.getElementById('wahl-anfuehrer') as HTMLSelectElement | null)?.value;
  return v ? Number(v) : undefined;
}

/** Zusatz für die Schiffsliste: " · mit Björn Eisenseite" */
export function anfuehrerImSchiff(st: Spielstand, schiffId: number): string {
  const a = anfuehrerVon(st, schiffId);
  return a ? ' · ' + t('anfuehrer.imSchiff', { name: anfuehrerText(a) }) : '';
}

