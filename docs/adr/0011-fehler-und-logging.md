# ADR-0011 · Fehlercodes und austauschbares Logging

**Status:** Angenommen (2026-12-17)

**Entscheidung.**
- **Fehler:** `AtlasError extends Error` mit `code` (stabil, `ATLAS_<BEREICH>_<GRUND>`), `message` (englisch, menschenlesbar), `details` (strukturiert, z. B. `{ path, id, expected }`). Fehlercodes gehören zur öffentlichen API und sind in `API.md` katalogisiert.
- **Diagnosen** (Validierung): `{ severity: "error"|"warning"|"info", code, message, path (JSON Pointer), file?, id? }`. Eine Validierung wirft nie, sie liefert eine Liste.
- **Werfen vs. Rückgabe:** Die Bibliotheks-API wirft `AtlasError` bei Programmierfehlern und ungültigen Eingaben. `applyOperations`, `validate` und die Platzierung liefern strukturierte Ergebnisse.
- **Logging:** Schnittstelle `Logger { debug, info, warn, error }(message, context?)` mit Leveln `debug < info < warn < error < silent`. Standard im Core ist `silent`: Die Bibliothek schreibt nie selbst auf die Konsole. Die Tools liefern einen JSON-Lines-Logger für **stderr**.
- **MCP über STDIO:** stdout gehört ausschließlich dem Protokoll. Ein Test prüft, dass bei allen Tools jede stdout-Zeile gültiges JSON-RPC ist.
- **Selbsttests:** Jedes Modul exportiert `selfTest(): SelfTestReport` (schnelle, deterministische Prüfungen von Invarianten wie Hin- und Rücktransformation, RNG-Referenzwerten und Schema-Roundtrip). `atlas selftest` führt alle aus.

**Nachtrag 2026-12-17 (ATLAS-006).** Umsetzung der Selbsttests: Jedes Modul exportiert eine eigene Funktion (`randomSelfTest`, `geometrySelfTest`, `coordsSelfTest`, `modelSelfTest`, `opsSelfTest`; Renderer und Runtime folgen mit ihren Modulen). `selfTest()` führt alle aus. Ein Bericht ist `{ ok, checks: [{ module, name, ok, message? }] }`, ohne Zeitmessung, damit er deterministisch bleibt. Eine Prüfung, die eine Ausnahme wirft, gilt als fehlgeschlagen; der Bericht selbst wirft nie. Das CLI-Kommando `atlas selftest` entsteht mit dem CLI.
