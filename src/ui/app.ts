// Die Anzeige: verbindet Karte, Knöpfe und Spielregeln.
import { datenFuer, ort, VOELKER, weg } from '../core/daten';
import { punktAufWeg } from '../core/geo';
import {
  type Absicht, absichtenFuer, aktuelleBeute, ergaenzen, fahrtDauer, kannHandeln, kriegerAusruesten, losfahren, type Meldung,
  beherrschteLaender, besitzEinstellen, daheimVerkaufen, LAENDER, mindestGarnison, neuesSpiel, ohneKampfHeim, type Plan, type Schwerpunkt, schlachtBeenden, verteidigung, schaetzung, schiffBauen, siedlerNahrung, type Spielstand, vorspulen,
} from '../core/regeln';
import { heimatSetzen, komma, t } from '../i18n/text';
import { angebot, faktor, kaufpreis, LAGERPLATZ, lagerBelegt, lejrePreis, verkaufspreis, WAREN } from '../core/handel';
import { type Ablage, alsDateiSichern, ausDateiLaden, laden, speichern, sperren } from '../speicher';

import { Karte, type OrtBild, type SchiffAnzeige } from './karte';
import { type Aufstellung, schlachtAufstellen, schlachtWeiter, ueberlebende } from '../core/schlacht';
import { SchlachtAnsicht } from './schlacht';
import { type Aufgabe, AUFGABEN, fortschritt, offeneAufgaben } from '../core/saga';
import { anfuehrerImSchiff, anfuehrerKnoepfe, anfuehrerMeldung, anfuehrerTafel, anfuehrerWahl, gewaehlterAnfuehrer, titelKurz, titelName, titelTafel } from './anfuehrer';
import { anfuehrerVon, wirkung } from '../core/anfuehrer';
import { kannWinterlager, naheWinterlager, SCHUTZGELD, schutzgeldSumme, tributAktiv, tributProTag, WINTERLAGER, winterlager, winterlagerSetzen } from '../core/schutzgeld';
import { an } from '../core/schalter';
import { entscheidungKnopf, entscheidungZeigen, ereignisMeldungText, ereignisseVerbinden, friedenHinweis } from './ereignisse';
import { abfahrt, effekteVerbinden, feiern, leisteFeld } from './effekte';
import { artZusatz, besitzSicherHtml, chanceText, garnisonHinweis, nahrungHinweis, schiffBauHtml, schiffBauVerbinden, silberHtml } from './ausbau';
import { artWerte, befestigen, gefolgeAnwerben, platzFuerMann } from '../core/ausbau';
import { eisenVerkaufen, nahrungProStunde, sichereGarnison } from '../core/regeln';
import { halleZeile, siegHtml, zielTafel } from './reich';
import { ZIEL_RANG } from '../core/titel';
import { einstellungenHtml, einstellungenVerbinden, einstiegAktiv, einstiegVerbinden } from './einstieg';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const TESTMODUS = new URLSearchParams(location.search).has('test');
const gespeichert = laden();
const ERSTER_START = !gespeichert;
const D = datenFuer(gespeichert?.stand.volk ?? 'daenen');
const r = D.regeln;
heimatSetzen(ort(D, D.heimat).name);

let ablage: Ablage = gespeichert ?? { stand: neuesSpiel(D, Date.now()), echtZeit: Date.now(), gesehenBis: Date.now(), einstellungen: { weltAnhalten: true, selbstKaempfen: true } };
let schlachtLaeuft = false;
ergaenzen(D, ablage.stand);
let tempo = 1;
let blattInhalt: (() => void) | null = null;
const karte = new Karte($<HTMLCanvasElement>('#karte'));
karte.orte = D.orte;
karte.ansicht = D.volk.ansicht;

/** Welches Bildchen ein Ort auf der Karte bekommt. */
function ortsbild(id: string): OrtBild {
  const o = ort(D, id);
  if (o.art === 'heimat') return 'halle';
  if (o.art === 'nachbar') return 'nachbar';
  if (o.art === 'siedlung') return ablage.stand.siedlungen[id] ? 'siedlung' : 'land';
  if (ablage.stand.besitz[id]) return (o.staerke ?? 0) >= 4 ? 'stadt' : 'markt';
  if (o.bekannt === 'bekannt.silber' || o.bekannt === 'bekannt.kleininsel') return 'kloster';
  if ((o.staerke ?? 0) >= 5) return 'burg';
  if ((o.staerke ?? 0) >= 4) return 'stadt';
  return o.handel ? 'markt' : 'dorf';
}
karte.onOrtGetippt = (id) => (id === D.heimat ? zeigeLejre() : zeigeOrt(id));

// ---------- Zeit ----------

function nachrechnen(echtJetzt: number): Meldung[] {
  const vergangen = Math.max(0, echtJetzt - ablage.echtZeit) * tempo;
  ablage.echtZeit = echtJetzt;
  return vorspulen(D, ablage.stand, ablage.stand.jetzt + vergangen);
}

function dauerText(ms: number): string {
  const min = Math.ceil(ms / 60_000);
  if (ms < 60_000) return t('zeit.sek');
  if (min < 60) return t('zeit.min', { m: min });
  if (min >= 48 * 60) return t('zeit.tage', { d: Math.round(min / 1440) });
  return t('zeit.std', { h: Math.floor(min / 60), m: min % 60 });
}

// ---------- Texte ----------

