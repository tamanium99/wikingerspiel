# Stand 25.12.2026: alle Abschnitte des Bauplans gebaut

Noch nicht online. Alles liegt auf dem Zweig `claude/project-thread-tdu6hv`. Die Seite im Netz zeigt noch den Stand vom 17.12.

## Fertig

**Drei Völker** (Bauplan Abschnitt 5)
- Beim ersten Start und bei „Neues Spiel“ wählt man: Dänen (Lejre), Norweger (Kaupang) oder Schweden (Birka).
- Werte nach Bauplan: Wachstum 150 / 65 / 100, eigenes Eisen 15 / 170 / 100.
- Dänen zahlen 3 statt 2 Eisen pro Krieger („teuer auszurüsten“). Norweger kämpfen 20 % stärker, Schweden 10 % („gut ausgerüstet“, „ausgewogen“).
- Erste Fahrt (höchstens 5 Minuten): Dänen nach Reric, Norweger nach Lindisfarne, Schweden nach Grobiņa.
- Die beiden anderen Völker steuert der Computer: Sie plündern alle 1 bis 3 Tage selbst ein Ziel, erst nahe, später weiter weg. Dort ist dann weniger Beute. Gegenseitig angreifen geht nicht (Bauplan).
- Die Sitze der anderen sind Handelsplätze.

**Karte und Orte** (Abschnitt 4)
- Große gemalte Karte von Island bis Kiew und Rom (Natural Earth, gemeinfrei), beim Hineinzoomen ein schärferes Bild.
- 51 Orte, alle mit Jahreszahl oder Grund nachgeschlagen: Klöster, Handelsplätze, Städte, Siedlungsland.
- Seewege übers Wasser und die Flüsse hinauf (Seine, Loire, Garonne, Tejo, Guadalquivir, Tiber, Rhein, Elbe, Dnjepr mit Schleppstrecke …), von allen drei Sitzen aus.
- Besiedeln: Färöer, Island, Dublin, Orkney, Shetland. Kostet Leute und Nahrung, keine Schlacht.
- Flotten: bis zu 4 Schiffe (mehr mit Werft-Orten), mehrere fahren zusammen: mehr Männer, mehr Ladung, bis zu 8 Trupps in der Schlacht.
- Länder beherrschen: 11 Länder (z. B. Northumbrien = York, Friesland = Dorestad, Utrecht, Domburg). Wer alle Städte hält, bekommt dort die Hälfte mehr Ertrag und Ruhm.

**Wirtschaft**
- Steuern: jeder Einwohner zahlt 0,03 Silber pro Stunde.
- 11 Waren (Eisen, Pelze, Bernstein, Wein, Tuch, Salz, fränkische Schwerter, Walrossbein, Speckstein, Glasperlen, Honig). Jeder Markt hat eigene Preise, die schwanken. Wer viel verkauft, drückt den Preis.
- Lager zu Hause (1500 Teile): kaufen, lagern, später woanders teurer verkaufen. Schwerter rüsten Krieger ohne Eisen aus.
- Ruhm: Siege bringen Ruhm, dann kommen freiwillige Krieger. Verblasst langsam.

**Schlacht** (Abschnitt 2)
- Selbst führen: Trupps antippen, hinschicken, angreifen, Halten, Schildwall, Zurück zu den Schiffen. Pause jederzeit.
- Mut, Flanke und Rücken, Hügel, Wald, Fluss mit Furt, Mauer. Gegner je nach Ort: Klosterwache und Bauern, Dorf, Stadt mit Speeren und Schützen, Franken mit Reitern.
- Das Schiff wartet am Ziel, bis man die Schlacht startet. Oder „Rest ausrechnen“.
- Einstellung „Welt anhalten während der Schlacht“. Übungskampf ohne Folgen.

**Städte** (Abschnitt 3)
- Einnehmen mit Garnison, Schwerpunkt (Landwirtschaft, Eisen, Handel, Werft), Verteidigungsplan (halten, ausfallen, aufgeben) und Verlustgrenze.
- Gegenangriffe alle 3 bis 8 Tage, Späher warnen 6 Stunden vorher. Verstärken per Schiff.

**Saga**: 18 Taten mit Silber als Lohn (erste Beute, Kloster, Flotte, Island, Land beherrschen, 5000 Silber …). Immer drei offen.

**Prüfungen**: 36 automatische Prüfungen, darunter: Nachrechnen in einem Sprung ergibt dasselbe wie Zuschauen, auch mit Städten und den anderen Völkern.

**Wofür Silber** (26.12., Vorschlag, jedes einzeln abschaltbar in src/data/schalter.json)
- Schiffsarten (`schiffsarten`): Karve wie bisher, Knorr (Handel und Siedler: 1800 Ladung, 60 Siedler, 20 Mann, 800 Silber), Drachenschiff (70 Mann, 1800 Silber, 160 Eisen). Sind alle Plätze belegt, kann man ein Schiff im Hafen gegen ein neues tauschen (bringt 30 % zurück).
- Wall um einen eigenen Ort (`befestigung`): einmal je Ort, 800 Silber und 20 Eisen je Stärke, steht nach 24 Stunden, Garnison kämpft dann mit 2,25 statt 1,5. Kein Hochstufen.
- Gefolgsleute (`gefolge`): Krieger mit eigenen Waffen für 60 Silber, höchstens 15 warten, 6 neue am Tag, nur bis zur Grenze von 400 Leuten.
- Garnison (`garnisonSicher`): Mindestens 8 je Stärke oder 40 % der Verteidigung. Beim Einnehmen steht „sicher ab etwa N Mann“ und die Chance in Prozent, der Regler beginnt bei der Empfehlung. Im eigenen Ort steht die Chance für den nächsten Angriff.
- Ruhm (`ruhmGrenze`): höchstens 10 freie Krieger am Tag, und nur, solange es Nahrung gibt.
- Eisen daheim verkaufen (`eisenDaheim`, 1 Silber pro Teil, Wert `wirtschaft.eisenDaheimSilber`). Warnung in der Heimat, wenn die Nahrung abnimmt.
- Einstiegs-Hinweise erscheinen erst nach der Volkswahl.

