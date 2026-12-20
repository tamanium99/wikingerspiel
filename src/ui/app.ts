// Die Anzeige: verbindet Karte, Knöpfe und Spielregeln.
import { DATEN as D, ort, weg } from '../core/daten';
import { punktAufWeg } from '../core/geo';
import {
  type Absicht, absichtenFuer, aktuelleBeute, ergaenzen, fahrtDauer, kannHandeln, kannSchiffBauen, kriegerAusruesten, losfahren, type Meldung,
  neuesSpiel, schaetzung, schiffBauen, siedlerNahrung, type Spielstand, vorspulen,
} from '../core/regeln';
import { t } from '../i18n/text';
import { type Ablage, alsDateiSichern, ausDateiLaden, laden, speichern } from '../speicher';
import { Karte, type OrtBild, type SchiffAnzeige } from './karte';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const TESTMODUS = new URLSearchParams(location.search).has('test');
const r = D.regeln;

let ablage: Ablage = laden() ?? { stand: neuesSpiel(D, Date.now()), echtZeit: Date.now(), gesehenBis: Date.now() };
ergaenzen(D, ablage.stand);
let tempo = 1;
let blattInhalt: (() => void) | null = null;
const karte = new Karte($<HTMLCanvasElement>('#karte'));
karte.orte = D.orte;

/** Welches Bildchen ein Ort auf der Karte bekommt. */
function ortsbild(id: string): OrtBild {
  const o = ort(D, id);
  if (o.art === 'heimat') return 'halle';
  if (o.art === 'nachbar') return 'nachbar';
  if (o.art === 'siedlung') return ablage.stand.siedlungen[id] ? 'siedlung' : 'land';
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
  return t('zeit.std', { h: Math.floor(min / 60), m: min % 60 });
}

// ---------- Texte ----------

function meldungText(m: Meldung): string {
  const name = (id: string) => ort(D, id).name;
  switch (m.art) {
    case 'sieg': return t('meldung.sieg', { schiff: m.schiff, ziel: name(m.ziel), verluste: m.verluste, ...m.beute });
    case 'knapp': return t('meldung.knapp', { schiff: m.schiff, ziel: name(m.ziel), verluste: m.verluste, ueberlebende: m.ueberlebende });
    case 'totalverlust': return t('meldung.totalverlust', { schiff: m.schiff, ziel: name(m.ziel), mannschaft: m.mannschaft });
    case 'handel': return t('meldung.handel', { schiff: m.schiff, ziel: name(m.ziel), eisen: m.eisen, silber: m.silber });
    case 'handelAbgelehnt': return t('meldung.handelAbgelehnt', { schiff: m.schiff, ziel: name(m.ziel), silber: m.silber });
    case 'kundschaft': return t('meldung.kundschaft', { schiff: m.schiff, ziel: name(m.ziel), wert: t('schaetzung.' + m.schaetzung) });
    case 'heimkehr': return t('meldung.heimkehr', { schiff: m.schiff, mannschaft: m.mannschaft });
    case 'schiffFertig': return t('meldung.schiffFertig', { schiff: m.schiff });
    case 'siedlung': return t(m.neu ? 'meldung.siedlungNeu' : 'meldung.siedlungMehr', { schiff: m.schiff, ziel: name(m.ziel), siedler: m.siedler });
  }
}