function meldungText(m: Meldung): string {
  const name = (id: string) => ort(D, id).name;
  switch (m.art) {
    case 'sieg': return t('meldung.sieg', { schiff: m.schiff, ziel: name(m.ziel), verluste: m.verluste, ...m.beute })
      + (m.waren && Object.keys(m.waren).length ? ' ' + t('meldung.beuteWaren', { liste: warenListe(m.waren) }) : '')
      + (m.schatz ? ' ' + t('meldung.schatz', { n: m.schatz }) : '');
    case 'knapp': return t('meldung.knapp', { schiff: m.schiff, ziel: name(m.ziel), verluste: m.verluste, ueberlebende: m.ueberlebende });
    case 'totalverlust': return t('meldung.totalverlust', { schiff: m.schiff, ziel: name(m.ziel), mannschaft: m.mannschaft });
    case 'handel': {
      const teile: string[] = [];
      if (m.verkauft && Object.keys(m.verkauft).length) teile.push(t('meldung.verkauft', { liste: warenListe(m.verkauft), silber: m.erloes }));
      if (m.gekauft && m.gekauft.menge > 0) teile.push(t('meldung.gekauft', { liste: warenListe({ [m.gekauft.ware]: m.gekauft.menge }), silber: m.gekauft.kosten }));
      return t('meldung.handel', { schiff: m.schiff, ziel: name(m.ziel), was: teile.join(' ') || t('meldung.nichtsGehandelt') });
    }
    case 'handelAbgelehnt': return t('meldung.handelAbgelehnt', { schiff: m.schiff, ziel: name(m.ziel), silber: m.silber });
    case 'kundschaft': return t('meldung.kundschaft', { schiff: m.schiff, ziel: name(m.ziel), wert: t('schaetzung.' + m.schaetzung) });
    case 'heimkehr': return t('meldung.heimkehr', { schiff: m.schiff, mannschaft: m.mannschaft })
      + (m.verkauftDaheim ? ' ' + t('meldung.lagerVoll', { silber: m.verkauftDaheim }) : '');
    case 'schiffFertig': return t('meldung.schiffFertig', { schiff: m.schiff });
    case 'eingenommen': return t('meldung.eingenommen', { ziel: name(m.ziel), garnison: m.garnison });
    case 'zuWenigFuerGarnison': return t('meldung.zuWenigFuerGarnison', { ziel: name(m.ziel) });
    case 'verstaerkt': return t('meldung.verstaerkt', { schiff: m.schiff, ziel: name(m.ziel), mann: m.mann });
    case 'angriff': return t('meldung.angriff.' + m.ausgang, { ziel: name(m.ziel), angreifer: m.angreifer, verluste: m.verluste, heim: m.heim, beute: m.beute });
    case 'bereit': return t('meldung.bereit', { schiff: m.schiff, ziel: name(m.ziel) });
    case 'abgebrochen': return t('meldung.abgebrochen', { schiff: m.schiff, ziel: name(m.ziel) });
    case 'siedlung': return t(m.neu ? 'meldung.siedlungNeu' : 'meldung.siedlungMehr', { schiff: m.schiff, ziel: name(m.ziel), siedler: m.siedler });
    case 'rivale': return t('meldung.rivale', { volk: VOELKER.find((v) => v.id === m.volk)?.name ?? '', ziel: name(m.ziel) });
    case 'warnung': return t('meldung.warnung', { ziel: name(m.ziel), stunden: m.stunden });
    case 'schutzgeld': return t('meldung.schutzgeld', { schiff: m.schiff, ziel: name(m.ziel), silber: m.silber, tribut: m.tributProTag, tage: m.tage });
    case 'schutzgeldAbgelehnt': return t('meldung.schutzgeldAbgelehnt', { schiff: m.schiff, ziel: name(m.ziel) });
    case 'tributEnde': return t(m.gebrochen ? 'meldung.tributGebrochen' : 'meldung.tributEnde', { ziel: name(m.ziel) });
    case 'land': return t('meldung.land', { land: LAENDER.find((l) => l.id === m.land)?.name ?? '' });
    case 'saga': return t('meldung.saga', { titel: t('saga.' + m.aufgabe).split(':')[0], silber: m.silber });
    case 'anfuehrerTot': case 'anfuehrerStufe': case 'titel': return anfuehrerMeldung(m) ?? '';
    case 'ereignis': return ereignisMeldungText(m);
    case 'reichsieg': return t('meldung.reichsieg', { titel: titelName(ZIEL_RANG) });
  }
}

function warenListe(w: Record<string, number>): string {
  return Object.entries(w).filter(([, n]) => n > 0).map(([ware, n]) => `${Math.floor(n)} ${t('ware.' + ware)}`).join(', ');
}

