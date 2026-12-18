# 6. MCP-Server (`atlas-mcp`)

Mit dem MCP-Server bauen und ändern KI-Assistenten Karten: Claude, Codex, GitHub Copilot, Gemini und jeder andere Client, der das [Model Context Protocol](https://modelcontextprotocol.io) spricht. Der Assistent bekommt Werkzeuge (Tools) für Karten, Objekte, Gebiete, Positionen und Prüfung, sieht seine Arbeit als Vorschaubild und korrigiert sich selbst. Die Kartendateien schreibt der Server, nicht der Assistent.

## Wie es funktioniert

- Der Client startet `atlas-mcp` als lokalen Prozess und spricht mit ihm über stdin/stdout (STDIO). Es gibt kein Netzwerk und keinen Dienst im Hintergrund.
- Der Server arbeitet auf **genau einem Projektverzeichnis** (`--project`). Er liest und schreibt nur darin: keine absoluten Pfade, kein `..`, keine Links nach außen, keine Shell, keine Ausführung von Projektinhalten.
- Jede Änderung ist eine **Operation**: geprüft, atomar geschrieben, im Journal `.atlas/journal.jsonl` vermerkt. Würde eine Änderung einen Fehler in die Karte bringen, lehnt der Server sie ab und erklärt, warum.
- **Probelauf:** schreibende Tools nehmen `dryRun: true` und zeigen die Änderungen, ohne zu schreiben.
- **Schutz vor gleichzeitigen Änderungen:** Jedes Ergebnis trägt eine `revision`. Mit `expectedRevision` wird nur geschrieben, wenn sich seit dem Lesen nichts geändert hat (z. B. durch den Editor).
- **Vorschau:** `atlas_map_preview` liefert ein PNG mit Raster, IDs und nummerierten Befunden. So prüft der Assistent, ob die Karte aussieht wie gewollt.
- `--read-only` registriert nur lesende Tools.

Wie ein Assistent damit arbeitet, steht im Skill [`docs/mcp/SKILL.md`](../mcp/SKILL.md). Der Server liefert ihn auch selbst als Resource `atlas://guide`. Ein vollständiger Ablauf mit echten Ein- und Ausgaben steht in [`docs/mcp/TRANSCRIPT.md`](../mcp/TRANSCRIPT.md). Den genauen Vertrag beschreibt [`docs/mcp/MCP-VERTRAG.md`](../mcp/MCP-VERTRAG.md).

## Tools

| Bereich | Tools |
|---|---|
| Projekt | `atlas_project_create`, `atlas_project_inspect` |
| Karten und Regionen | `atlas_map_create`, `atlas_map_update`, `atlas_region_create`, `atlas_region_update` |
| Objekte (Orte, Routen, Gebäude) | `atlas_object_create`, `atlas_object_update`, `atlas_object_delete`, `atlas_object_query` |
| Gebiete | `atlas_area_create`, `atlas_area_update`, `atlas_area_delete` |
| Viele Änderungen auf einmal, Typen und Stile | `atlas_batch` (bis 500 Operationen, alles oder nichts) |
| Koordinaten und Positionen | `atlas_coords_transform`, `atlas_position_validate`, `atlas_position_random` |
| Prüfen, ansehen, liefern | `atlas_validate`, `atlas_map_preview`, `atlas_export` |
| Masken und Linienbilder für Bildgeneratoren | `atlas_control_image` ([Kapitel 7](07-steuerbilder.md)) |

Resources: `atlas://project`, `atlas://maps/{map}`, `atlas://maps/{map}/objects`, `atlas://maps/{map}/areas`, `atlas://types`, `atlas://schemas/{name}`, `atlas://validation`, `atlas://previews/{file}`, `atlas://guide`.

## Einrichten

### Voraussetzungen

1. Atlas bauen ([2. Installation](02-installation.md)). Entweder ist `atlas-mcp` danach global installiert, oder man nutzt den vollen Pfad `node /pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js`.
2. Ein **Projektverzeichnis**, das existiert. Es darf leer sein: Der Assistent legt das Projekt dann mit `atlas_project_create` an. Fehlt das Verzeichnis, beendet sich der Server mit einer Meldung.

In den Beispielen unten steht `/pfad/zu/atlas-kartographer` für den Checkout und `/pfad/zum/kartenprojekt` für das Projektverzeichnis. **Absolute Pfade verwenden**, weil viele Clients den Server nicht im Projektordner starten. Unter Windows Pfade mit `/` oder doppeltem `\\` schreiben, z. B. `C:/Users/ich/karten`.

Ist `atlas-mcp` global installiert, wird überall `"command": "atlas-mcp"` mit `"args": ["--project", "/pfad/zum/kartenprojekt"]` daraus.

### Claude Code

Mit einem Befehl (gilt für das aktuelle Projekt, nur für dich):

```bash
claude mcp add --transport stdio atlas -- node /pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js --project /pfad/zum/kartenprojekt
```

`--scope user` macht den Server in allen Projekten verfügbar, `--scope project` legt ihn in `.mcp.json` im Repository ab, damit das Team ihn teilt. Alles nach `--` geht unverändert an den Server.

Oder direkt als `.mcp.json` im Wurzelverzeichnis des Repositorys. `${CLAUDE_PROJECT_DIR:-.}` steht für das Repository, hier liegen die Karten im Unterordner `karten`:

```json
{
  "mcpServers": {
    "atlas": {
      "command": "node",
      "args": [
        "/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js",
        "--project",
        "${CLAUDE_PROJECT_DIR:-.}/karten"
      ]
    }
  }
}
```

Claude Code fragt beim ersten Start nach, ob es Server aus `.mcp.json` verwenden darf. `/mcp` zeigt den Status.

### Claude Desktop

Einstellungen → Entwickler → „Konfiguration bearbeiten“ öffnet `claude_desktop_config.json`:
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "atlas": {
      "command": "node",
      "args": ["/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js", "--project", "/pfad/zum/kartenprojekt"]
    }
  }
}
```

Danach Claude Desktop vollständig beenden und neu starten. Logs (`mcp.log`, `mcp-server-atlas.log` mit der stderr-Ausgabe des Servers): `~/Library/Logs/Claude` (macOS), `%APPDATA%\Claude\logs` (Windows).

### Codex

Mit einem Befehl:

```bash
codex mcp add atlas -- node /pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js --project /pfad/zum/kartenprojekt
```

Oder direkt in `~/.codex/config.toml` (dorthin schreibt auch `codex mcp add`):

```toml
[mcp_servers.atlas]
command = "node"
args = ["/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js", "--project", "/pfad/zum/kartenprojekt"]
startup_timeout_sec = 20
```

`codex mcp list` zeigt die eingerichteten Server.

### VS Code mit GitHub Copilot

Für das Team als `.mcp.json` im Wurzelverzeichnis des Workspace, für dich allein in `~/.copilot/mcp-config.json`. Alternativ über die Befehlspalette „MCP: Add Server“.

```json
{
  "mcpServers": {
    "atlas": {
      "type": "stdio",
      "command": "node",
      "args": ["/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js", "--project", "/pfad/zum/kartenprojekt"],
      "tools": ["*"]
    }
  }
}
```

Ältere Einrichtungen mit `.vscode/mcp.json` nutzen den Schlüssel `"servers"` statt `"mcpServers"` und werden von VS Code nicht mehr empfohlen.

### Gemini CLI

```bash
gemini mcp add atlas node /pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js --project /pfad/zum/kartenprojekt
```

Oder in `~/.gemini/settings.json` (für alle Projekte) bzw. `.gemini/settings.json` (für ein Projekt):

```json
{
  "mcpServers": {
    "atlas": {
      "command": "node",
      "args": ["/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js", "--project", "/pfad/zum/kartenprojekt"],
      "timeout": 30000
    }
  }
}
```

### Cursor und andere Clients

Fast alle Clients nutzen dasselbe Muster: ein Eintrag unter `mcpServers` mit `command` und `args`. In Cursor ist das `.cursor/mcp.json` im Projekt oder `~/.cursor/mcp.json` für alle Projekte (der Pfad stammt aus der Cursor-Dokumentation und war bei der Erstellung dieses Handbuchs nicht erneut prüfbar):

```json
{
  "mcpServers": {
    "atlas": {
      "command": "node",
      "args": ["/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js", "--project", "/pfad/zum/kartenprojekt"]
    }
  }
}
```

Für jeden anderen Client gilt: Transport **stdio**, Befehl `node`, Argumente wie oben. Eine URL gibt es nicht, der Server läuft nur lokal.

## Der erste Auftrag

Ein guter erster Auftrag an den Assistenten nennt Ziel, Größe und Prüfung:

> Lege im Atlas-Projekt eine Inselkarte „Nebelsee“ an, 1000 × 600 Einheiten. Drei Inseln als Gebiete vom Typ `land`, auf jeder ein Hafen, dazu eine Route zwischen den Häfen über das Wasser. Prüfe am Ende mit `atlas_validate` und zeig mir die Vorschau.

Mit einem Hintergrundbild: Bild vorher in das Projektverzeichnis kopieren (z. B. `assets/karte.png`) und im Auftrag nennen. Der Server liest nur Dateien innerhalb des Projekts.

## Wenn etwas nicht klappt

| Problem | Ursache und Lösung |
|---|---|
| Server startet nicht, Meldung „does not exist“ | Projektverzeichnis fehlt. Ordner anlegen, absoluten Pfad angeben |
| Client findet `node` oder `atlas-mcp` nicht | Clients starten ohne die Shell-Umgebung. Vollen Pfad zu `node` angeben (`which node`, unter Windows `where node`) |
| Tools fehlen, nur lesende Tools da | Server läuft mit `--read-only` |
| `ATLAS_ARGUMENT_INVALID`: kein Projekt | Verzeichnis ist leer. Assistent soll `atlas_project_create` aufrufen |
| `ATLAS_REVISION_CONFLICT` | Projekt wurde nebenbei geändert (Editor, Kommandozeile). Neu lesen (`atlas_project_inspect`), Änderung wiederholen |
| `ATLAS_PATH_OUTSIDE_PROJECT` | Pfad außerhalb des Projekts. Bild in das Projekt kopieren, relativen Pfad nutzen |
| Fehlersuche | Der Server schreibt Logs als JSON-Zeilen auf stderr. `--log-level debug` zeigt jeden Aufruf. stdout bleibt reines Protokoll |
| Server von Hand testen | `npx @modelcontextprotocol/inspector node /pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js --project /pfad/zum/kartenprojekt` |