function uhrzeit(ms: number): string {
  return new Date(ms).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

// ---------- Leiste oben und Schiffe unten ----------

function leisteZeichnen(st: Spielstand): void {
  const werte: [string, number][] = [
    ['res.leute', st.leute], ['res.krieger', st.krieger], ['res.nahrung', st.nahrung], ['res.eisen', st.eisen], ['res.silber', st.silber], ['res.ruhm', st.ruhm],
  ];
  $('#leiste').innerHTML = werte.map(([k, v]) => `<div><small>${t(k)}</small><b>${Math.floor(v)}</b></div>`).join('');
}

function schiffeZeichnen(st: Spielstand): void {
  const zeilen = st.schiffe.map((s) => {
    let text = t('schiff.daheim');
    if (s.zustand === 'hinfahrt' && s.auftrag) text = t('schiff.hinfahrt', { ziel: ort(D, s.auftrag.ziel).name, zeit: dauerText(s.auftrag.ankunft - st.jetzt) });
    if (s.zustand === 'heimfahrt') text = t('schiff.heimfahrt', { zeit: dauerText(s.heimkehr - st.jetzt) });
    if (s.zustand === 'imBau') text = t('schiff.imBau', { zeit: dauerText(s.bauFertig - st.jetzt) });
    const mann = s.mannschaft ? ` · ${s.mannschaft} ${t('res.krieger')}` : '';
    return `<div class="schiff ${s.zustand}"><b>${s.name}</b> ${text}${mann}</div>`;
  });
  $('#schiffe').innerHTML = zeilen.join('') || `<div class="schiff">${t('schiff.keine')}</div>`;

  const anzeigen: SchiffAnzeige[] = [];
  for (const s of st.schiffe) {
    if (!s.auftrag || (s.zustand !== 'hinfahrt' && s.zustand !== 'heimfahrt')) continue;
    const w = weg(D, s.auftrag.ziel);
    const anteil = s.zustand === 'hinfahrt'
      ? (st.jetzt - s.auftrag.abfahrt) / s.auftrag.dauer
      : 1 - (st.jetzt - s.auftrag.ankunft) / s.auftrag.dauer;
    const heim = s.zustand === 'heimfahrt';
    anzeigen.push({ lage: punktAufWeg(w, anteil), vor: punktAufWeg(w, anteil + (heim ? -0.01 : 0.01)), weg: w, heim });
  }
  karte.schiffe = anzeigen;
  for (const o of D.orte) karte.bilder[o.id] = ortsbild(o.id);
}

// ---------- Blatt (Fenster unten) ----------

function blattOeffnen(html: string, neuZeichnen: () => void): void {
  $('#blatt-inhalt').innerHTML = html;
  $('#blatt').hidden = false;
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
  return true;
}

function schiffWahl(st: Spielstand): string {
  const da = st.schiffe.filter((s) => s.zustand === 'daheim');
  if (!da.length) return `<p class="hinweis">${t('ort.keinSchiffDa')}</p>`;
  if (da.length === 1) return `<input type="hidden" id="wahl-schiff" value="${da[0].id}"><p>${t('ort.schiff')}: <b>${da[0].name}</b></p>`;
  return `<label>${t('ort.schiff')} <select id="wahl-schiff">${da.map((s) => `<option value="${s.id}">${s.name}</option>`).join('')}</select></label>`;
}

function mannschaftWahl(st: Spielstand, vorschlag: number, min: number): string {
  const max = Math.min(r.schiff.mannschaftHoechstens, Math.floor(st.krieger));
  const wert = Math.max(Math.min(vorschlag, max), Math.min(min, max));
  return `<label>${t('ort.mannschaft')}: <b id="mann-zahl">${wert}</b>
    <input type="range" id="wahl-mann" min="${Math.min(min, max)}" max="${Math.max(max, 0)}" value="${wert}"></label>`;
}

function verbindeRegler(id: string, anzeigeId: string, extra?: (v: number) => void): void {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  el.addEventListener('input', () => { $(`#${anzeigeId}`).textContent = el.value; extra?.(Number(el.value)); });
}

const gewaehlt: Record<string, Absicht> = {};

function zeigeOrt(id: string): void {
  const st = ablage.stand;
  const o = ort(D, id);
  const da = st.schiffe.some((s) => s.zustand === 'daheim');
  if (o.art === 'siedlung') { zeigeSiedlung(id); return; }
  const absichten = absichtenFuer(D, id);
  const absicht = absichten.includes(gewaehlt[id]) ? gewaehlt[id] : absichten[0];
  const beute = aktuelleBeute(D, st, id);
  const wissen = schaetzung(st, id);
  const alter = wissen.schaetzung !== 'unbekannt' && wissen.alterMs > 3_600_000 ? ` <small>(${t('ort.wissenAlt', { zeit: dauerText(wissen.alterMs) })})</small>` : '';
  const kampf = o.art === 'ort'
    ? `${t('ort.schaetzung', { wert: `<b>${t('schaetzung.' + wissen.schaetzung)}</b>` })}${alter}<br>
    ${beute >= 1 ? t('ort.beuteVoll') : t('ort.beuteErholt', { wert: Math.floor(beute * 100) })}<br>`
    : '';
  let html = `<h2>${o.name}</h2>
    <p>${o.bekannt ? t(o.bekannt) + '<br>' : ''}${kampf}
    ${o.handel ? t('ort.handelPreis', { preis: o.handel }) + '<br>' : ''}
    ${t('ort.fahrzeit', { zeit: dauerText(fahrtDauer(D, st, id)) })}</p>
    ${absichten.length > 1 ? '' : '<!--'}<div class="wahl">${absichten.map((a) => `<button data-a="${a}" class="${a === absicht ? 'an' : ''}">${t('absicht.' + a)}</button>`).join('')}</div>${absichten.length > 1 ? '' : '-->'}
    <p class="hinweis">${t('absicht.' + absicht + '.text', { ladung: r.schiff.ladung, tage: r.pluendern.handelsSperreTage })}</p>`;
  const sperre = absicht === 'handel' ? kannHandeln(D, st, id) : null;
  if (sperre) {
    html += `<p class="fehler">${t(sperre)}</p>`;
  } else {
    html += schiffWahl(st);
    if (da && absicht === 'handel') {
      const maxSilber = Math.floor(st.silber);
      const vorschlag = Math.min(maxSilber, 150);
      html += `<label>${t('ort.silberEinsatz')}: <b id="silber-zahl">${vorschlag}</b>
        <input type="range" id="wahl-silber" min="0" max="${maxSilber}" step="1" value="${vorschlag}"></label>
        <p id="eisen-erwartet">${t('ort.eisenErwartet', { wert: Math.floor(vorschlag / o.handel!) })}</p>`;
    }
    if (da) {
      const vorschlag = absicht === 'ueberfall' ? r.schiff.mannschaftHoechstens : absicht === 'handel' ? 10 : r.kundschaft.mannschaftMindestens;
      const min = absicht === 'kundschaft' ? r.kundschaft.mannschaftMindestens : r.schiff.mannschaftMindestens;
      html += mannschaftWahl(st, vorschlag, min) + `<button id="los" class="haupt">${t('knopf.' + absicht)}</button>`;
    }
    html += `<p class="fehler"></p>`;
  }
  blattOeffnen(html, () => zeigeOrt(id));
  document.querySelectorAll<HTMLButtonElement>('#blatt .wahl button').forEach((b) => b.addEventListener('click', () => {
    gewaehlt[id] = b.dataset.a as Absicht;
    zeigeOrt(id);
  }));
  verbindeRegler('wahl-mann', 'mann-zahl');
  verbindeRegler('wahl-silber', 'silber-zahl', (v) => {
    $('#eisen-erwartet').textContent = t('ort.eisenErwartet', { wert: Math.floor(v / o.handel!) });
  });
  document.getElementById('los')?.addEventListener('click', () => {
    const schiff = Number(($('#wahl-schiff') as HTMLInputElement).value);
    const mann = Number(($('#wahl-mann') as HTMLInputElement).value);
    const silber = absicht === 'handel' ? Number(($('#wahl-silber') as HTMLInputElement).value) : 0;
    if (fehlerZeigen(losfahren(D, ablage.stand, schiff, id, absicht, mann, silber))) return;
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
  const maxSiedler = Math.max(0, Math.min(sr.siedlerProSchiff, frei, Math.floor(st.leute), Math.floor(st.nahrung / sr.nahrungProSiedler)));
  const min = sd ? 1 : (o.mindestSiedler ?? 1);
  const vorschlag = Math.min(maxSiedler, Math.max(min, 20));
  let html = `<h2>${o.name}</h2>
    <p>${o.bekannt ? t(o.bekannt) + '<br>' : ''}
    ${sd ? t('siedlung.stand', { leute: Math.floor(sd.leute), platz: o.platz ?? 0 }) : t('siedlung.frei', { platz: o.platz ?? 0, min: o.mindestSiedler ?? 1 })}<br>
    ${t('ort.fahrzeit', { zeit: dauerText(fahrtDauer(D, st, id)) })}</p>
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
  verbindeRegler('wahl-mann', 'mann-zahl');
  verbindeRegler('wahl-siedler', 'siedler-zahl', (v) => { $('#siedler-nahrung').textContent = t('siedlung.nahrung', { wert: siedlerNahrung(D, v) }); });
  document.getElementById('los')?.addEventListener('click', () => {
    const schiff = Number(($('#wahl-schiff') as HTMLInputElement).value);
    const mann = Number(($('#wahl-mann') as HTMLInputElement).value);
    const siedler = Number(($('#wahl-siedler') as HTMLInputElement).value);
    if (fehlerZeigen(losfahren(D, ablage.stand, schiff, id, 'siedeln', mann, 0, siedler))) return;
    blattSchliessen();
    aktualisieren();
  });
}

function zeigeLejre(): void {
  const st = ablage.stand;
  const w = r.wirtschaft, k = r.schiff.kosten;
  const nahrung = st.leute * w.nahrungProBauerProStunde - (st.leute + st.krieger + st.schiffe.reduce((a, s) => a + s.mannschaft, 0)) * w.nahrungVerbrauchProKopfProStunde;
  const eisen = (w.grundEisenProStunde * D.volk.eigenesEisen) / 100;
  const leute = (w.grundwachstumLeuteProStunde * D.volk.bevoelkerungswachstum) / 100;
  const siedlungsLeute = Object.values(st.siedlungen).reduce((a, s) => a + s.leute, 0);
  const steuer = (st.leute + st.krieger + st.schiffe.reduce((a, s) => a + s.mannschaft, 0) + siedlungsLeute) * w.steuerSilberProKopfProStunde;
  const siedlungen = Object.entries(st.siedlungen).map(([id, s]) => `${ort(D, id).name}: ${Math.floor(s.leute)}`).join(', ');
  const maxAus = Math.max(0, Math.min(Math.floor(st.leute), Math.floor(st.eisen / w.eisenProKrieger)));
  const bauGrund = kannSchiffBauen(D, st);
  const html = `<h2>Lejre</h2>
    <p>${t('ort.heimat')} ${t('lejre.wirtschaft')}<br>
    <small>${t('lejre.zuwachs', { nahrung: nahrung.toFixed(1), eisen: eisen.toFixed(1), leute: leute.toFixed(1), silber: steuer.toFixed(1) })}</small>
    ${siedlungen ? `<br><small>${t('lejre.siedlungen', { liste: siedlungen })}</small>` : ''}
    <br><small>${t('lejre.ruhm', { ruhm: Math.floor(st.ruhm), krieger: ((st.ruhm * r.ruhm.kriegerProRuhmProTag)).toFixed(1) })}</small></p>
    <h3>${t('lejre.ausruesten')}</h3>
    <p>${t('lejre.ausruestenText', { eisen: w.eisenProKrieger })}</p>
    <label>Anzahl: <b id="aus-zahl">${Math.min(maxAus, 5)}</b>
      <input type="range" id="wahl-aus" min="0" max="${maxAus}" value="${Math.min(maxAus, 5)}"></label>
    <button id="ausruesten" ${maxAus ? '' : 'disabled'}>${t('knopf.ausruesten')}</button>
    <h3>${t('lejre.schiffBauen')}</h3>
    <p>${t('lejre.schiffText', { silber: k.silber, eisen: k.eisen, leute: k.leute, stunden: r.schiff.bauzeitStunden })}</p>
    <button id="bauen" class="haupt" ${bauGrund ? 'disabled' : ''}>${t('knopf.schiffBauen')}</button>
    ${bauGrund ? `<p class="hinweis">${t(bauGrund)}</p>` : ''}
    <p class="fehler"></p>`;
  blattOeffnen(html, zeigeLejre);
  verbindeRegler('wahl-aus', 'aus-zahl');
  $('#ausruesten').addEventListener('click', () => {
    if (fehlerZeigen(kriegerAusruesten(D, ablage.stand, Number(($('#wahl-aus') as HTMLInputElement).value)))) return;
    aktualisieren(); zeigeLejre();
  });
  $('#bauen').addEventListener('click', () => {
    if (fehlerZeigen(schiffBauen(D, ablage.stand))) return;
    aktualisieren(); zeigeLejre();
  });
}

function zeigeBericht(meldungen: Meldung[], titel: string, zusatz = ''): void {
  const liste = meldungen.length
    ? `<ul>${[...meldungen].reverse().map((m) => `<li><small>${uhrzeit(m.zeit)}</small> ${meldungText(m)}</li>`).join('')}</ul>`
    : `<p>${t('bericht.leer')}</p>`;
  const html = `<h2>${titel}</h2>${zusatz ? `<p>${zusatz}</p>` : ''}${liste}
    <hr><button id="neu" class="klein">${t('knopf.neuesSpiel')}</button>
    <p class="quelle">${t('quelle')}</p>`;
  blattOeffnen(html, () => {});
  $('#neu').addEventListener('click', () => {
    if (!confirm(t('frage.neuesSpiel'))) return;
    ablage = { stand: neuesSpiel(D, Date.now()), echtZeit: Date.now(), gesehenBis: Date.now() };
    speichern(ablage); blattSchliessen(); aktualisieren();
  });
}

// ---------- Ablauf ----------

let letztesSpeichern = 0;
function aktualisieren(): void {
  const st = ablage.stand;
  leisteZeichnen(st);
  schiffeZeichnen(st);
  karte.zeichnen();
  if (Date.now() - letztesSpeichern > 3000) { speichern(ablage); letztesSpeichern = Date.now(); }
}

function takt(): void {
  const vorher = ablage.echtZeit;
  nachrechnen(Date.now());
  const weg = Date.now() - vorher;
  const ungesehen = ablage.stand.meldungen.filter((m) => m.zeit > ablage.gesehenBis);
  if (ungesehen.length) {
    if (weg > 60_000 || ungesehen.length > 3) {
      zeigeBericht(ungesehen, t('bericht.titel'), weg > 60_000 ? t('bericht.weg', { zeit: dauerText(weg) }) : '');
    } else {
      hinweis(ungesehen.map(meldungText).join(' '));
      if (blattInhalt && !document.querySelector('#blatt input:focus, #blatt input:active')) blattInhalt();
    }
  }
  ablage.gesehenBis = ablage.stand.jetzt;
  aktualisieren();
}

let hinweisZeit = 0;
function hinweis(text: string): void {
  const h = $('#hinweis');
  h.textContent = text;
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
  $('#knopf-lejre').addEventListener('click', zeigeLejre);
  $('#knopf-bericht').addEventListener('click', () => zeigeBericht(ablage.stand.meldungen.slice(-20), t('bericht.alle')));
  $('#knopf-sichern').addEventListener('click', () => { speichern(ablage); alsDateiSichern(ablage); hinweis(t('gesichert')); });
  $('#knopf-laden').addEventListener('click', () => $<HTMLInputElement>('#datei').click());
  $<HTMLInputElement>('#datei').addEventListener('change', async (e) => {
    const datei = (e.target as HTMLInputElement).files?.[0];
    if (!datei) return;
    const neu = await ausDateiLaden(datei);
    if (!neu) { hinweis(t('fehler.dateiKaputt')); return; }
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
  }

  // Beim Öffnen nachrechnen, was in der Zwischenzeit passiert ist.
  const wegMs = Date.now() - ablage.echtZeit;
  nachrechnen(Date.now());
  const ungesehen = ablage.stand.meldungen.filter((m) => m.zeit > ablage.gesehenBis);
  if (ungesehen.length) zeigeBericht(ungesehen, t('bericht.titel'), wegMs > 60_000 ? t('bericht.weg', { zeit: dauerText(wegMs) }) : '');
  ablage.gesehenBis = ablage.stand.jetzt;
  speichern(ablage);
  aktualisieren();
  karte.startansicht();
  if (ablage.stand.fahrten === 0) hinweis(t('start.hinweis'));

  setInterval(takt, 500);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { nachrechnen(Date.now()); speichern(ablage); } else takt();
  });
  window.addEventListener('pagehide', () => { nachrechnen(Date.now()); speichern(ablage); });
}

start();
