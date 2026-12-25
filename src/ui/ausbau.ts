// Anzeige für die Silber-Neuerungen: Schiffsarten, Wall, Gefolgsleute, Eisen daheim verkaufen,
// dazu der Garnison-Hinweis und die Nahrungswarnung. Rechnen passiert in src/core.
import { type Daten, ort } from '../core/daten';
import { artWerte, befestigungKosten, gefolgeMoeglich, gefolgeWartend, kannBefestigen, SCHIFFSARTEN, type Schiffsart, wallSteht } from '../core/ausbau';
import { bevoelkerung, eisenDaheimPreis, hoechstensLeute, ersetzbar, ersetzenErloes, haltChance, hoechstensSchiffe, kannSchiffBauen, nahrungProStunde, type Schiff, sichereGarnison, type Spielstand } from '../core/regeln';
import { an } from '../core/schalter';
import { t } from '../i18n/text';

let gewaehlteArt: Schiffsart = 'karve';

/** Kurzer Zusatz hinter dem Schiffsnamen, wenn es kein gewöhnliches Schiff ist */
export function artZusatz(s: Schiff): string {
  return s.art && s.art !== 'karve' && an('schiffsarten') ? ` <small>(${t('schiffsart.' + s.art)})</small>` : '';
}

/** Abschnitt „Neues Schiff“ im Heimatfenster */
export function schiffBauHtml(d: Daten, st: Spielstand): string {
  const art = an('schiffsarten') ? gewaehlteArt : 'karve';
  const w = artWerte(d, art);
  let html = `<h3>${t('lejre.schiffBauen')}</h3>`;
  if (an('schiffsarten')) {
    html += `<div class="wahl" data-gruppe="schiffsart">${SCHIFFSARTEN.map((a) => `<button data-art="${a}" class="${a === art ? 'an' : ''}">${t('schiffsart.' + a)}</button>`).join('')}</div>
      <p class="hinweis">${t('schiffsart.' + art + '.text')} ${t('schiffsart.werte', { mann: w.mannschaft, ladung: w.ladung, siedler: w.siedler })}</p>`;
  }
  html += `<p>${t('lejre.schiffText', { silber: w.kosten.silber, eisen: w.kosten.eisen, leute: w.kosten.leute, stunden: w.bauzeitStunden })}</p>`;
  const voll = st.schiffe.length >= hoechstensSchiffe(d, st);
  const tausch = voll ? st.schiffe.filter((s) => ersetzbar(d, st, art, s.id)) : [];
  if (tausch.length) {
    html += `<label>${t('schiffsart.ersetzen')} <select id="wahl-ersetzen">${tausch.map((s) => `<option value="${s.id}">${s.name} (${t('schiffsart.' + (s.art ?? 'karve'))}, +${ersetzenErloes(d, s)} ${t('res.silber')})</option>`).join('')}</select></label>`;
  }
  const grund = kannSchiffBauen(d, st, art, tausch[0]?.id);
  html += `<button id="bauen" class="haupt" ${grund ? 'disabled' : ''}>${t(tausch.length ? 'knopf.schiffTauschen' : 'knopf.schiffBauen')}</button>
    ${grund ? `<p class="hinweis">${t(grund)}</p>` : ''}`;
  return html;
}

/** Knöpfe im Abschnitt „Neues Schiff“. bauen() bekommt Art und das Schiff, das Platz macht. */
export function schiffBauVerbinden(neuZeichnen: () => void, bauen: (art: Schiffsart, ersetzen?: number) => void): void {
  document.querySelectorAll<HTMLButtonElement>('#blatt .wahl[data-gruppe="schiffsart"] button').forEach((b) => b.addEventListener('click', () => {
    gewaehlteArt = b.dataset.art as Schiffsart;
    neuZeichnen();
  }));
  document.getElementById('bauen')?.addEventListener('click', () => {
    const sel = document.getElementById('wahl-ersetzen') as HTMLSelectElement | null;
    bauen(an('schiffsarten') ? gewaehlteArt : 'karve', sel ? Number(sel.value) : undefined);
  });
}

