import { describe, expect, it, vi } from 'vitest';
// Diese Prüfungen gelten ohne Ereignisse (die prüft tests/ereignisse.test.ts)
vi.mock('../src/core/schalter', async (echt) => {
  const s = await echt<typeof import('../src/core/schalter')>();
  return { ...s, an: (n: string) => n !== 'ereignisse' && s.an(n) };
});
import { DATEN as D, datenFuer, ort, VOELKER, weg } from '../src/core/daten';
import {
  absichtenFuer, aktuelleBeute, beherrschteLaender, fahrtDauer, kannHandeln, kriegerAusruesten, losfahren, neuesSpiel, schaetzung, schiffBauen,
  type Spielstand, verteidigung, vorspulen,
} from '../src/core/regeln';

const START = Date.UTC(2026, 11, 16, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;
const kopie = (s: Spielstand): Spielstand => JSON.parse(JSON.stringify(s));

describe('Zeit und Fahrten', () => {
  it('die allererste Fahrt nach Reric dauert höchstens 5 Minuten, die zweite normal', () => {
    const st = neuesSpiel(D, START, 1);
    expect(fahrtDauer(D, st, 'reric')).toBeLessThanOrEqual(5 * MIN);
    expect(losfahren(D, st, 1, 'reric', 'ueberfall', 30)).toBeNull();
    vorspulen(D, st, START + 10 * MIN);
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(st.silber).toBeGreaterThan(D.volk.start.silber);
    expect(fahrtDauer(D, st, 'reric')).toBeGreaterThan(30 * MIN);
  });

  it('eine Fahrt nach Lindisfarne dauert etwa 4 Stunden', () => {
    const st = neuesSpiel(D, START, 1);
    const h = fahrtDauer(D, st, 'lindisfarne') / STD;
    expect(h).toBeGreaterThan(3.5);
    expect(h).toBeLessThan(5);
  });
});

describe('Nachrechnen der Abwesenheit', () => {
  it('ein großer Sprung ergibt dasselbe wie viele kleine Schritte', () => {
    const a = neuesSpiel(D, START, 42);
    losfahren(D, a, 1, 'lindisfarne', 'ueberfall', 30);
    const b = kopie(a);
    vorspulen(D, a, START + 3 * TAG);
    for (let t = START; t <= START + 3 * TAG; t += 7 * MIN + 13_000) vorspulen(D, b, t);
    vorspulen(D, b, START + 3 * TAG);
    for (const k of ['leute', 'krieger', 'nahrung', 'eisen', 'silber'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
    // Saga-Taten werden beim Nachsehen bemerkt, ihr Zeitpunkt hängt davon ab; der Rest muss gleich sein
    const ohneSaga = (x: Spielstand) => x.meldungen.filter((m) => m.art !== 'saga');
    expect(ohneSaga(b)).toEqual(ohneSaga(a));
    expect(b.saga).toEqual(a.saga);
    expect(b.schiffe).toEqual(a.schiffe);
  });

  it('Fahrt losschicken, Stunden später öffnen: Schiff ist mit Beute zurück', () => {
    const st = neuesSpiel(D, START, 7);
    losfahren(D, st, 1, 'reric', 'ueberfall', 30);
    vorspulen(D, st, START + 10 * MIN);
    expect(losfahren(D, st, 1, 'jarrow', 'ueberfall', 25)).toBeNull();
    const silberVorher = st.silber;
    const neu = vorspulen(D, st, START + 12 * STD);
    expect(neu.map((m) => m.art)).toEqual(['sieg', 'heimkehr']);
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(st.silber).toBeGreaterThan(silberVorher + 100);
  });
});

describe('Plündern', () => {
  it('ein geplündertes Ziel ist leer und erholt sich in etwa 10 Tagen', () => {
    const st = neuesSpiel(D, START, 3);
    losfahren(D, st, 1, 'reric', 'ueberfall', 30);
    vorspulen(D, st, START + 6 * MIN);
    expect(aktuelleBeute(D, st, 'reric')).toBeLessThan(0.05);
    expect(aktuelleBeute(D, st, 'reric', st.jetzt + 5 * TAG)).toBeCloseTo(0.5, 1);
    expect(aktuelleBeute(D, st, 'reric', st.jetzt + 10 * TAG)).toBe(1);
  });

  it('jeder Überfall macht wachsamer, das fällt langsam wieder ab', () => {
    const st = neuesSpiel(D, START, 3);
    const vorher = verteidigung(D, st, 'reric');
    losfahren(D, st, 1, 'reric', 'ueberfall', 30);
    vorspulen(D, st, START + 6 * MIN);
    expect(verteidigung(D, st, 'reric')).toBeGreaterThan(vorher);
    expect(verteidigung(D, st, 'reric', st.jetzt + 30 * TAG)).toBeCloseTo(vorher, 5);
  });

  it('Verteidigung ist unbekannt, bis man kundschaftet; das Wissen veraltet', () => {
    const st = neuesSpiel(D, START, 3);
    st.fahrten = 1;
    expect(schaetzung(st, 'hamburg').schaetzung).toBe('unbekannt');
    expect(losfahren(D, st, 1, 'hamburg', 'kundschaft', 3)).toBeNull();
    vorspulen(D, st, START + 2 * TAG);
    expect(st.meldungen.map((m) => m.art).filter((a) => a !== 'rivale')).toEqual(['kundschaft', 'heimkehr', 'saga']);
    expect(st.krieger).toBe(30);
    expect(schaetzung(st, 'hamburg').schaetzung).toBe('mittel');
    expect(schaetzung(st, 'hamburg').alterMs).toBeGreaterThan(TAG);
  });

  it('nach einem Überfall handelt der Ort 10 Tage nicht', () => {
    const st = neuesSpiel(D, START, 3);
    losfahren(D, st, 1, 'reric', 'ueberfall', 30);
    vorspulen(D, st, START + 20 * MIN);
    expect(kannHandeln(D, st, 'reric')).toBe('fehler.handelGesperrt');
    expect(losfahren(D, st, 1, 'reric', 'handel', 10, 50)).toBe('fehler.handelGesperrt');
    vorspulen(D, st, START + 11 * TAG);
    expect(kannHandeln(D, st, 'reric')).toBeNull();
    expect(kannHandeln(D, st, 'lindisfarne')).toBe('fehler.keinMarkt');
  });

  it('das Schiff fasst 800 Teile, zuerst Silber, dann Eisen, dann Nahrung', () => {
    const D2 = { ...D, orte: D.orte.map((o) => (o.id === 'dorestad' ? { ...o, verteidigung: 10, beute: { ...o.beute!, silber: 1000 } } : o)) };
    const st = neuesSpiel(D2, START, 3);
    st.fahrten = 1; st.krieger = 40;
    expect(losfahren(D2, st, 1, 'dorestad', 'ueberfall', 40)).toBeNull();
    vorspulen(D2, st, START + 5 * STD);
    const sieg = st.meldungen.find((m) => m.art === 'sieg');
    expect(sieg && sieg.art === 'sieg' && sieg.beute).toEqual({ silber: 800, eisen: 0, nahrung: 0 });
  });

  it('weit unterlegen: alle Männer und das Schiff sind verloren, Lejre bleibt', () => {
    const st = neuesSpiel(D, START, 5);
    losfahren(D, st, 1, 'dorestad', 'ueberfall', 10);
    vorspulen(D, st, START + TAG);
    expect(st.schiffe.length).toBe(0);
    expect(st.meldungen.some((m) => m.art === 'totalverlust')).toBe(true);
    expect(st.krieger).toBe(20);
  });

  it('knapp verloren: ein Teil kommt ohne Beute heim', () => {
    const st = neuesSpiel(D, START, 5);
    st.ziele.hamburg.wachsamkeit = 0.25; // Abwehr 30
    losfahren(D, st, 1, 'hamburg', 'ueberfall', 25);
    vorspulen(D, st, START + 2 * TAG);
    const knapp = st.meldungen.find((m) => m.art === 'knapp');
    expect(knapp).toBeDefined();
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(st.krieger).toBeGreaterThan(5);
    expect(st.krieger).toBeLessThan(30);
  });
});

describe('Steuern', () => {
  it('jeder Einwohner zahlt Silber, mehr Leute bringen mehr', () => {
    const st = neuesSpiel(D, START, 1);
    const vorher = st.silber;
    vorspulen(D, st, START + 24 * STD);
    // 70 Leute am Anfang, 0,03 Silber pro Kopf und Stunde: mindestens 50 Silber am Tag
    expect(st.silber - vorher).toBeGreaterThan(50);
  });
});

describe('Handel und Schiffbau', () => {
  it('in Haithabu wird Silber gegen Eisen getauscht', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    const eisen = st.eisen;
    expect(losfahren(D, st, 1, 'haithabu', 'handel', 10, 90)).toBeNull();
    expect(st.silber).toBe(30);
    vorspulen(D, st, START + 5 * STD);
    expect(st.eisen - eisen).toBeGreaterThanOrEqual(30);
  });

  it('das zweite Schiff kostet 300 Silber, 50 Eisen, 30 Leute und braucht 6 Stunden', () => {
    const st = neuesSpiel(D, START, 1);
    st.silber = 400; st.eisen = 60;
    expect(schiffBauen(D, st)).toBeNull();
    expect(st.silber).toBe(100);
    expect(st.leute).toBe(10);
    vorspulen(D, st, START + 5 * STD);
    expect(st.schiffe[1].zustand).toBe('imBau');
    vorspulen(D, st, START + 6 * STD);
    expect(st.schiffe[1].zustand).toBe('daheim');
    expect(st.krieger).toBe(60);
    // Höchstens vier Schiffe
    st.schiffe.push({ ...st.schiffe[1], id: 3 }, { ...st.schiffe[1], id: 4 });
    st.silber = 400; st.eisen = 60; st.leute = 40;
    expect(schiffBauen(D, st)).toBe('fehler.genugSchiffe');
  });

  it('zwei Schiffe als Flotte: doppelt so viele Männer und doppelte Ladung', () => {
    // Dorestad mit 1000 Silber: ein Schiff fasst 800, zwei fassen alles
    const D2 = { ...D, orte: D.orte.map((o) => (o.id === 'dorestad' ? { ...o, beute: { ...o.beute!, silber: 1000 } } : o)) };
    const st = neuesSpiel(D2, START, 1);
    st.fahrten = 1; st.krieger = 80;
    st.schiffe.push({ ...st.schiffe[0], id: 2, name: 'Seewolf' });
    expect(losfahren(D2, st, 1, 'dorestad', 'ueberfall', 80, 0, 0, { begleiter: [2] })).toBeNull();
    expect(st.schiffe[1].zustand).toBe('verband');
    vorspulen(D2, st, START + 4 * TAG);
    const sieg = st.meldungen.find((m) => m.art === 'sieg');
    expect(sieg && sieg.art === 'sieg' && sieg.beute.silber).toBe(1000);
    expect(st.schiffe.every((s) => s.zustand === 'daheim')).toBe(true);
  });

  it('Krieger ausrüsten kostet Eisen, Dänen zahlen mehr (3 statt 2 pro Mann)', () => {
    const st = neuesSpiel(D, START, 1);
    st.eisen = 15;
    expect(kriegerAusruesten(D, st, 5)).toBeNull();
    expect(st.eisen).toBe(0);
    expect(kriegerAusruesten(D, st, 1)).toBe('fehler.zuWenigEisen');
  });
});

describe('Wirtschaft', () => {
  it('Leute wachsen von selbst, aber nicht über die Grenze', () => {
    const st = neuesSpiel(D, START, 1);
    vorspulen(D, st, START + 30 * TAG);
    expect(st.leute + st.krieger).toBeLessThanOrEqual(D.regeln.wirtschaft.hoechstensLeute + 1e-9);
    expect(st.leute).toBeGreaterThan(D.volk.start.leute);
    expect(st.nahrung).toBeGreaterThanOrEqual(0);
  });
});

describe('Große Karte, Nachbarn und Siedlungen', () => {
  it('jeder Ort auf der Karte hat einen Seeweg von Lejre', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    for (const o of D.orte) if (o.art !== 'heimat') expect(fahrtDauer(D, st, o.id)).toBeGreaterThan(0);
  });

  it('Kaupang und Birka kann man nicht überfallen, nur dort handeln', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    expect(losfahren(D, st, 1, 'birka', 'ueberfall', 30)).toBe('fehler.nachbarFriedlich');
    expect(losfahren(D, st, 1, 'kaupang', 'handel', 10, 50)).toBeNull();
  });

  it('Siedler gründen auf den Färöern eine Siedlung, die wächst und liefert', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    expect(losfahren(D, st, 1, 'faeroeer', 'siedeln', 5, 0, 10)).toBe('fehler.zuWenigSiedler');
    const nahrung = st.nahrung, leute = st.leute;
    expect(losfahren(D, st, 1, 'faeroeer', 'siedeln', 5, 0, 20)).toBeNull();
    expect(st.leute).toBe(leute - 20);
    expect(st.nahrung).toBe(nahrung - 100);
    vorspulen(D, st, START + 2 * TAG);
    expect(st.siedlungen.faeroeer.leute).toBeGreaterThan(20);
    expect(st.siedlungen.faeroeer.leute).toBeLessThanOrEqual(50);
    expect(st.meldungen.some((m) => m.art === 'siedlung' && m.neu)).toBe(true);
  });

  it('mit Siedlung ergibt ein großer Sprung dasselbe wie viele kleine Schritte', () => {
    const a = neuesSpiel(D, START, 3);
    a.fahrten = 1;
    losfahren(D, a, 1, 'reykjavik', 'siedeln', 5, 0, 40);
    a.nahrung += 300; // genug Vorrat, damit Lejre nicht hungert
    const b = kopie(a);
    vorspulen(D, a, START + 6 * TAG);
    for (let t = START; t <= START + 6 * TAG; t += 11 * MIN + 7_000) vorspulen(D, b, t);
    vorspulen(D, b, START + 6 * TAG);
    for (const k of ['leute', 'krieger', 'nahrung', 'eisen', 'silber'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
    expect(b.siedlungen.reykjavik.leute).toBeCloseTo(a.siedlungen.reykjavik.leute, 3);
  });
});

describe('Ruhm', () => {
  it('ein Sieg bringt Ruhm, Ruhm bringt freiwillige Krieger und verblasst', () => {
    const st = neuesSpiel(D, START, 5);
    expect(losfahren(D, st, 1, 'reric', 'ueberfall', 30)).toBeNull();
    vorspulen(D, st, START + 4 * MIN);
    expect(st.ruhm).toBe(0);
    vorspulen(D, st, START + 6 * MIN);
    const ruhm = st.ruhm;
    expect(ruhm).toBeGreaterThan(2);
    const krieger = st.krieger;
    vorspulen(D, st, START + 10 * TAG);
    expect(st.ruhm).toBeLessThan(ruhm);
    expect(st.krieger).toBeGreaterThan(krieger + 2);
  });
});

describe('Waren und Lager', () => {
  it('Pelze in Birka kaufen, ins Lager bringen und in Dorestad teurer verkaufen', () => {
    const st = neuesSpiel(D, START, 9);
    st.fahrten = 1; st.silber = 500;
    expect(losfahren(D, st, 1, 'birka', 'handel', 10, 300, 0, { kaufen: 'pelze' })).toBeNull();
    vorspulen(D, st, START + 3 * TAG);
    const pelze = st.lager.pelze;
    expect(pelze).toBeGreaterThan(50);
    const silber = st.silber;
    expect(losfahren(D, st, 1, 'dorestad', 'handel', 10, 0, 0, { verkaufen: { pelze }, kaufen: null })).toBeNull();
    expect(st.lager.pelze).toBeUndefined();
    vorspulen(D, st, START + 8 * TAG);
    expect(st.silber - silber).toBeGreaterThan(300 * 1.3);
  });

  it('wer viel auf einmal verkauft, bekommt pro Teil weniger', async () => {
    const { verkaufen } = await import('../src/core/handel');
    const wenig = verkaufen(D, {}, 'dorestad', 'pelze', 10, START) / 10;
    const viel = verkaufen(D, {}, 'dorestad', 'pelze', 500, START) / 500;
    expect(viel).toBeLessThan(wenig);
  });

  it('Überfälle bringen auch Waren, Schwerter rüsten Krieger ohne Eisen aus', () => {
    const st = neuesSpiel(D, START, 2);
    st.fahrten = 1;
    st.lager.schwerter = 5;
    const eisen = st.eisen;
    expect(kriegerAusruesten(D, st, 5, true)).toBeNull();
    expect(st.eisen).toBe(eisen);
    expect(st.lager.schwerter).toBeUndefined();
  });
});

describe('Orte einnehmen', () => {
  it('Hamburg einnehmen: Garnison bleibt, Ort liefert, wird angegriffen', async () => {
    const { mindestGarnison } = await import('../src/core/regeln');
    const st = neuesSpiel(D, START, 4);
    st.fahrten = 1; st.krieger = 60; st.silber = 1000;
    const g = mindestGarnison(D, 'hamburg');
    expect(losfahren(D, st, 1, 'hamburg', 'erobern', 40, 0, 0, { garnison: g })).toBeNull();
    vorspulen(D, st, START + 12 * STD);
    expect(st.besitz.hamburg?.garnison).toBe(g);
    expect(st.meldungen.some((m) => m.art === 'eingenommen')).toBe(true);
    vorspulen(D, st, START + 20 * TAG);
    expect(st.meldungen.some((m) => m.art === 'angriff')).toBe(true);
    expect(st.meldungen.some((m) => m.art === 'warnung')).toBe(true);
  });

  it('mit eingenommenem Ort ergibt ein großer Sprung dasselbe wie viele kleine Schritte', async () => {
    const { mindestGarnison } = await import('../src/core/regeln');
    const a = neuesSpiel(D, START, 11);
    a.fahrten = 1; a.krieger = 60; a.silber = 1000; a.nahrung = 1000;
    losfahren(D, a, 1, 'hamburg', 'erobern', 40, 0, 0, { garnison: mindestGarnison(D, 'hamburg') + 4 });
    const b = kopie(a);
    vorspulen(D, a, START + 15 * TAG);
    for (let t = START; t <= START + 15 * TAG; t += 13 * MIN + 3_000) vorspulen(D, b, t);
    vorspulen(D, b, START + 15 * TAG);
    // An der Grenze von 400 Leuten kann sich die Aufteilung Leute/Krieger leicht verschieben, die Summe nicht
    expect(b.leute + b.krieger).toBeCloseTo(a.leute + a.krieger, 3);
    for (const k of ['nahrung', 'eisen', 'silber'] as const) expect(b[k]).toBeCloseTo(a[k], 2);
    // Saga-Taten werden beim Nachsehen bemerkt, ihr Zeitpunkt hängt davon ab; der Rest muss gleich sein
    const ohneSaga = (x: Spielstand) => x.meldungen.filter((m) => m.art !== 'saga');
    expect(ohneSaga(b)).toEqual(ohneSaga(a));
    expect(b.saga).toEqual(a.saga);
  });
});

describe('Norweger und Schweden', () => {
  it('jedes Volk hat Wege zu allen Orten, die anderen Sitze sind Handelsplätze', () => {
    for (const v of VOELKER) {
      const d = datenFuer(v.id);
      expect(ort(d, v.heimat).art).toBe('heimat');
      for (const o of d.orte) if (o.id !== v.heimat) expect(weg(d, o.id).length).toBeGreaterThan(1);
      for (const w of VOELKER) if (w.id !== v.id) expect(ort(d, w.heimat).art).toBe('nachbar');
      const st = neuesSpiel(d, START, 1);
      expect(st.volk).toBe(v.id);
      expect(fahrtDauer(d, st, v.ersteFahrt)).toBeLessThanOrEqual(5 * 60_000);
    }
  });

  it('als Norweger kann man in Lejre handeln', () => {
    const d = datenFuer('norweger');
    expect(absichtenFuer(d, 'lejre', neuesSpiel(d, START, 1))).toEqual(['handel']);
  });
});

describe('Saga', () => {
  it('der erste Sieg wird belohnt, danach rücken neue Taten nach', () => {
    const st = neuesSpiel(D, START, 1);
    expect(losfahren(D, st, 1, 'reric', 'ueberfall', 30)).toBeNull();
    vorspulen(D, st, START + 2 * STD);
    const tat = st.meldungen.find((m) => m.art === 'saga');
    expect(tat && tat.art === 'saga' && tat.aufgabe).toBe('ersteBeute');
    expect(st.saga!.erledigt).toEqual(['ersteBeute']);
  });
});

describe('Die anderen Völker', () => {
  it('Norweger und Schweden plündern selbst, dort ist dann weniger Beute', () => {
    const st = neuesSpiel(D, START, 1);
    vorspulen(D, st, START + 10 * TAG);
    const raube = st.meldungen.filter((m) => m.art === 'rivale');
    expect(raube.length).toBeGreaterThanOrEqual(6);
    expect(new Set(raube.map((m) => m.art === 'rivale' && m.volk))).toEqual(new Set(['norweger', 'schweden']));
    const letzter = raube[raube.length - 1];
    if (letzter.art === 'rivale') expect(aktuelleBeute(D, st, letzter.ziel)).toBeLessThan(1);
  });
});

describe('Länder', () => {
  it('wer York hält, beherrscht Northumbrien, und die Stadt bringt mehr', () => {
    const st = neuesSpiel(D, START, 1);
    st.besitz.york = { garnison: 50, schwerpunkt: 'handel', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: START + 99 * TAG };
    expect(beherrschteLaender(st).map((l) => l.id)).toEqual(['northumbrien']);
    st.rivalen = {};
    const vorher = st.silber;
    vorspulen(D, st, START + STD);
    const ohne = neuesSpiel(D, START, 1); ohne.rivalen = {};
    vorspulen(D, ohne, START + STD);
    // (Steuer + Handel) Silber pro Stärke (4) und Stunde, mal 1,5, dazu Kopfsteuer der 50 Mann Garnison
    const sw = D.regeln.staedte;
    const erwartet = (sw.steuerSilberProStaerkeProStunde + sw.ertragProStaerkeProStunde.handel.silber) * 4 * 1.5 + 50 * D.regeln.wirtschaft.steuerSilberProKopfProStunde;
    expect(st.silber - vorher - (ohne.silber - 120)).toBeCloseTo(erwartet, 1);
  });
});
