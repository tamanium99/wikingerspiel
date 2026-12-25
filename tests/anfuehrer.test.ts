import { describe, expect, it, vi } from 'vitest';
import { DATEN as D } from '../src/core/daten';
import { ergaenzen, fahrtDauer, hoechstensSchiffe, losfahren, neuesSpiel, type Spielstand, vorspulen } from '../src/core/regeln';
import { type Anfuehrer, anfuehrerVon, anwerben, anwerbKosten, hoechstensAnfuehrer, stufe, wirkung } from '../src/core/anfuehrer';
import { titelPruefen, titelStufe, TITEL, wasFehlt } from '../src/core/titel';

// Schalter im Test einzeln abschaltbar
const aus = vi.hoisted(() => new Set<string>());
vi.mock('../src/core/schalter', () => ({ an: (n: string) => !aus.has(n) }));

const START = Date.UTC(2026, 11, 16, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;
const kopie = (s: Spielstand): Spielstand => JSON.parse(JSON.stringify(s));

function mitAnfuehrer(st: Spielstand, eigenschaft: Anfuehrer['eigenschaft'], erfahrung = 0): Anfuehrer {
  const a: Anfuehrer = { id: 900 + st.anfuehrer!.liste.length, name: 'Björn', beiname: 'kuehn', eigenschaft, erfahrung };
  st.anfuehrer!.liste.push(a);
  return a;
}

describe('Anführer', () => {
  it('ein neues Spiel hat drei Bewerber, bei gleichem Seed immer dieselben', () => {
    const a = neuesSpiel(D, START, 5), b = neuesSpiel(D, START, 5);
    expect(a.anfuehrer!.bewerber).toHaveLength(3);
    expect(a.anfuehrer!.bewerber).toEqual(b.anfuehrer!.bewerber);
    for (const x of a.anfuehrer!.bewerber) expect(x.name.length).toBeGreaterThan(1);
  });

  it('die Bewerber erneuern sich nach 3 Tagen, im Sprung genauso wie Schritt für Schritt', () => {
    const a = neuesSpiel(D, START, 5);
    const b = kopie(a);
    const vorher = a.anfuehrer!.bewerber.map((x) => x.id);
    vorspulen(D, a, START + 10 * TAG);
    for (let t = START; t <= START + 10 * TAG; t += 5 * STD + 7 * MIN) vorspulen(D, b, t);
    vorspulen(D, b, START + 10 * TAG);
    expect(a.anfuehrer!.bewerber.map((x) => x.id)).not.toEqual(vorher);
    expect(b.anfuehrer).toEqual(a.anfuehrer);
  });

  it('Anwerben kostet Silber, danach kommen neue Bewerber; höchstens so viele wie Schiffe', () => {
    const st = neuesSpiel(D, START, 5);
    st.silber = 5000;
    const b = st.anfuehrer!.bewerber[0];
    expect(anwerben(st, b.id)).toBeNull();
    expect(st.silber).toBe(5000 - anwerbKosten(b));
    expect(st.anfuehrer!.liste).toHaveLength(1);
    expect(st.anfuehrer!.bewerber.map((x) => x.id)).not.toContain(b.id);
    expect(hoechstensAnfuehrer(st)).toBe(1);
    expect(anwerben(st, st.anfuehrer!.bewerber[0].id)).toBe('fehler.genugAnfuehrer');
  });

  it('ein Seefahrer macht die Fahrt kürzer, auf Stufe 5 noch mehr', () => {
    const st = neuesSpiel(D, START, 5);
    st.fahrten = 1;
    const a = mitAnfuehrer(st, 'seefahrer');
    const ohne = fahrtDauer(D, st, 'lindisfarne');
    const mit = fahrtDauer(D, st, 'lindisfarne', a.id);
    expect(mit).toBeLessThan(ohne);
    a.erfahrung = 100;
    expect(stufe(a)).toBe(5);
    expect(fahrtDauer(D, st, 'lindisfarne', a.id)).toBeLessThan(mit);
    expect(losfahren(D, st, 1, 'lindisfarne', 'ueberfall', 30, 0, 0, { anfuehrer: a.id })).toBeNull();
    expect(st.schiffe[0].auftrag!.dauer).toBe(fahrtDauer(D, st, 'lindisfarne', a.id));
    expect(anfuehrerVon(st, 1)).toBe(a);
  });

  it('Wirkungen: Berserker stärker mit mehr Verlusten, Vorsichtige weniger Verluste, Händler bessere Preise', () => {
    const b: Anfuehrer = { id: 1, name: 'Ivar', beiname: 'knochenlos', eigenschaft: 'berserker', erfahrung: 0 };
    expect(wirkung(b, 'kraft')).toBeGreaterThan(1);
    expect(wirkung(b, 'verluste')).toBeGreaterThan(1);
    expect(wirkung({ ...b, eigenschaft: 'vorsichtig' }, 'verluste')).toBeLessThan(1);
    expect(wirkung({ ...b, eigenschaft: 'haendler' }, 'preis')).toBeGreaterThan(1);
    expect(wirkung({ ...b, eigenschaft: 'haendler' }, 'kraft')).toBe(1);
    expect(wirkung(undefined, 'kraft')).toBe(1);
  });

  it('ein Händler bringt beim Verkauf mehr Silber heim', () => {
    const grund = neuesSpiel(D, START, 9);
    grund.fahrten = 1; grund.lager = { pelze: 200 };
    const mit = kopie(grund);
    const a = mitAnfuehrer(mit, 'haendler');
    expect(losfahren(D, grund, 1, 'dorestad', 'handel', 10, 0, 0, { verkaufen: { pelze: 200 }, kaufen: null })).toBeNull();
    expect(losfahren(D, mit, 1, 'dorestad', 'handel', 10, 0, 0, { verkaufen: { pelze: 200 }, kaufen: null, anfuehrer: a.id })).toBeNull();
    // gleiche Ankunftszeit, damit die Preise gleich sind
    mit.schiffe[0].auftrag!.ankunft = grund.schiffe[0].auftrag!.ankunft;
    mit.schiffe[0].auftrag!.dauer = grund.schiffe[0].auftrag!.dauer;
    vorspulen(D, grund, START + 8 * TAG);
    vorspulen(D, mit, START + 8 * TAG);
    expect(mit.silber).toBeGreaterThan(grund.silber);
  });

  it('nach der Heimkehr hat der Anführer Erfahrung und ist wieder daheim', () => {
    const st = neuesSpiel(D, START, 1);
    const a = mitAnfuehrer(st, 'vorsichtig', 3);
    expect(losfahren(D, st, 1, 'reric', 'ueberfall', 30, 0, 0, { anfuehrer: a.id })).toBeNull();
    const neu = vorspulen(D, st, START + 2 * STD);
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(a.schiff).toBeUndefined();
    expect(a.erfahrung).toBeGreaterThan(3);
    expect(stufe(a)).toBe(2);
    expect(neu.some((m) => m.art === 'anfuehrerStufe')).toBe(true);
  });

  it('bei Totalverlust stirbt der Anführer, mit Meldung', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    const a = mitAnfuehrer(st, 'berserker');
    expect(losfahren(D, st, 1, 'rom', 'ueberfall', 5, 0, 0, { anfuehrer: a.id })).toBeNull();
    const neu = vorspulen(D, st, START + 30 * TAG);
    expect(st.schiffe).toHaveLength(0);
    expect(st.anfuehrer!.liste).toHaveLength(0);
    expect(neu.some((m) => m.art === 'anfuehrerTot')).toBe(true);
  });

  it('ein Anführer kann nicht auf zwei Schiffen zugleich sein', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    st.schiffe.push({ ...kopie(st).schiffe[0], id: 2, name: 'Zwei' });
    st.krieger = 80;
    const a = mitAnfuehrer(st, 'listig');
    expect(losfahren(D, st, 1, 'reric', 'kundschaft', 5, 0, 0, { anfuehrer: a.id })).toBeNull();
    expect(losfahren(D, st, 2, 'reric', 'kundschaft', 5, 0, 0, { anfuehrer: a.id })).toBe('fehler.anfuehrerNichtDa');
  });

  it('ein listiger Anführer kennt die Verteidigung schon bei der Ankunft', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    const a = mitAnfuehrer(st, 'listig');
    expect(st.ziele.lindisfarne.wissen).toBeNull();
    expect(losfahren(D, st, 1, 'lindisfarne', 'ueberfall', 30, 0, 0, { anfuehrer: a.id, selbst: true })).toBeNull();
    vorspulen(D, st, START + 2 * TAG);
    expect(st.schiffe[0].zustand).toBe('wartet');
    expect(st.ziele.lindisfarne.wissen).not.toBeNull();
  });

  it('alte Spielstände ohne Anführer bekommen beim Laden Bewerber', () => {
    const st = neuesSpiel(D, START, 3);
    delete st.anfuehrer; delete st.titel;
    ergaenzen(D, st);
    expect(st.anfuehrer!.bewerber).toHaveLength(3);
    expect(st.titel).toBe(0);
  });
});

