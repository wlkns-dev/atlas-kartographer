# ADR-0009 · Datenformat und Projektlayout

**Status:** Angenommen (2026-12-17)

**Entscheidung.**
- **Projektverzeichnis:** `atlas.project.json` (Projekt, Objekttypen, Gebietstypen, Stile, Kartenliste) und eine Datei pro Karte unter `maps/<id>.map.json`. Assets liegen unter `assets/`. Alle Pfade sind relativ zum Projektverzeichnis und verwenden `/` als Trennzeichen.
- **Geometrie:** an GeoJSON angelehnt (`Point`, `LineString`, `Polygon` mit Löchern), aber ohne Geobezug. Das Koordinatenpaar ist `[x, y]` in Weltkoordinaten der jeweiligen Karte.
- **IDs:** `^[a-z0-9][a-z0-9_-]{0,127}$`, projektweit eindeutig je Art (Karte, Region, Ebene, Objekt, Gebiet), stabil und nie wiederverwendet. Spiele können ihre eigenen IDs übernehmen (z. B. `ort_port_royal`).
- **Schema-Version:** Ganzzahl `schemaVersion` in jeder Datei. Erhöht wird sie nur bei inkompatiblen Änderungen, dann mit Migrationsfunktion und Test. Kompatible Erweiterungen sind optionale Felder.
- **Kanonische Serialisierung** (Git-freundlich und reproduzierbar): 2 Leerzeichen Einrückung, LF, abschließender Zeilenumbruch, feste Schlüsselreihenfolge laut Schema, Listen nach `id` sortiert (Ebenen nach `order`), Zahlen ohne überflüssige Nachkommastellen (max. 6). Zweimal exportieren ergibt dieselben Bytes.
- **Erweiterbarkeit:** `metadata` ist überall ein freies JSON-Objekt. Alle anderen Felder sind strikt (`additionalProperties: false`), damit Tippfehler von Agenten auffallen.
- **Laufzeitzustand:** eigenes Format `RuntimeState` (ADR-0008), nicht Teil des Projektverzeichnisses.
- **Export:** das Projekt kanonisch, wahlweise als **ein gebündeltes JSON** (`atlas.bundle.json`, Karten eingebettet, Assets optional als Data-URI) für Spiele ohne Dateisystemzugriff wie Gold & Gischt.

**Konsequenzen.** Schemas liegen unter `schemas/` und werden versioniert veröffentlicht. Der Core-Validator und die JSON-Schemas werden per Vertragstest gegeneinander geprüft: Dieselben Beispiele müssen in beiden gültig bzw. ungültig sein.

**Nachtrag 2026-12-17 (ATLAS-004).**
- **ID-Gültigkeitsbereich:** Karten-IDs sind projektweit eindeutig. Regionen-, Ebenen-, Objekt- und Gebiets-IDs sind **pro Karte** eindeutig. Mit projektweiter Eindeutigkeit dürfte nur eine Karte eine Ebene `places` haben. Verweise auf andere Karten nennen daher immer `map` (siehe `links`).
- **Eine Quelle für Formate:** Die Formate sind einmal im Core definiert (`core/model/formats.ts`). Daraus entstehen Validator und JSON-Schemas. `schemas/*.schema.json` wird mit `npm run schemas` generiert und ist eigenständig (eigene `$defs`). `common.schema.json` entfällt. Ein Vertragstest vergleicht Generat und Repository und prüft mit Ajv, dass beide Implementierungen gleich urteilen.
- **Keine Rundung:** Zahlen werden in kürzester exakter Darstellung geschrieben und nicht auf 6 Nachkommastellen gerundet. Rundung wäre verlustbehaftet, z. B. bei kleinen Koordinatenräumen. Reine Zahlenlisten (Koordinaten, Matrizen) stehen auf einer Zeile.
- **Metadaten** werden mit alphabetisch sortierten Schlüsseln geschrieben.

**Nachtrag 2026-12-17 (ATLAS-007): Bundle.**
- Ein Bundle ist ein eigener Dokumenttyp (`*.bundle.json`, Schema `bundle.schema.json`) mit `schemaVersion`, `format: "atlas-bundle"`, `project`, `maps` und optional `assets`.
- `$schema` der eingebetteten Dokumente entfällt, weil es dateirelativ ist. `project.maps[].file` bleibt erhalten, damit ein Bundle wieder in ein Projektverzeichnis entpackt werden kann.
- `assets` bildet den projektrelativen Pfad auf eine base64-Data-URI ab. Erlaubt sind nur Bildtypen (svg, png, webp, jpeg, gif). Eingebettet werden genau die referenzierten Assets. Fehlt eines, schlägt der Export mit `ATLAS_ASSET_MISSING` fehl, statt ein unvollständiges Bundle zu schreiben.
- Ein Projekt mit Validierungsfehlern wird standardmäßig nicht gebündelt.
- Beim Lesen lassen nur kaputtes JSON und Strukturfehler das Lesen scheitern. Semantische Befunde, etwa ein referenziertes, aber nicht eingebettetes Asset, kommen als Diagnosen zurück, der Konsument entscheidet.
- Der Core liest keine Dateien: Die Bytes der Assets liefert der Aufrufer über eine Funktion (Tools: Dateisystem, Editor: Upload).
