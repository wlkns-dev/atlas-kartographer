# CLI-Entwurf (`atlas`)

Paket: `atlas-kartographer-tools`. Die CLI enthält keine Fachlogik: Jeder Befehl wird in API-Aufrufe oder Operationen (ADR-0007) übersetzt. Die Befehle entsprechen 1:1 den MCP-Tools (`docs/mcp/MCP-VERTRAG.md`).

## Globale Optionen

| Option | Bedeutung |
|---|---|
| `-p, --project <dir>` | Projektverzeichnis (Standard: cwd, sonst nächstes `atlas.project.json` aufwärts) |
| `--json` | maschinenlesbare Ausgabe: genau ein JSON-Dokument auf stdout |
| `--dry-run` | schreibende Befehle nur simulieren, Änderungsliste ausgeben |
| `--log-level <lvl>` | `debug\|info\|warn\|error\|silent` (Logs immer auf stderr) |
| `--yes` | Überschreiben ohne Rückfrage (sonst Fehler `ATLAS_WRITE_WOULD_OVERWRITE`) |

## Befehle

```
atlas project init <dir> [--name] [--template empty|neutral]
atlas project inspect

atlas map create <id> --name <n> [--bounds x,y,w,h]
atlas map update <id> [--name] [--bounds] [--description]
atlas map list

atlas region create <map> <id> [--bounds x,y,w,h] [--image <asset>] [--placement rect|affine|points]
atlas region update <map> <id> ...
atlas asset add <file> [--as assets/...]          # kopiert in das Projekt, liest Abmessungen

atlas object create <map> --type <t> --name <n> (--at x,y | --geometry <json>) [--id] [--layer] [--meta k=v]
atlas object update <map> <id> [--name] [--at x,y] [--visible true|false] ...
atlas object delete <map> <id>...
atlas object query  <map> [--type t,...] [--region r] [--layer l] [--near x,y --radius r] [--in-area a] [--bbox x,y,w,h]

atlas area create <map> --type <t> --name <n> --polygon <json|file>
atlas area update|delete ...

atlas apply <ops.json|->                          # Batch, atomar
atlas coords <map> --from image|world|pixel --to world|image|pixel --region <r> <x,y>...
atlas position validate <map> <x,y> [constraints]
atlas position random   <map> [--seed s] [--count n] [constraints]
  constraints: --in-region r --in-area-type t --not-in-area-type t --min-distance-objects d[:type]
               --min-distance x,y:d --max-distance x,y:d --max-attempts n

atlas validate [--strict]                         # warnings → Exit 1
atlas preview <map> -o out.png [--region r | --bbox x,y,w,h] [--width 1600] [--height]
              [--layers a,b] [--grid [step]] [--ids] [--diagnostics] [--format png|svg]
atlas export [--format project|bundle] [--embed-assets] -o <path>
atlas import <file> [--format bundle]
atlas selftest
```

## Ausgabe

- Menschenlesbar: kompakte Tabellen und Meldungen auf stdout, Logs auf stderr.
- `--json`: `{ "ok": true, "result": …, "changes": […], "diagnostics": […] }` bzw. `{ "ok": false, "error": { "code", "message", "details" } }`.

## Exit-Codes

| Code | Bedeutung |
|---|---|
| 0 | Erfolg (Warnungen möglich) |
| 1 | Validierung mit Fehlern (bzw. Warnungen bei `--strict`) |
| 2 | Aufruffehler (unbekannter Befehl oder unbekannte Option, ungültige Eingabe) |
| 3 | fachlicher Fehler (nicht gefunden, Konflikt, Platzierung erschöpft) |
| 4 | Ein-/Ausgabefehler (Datei, Rechte, Pfad außerhalb des Projekts) |
| 70 | interner Fehler |
