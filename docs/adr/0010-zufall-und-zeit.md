# ADR-0010 · Zufall und Zeit werden injiziert

**Status:** Angenommen (2026-12-17)

**Entscheidung.**
- Atlas ruft **nie** `Math.random()`, `Date.now()` oder Timer in Core und Runtime auf. Ein Lint-Verbot setzt das durch.
- Zufall wird über die Schnittstelle `RandomSource { next(): number }` (gleichverteilt in [0,1)) übergeben. Atlas liefert `createSeededRandom(seed)` (sfc32, 32-Bit-Seed oder String-Hash), dessen Zustand serialisierbar ist (`getState`/`setState`).
- Gold & Gischt kann seine eigene Zufallsquelle (PCG32) über einen Adapter durchreichen.
- Die Zahl der Zufallszüge pro Platzierungsversuch ist **festgelegt und dokumentiert**: zwei Züge pro Kandidat. Bei gleicher Quelle, gleichen Daten und gleichen Bedingungen ergibt sich dieselbe Position, unabhängig von der Plattform. Es kommen nur IEEE-754-Operationen ohne `Math.sin`, `Math.exp` und Ähnliches zum Einsatz.
- **Zeit:** Lebenszyklen speichern `expiresAt` als Zahl in der Zeiteinheit des Konsumenten (z. B. Spieltag). Abgelaufene Objekte entfernt erst `runtime.expire(now)`. Atlas zählt nicht selbst.
- Die Platzierung ist begrenzt (`maxAttempts`, Standard 1000) und schlägt mit `ATLAS_PLACEMENT_EXHAUSTED` und einer Statistik der verletzten Bedingungen fehl.

**Konsequenzen.** Reproduzierbarkeit ist testbar (Golden-Tests mit festen Seeds). Das Spiel behält die volle Kontrolle über Zufall und Zeit.