describe('Titel', () => {
  it('Aufstieg zur Herse bei genug Ruhm, Leuten und einem Besitz, mit Lohn und mehr Anführern', () => {
    const st = neuesSpiel(D, START, 1);
    expect(st.titel).toBe(0);
    expect(wasFehlt(st).ruhm).toBeGreaterThan(0);
    const herse = TITEL[1];
    st.ruhm = herse.ruhm; st.leute = herse.volk; st.siedlungen.faeroeer = { leute: 1 };
    const silber = st.silber;
    const neu: Parameters<typeof titelPruefen>[1] = [];
    titelPruefen(st, neu);
    expect(st.titel).toBe(1);
    expect(st.silber).toBe(silber + herse.silber);
    expect(neu[0]).toMatchObject({ art: 'titel', rang: 1 });
    expect(hoechstensAnfuehrer(st)).toBe(1 + herse.anfuehrer);
    // Der Titel bleibt, auch wenn der Ruhm verblasst
    st.ruhm = 0;
    titelPruefen(st, []);
    expect(st.titel).toBe(1);
  });

  it('der Jarl darf ein Schiff mehr haben', () => {
    const st = neuesSpiel(D, START, 1);
    const vorher = hoechstensSchiffe(D, st);
    st.titel = 2;
    expect(hoechstensSchiffe(D, st)).toBe(vorher + TITEL[1].schiffe + TITEL[2].schiffe);
  });

  it('nach dem König über das Meer geht es endlos weiter, immer schwerer', () => {
    const l = TITEL.length - 1;
    expect(titelStufe(l + 1).ehre).toBe(1);
    expect(titelStufe(l + 2).ruhm).toBeGreaterThan(titelStufe(l + 1).ruhm);
    expect(titelStufe(l + 50).laender).toBeLessThanOrEqual(11);
  });
});

describe('Schalter aus', () => {
  it('ohne Anführer und Titel verhält sich das Spiel wie vorher', () => {
    aus.add('anfuehrer'); aus.add('titel');
    try {
      const st = neuesSpiel(D, START, 1);
      expect(st.anfuehrer).toBeUndefined();
      st.ruhm = 10_000; st.leute = 10_000;
      titelPruefen(st, []);
      expect(st.titel).toBe(0);
      expect(fahrtDauer(D, st, 'lindisfarne', 1)).toBe(fahrtDauer(D, st, 'lindisfarne'));
      expect(losfahren(D, st, 1, 'reric', 'ueberfall', 30, 0, 0, { anfuehrer: 7 })).toBeNull();
    } finally { aus.clear(); }
  });
});
