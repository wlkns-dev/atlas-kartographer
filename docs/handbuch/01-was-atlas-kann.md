# 1. Was Atlas kann

## Kurz gesagt

Atlas trennt **Karten** von **Spiellogik**. Die Karte (Orte, Inseln, Wege, Gebiete, Hintergrundbilder) liegt als geprüftes JSON vor. Das Spiel lädt sie, fragt sie ab, platziert Dinge darauf und lässt sie zeichnen. Was eine Reise kostet oder wie lange sie dauert, entscheidet weiter das Spiel.

Atlas gibt keine Größen vor: Koordinatenraum, Seitenverhältnis, Bildgrößen, Typen und Stile legt der Konsument fest.

## Begriffe

| Begriff | Bedeutung |
|---|---|
| **Projekt** | Ordner mit `atlas.project.json` (Typen, Stile, Liste der Karten), Karten in `maps/`, Bilder in `assets/` |
| **Karte** | Eine Welt mit eigenem Koordinatenraum (`bounds`), z. B. Seekarte 0–100 oder Stadt 0–1200 × 0–360 |
| **Weltkoordinaten** | `[x, y]` als Gleitkommazahlen, y wächst nach unten. Alle Daten sind in Weltkoordinaten |
| **Region** | Teil einer Karte, optional mit Hintergrundbild. Neue Regionen erweitern die Karte, ohne Koordinaten zu verschieben |
| **Platzierung** | Wie ein Bild auf die Welt fällt: Rechteck, Matrix oder Passpunkte |
| **Ebene** | Zeichenreihenfolge und gemeinsame Sichtbarkeit |
| **Objekt** | Punkt (Ort, Gebäude), Linie (Route) oder Polygon (Gebäudegrundriss) mit Typ, Name, Zustand, Metadaten |
| **Gebiet** | Getyptes Polygon (Land, Riff, Zone) für Abfragen und Platzierung, mit Löchern |
| **Typ** | Objekt- und Gebietstypen definiert das Projekt, nicht Atlas (`port`, `taverne`, `land` …) |
| **Stil** | Aussehen von Markern, Linien, Flächen, Beschriftungen, auch je Zustand (`current`, `hover` …) |
| **Laufzeit-Overlay** | Dynamische Objekte und Zustände während des Spiels. Getrennt von der Karte, als Spielstand speicherbar |
| **Operation** | Jede Änderung an einer Karte (`object.create`, `area.update` …), atomar, mit Umkehrung für Undo |
| **Bundle** | Ein ganzes Projekt als eine JSON-Datei, Bilder optional eingebettet. Lieferformat für Spiele |

## Fähigkeiten

**Datenmodell und Prüfung**
- JSON-Schemas für alle Formate, kanonische Speicherung (stabile Diffs), Versionsfeld mit Migration.
- Validierung mit Fehlercode, Pfad und Hinweis je Befund: unbekannte Typen, kaputte Polygone, Objekte außerhalb der Karte, fehlende Bilder, doppelte IDs.

**Koordinaten und Geometrie**
- Umrechnung Welt ↔ Bild ↔ Bildpixel je Region, auch über Passpunkte (mindestens drei Punktpaare).
- Punkt-in-Polygon, Abstände, Schnitte, Flächen, Längen.

**Abfragen und Platzierung**
- Objekte nach Typ, Ebene, Region, Text, Sichtbarkeit und Raum (Kreis, Gebiet, Gebietstyp, Rechteck, Polygon), sortiert nach ID oder Abstand.
- Zufällige Positionen mit Bedingungen: in/nicht in Gebieten, Mindest- und Höchstabstand, Mindestabstand untereinander. Reproduzierbar mit Startwert, mit Begründung, wenn nichts passt.

**Laufzeit**
- Dynamische Objekte anlegen, bewegen, entfernen, mit Ablaufzeit. Zustände und Sichtbarkeit statischer Objekte überschreiben.
- Ereignisse bei jeder Änderung, Spielstand als `snapshot`/`restore`.

**Darstellung**
- SVG-Szene (auch ohne Browser, z. B. für Vorschaubilder).
- Steuerbilder: Masken, Linienbilder und Segmentbilder in beliebiger Größe und beliebigem Seitenverhältnis, ohne Beschriftung und Marker, als Vorlage für Bildgeneratoren oder als Spielmaske ([Kapitel 7](07-steuerbilder.md)).
- Interaktive Karte im Browser: Zoom, Verschieben, Maus, Touch, Tastatur, Hover, Fokus, Auswahl, Aktivierung, Kamera an Karte, Region oder Objekte anpassen.
- Browser-Datei ohne Abhängigkeiten (`atlas.iife.min.js`, etwa 35 KB gzip), läuft offline per `file://`.

**Werkzeuge**
- Kommandozeile `atlas` für alle Bearbeitungen, Prüfung (`validate --strict` für die CI), Vorschau als PNG/SVG, Export und Import.
- MCP-Server `atlas-mcp`: 21 Tools für KI-Agenten, Vorschau als Bild, Probelauf (`dryRun`), Schutz vor gleichzeitigen Änderungen, Sandbox.
- Editor im Browser: zeichnen, bearbeiten, Undo/Redo, Ebenen, Regionen, Bildimport, Testmodus für Zufallspositionen, Validierungsliste.

## Was Atlas nicht macht

- **Keine Spiellogik:** Reisedauer, Kosten, Erreichbarkeit, Risiken, Kampf, Wirtschaft.
- **Keine Wegfindung:** Routen sind gezeichnete Linien. Ob und wie man reisen kann, entscheidet das Spiel.
- **Keine Kachelkarten und kein Kartenserver:** Atlas arbeitet mit Bildern je Region, offline, ohne Backend.
- **Keine Engine-Laufzeit außerhalb von JavaScript:** Das Datenformat ist engine-neutral (JSON Schema), eine Godot- oder Unity-Bibliothek gibt es nicht.
- **Kein unterschiedlicher Maßstab in x und y:** Die Kamera vergrößert in beiden Richtungen gleich (Abstände bleiben korrekt). Ein gestreckter Modus kommt nur bei Bedarf. Steuerbilder können gestreckt werden (`fit: "stretch"`).

## Feste Grenzen (nur zum Schutz)

| Grenze | Wert |
|---|---|
| Bilddatei beim Import | 50 MB (einstellbar) |
| Vorschaubild | 8192 px, über MCP 4096 px |
| Operationen in einem MCP-Batch | 500 |
| Versuche je Zufallsposition | 1000 (einstellbar) |
