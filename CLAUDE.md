# Wikingerspiel

- Plan: BAUPLAN.md (Peters Entscheidungen nicht ohne Rückfrage ändern). Stand: STAND.md.
- Immer nur der aktuelle Bauabschnitt, erst Plan zeigen, dann bauen. Peter programmiert nicht: kurz, Deutsch, ohne Fachwörter.
- Regeln in src/core (keine Anzeige), Anzeige in src/ui, alle Spielwerte in src/data/*.json, Texte in src/i18n/de.json.
- Karte neu erzeugen: Natural-Earth-10m-Land und -Flüsse (GeoJSON) laden, dann
  `node scripts/karte-vorbereiten.mjs <land> <fluesse>` und `node scripts/wege-berechnen.mjs`.
- Prüfen: `npm test`, `npm run build`. Testmodus im Browser mit `?test` hinter der Adresse (Schnelllauf 60×).