function uhrzeit(ms: number): string {
  return new Date(ms).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

// ---------- Leiste oben und Schiffe unten ----------

function leisteZeichnen(st: Spielstand): void {
  const werte: [string, number][] = [
    ['res.leute', st.leute], ['res.krieger', st.krieger], ['res.nahrung', st.nahrung], ['res.eisen', st.eisen], ['res.silber', st.silber], ['res.ruhm', st.ruhm],
  ];
  $('#leiste').innerHTML = werte.map(([k, v]) => leisteFeld(k, v, t(k))).join('')
    + (titelKurz(st) ? `<div class="titel-leiste"><small>${t('res.titel')}</small><b>${titelKurz(st)}</b></div>` : '');
}

let letzteSchiffe = '';
function schiffeZeichnen(st: Spielstand): void {
  const zeilen = st.schiffe.map((s) => {
    let text = t('schiff.daheim');
    if (s.zustand === 'hinfahrt' && s.auftrag) text = t('schiff.hinfahrt', { ziel: ort(D, s.auftrag.ziel).name, zeit: dauerText(s.auftrag.ankunft - st.jetzt) });
    if (s.zustand === 'heimfahrt') text = t('schiff.heimfahrt', { zeit: dauerText(s.heimkehr - st.jetzt) });
    if (s.zustand === 'imBau') text = t('schiff.imBau', { zeit: dauerText(s.bauFertig - st.jetzt) });
    const mann = (s.mannschaft ? ` · ${s.mannschaft} ${t('res.krieger')}` : '') + anfuehrerImSchiff(st, s.id);
    const knoepfe = s.zustand === 'wartet' && s.auftrag
      ? `<span class="schiff-knoepfe"><button class="klein haupt" data-schlacht="${s.id}">${t('knopf.schlachtFuehren')}</button>
         <button class="klein" data-rechnen="${s.id}">${t('knopf.ausrechnen')}</button>
         <button class="klein" data-heim="${s.id}">${t('knopf.heimfahren')}</button></span>`
      : '';
    if (s.zustand === 'wartet' && s.auftrag) text = t('schiff.wartet', { ziel: ort(D, s.auftrag.ziel).name });
    if (s.zustand === 'verband') text = t('schiff.verband', { fuehrer: st.schiffe.find((x) => x.verband?.includes(s.id))?.name ?? '' });
    if (s.verband?.length) text += ' ' + t('schiff.flotte', { n: s.verband.length + 1 });
    return `<div class="schiff ${s.zustand}"><b>${s.name}</b>${artZusatz(s)} ${text}${mann}${knoepfe}</div>`;
  });
  // Nur neu aufbauen, wenn sich etwas geändert hat: sonst geht ein langsamer Fingertipp auf „Schlacht führen“ verloren
  const schiffeHtml = zeilen.join('') || `<div class="schiff">${t('schiff.keine')}</div>`;
  if (schiffeHtml !== letzteSchiffe) { $('#schiffe').innerHTML = schiffeHtml; letzteSchiffe = schiffeHtml; }

  const anzeigen: SchiffAnzeige[] = [];
  for (const s of st.schiffe) {
    if (!s.auftrag || (s.zustand !== 'hinfahrt' && s.zustand !== 'heimfahrt' && s.zustand !== 'wartet')) continue;
    const w = weg(D, s.auftrag.ziel);
    const anteil = s.zustand === 'wartet' ? 0.995 : s.zustand === 'hinfahrt'
      ? (st.jetzt - s.auftrag.abfahrt) / s.auftrag.dauer
      : 1 - (st.jetzt - s.auftrag.ankunft) / s.auftrag.dauer;
    const heim = s.zustand === 'heimfahrt';
    anzeigen.push({ lage: punktAufWeg(w, anteil), vor: punktAufWeg(w, anteil + (heim ? -0.01 : 0.01)), weg: w, heim, anzahl: 1 + (s.verband?.length ?? 0) });
  }
  karte.schiffe = anzeigen;
  for (const o of D.orte) karte.bilder[o.id] = ortsbild(o.id);
  karte.eigene = new Set(Object.keys(st.besitz));
}

// ---------- Blatt (Fenster unten) ----------

function blattOeffnen(html: string, neuZeichnen: () => void): void {
  const inhalt = $('#blatt-inhalt'), kopf = $('#blatt-titel');
  const vorher = kopf.textContent;
  inhalt.innerHTML = html;
  // Die Überschrift wandert in die feste Kopfzeile neben das ✕, damit beim Rollen nichts darüber schwebt
  const h2 = inhalt.firstElementChild?.tagName === 'H2' ? inhalt.firstElementChild : null;
  kopf.replaceChildren(...(h2 ? [h2] : []));
  const neu = $('#blatt').hidden || kopf.textContent !== vorher;
  $('#blatt').hidden = false;
  if (neu) inhalt.scrollTop = 0;
  reglerFuellen();
  blattInhalt = neuZeichnen;
}

function blattSchliessen(): void {
  $('#blatt').hidden = true;
  blattInhalt = null;
}

function fehlerZeigen(grund: string | null): boolean {
  if (!grund) return false;
  const f = document.querySelector('#blatt .fehler');
  if (f) f.textContent = t(grund);
  // Steht die Fehlerzeile außer Sicht (langes Fenster), zeigt die Zeile oben den Grund
  const sicht = $('#blatt-inhalt').getBoundingClientRect(), fr = f?.getBoundingClientRect();
  if (!fr || fr.top > sicht.bottom || fr.bottom < sicht.top) hinweis(t(grund));
  return true;
}

function schiffWahl(st: Spielstand, flotte = false): string {
  const da = st.schiffe.filter((s) => s.zustand === 'daheim');
  if (!da.length) return `<p class="hinweis">${t('ort.keinSchiffDa')}</p>`;
  if (flotte && da.length > 1) {
    return `<p>${t('ort.flotte')}</p><div class="flotte">${da.map((s, i) => `<label class="haken"><input type="checkbox" class="wahl-flotte" value="${s.id}" checked> ${s.name}${artZusatz(s)}</label>`).join('')}</div>
      <input type="hidden" id="wahl-schiff" value="${da[0].id}">`;
  }
  if (da.length === 1) return `<input type="hidden" id="wahl-schiff" value="${da[0].id}"><p>${t('ort.schiff')}: <b>${da[0].name}</b></p>`;
  return `<label>${t('ort.schiff')} <select id="wahl-schiff">${da.map((s) => `<option value="${s.id}">${s.name}</option>`).join('')}</select></label>`;
}

/** Platz für Männer auf den Schiffen im Hafen: alle zusammen (Flotte) oder das größte */
function platzDaheim(st: Spielstand, flotte: boolean): number {
  const da = st.schiffe.filter((s) => s.zustand === 'daheim').map((s) => s.id);
  if (!da.length) return r.schiff.mannschaftHoechstens;
  return flotte ? platzFuerMann(D, st, da) : Math.max(...da.map((id) => platzFuerMann(D, st, [id])));
}

function mannschaftWahl(st: Spielstand, vorschlag: number, min: number, platz = platzDaheim(st, false)): string {
  const max = Math.min(platz, Math.floor(st.krieger));
  const wert = Math.max(Math.min(vorschlag, max), Math.min(min, max));
  return `<label>${t('ort.mannschaft')}: <b id="mann-zahl">${wert}</b>
    <input type="range" id="wahl-mann" min="${Math.min(min, max)}" max="${Math.max(max, 0)}" value="${wert}"></label>`;
}

/** Gefüllter Teil der Reglerspur (Anzeige) */
function reglerFuellen(): void {
  document.querySelectorAll<HTMLInputElement>('#blatt input[type=range]').forEach((el) => {
    const min = Number(el.min) || 0, max = Number(el.max) || 100;
    el.style.setProperty('--fuell', `${max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 100}%`);
  });
}

function verbindeRegler(id: string, anzeigeId: string, extra?: (v: number) => void): void {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  el.addEventListener('input', () => { $(`#${anzeigeId}`).textContent = el.value; extra?.(Number(el.value)); });
}

const gewaehlt: Record<string, Absicht> = {};

const SCHWERPUNKTE: Schwerpunkt[] = ['landwirtschaft', 'eisen', 'handel', 'werft'];
const PLAENE: Plan[] = ['halten', 'ausfallen', 'aufgeben'];

/** Anzeige für einen eingenommenen Ort: Garnison, Schwerpunkt, Verteidigungsplan. */
function besitzTafel(id: string): string {
  const st = ablage.stand;
  const b = st.besitz[id];
  const wahl = (name: string, liste: string[], an: string) => `<div class="wahl" data-gruppe="${name}">${liste.map((x) => `<button data-w="${x}" class="${x === an ? 'an' : ''}">${t(name + '.' + x)}</button>`).join('')}</div>`;
  return `<b>${t('besitz.deiner', { garnison: Math.floor(b.garnison) })}</b><br>
    ${t('besitz.angriff', { zeit: dauerText(Math.max(0, b.naechsterAngriff - st.jetzt)) })}</p>
    <h3>${t('besitz.schwerpunkt')}</h3>${wahl('schwerpunkt', SCHWERPUNKTE, b.schwerpunkt)}
    <p class="hinweis">${t('schwerpunkt.' + b.schwerpunkt + '.text')}</p>
    <h3>${t('besitz.plan')}</h3>${wahl('plan', PLAENE, b.plan)}
    <p class="hinweis">${t('plan.' + b.plan + '.text')}</p>
    <label>${t('besitz.verlustgrenze')}: <b id="grenze-zahl">${Math.round(b.verlustgrenze * 100)}</b> %
      <input type="range" id="wahl-grenze" min="10" max="100" step="5" value="${Math.round(b.verlustgrenze * 100)}"></label>
    ${besitzSicherHtml(D, st, id, dauerText)}
    <h3>${t('besitz.verstaerken')}</h3><p>`;
}

function besitzKnoepfe(id: string): void {
  document.querySelectorAll<HTMLButtonElement>('#blatt .wahl[data-gruppe] button').forEach((btn) => btn.addEventListener('click', () => {
    const gruppe = (btn.parentElement as HTMLElement).dataset.gruppe;
    if (gruppe === 'schwerpunkt') besitzEinstellen(ablage.stand, id, { schwerpunkt: btn.dataset.w as Schwerpunkt });
    if (gruppe === 'plan') besitzEinstellen(ablage.stand, id, { plan: btn.dataset.w as Plan });
    speichern(ablage); zeigeOrt(id);
  }));
  verbindeRegler('wahl-grenze', 'grenze-zahl', (v) => { besitzEinstellen(ablage.stand, id, { verlustgrenze: v / 100 }); speichern(ablage); });
  document.getElementById('befestigen')?.addEventListener('click', () => {
    if (fehlerZeigen(befestigen(D, ablage.stand, id, ort(D, id).staerke ?? 1))) return;
    speichern(ablage); aktualisieren(); zeigeOrt(id);
  });
}
const handelWahl: Record<string, { kaufen: string | null }> = {};

/** Preistafel eines Marktes: was es hier gibt, was hier gefragt ist. */
function marktTafel(st: Spielstand, id: string): string {
  const zeile = (w: string, p: number) => `<tr><td>${t('ware.' + w)}</td><td>${komma(p)}</td></tr>`;
  const zuHaben = angebot(D, id);
  const gefragt = WAREN.filter((w) => w !== 'eisen' && faktor(D, id, w) > 1).sort((a, b) => faktor(D, id, b) - faktor(D, id, a));
  let html = `<p class="hinweis">${t('handel.preiseText')}</p><div class="tafeln">`;
  html += `<table class="tafel"><tr><th>${t('handel.zuHaben')}</th><th>${t('handel.preis')}</th></tr>${zuHaben.map((w) => zeile(w, kaufpreis(D, st.markt, id, w, st.jetzt))).join('') || `<tr><td colspan="2">–</td></tr>`}</table>`;
  html += `<table class="tafel"><tr><th>${t('handel.gefragt')}</th><th>${t('handel.preis')}</th></tr>${gefragt.map((w) => zeile(w, verkaufspreis(D, st.markt, id, w, st.jetzt))).join('') || `<tr><td colspan="2">–</td></tr>`}</table>`;
  return html + '</div>';
}

function zeigeOrt(id: string): void {
  const st = ablage.stand;
  const o = ort(D, id);
  const da = st.schiffe.some((s) => s.zustand === 'daheim');
  if (o.art === 'siedlung') { zeigeSiedlung(id); return; }
  const absichten = absichtenFuer(D, id, st);
  const besitz = st.besitz[id];
  const absicht = absichten.includes(gewaehlt[id]) ? gewaehlt[id] : absichten[0];
  const beute = aktuelleBeute(D, st, id);
  const wissen = schaetzung(st, id);
  const alter = wissen.schaetzung !== 'unbekannt' && wissen.alterMs > 3_600_000 ? ` <small>(${t('ort.wissenAlt', { zeit: dauerText(wissen.alterMs) })})</small>` : '';
  const kampf = besitz ? besitzTafel(id) : o.art === 'ort'
    ? `${t('ort.schaetzung', { wert: `<b>${t('schaetzung.' + wissen.schaetzung)}</b>` })}${alter}<br>
    ${beute >= 1 ? t('ort.beuteVoll') : t('ort.beuteErholt', { wert: Math.floor(beute * 100) })}<br>`
    : '';
  let html = `<h2>${o.name}</h2>
    <p>${o.bekannt ? t(o.bekannt) + '<br>' : ''}${lagerZeilen(id)}${kampf}
    ${landZeile(id)}${t('ort.fahrzeit', { zeit: dauerText(fahrtDauer(D, st, id)) })}${friedenHinweis(st, id)}</p>
    ${absichten.length > 1 ? '' : '<!--'}<div class="wahl">${absichten.map((a) => `<button data-a="${a}" class="${a === absicht ? 'an' : ''}">${t('absicht.' + a)}</button>`).join('')}</div>${absichten.length > 1 ? '' : '-->'}
    <p class="hinweis">${t('absicht.' + absicht + '.text', { ladung: r.schiff.ladung, tage: r.pluendern.handelsSperreTage })}</p>`;
  const sperre = absicht === 'handel' ? kannHandeln(D, st, id) : null;
  if (sperre) {
    html += `<p class="fehler">${t(sperre)}</p>`;
  } else {
    const flotte = absicht === 'ueberfall' || absicht === 'erobern' || absicht === 'handel' || absicht === 'verstaerken' || absicht === 'schutzgeld';
    if (absicht === 'schutzgeld') html += `<p class="hinweis">${t('ort.schutzgeldSumme', { silber: schutzgeldSumme(D, st, id), tribut: Math.round(tributProTag(D, id)), tage: SCHUTZGELD.tributTage })}</p>`;
    const imHafen = st.schiffe.filter((x) => x.zustand === 'daheim').length;
    html += schiffWahl(st, flotte);
    if (da) html += anfuehrerWahl(st);
    if (absicht === 'handel') html += marktTafel(st, id);
    if (da && absicht === 'handel') {
      const maxSilber = Math.floor(st.silber);
      const vorschlag = Math.min(maxSilber, 150);
      const hw = handelWahl[id] ??= { kaufen: angebot(D, id)[0] ?? null };
      html += `<h3>${t('handel.mitnehmen')}</h3>
        <label>${t('ort.silberEinsatz')}: <b id="silber-zahl">${vorschlag}</b>
        <input type="range" id="wahl-silber" min="0" max="${maxSilber}" step="1" value="${vorschlag}"></label>`;
      const vorrat = WAREN.map((w) => [w, w === 'eisen' ? Math.floor(st.eisen) : st.lager[w] ?? 0] as const).filter(([, n]) => n > 0);
      for (const [w, n] of vorrat) {
        const max = Math.min(n, r.schiff.ladung);
        html += `<label>${t('handel.verkaufe', { ware: t('ware.' + w) })}: <b id="vk-${w}-zahl">0</b> / ${n}
          <input type="range" class="verkauf" data-ware="${w}" id="vk-${w}" min="0" max="${max}" value="0"></label>`;
      }
      html += `<label>${t('handel.kaufe')} <select id="wahl-kaufen">
        <option value="">${t('handel.nichts')}</option>
        ${angebot(D, id).map((w) => `<option value="${w}" ${hw.kaufen === w ? 'selected' : ''}>${t('ware.' + w)}</option>`).join('')}
        </select></label>`;
    }
    if (da) {
      const platz = platzDaheim(st, flotte);
      const vorschlag = absicht === 'ueberfall' || absicht === 'erobern' || absicht === 'verstaerken' || absicht === 'schutzgeld' ? platz : absicht === 'handel' ? 10 * (flotte ? imHafen : 1) : r.kundschaft.mannschaftMindestens;
      const min = absicht === 'kundschaft' ? r.kundschaft.mannschaftMindestens : r.schiff.mannschaftMindestens;
      html += mannschaftWahl(st, vorschlag, min, platz);
      if (absicht === 'erobern') {
        const g = mindestGarnison(D, id);
        const gMax = Math.max(g, Math.min(platz, Math.floor(st.krieger)) - r.schiff.mannschaftMindestens);
        // Vorschlag: so viele, dass der Ort den ersten Gegenangriff wahrscheinlich hält
        const gWert = an('garnisonSicher') ? Math.max(g, Math.min(gMax, sichereGarnison(D, st, id))) : g;
        html += `<label>${t('ort.garnison')}: <b id="garnison-zahl">${gWert}</b>
          <input type="range" id="wahl-garnison" min="${g}" max="${gMax}" value="${gWert}"></label>
          <p class="hinweis">${garnisonHinweis(D, st, id, g, gWert)}</p>`;
      }
      if (absicht === 'ueberfall' || absicht === 'erobern') html += `<label class="haken"><input type="checkbox" id="wahl-selbst" ${ablage.einstellungen.selbstKaempfen ? 'checked' : ''}> ${t('ort.selbstKaempfen')}</label>`;
      html += `<button id="los" class="haupt">${t('knopf.' + absicht)}</button>`;
    }
    html += `<p class="fehler"></p>`;
  }
  blattOeffnen(html, () => zeigeOrt(id));
  document.querySelectorAll<HTMLButtonElement>('#blatt .wahl:not([data-gruppe]) button').forEach((b) => b.addEventListener('click', () => {
    gewaehlt[id] = b.dataset.a as Absicht;
    zeigeOrt(id);
  }));
  verbindeRegler('wahl-mann', 'mann-zahl', (mann) => {
    // Die Garnison kann nicht größer sein als die Mannschaft (ein paar Mann segeln das Schiff heim)
    const g = document.querySelector<HTMLInputElement>('#wahl-garnison');
    if (!g) return;
    g.max = String(Math.max(Number(g.min), mann - r.schiff.mannschaftMindestens));
    if (Number(g.value) > Number(g.max)) { g.value = g.max; g.dispatchEvent(new Event('input')); }
  });
  // Mehr Schiffe, mehr Platz für Männer
  document.querySelectorAll<HTMLInputElement>('#blatt .wahl-flotte').forEach((k) => k.addEventListener('change', () => {
    const n = document.querySelectorAll('#blatt .wahl-flotte:checked').length;
    const regler = document.querySelector<HTMLInputElement>('#wahl-mann');
    if (!regler) return;
    const ids = Array.from(document.querySelectorAll<HTMLInputElement>('#blatt .wahl-flotte:checked')).map((el) => Number(el.value));
    regler.max = String(Math.min(n ? platzFuerMann(D, ablage.stand, ids) : r.schiff.mannschaftHoechstens, Math.floor(ablage.stand.krieger)));
    if (Number(regler.value) > Number(regler.max)) regler.value = regler.max;
    regler.dispatchEvent(new Event('input'));
  }));
  verbindeRegler('wahl-garnison', 'garnison-zahl', (v) => { const c = document.getElementById('garnison-chance'); if (c) c.textContent = chanceText(D, ablage.stand, id, v); });
  verbindeRegler('wahl-silber', 'silber-zahl');
  if (besitz) besitzKnoepfe(id);
  lagerKnopf(id, () => zeigeOrt(id));
  document.querySelectorAll<HTMLInputElement>('#blatt input.verkauf').forEach((el) => verbindeRegler(el.id, el.id + '-zahl'));
  document.getElementById('wahl-kaufen')?.addEventListener('change', (e) => {
    handelWahl[id] = { kaufen: (e.target as HTMLSelectElement).value || null };
  });
  document.getElementById('los')?.addEventListener('click', () => {
    const flotte = Array.from(document.querySelectorAll<HTMLInputElement>('#blatt .wahl-flotte:checked')).map((el) => Number(el.value));
    const schiff = flotte.length ? flotte[0] : Number(($('#wahl-schiff') as HTMLInputElement).value);
    const begleiter = flotte.slice(1);
    if (document.querySelector('#blatt .wahl-flotte') && !flotte.length) { fehlerZeigen('fehler.keinSchiffGewaehlt'); return; }
    const mann = Number(($('#wahl-mann') as HTMLInputElement).value);
    const silber = absicht === 'handel' ? Number(($('#wahl-silber') as HTMLInputElement).value) : 0;
    const verkaufen: Record<string, number> = {};
    document.querySelectorAll<HTMLInputElement>('#blatt input.verkauf').forEach((el) => { verkaufen[el.dataset.ware!] = Number(el.value); });
    const kaufen = absicht === 'handel' ? (($('#wahl-kaufen') as HTMLSelectElement | null)?.value || null) : null;
    const selbst = (absicht === 'ueberfall' || absicht === 'erobern') && !!($('#wahl-selbst') as HTMLInputElement | null)?.checked;
    if (absicht === 'ueberfall' || absicht === 'erobern') ablage.einstellungen.selbstKaempfen = selbst;
    const garnison = absicht === 'erobern' ? Number(($('#wahl-garnison') as HTMLInputElement).value) : 0;
    if (fehlerZeigen(losfahren(D, ablage.stand, schiff, id, absicht, mann, silber, 0, { verkaufen, kaufen, selbst, garnison, begleiter, anfuehrer: gewaehlterAnfuehrer() }))) return;
    abfahrt();
    blattSchliessen();
    aktualisieren();
  });
}

function zeigeSiedlung(id: string): void {
  const st = ablage.stand;
  const o = ort(D, id);
  const sd = st.siedlungen[id];
  const sr = r.siedeln;
  const frei = Math.max(0, Math.floor((o.platz ?? 0) - (sd?.leute ?? 0)));
  const da = st.schiffe.some((s) => s.zustand === 'daheim');
  const siedlerPlatz = Math.max(sr.siedlerProSchiff, ...st.schiffe.filter((s) => s.zustand === 'daheim').map((s) => artWerte(D, s.art).siedler));
  const maxSiedler = Math.max(0, Math.min(siedlerPlatz, frei, Math.floor(st.leute), Math.floor(st.nahrung / sr.nahrungProSiedler)));
  const min = sd ? 1 : (o.mindestSiedler ?? 1);
  const vorschlag = Math.min(maxSiedler, Math.max(min, 20));
  let html = `<h2>${o.name}</h2>
    <p>${o.bekannt ? t(o.bekannt) + '<br>' : ''}
    ${sd ? t('siedlung.stand', { leute: Math.floor(sd.leute), platz: o.platz ?? 0 }) : t('siedlung.frei', { platz: o.platz ?? 0, min: o.mindestSiedler ?? 1 })}<br>
    ${lagerZeilen(id)}${t('ort.fahrzeit', { zeit: dauerText(fahrtDauer(D, st, id)) })}</p>
    <p class="hinweis">${t('siedlung.text', { nahrung: sr.nahrungProSiedler })}</p>`;
  if (frei < 1) {
    html += `<p class="fehler">${t('fehler.siedlungVoll')}</p>`;
  } else {
    html += schiffWahl(st);
    if (da) {
      html += `<label>${t('siedlung.siedler')}: <b id="siedler-zahl">${vorschlag}</b>
        <input type="range" id="wahl-siedler" min="0" max="${maxSiedler}" value="${vorschlag}"></label>
        <p id="siedler-nahrung">${t('siedlung.nahrung', { wert: siedlerNahrung(D, vorschlag) })}</p>
        ${mannschaftWahl(st, r.schiff.mannschaftMindestens, r.schiff.mannschaftMindestens)}
        <button id="los" class="haupt">${t('knopf.siedeln')}</button>`;
    }
    html += `<p class="fehler"></p>`;
  }
  blattOeffnen(html, () => zeigeSiedlung(id));
  lagerKnopf(id, () => zeigeSiedlung(id));
  verbindeRegler('wahl-mann', 'mann-zahl');
  verbindeRegler('wahl-siedler', 'siedler-zahl', (v) => { $('#siedler-nahrung').textContent = t('siedlung.nahrung', { wert: siedlerNahrung(D, v) }); });
  document.getElementById('los')?.addEventListener('click', () => {
    const schiff = Number(($('#wahl-schiff') as HTMLInputElement).value);
    const mann = Number(($('#wahl-mann') as HTMLInputElement).value);
    const siedler = Number(($('#wahl-siedler') as HTMLInputElement).value);
    if (fehlerZeigen(losfahren(D, ablage.stand, schiff, id, 'siedeln', mann, 0, siedler))) return;
    abfahrt();
    blattSchliessen();
    aktualisieren();
  });
}

/** Tribut und Winterlager im Ortsfenster (Schutzgeld-Neuerung). */
function lagerZeilen(id: string): string {
  const st = ablage.stand;
  let html = '';
  const tr = tributAktiv(st, id);
  if (tr) html += t('ort.tribut', { silber: Math.round(tr.proStunde * 24), zeit: dauerText(tr.bis - st.jetzt) }) + '<br>';
  if (!an('winterlager')) return html;
  const lager = winterlager(D, st);
  const nahe = naheWinterlager(D, st, id);
  if (lager === id) html += `<b>${t('ort.winterlagerHier')}</b> <button id="winterlager" data-w="aus">${t('knopf.winterlagerAus')}</button><br>`;
  else if (!kannWinterlager(D, st, id)) html += `<button id="winterlager" data-w="an">${t('knopf.winterlager')}</button> <small>${t('ort.winterlagerText', { km: WINTERLAGER.reichweiteKm, prozent: Math.round((1 - WINTERLAGER.dauerFaktor) * 100) })}</small><br>`;
  if (nahe) html += t('ort.naheWinterlager', { lager: ort(D, nahe).name }) + '<br>';
  return html;
}

function lagerKnopf(id: string, neuZeigen: () => void): void {
  const knopf = document.getElementById('winterlager');
  knopf?.addEventListener('click', () => {
    if (fehlerZeigen(winterlagerSetzen(D, ablage.stand, knopf.dataset.w === 'aus' ? null : id))) return;
    speichern(ablage);
    neuZeigen();
  });
}

function landZeile(id: string): string {
  const l = LAENDER.find((x) => x.orte.includes(id));
  return l ? t('land.gehoert', { land: l.name, orte: l.orte.map((x) => ort(D, x).name).join(', ') }) + '<br>' : '';
}

function laenderTafel(st: Spielstand): string {
  const zeile = (l: { name: string; orte: string[] }) => `<li><b>${l.name}</b>: ${l.orte.map((id) => (st.besitz[id] ? '✓ ' : '') + ort(D, id).name).join(', ')}</li>`;
  const halb = LAENDER.filter((l) => l.orte.some((id) => st.besitz[id]));
  if (!halb.length) return '';
  const ganz = beherrschteLaender(st);
  return `<h3>${t('land.titel')}</h3><p class="hinweis">${t('land.text')}</p><ul class="saga">${halb.map(zeile).join('')}</ul>
    ${ganz.length ? `<p>${t('land.beherrscht', { liste: ganz.map((l) => l.name).join(', ') })}</p>` : ''}`;
}

function sagaTafel(st: Spielstand): string {
  const offen = offeneAufgaben(st);
  const zeile = (a: Aufgabe) => `<li>${t('saga.' + a.id)} <small>(${t('saga.stand', { ist: Math.min(a.wert, fortschritt(st, a)), soll: a.wert })}, ${t('saga.lohn', { silber: a.lohn })})</small></li>`;
  return `<h3>${t('saga.titel')}</h3><p class="hinweis">${t('saga.text')} ${t('saga.erledigt', { n: st.saga!.erledigt.length, alle: AUFGABEN.length })}</p>
    ${offen.length ? `<ul class="saga">${offen.map(zeile).join('')}</ul>` : `<p>${t('saga.fertig')}</p>`}`;
}

function zeigeLejre(): void {
  const st = ablage.stand;
  const w = r.wirtschaft;
  const nahrung = nahrungProStunde(D, st);
  const eisen = (w.grundEisenProStunde * D.volk.eigenesEisen) / 100;
  const leute = (w.grundwachstumLeuteProStunde * D.volk.bevoelkerungswachstum) / 100;
  const siedlungsLeute = Object.values(st.siedlungen).reduce((a, s) => a + s.leute, 0);
  const steuer = (st.leute + st.krieger + st.schiffe.reduce((a, s) => a + s.mannschaft, 0) + siedlungsLeute) * w.steuerSilberProKopfProStunde;
  const siedlungen = Object.entries(st.siedlungen).map(([id, s]) => `${ort(D, id).name}: ${Math.floor(s.leute)}`).join(', ');
  const maxAus = Math.max(0, Math.min(Math.floor(st.leute), Math.floor(st.eisen / (w.eisenProKrieger * D.volk.ausruestungKosten))));
  const html = `<h2>${ort(D, D.heimat).name}</h2>
    ${zielTafel(st, dauerText)}
    <p>${t('ort.heimat.' + D.volk.id)} ${t('lejre.wirtschaft')}<br>
    <small>${t('lejre.zuwachs', { nahrung: komma(nahrung), eisen: komma(eisen), leute: komma(leute), silber: komma(steuer) })}</small>
    <br><small>${halleZeile(D, st)}</small>
    ${siedlungen ? `<br><small>${t('lejre.siedlungen', { liste: siedlungen })}</small>` : ''}
    <br><small>${t('lejre.ruhm', { ruhm: Math.floor(st.ruhm), krieger: komma(an('ruhmGrenze') ? Math.min(r.ruhm.zulaufHoechstensProTag, st.ruhm * r.ruhm.kriegerProRuhmProTag) * (st.nahrung > 0 ? 1 : 0) : st.ruhm * r.ruhm.kriegerProRuhmProTag) })}</small></p>
    ${nahrungHinweis(D, st, dauerText)}
    <h3>${t('lejre.ausruesten')}</h3>
    <p>${t('lejre.ausruestenText', { eisen: w.eisenProKrieger * D.volk.ausruestungKosten })}</p>
    <label>${t('lejre.anzahl')}: <b id="aus-zahl">${Math.min(maxAus, 5)}</b>
      <input type="range" id="wahl-aus" min="0" max="${maxAus}" value="${Math.min(maxAus, 5)}"></label>
    <button id="ausruesten" ${maxAus ? '' : 'disabled'}>${t('knopf.ausruesten')}</button>
    ${st.lager.schwerter ? `<button id="ausruesten-schwert" class="klein">${t('knopf.ausruestenSchwert', { n: Math.min(st.lager.schwerter, Math.floor(st.leute)) })}</button>` : ''}
    ${silberHtml(D, st)}
    ${schiffBauHtml(D, st)}
    ${sagaTafel(st)}
    ${titelTafel(st)}
    ${anfuehrerTafel(st, dauerText)}
    ${laenderTafel(st)}
    <h3>${t('lager.titel', { belegt: lagerBelegt(st.lager), platz: LAGERPLATZ })}</h3>
    ${Object.keys(st.lager).length ? `<table class="tafel lager">${Object.entries(st.lager).map(([w, n]) => `<tr><td>${Math.floor(n)} ${t('ware.' + w)}</td>
      <td><button class="klein daheim-vk" data-ware="${w}">${t('knopf.daheimVerkaufen', { preis: lejrePreis(w) })}</button></td></tr>`).join('')}</table>
      <p class="hinweis">${t('lager.text')}</p>` : `<p class="hinweis">${t('lager.leer')}</p>`}
    <h3>${t('lejre.uebung')}</h3>
    <p>${t('lejre.uebungText')}</p>
    <button id="uebung" class="klein">${t('knopf.uebung')}</button>
    <p class="fehler"></p>`;
  blattOeffnen(html, zeigeLejre);
  anfuehrerKnoepfe(st, fehlerZeigen, () => { aktualisieren(); zeigeLejre(); });
  verbindeRegler('wahl-aus', 'aus-zahl');
  $('#ausruesten').addEventListener('click', () => {
    if (fehlerZeigen(kriegerAusruesten(D, ablage.stand, Number(($('#wahl-aus') as HTMLInputElement).value)))) return;
    aktualisieren(); zeigeLejre();
  });
  $('#uebung').addEventListener('click', () => {
    blattSchliessen();
    const st2 = ablage.stand;
    // Jedes Mal ein anderer Gegner: Klosterwache, Dorf, Stadt oder Franken mit Reitern
    const arten = ['kloster', 'dorf', 'stadt', 'franken'] as const;
    const art = arten[Math.floor(Date.now() / 1000) % 4];
    schlachtStarten({ seed: (st2.seed + st2.wuerfe * 7919 + Date.now()) >>> 0, krieger: art === 'kloster' ? 30 : 40, hoechstensTrupps: 4, feind: art === 'kloster' ? 22 : 30, ort: art, fluss: Date.now() % 2 === 0, staerke: D.volk.kampfStaerke }, t('lejre.uebung'), () => {});
  });
  document.getElementById('ausruesten-schwert')?.addEventListener('click', () => {
    const n = Math.min(ablage.stand.lager.schwerter ?? 0, Math.floor(ablage.stand.leute));
    if (fehlerZeigen(kriegerAusruesten(D, ablage.stand, n, true))) return;
    aktualisieren(); zeigeLejre();
  });
  document.querySelectorAll<HTMLButtonElement>('#blatt .daheim-vk').forEach((b) => b.addEventListener('click', () => {
    const w = b.dataset.ware!;
    if (fehlerZeigen(daheimVerkaufen(ablage.stand, w, ablage.stand.lager[w] ?? 0))) return;
    aktualisieren(); zeigeLejre();
  }));
  schiffBauVerbinden(zeigeLejre, (art, ersetzen) => {
    if (fehlerZeigen(schiffBauen(D, ablage.stand, art, ersetzen))) return;
    aktualisieren(); zeigeLejre();
  });
  verbindeRegler('wahl-gefolge', 'gefolge-zahl');
  document.getElementById('gefolge')?.addEventListener('click', () => {
    if (fehlerZeigen(gefolgeAnwerben(D, ablage.stand, Number(($('#wahl-gefolge') as HTMLInputElement).value)))) return;
    aktualisieren(); zeigeLejre();
  });
  verbindeRegler('wahl-eisen', 'eisen-zahl');
  document.getElementById('eisen-vk')?.addEventListener('click', () => {
    if (fehlerZeigen(eisenVerkaufen(ablage.stand, Number(($('#wahl-eisen') as HTMLInputElement).value)))) return;
    aktualisieren(); zeigeLejre();
  });
}

function zeigeBericht(meldungen: Meldung[], titel: string, zusatz = ''): void {
  const liste = meldungen.length
    ? `<ul>${[...meldungen].reverse().map((m) => `<li><small>${uhrzeit(m.zeit)}</small> ${meldungText(m)}</li>`).join('')}</ul>`
    : `<p>${t('bericht.leer')}</p>`;
  const html = `<h2>${titel}</h2>${zusatz ? `<p>${zusatz}</p>` : ''}${liste}
    <hr><h3>${t('einstellung.titel')}</h3>
    <label class="haken"><input type="checkbox" id="welt-anhalten" ${ablage.einstellungen.weltAnhalten ? 'checked' : ''}> ${t('einstellung.weltAnhalten')}</label>
    ${einstellungenHtml()}
    <p>${t('volk.jetzt', { volk: D.volk.name })}</p>
    <button id="neu" class="klein">${t('knopf.neuesSpiel')}</button>
    <p class="quelle">${t('quelle')}</p>`;
  blattOeffnen(html, () => {});
  einstellungenVerbinden();
  $<HTMLInputElement>('#welt-anhalten').addEventListener('change', (e) => {
    ablage.einstellungen.weltAnhalten = (e.target as HTMLInputElement).checked;
    speichern(ablage);
  });
  $('#neu').addEventListener('click', () => {
    zeigeVolkWahl(true);
  });
}

/** Das große Ziel ist erreicht: einmal das Siegesfenster zeigen. Gibt true zurück, wenn es gezeigt wird. */
function siegZeigen(): boolean {
  const s = ablage.stand.reichsieg;
  if (!s || s.gesehen || schlachtLaeuft) return false;
  s.gesehen = true;
  speichern(ablage);
  blattOeffnen(siegHtml(ablage.stand, dauerText), () => {});
  $('#sieg-weiter').addEventListener('click', blattSchliessen);
  return true;
}

/** Volk wählen: beim ersten Start und bei jedem neuen Spiel. */
function zeigeVolkWahl(neu: boolean): void {
  const html = `<h2>${t('volk.titel')}</h2>${neu ? `<p class="fehler">${t('frage.neuesSpiel')}</p>` : ''}<p>${t('volk.text')}</p>
    ${VOELKER.map((v) => `<div class="volk"><div class="volk-kopf"><h3>${v.name}</h3>
      <button class="volk-wahl haupt" data-volk="${v.id}">${t('volk.waehlen', { volk: v.name })}</button></div><p>${t(v.beschreibung)}</p></div>`).join('')}`;
  blattOeffnen(html, () => {});
  document.querySelectorAll<HTMLButtonElement>('#blatt .volk-wahl').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.volk!;
    if (!neu && id === D.volk.id) { blattSchliessen(); return; }
    const jetzt = Date.now();
    speichern({ stand: neuesSpiel(datenFuer(id), jetzt), echtZeit: jetzt, gesehenBis: jetzt, einstellungen: ablage.einstellungen });
    sperren();
    location.reload();
  }));
}

