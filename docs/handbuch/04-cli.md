# 4. Kommandozeile (`atlas`)

Die Kommandozeile bearbeitet Projektverzeichnisse: anlegen, ändern, abfragen, prüfen, Vorschaubilder erzeugen, exportieren. Jede Änderung läuft über Operationen, wird kanonisch und atomar geschrieben und im Journal `.atlas/journal.jsonl` vermerkt. Die vollständige Referenz zeigt `atlas --help` und `atlas <befehl> --help`, Details stehen in [docs/design/CLI.md](../design/CLI.md).

Installation: [2. Installation](02-installation.md). Ohne globale Installation steht statt `atlas` der volle Pfad `node …/packages/tools/bin/atlas.js`.

## Rundgang

Die folgenden Befehle laufen in dieser Reihenfolge in den Tests mit (in einem leeren Verzeichnis).

Projekt und Karte anlegen:

```bash
atlas project init insel --name "Insel"
atlas -p insel map create welt --name "Welt" --bounds 0,0,1000,600
```

Typen festlegen. Mehrere Änderungen auf einmal gehen als Operations-Batch, alles oder nichts:

```json datei=insel/typen.json
{
  "operations": [
    { "op": "objectType.upsert", "value": { "id": "town", "name": "Stadt", "geometry": ["Point"] } },
    { "op": "areaType.upsert", "value": { "id": "land", "name": "Land" } }
  ]
}
```

```bash
atlas -p insel apply insel/typen.json
```

Ein Gebiet und einen Ort anlegen, dann abfragen:

```bash
atlas -p insel area create welt --type land --name "Hauptinsel" --polygon '[[[200,150],[700,120],[760,420],[260,470],[200,150]]]'
atlas -p insel object create welt --type town --name "Hafenstadt" --at 300,200 --id hafen
atlas -p insel object query welt --near 300,200 --radius 100
```

Drei zufällige Positionen auf der Insel, mindestens 50 Einheiten von jeder Stadt entfernt. Gleicher Startwert, gleiche Positionen:

```bash
atlas -p insel position random welt --seed demo --count 3 --in-area-type land --min-distance-objects 50:town
```

Vor dem Schreiben nachsehen, was passieren würde (nichts wird geschrieben):

```bash
atlas -p insel --dry-run object update welt hafen --name "Neuhafen"
```

Prüfen, ansehen, exportieren:

```bash
atlas -p insel validate --strict
atlas -p insel preview welt -o vorschau.png --areas --grid
atlas -p insel export --format bundle --embed-assets
```

Das Bundle liegt danach unter `insel/exports/insel.bundle.json` und kann direkt in ein Spiel geladen werden.

## Hintergrundbild einer Region

```text
atlas asset add karte.png --as assets/karte.png
atlas region create welt west --bounds 0,0,500,600 --image assets/karte.png
```

Das Bild wird in das Projekt kopiert, seine Größe gelesen. Ohne weitere Angabe füllt es die Region. Liegt ein Punkt des Bildes an einer bekannten Weltposition, rechnet `atlas coords` um, z. B. Bildpixel in Weltkoordinaten:

```text
atlas coords welt --region west --from pixel --to world 120,80
```

## In Skripten und in der CI

- `--json` gibt genau ein JSON-Dokument aus: `{ "ok": true, "result", "changes", "diagnostics" }` oder `{ "ok": false, "error": { "code", "message", "details" } }`.
- `atlas validate --strict` endet mit Code 1, sobald es Fehler oder Warnungen gibt. Damit lassen sich Kartendaten in der CI prüfen.
- Logs gehen immer auf stderr, stdout bleibt sauber.

| Exit-Code | Bedeutung |
|---|---|
| 0 | Erfolg |
| 1 | Validierung fehlgeschlagen (bei `--strict` auch Warnungen) |
| 2 | Aufruffehler (unbekannter Befehl, ungültige Eingabe) |
| 3 | fachlicher Fehler (nicht gefunden, Konflikt, keine Position gefunden) |
| 4 | Datei- oder Pfadfehler (auch Pfade außerhalb des Projekts) |
| 70 | interner Fehler |

## Sicherheit

Die Kommandozeile schreibt nur innerhalb des Projektverzeichnisses: keine absoluten Pfade, kein `..`, keine Links nach außen. Bestehende Dateien überschreibt sie nur mit `--yes`.