/** Gefolgsleute anwerben und Eisen verkaufen (Heimatfenster) */
export function silberHtml(d: Daten, st: Spielstand): string {
  let html = '';
  if (an('gefolge')) {
    const g = d.regeln.gefolge;
    const moeglich = gefolgeMoeglich(d, st);
    html += `<h3>${t('gefolge.titel')}</h3>
      <p>${t('gefolge.text', { silber: g.silberProMann, warten: gefolgeWartend(d, st), nachschub: g.nachschubProTag })}</p>
      <label>${t('gefolge.anzahl')}: <b id="gefolge-zahl">${moeglich}</b>
        <input type="range" id="wahl-gefolge" min="0" max="${moeglich}" value="${moeglich}"></label>
      <button id="gefolge" ${moeglich ? '' : 'disabled'}>${t('knopf.gefolge')}</button>`;
    // Warum gerade niemand kommt
    if (!moeglich && gefolgeWartend(d, st) > 0) {
      const voll = bevoelkerung(st) >= hoechstensLeute(d, st) - 0.5;
      html += `<p class="hinweis">${voll ? t('gefolge.voll', { n: hoechstensLeute(d, st) }) + (an('wachsendeHalle') ? ' ' + t('lejre.halleWachsen', { titel: d.regeln.halle.proTitel, ort: d.regeln.halle.proOrt }) : '') : t('gefolge.keinSilber')}</p>`;
    }
  }
  if (an('eisenDaheim') && st.eisen >= 50) {
    const n = Math.floor(st.eisen / 2);
    html += `<h3>${t('eisen.titel')}</h3><p>${t('eisen.text', { preis: eisenDaheimPreis() })}</p>
      <label>${t('eisen.anzahl')}: <b id="eisen-zahl">${n}</b>
        <input type="range" id="wahl-eisen" min="0" max="${Math.floor(st.eisen)}" step="10" value="${n}"></label>
      <button id="eisen-vk" class="klein">${t('knopf.eisenVerkaufen')}</button>`;
  }
  return html;
}

/** Warnung, wenn die Nahrung abnimmt */
export function nahrungHinweis(d: Daten, st: Spielstand, dauerText: (ms: number) => string): string {
  const n = nahrungProStunde(d, st);
  if (n >= 0) return '';
  return `<p class="fehler">${st.nahrung < 1 ? t('nahrung.leer') : t('nahrung.knapp', { zeit: dauerText((st.nahrung / -n) * 3_600_000) })}</p>`;
}

/** Garnison-Empfehlung beim Einnehmen */
export function garnisonHinweis(d: Daten, st: Spielstand, zielId: string, min: number, wert: number): string {
  const kosten = d.regeln.staedte.kostenSilberProStaerke * (ort(d, zielId).staerke ?? 1);
  if (!an('garnisonSicher')) return t('ort.erobernKosten', { silber: kosten, min });
  return `${t('ort.erobernKosten', { silber: kosten, min })} ${t('ort.garnisonSicher', { sicher: sichereGarnison(d, st, zielId) })}
    <br><span id="garnison-chance">${chanceText(d, st, zielId, wert)}</span>`;
}

export function chanceText(d: Daten, st: Spielstand, zielId: string, garnison: number): string {
  return t('ort.garnisonChance', { chance: Math.round(haltChance(d, st, zielId, garnison) * 100) });
}

/** Im eigenen Ort: Chance beim nächsten Angriff und der Wall */
export function besitzSicherHtml(d: Daten, st: Spielstand, zielId: string, dauerText: (ms: number) => string): string {
  const b = st.besitz[zielId];
  let html = '';
  if (an('garnisonSicher')) {
    html += `<p class="hinweis">${t('besitz.chance', { chance: Math.round(haltChance(d, st, zielId, b.garnison) * 100), sicher: sichereGarnison(d, st, zielId) })}</p>`;
  }
  if (an('befestigung')) {
    const staerke = ort(d, zielId).staerke ?? 1;
    const k = befestigungKosten(d, staerke);
    html += `<h3>${t('wall.titel')}</h3>`;
    if (b.wall !== undefined && wallSteht(b, st.jetzt)) html += `<p>${t('wall.steht')}</p>`;
    else if (b.wall !== undefined) html += `<p>${t('wall.imBau', { zeit: dauerText(b.wall - st.jetzt) })}</p>`;
    else {
      const grund = kannBefestigen(d, st, zielId, staerke);
      html += `<p class="hinweis">${t('wall.text', { silber: k.silber, eisen: k.eisen, stunden: d.regeln.befestigung.bauzeitStunden, sicher: sichereGarnison(d, st, zielId, { wall: true }) })}</p>
        <button id="befestigen" ${grund ? 'disabled' : ''}>${t('knopf.befestigen')}</button>${grund ? `<p class="hinweis">${t(grund)}</p>` : ''}`;
    }
  }
  return html;
}