// ---------- Schlacht ----------

function aufstellungFuer(schiffId: number): Aufstellung | null {
  const st = ablage.stand;
  const s = st.schiffe.find((x) => x.id === schiffId);
  if (!s || s.zustand !== 'wartet' || !s.auftrag) return null;
  const o = ort(D, s.auftrag.ziel);
  return {
    seed: (st.seed ^ (s.auftrag.abfahrt >>> 0) ^ s.id) >>> 0,
    krieger: s.mannschaft,
    staerke: D.volk.kampfStaerke * wirkung(anfuehrerVon(st, s.id), 'kraft'),
    hoechstensTrupps: Math.min(r.schlacht.truppsHoechstens, r.schlacht.truppsGrund + r.schlacht.truppsProSchiff * (s.verband?.length ?? 0)),
    feind: verteidigung(D, st, o.id),
    ort: o.kampf ?? 'dorf',
    fluss: !!o.fluss,
  };
}

function schlachtStarten(a: Aufstellung, titel: string, fertig: (sieg: boolean, leben: number) => void): void {
  schlachtLaeuft = true;
  new SchlachtAnsicht(schlachtAufstellen(a), titel, (e) => {
    schlachtLaeuft = false;
    ablage.echtZeit = Date.now();
    fertig(e.sieg, e.ueberlebende);
    aktualisieren();
  }, TESTMODUS);
}