**Gleichgewicht** (26.12., alles in json, leicht zurückzudrehen)
- Beute und Schutzgeld: alle Orte haben nur noch ein gutes Drittel Silber und Waren (`pluendern.beuteFaktor` 0,35 in regeln.json, 1 = alte Werte). Eisen und Nahrung bleiben.
- Eigene Orte: Handel 1 statt 2, Ortssteuer 0,5 statt 1 Silber pro Stärke und Stunde.
- Handel: Wer viel auf einmal kauft oder verkauft, drückt den Preis stärker (`druckProTeil` 0,003 statt 0,002 in waren.json).
- Ergebnis im Probelauf (30 Tage): nach 7 Tagen etwa 1.100 bis 3.100 Silber, nach 30 Tagen etwa 200 bis 27.000 (meist 6.000 bis 19.000), vorher 7.500 bis 80.000.

**Feinschliff Handy** (26.12.)
- Fenster unten: feste Kopfzeile mit Name und ✕, nur der Inhalt rollt. Beim Öffnen eines anderen Fensters steht man wieder oben.
- Losfahren-Knopf bleibt beim Rollen unten sichtbar. Regler mit großem Daumenknopf und gefüllter Spur.
- Meldung oben auf der Karte höchstens zwei Zeilen, Antippen öffnet den Bericht. Meldungs-Kärtchen am Handy schmaler.
- Hinweise für den Anfang verdecken keine Regler und kein ✕ mehr (sie warten, solange ein anderes Fenster offen ist).
- Schlacht: „Angriff!“ schickt alle Trupps los, sie suchen sich danach selbst den nächsten Gegner, bis man einem Trupp etwas anderes befiehlt. Übungskampf dauert damit 1 bis 2 Minuten (Regelwerte unverändert). Zahlen und Mutbalken rücken im Gedränge auseinander. Kopfzeile am Handy in zwei Reihen.
- Heimat: Schiffbau und Saga weiter nach oben.

**Ziel und Anfang** (26.12., Vorschlag, jedes einzeln abschaltbar in src/data/schalter.json)
- Erste Beute (`ersteBeute`): Beim allerersten Sieg findet die Mannschaft einen versteckten Schatz, die Silberbeute wird auf 200 aufgefüllt (`ersteBeute.silberMindestens` in regeln.json). Reric bringt so 200 statt 42 Silber, das zweite Schiff ist für Schweden sofort, für Norweger nach gut einer Stunde bezahlbar.
- Wachsende Halle (`wachsendeHalle`): Die Grenze von 400 Leuten wächst um 50 je Titel und 40 je eigenem Ort oder Siedlung (`halle` in regeln.json). Steht im Heimatfenster.
- Großes Ziel (`reichsziel`): Wer „König über das Meer“ wird, hat gewonnen (`ziel` in titel.json). Oben im Heimatfenster: „Dein Ziel“ mit Balken für Ruhm, Leute, Orte, Länder. Beim Erreichen ein Siegesfenster (Zeit, Siege, Saga, Orte, Länder, Leute, Schiffe), danach geht es mit Ehren weiter.
- Geändert: „König über das Meer“ braucht 2 statt 3 Länder (das dritte Land ist jetzt die erste Ehre). Erstes Ereignis 30 Minuten statt 2 Stunden nach der ersten Heimkehr.
- Probelauf (neue Spielweise „reich“ im Durchspielen, 50 Tage, 18 Läufe): 17 von 18 schaffen das Ziel, nach 18 bis 46 Tagen, meist nach etwa 4 Wochen. Dänen am schnellsten (etwa 3,5 Wochen), Norweger und Schweden etwa 4,5 Wochen.
- Anfang (nachgespielt, erste 3 Stunden): Sieg nach 5 Minuten, Heimkehr nach 10, Saga-Tat sofort, erstes Ereignis nach 40 Minuten. Die nächsten Ziele sind 1 bis 3 Stunden entfernt (Absicht laut Bauplan: am Anfang ein paar Blicke am Tag).

## Fehlt oder offen
- Kämpfer gestalten: Die Figuren in der Schlacht sind noch klein und einfach.
- Name des Spiels? (Bauplan „Noch offen“). Gewinnen: Vorschlag „König über das Meer“, Peter muss noch zustimmen.
- Alle Zahlen sind Startwerte und noch nicht durchgespielt.

## Bekannte Schwächen
- Spielstände vom 17.12. laufen weiter, bekommen aber die Dänen.
- Im Testmodus laufen die Uhrzeiten im Bericht der echten Uhr voraus.
- Die Schlacht ist am Handy eng (besser seit 26.12., Truppnamen in der Leiste werden bei 4 Trupps noch getrennt).
