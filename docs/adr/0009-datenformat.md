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