function schlachtFuerSchiff(schiffId: number, ausrechnen: boolean): void {
  const a = aufstellungFuer(schiffId);
  if (!a) return;
  const ziel = ablage.stand.schiffe.find((x) => x.id === schiffId)!.auftrag!.ziel;
  const abschliessen = (sieg: boolean, leben: number) => {
    const neu = schlachtBeenden(D, ablage.stand, schiffId, sieg, leben);
    ablage.gesehenBis = ablage.stand.jetzt;
    if (neu.length) hinweis(neu.map(meldungText).join(' '));
    feiern(neu, !ausrechnen);
    speichern(ablage);
  };
  if (ausrechnen) {
    const s = schlachtAufstellen(a);
    schlachtWeiter(s, 1200, true);
    abschliessen(!!s.ende?.sieg, ueberlebende(s));
    aktualisieren();
  } else schlachtStarten(a, t('schlacht.titel', { ziel: ort(D, ziel).name }), abschliessen);
}

// ---------- Ablauf ----------

let letztesSpeichern = 0;
function aktualisieren(): void {
  const st = ablage.stand;
  leisteZeichnen(st);
  schiffeZeichnen(st);
  karte.zeichnen();
  entscheidungKnopf();
  if (Date.now() - letztesSpeichern > 3000) { speichern(ablage); letztesSpeichern = Date.now(); }
}

