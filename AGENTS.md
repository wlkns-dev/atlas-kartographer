# Hinweise für Agenten

Verbindlich für alle KI-Agenten in diesem Repository.

## Vor der Arbeit lesen
1. `STATE.md`: aktueller Stand und nächster Schritt
2. `ARCHITECTURE.md` und die ADRs, die den Bereich betreffen
3. Das Arbeitspaket in `ROADMAP.md`

Wer Atlas nur benutzt (nicht weiterentwickelt), beginnt bei `llms.txt` und `docs/handbuch/`.

## Regeln
- **Mandat:** Nur am freigegebenen Arbeitspaket arbeiten. Keine Releases, keine Merges nach `main`. Branch `feature/atlas-0xx-<kurz>` von `develop` aus.
- **Gold & Gischt** (`wlkns-dev/gold-gischt`) nur lesen und niemals ändern. Keine Spielbegriffe (Hafen, Schatz, Mission …) in Core, Runtime oder Renderer.
- **Modulgrenzen** (ADR-0003): `core` ← `runtime` ← `ops`, `renderer` → `core`/`runtime`, Tools und Editor nur über die öffentliche API. Kein DOM in `core` oder `runtime`.
- **Kein** `Math.random`, `Date.now`, `console.*` in der Bibliothek (ADR-0010, ADR-0011).
- **Schreiben** nur über Operationen (ADR-0007). Fachlogik nicht in CLI, MCP oder Editor duplizieren.
- **Datenformate:** Nur in `packages/atlas/src/core/model/formats.ts` (und `types.ts`) ändern, danach `npm run schemas` ausführen. `schemas/*.json` und die Beispiel-JSONs werden generiert bzw. kanonisch geschrieben und nie von Hand bearbeitet. `schemaVersion` nur mit Migration und Test erhöhen.
- **Tests:** Jede Verhaltensänderung braucht einen Test. Keine Tests nur für die Coverage.
- **Dokumentation:** Nach jedem Arbeitspaket `STATE.md` und `CHANGELOG.md` (Unreleased) fortschreiben. API-Änderungen kommen in `API.md`, Architekturentscheidungen als ADR.
- **Commits:** Conventional Commits (`feat(core): …`, `docs(adr): …`).
- **Sprache:** Dokumente auf Deutsch, Code, Bezeichner, Fehlercodes und Tool-Namen auf Englisch (ADR-0001).
- Rückfrage beim Projektinhaber bei Entscheidungen mit erheblicher Wirkung auf Architektur, Kompatibilität oder Umfang.

## Befehle
```bash
npm ci
npm run ci          # alles: Format, Lint, Typecheck, Schemas, Tests + Coverage, Build
npm test            # nur Tests
npm run lint
npm run typecheck   # inkl. Core/Runtime/Ops ohne DOM-Lib
npm run schemas     # JSON-Schemas generieren, Beispiele kanonisch schreiben
```
