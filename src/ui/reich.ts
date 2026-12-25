// Anzeige für das große Ziel: Fortschritt im Heimatfenster und das Siegesfenster.
import type { Daten } from '../core/daten';
import { bevoelkerung, hoechstensLeute, LAENDER, type Spielstand } from '../core/regeln';
import { an } from '../core/schalter';
import { ZIEL_RANG, zielAn, zielFortschritt } from '../core/titel';
import { t } from '../i18n/text';
import { titelName } from './anfuehrer';

const KRONE = `<svg viewBox="0 0 32 32" width="64" height="64" aria-hidden="true"><path d="M4 24 L6 10 L12 16 L16 6 L20 16 L26 10 L28 24 Z" fill="#f2c14e" stroke="#7a5a10" stroke-width="1.5"/><rect x="4" y="24" width="24" height="4" fill="#d9a520" stroke="#7a5a10"/><circle cx="16" cy="18" r="2" fill="#8c1c13"/><circle cx="10" cy="21" r="1.4" fill="#2f5d8a"/><circle cx="22" cy="21" r="1.4" fill="#2f5d8a"/></svg>`;

/** Abschnitt „Dein Ziel“ ganz oben im Heimatfenster */
export function zielTafel(st: Spielstand, dauerText: (ms: number) => string): string {
  if (!zielAn()) return '';
  const name = titelName(ZIEL_RANG);
  if (st.reichsieg) {
    return `<div class="ziel erreicht"><h3>${t('ziel.titel', { titel: name })} ✓</h3>
      <p>${t('ziel.erreicht', { titel: name, zeit: dauerText(st.reichsieg.dauer) })}</p></div>`;
  }
  const zeilen = zielFortschritt(st).map((z) => {
    const anteil = Math.max(0, Math.min(1, z.ist / z.soll));
    return `<li class="${anteil >= 1 ? 'voll' : ''}"><span>${t('ziel.' + z.art)}</span> <b>${Math.min(z.ist, z.soll)} / ${z.soll}</b>
      <span class="ziel-balken"><span style="width:${Math.round(anteil * 100)}%"></span></span></li>`;
  });
  return `<div class="ziel"><h3>${t('ziel.titel', { titel: name })}</h3>
    <p class="hinweis">${t('ziel.text', { titel: name })}</p>
    <ul class="ziel-liste">${zeilen.join('')}</ul></div>`;
}

/** Zeile zur Größe der Halle (Grenze der Leute) */
export function halleZeile(d: Daten, st: Spielstand): string {
  const grenze = hoechstensLeute(d, st);
  const text = t('lejre.halle', { grenze, leute: Math.floor(bevoelkerung(st)) });
  return an('wachsendeHalle') ? `${text} ${t('lejre.halleWachsen', { titel: d.regeln.halle.proTitel, ort: d.regeln.halle.proOrt })}` : text;
}

/** Inhalt des Siegesfensters */
export function siegHtml(st: Spielstand, dauerText: (ms: number) => string): string {
  const s = st.reichsieg!;
  const name = titelName(ZIEL_RANG);
  const laender = s.laender.map((id) => LAENDER.find((l) => l.id === id)?.name ?? id).join(', ') || '–';
  const zeile = (k: string, v: string | number) => `<tr><td>${t(k)}</td><td><b>${v}</b></td></tr>`;
  return `<div class="reichsieg">${KRONE}
    <h2>${t('sieg.titel', { titel: name })}</h2>
    <p>${t('sieg.text')}</p>
    <table class="tafel">
      ${zeile('sieg.zeit', dauerText(s.dauer))}
      ${zeile('sieg.siege', s.siege)}
      ${zeile('sieg.saga', s.saga)}
      ${zeile('sieg.besitz', s.besitz)}
      ${zeile('sieg.laender', laender)}
      ${zeile('sieg.volk', s.volk)}
      ${zeile('sieg.schiffe', s.schiffe)}
    </table>
    <p class="hinweis">${t('sieg.weiter')}</p>
    <button id="sieg-weiter" class="haupt">${t('knopf.weiterSpielen')}</button></div>`;
}