function takt(): void {
  // Während einer Schlacht kann die Welt stehen bleiben (Einstellung, nur gegen den Computer)
  if (schlachtLaeuft && ablage.einstellungen.weltAnhalten) { ablage.echtZeit = Date.now(); return; }
  const vorher = ablage.echtZeit;
  nachrechnen(Date.now());
  const weg = Date.now() - vorher;
  const ungesehen = ablage.stand.meldungen.filter((m) => m.zeit > ablage.gesehenBis);
  if (ungesehen.length) {
    if (weg <= 60_000) feiern(ungesehen);
    if (weg > 60_000 || ungesehen.length > 3) {
      zeigeBericht(ungesehen, t('bericht.titel'), weg > 60_000 ? t('bericht.weg', { zeit: dauerText(weg) }) : '');
    } else {
      hinweis(ungesehen.map(meldungText).join(' '));
      if (blattInhalt && !document.querySelector('#blatt input:focus, #blatt input:active')) blattInhalt();
    }
  }
  ablage.gesehenBis = ablage.stand.jetzt;
  siegZeigen();
  aktualisieren();
}

let hinweisZeit = 0;
function hinweis(text: string): void {
  const h = $('#hinweis');
  const zeile = document.createElement('span');
  zeile.textContent = text;
  h.replaceChildren(zeile);
  h.title = text;
  h.hidden = false;
  clearTimeout(hinweisZeit);
  hinweisZeit = window.setTimeout(() => (h.hidden = true), 7000);
}

