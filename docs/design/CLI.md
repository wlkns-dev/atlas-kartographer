# CLI (`atlas`)

**Stand:** implementiert in ATLAS-015. `atlas --help` und `atlas <befehl> --help` zeigen die gültige Syntax; Abweichungen vom Entwurf stehen am Ende.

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
atlas preview <map> [-o out.png] [--region r | --bbox x,y,w,h | --objects a,b] [--width 1600] [--height]
              [--layers a,b] [--grid | --grid-step n] [--ids] [--areas] [--diagnostics] [--state file]
              [--format png|svg] [--renderer resvg|browser]
atlas control-image <map> [-o out.png] [--kind mask|lines|segments] [--region r | --bbox x,y,w,h | --objects a,b]
              [--width n] [--height n] [--fit contain|cover|stretch] [--area-types a,b] [--object-types a,b]
              [--line-width n] [--invert] [--antialias | --no-antialias] [--colors type=#rrggbb,…]
              [--background #rrggbb] [--format png|svg]        # ATLAS-027
atlas export [--format project|bundle] [--embed-assets] [-o exports/...]
atlas import <file> [--format bundle] [-p <zielverzeichnis>]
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

## Umsetzung (ATLAS-015)

- Code: `packages/tools/src/cli` (`runCli(argv, io)` wirft nie und liefert den Exit-Code; `bin/atlas.js` ist nur die Hülle). Jeder schreibende Befehl läuft über `ProjectDirectory.apply` mit Werkzeugkennung `cli:<befehl>` im Journal.
- Projekt: `-p`, sonst das nächste `atlas.project.json` ab cwd aufwärts. Kein Projekt → Exit 2, nicht ladbares Projekt → Exit 1.
- JSON-Eingaben (`--geometry`, `--polygon`, `--points`, `apply`) als Inline-JSON, Datei (relativ zu cwd) oder `-` für stdin.
- `--dry-run` schreibt nichts (auch kein Journal), `--json` gibt genau ein Dokument aus, Fehler und Diagnosen menschenlesbar auf stderr.
- Exit-Code-Zuordnung: `ATLAS_ARGUMENT_INVALID`, `ATLAS_SCHEMA_INVALID`, `ATLAS_ID_INVALID` → 2; `ATLAS_PATH_OUTSIDE_PROJECT`, `ATLAS_WRITE_WOULD_OVERWRITE`, `ATLAS_ASSET_MISSING`, `ATLAS_ASSET_PATH_INVALID` und Dateisystemfehler → 4; `ATLAS_INTERNAL` und Unerwartetes → 70; übrige Atlas-Fehler → 3. `position validate` (ungültig) und `position random` (erschöpft) → 3.

### Abweichungen vom Entwurf
- `--grid [step]` ist mit `node:util.parseArgs` nicht eindeutig: `--grid` (automatisch) und `--grid-step n` (fest).
- Zusätzlich: `map delete`, `region delete`, `object query --text/--visible/--limit/--contains`, `preview --objects/--areas/--state/--renderer`, `project init --id`.
- `export -o` nur unterhalb von `exports/` im Projekt (Sandbox). `--format project` schreibt eine kanonische Kopie nach `exports/<projekt-id>/`.
- `import` schreibt in das Verzeichnis aus `-p` (Standard cwd), das leer sein muss (sonst `--yes`). `$schema`-Hinweise sind nicht Teil eines Bundles und fehlen danach.
- `project init --template neutral` nutzt das mitgelieferte `templates/neutral.bundle.json` (von `npm run schemas` aus dem Beispiel erzeugt).
