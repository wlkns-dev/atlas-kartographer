# ADR-0001 · Dokumentation auf Deutsch, Code auf Englisch

**Status:** Angenommen (2026-12-17)

**Kontext.** Der Auftrag und der erste Konsument (Gold & Gischt) sind deutschsprachig. Atlas soll aber wiederverwendbar sein und über npm und MCP auch von fremden Agenten und Projekten genutzt werden.

**Entscheidung.**
- Projektdokumente (README, ARCHITECTURE, ADRs, STATE usw.) werden auf Deutsch geschrieben.
- Code, Bezeichner, öffentliche API, JSON-Feldnamen, Fehlercodes, CLI-Befehle, MCP-Tool-Namen und Tool-Beschreibungen sind auf Englisch.
- `API.md`, `docs/mcp/` und der Agenten-Skill erhalten ab v0.5 zusätzlich eine englische Fassung, sobald sich die Verträge stabilisiert haben.

**Konsequenzen.** Agenten und fremde Konsumenten verstehen die Verträge ohne Übersetzung. Die Feldnamen im Datenformat sind englisch, auch wenn Gold & Gischt deutsche Feldnamen verwendet. Die Abbildung übernimmt der Adapter.