function start(): void {
  $('#knopf-lejre').textContent = t('knopf.lejre');
  $('#knopf-bericht').textContent = t('knopf.bericht');
  $('#knopf-sichern').textContent = t('knopf.sichern');
  $('#knopf-laden').textContent = t('knopf.laden');
  $('#blatt-zu').textContent = '✕';
  $('#blatt-zu').setAttribute('aria-label', t('knopf.schliessen'));
  $('#blatt-zu').addEventListener('click', blattSchliessen);
  $('#blatt').addEventListener('input', reglerFuellen);
  $('#knopf-lejre').addEventListener('click', zeigeLejre);
  // Lange Meldungen sind oben gekürzt; Antippen zeigt alles im Bericht
  $('#hinweis').addEventListener('click', () => {
    $('#hinweis').hidden = true;
    zeigeBericht(ablage.stand.meldungen.slice(-20), t('bericht.alle'));
  });
  $('#schiffe').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.schlacht) schlachtFuerSchiff(Number(b.dataset.schlacht), false);
    if (b.dataset.rechnen) schlachtFuerSchiff(Number(b.dataset.rechnen), true);
    if (b.dataset.heim) { ohneKampfHeim(ablage.stand, Number(b.dataset.heim)); aktualisieren(); }
  });
  $('#knopf-bericht').addEventListener('click', () => zeigeBericht(ablage.stand.meldungen.slice(-20), t('bericht.alle')));
  $('#knopf-sichern').addEventListener('click', () => { speichern(ablage); alsDateiSichern(ablage); hinweis(t('gesichert')); });
  $('#knopf-laden').addEventListener('click', () => $<HTMLInputElement>('#datei').click());
  $<HTMLInputElement>('#datei').addEventListener('change', async (e) => {
    const datei = (e.target as HTMLInputElement).files?.[0];
    if (!datei) return;
    const neu = await ausDateiLaden(datei);
    if (!neu) { hinweis(t('fehler.dateiKaputt')); return; }
    if ((neu.stand.volk ?? 'daenen') !== D.volk.id) { speichern(neu); sperren(); location.reload(); return; }
    ablage = neu; speichern(ablage); blattSchliessen(); takt(); hinweis(t('geladen'));
  });

  if (TESTMODUS) {
    const box = $('#test');
    box.hidden = false;
    box.innerHTML = `${t('test.titel')} · ${t('test.tempo')}: <button data-t="1">1×</button><button data-t="${r.zeit.testSchnelllauf}">${r.zeit.testSchnelllauf}×</button>`;
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      takt();
      tempo = Number(b.dataset.t);
      box.querySelectorAll('button').forEach((x) => x.classList.toggle('an', x === b));
    }));
    box.querySelector('button')!.classList.add('an');
    // Für automatische Prüfungen im Browser: Fenster direkt öffnen
    (window as unknown as { spiel: unknown }).spiel = { zeigeOrt, zeigeSiedlung, zeigeLejre, stand: () => ablage.stand, aktualisieren };
  }

  // Beim Öffnen nachrechnen, was in der Zwischenzeit passiert ist.
  const wegMs = Date.now() - ablage.echtZeit;
  nachrechnen(Date.now());
  const ungesehen = ablage.stand.meldungen.filter((m) => m.zeit > ablage.gesehenBis);
  const bericht = () => zeigeBericht(ungesehen, t('bericht.titel'), wegMs > 60_000 ? t('bericht.weg', { zeit: dauerText(wegMs) }) : '');
  // Eine offene Entscheidung kommt zuerst, danach der Bericht
  ereignisseVerbinden({ D, stand: () => ablage.stand, blattOeffnen, blattSchliessen, blattOffen: () => !$('#blatt').hidden, dauerText,
    fertig: () => { aktualisieren(); speichern(ablage); } });
  if (!entscheidungZeigen(ungesehen.length ? bericht : undefined) && ungesehen.length) bericht();
  siegZeigen();
  ablage.gesehenBis = ablage.stand.jetzt;
  speichern(ablage);
  aktualisieren();
  karte.startansicht();
  effekteVerbinden({ D, karte });
  einstiegVerbinden({ D, karte, stand: () => ablage.stand, volkGewaehlt: !ERSTER_START });
  if (ablage.stand.fahrten === 0 && !einstiegAktiv()) hinweis(t('start.hinweis', { ziel: ort(D, D.volk.ersteFahrt).name }));
  if (ERSTER_START) zeigeVolkWahl(false);

  setInterval(takt, 500);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { nachrechnen(Date.now()); speichern(ablage); } else takt();
  });
  window.addEventListener('pagehide', () => { nachrechnen(Date.now()); speichern(ablage); });
}

start();
