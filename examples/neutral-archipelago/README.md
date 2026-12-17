# Beispiel: Neutral Archipelago

Synthetisches Referenzprojekt ohne Bezug zu einem Spiel. Es dient als Testgrundlage und als Nachweis der Wiederverwendbarkeit (Brief §3.4).

| Merkmal | Wo |
|---|---|
| Zwei Regionen, `east` als spätere Erweiterung mit affiner Platzierung | `maps/archipelago.map.json` |
| Punkt-, Linien- und Polygonobjekte | beide Karten |
| Überlappende Gebiete (`storm-belt` überlappt `isle-east`), Polygon mit Loch (Lagune) | `areas` |
| Hierarchie Welt → Stadt mit eigenem Koordinatenraum | `harbor-town` (`parent`, `links`) |
| Laufzeitzustand mit dynamischem Objekt, Overrides, Lebenszyklus | `runtime/sample.state.json` |

Status ATLAS-001: Die Daten sind schemagültig (`npm run check`). Die vollständige Prüfung mit dem Core-Validator, z. B. ob ein Typ bekannt oder ein Ring geschlossen ist, folgt mit ATLAS-004.
