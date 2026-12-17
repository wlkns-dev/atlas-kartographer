# ATLAS – Project Brief v1.1

> Gesicherter Originalauftrag (Stand 2026-12-17). Dieses Dokument wird nicht redaktionell verändert.
> Abweichungen und Präzisierungen werden über ADRs (`docs/adr/`) und `ROADMAP.md` dokumentiert.

## 1. Projektidentität

**Projektname:** Atlas  
**Repository:** atlas  
**Initialversion:** 0.1.0  
**Zielversion:** 1.0.0  
**Produktart:** Eigenständiges, KI-fähiges 2D-Kartenframework für Spiele

## 2. Projektziel

Entwickle eine eigenständige, modulare und wiederverwendbare Softwarekomponente zur Erstellung, Bearbeitung, Darstellung und programmatischen Verwaltung interaktiver 2D-Karten.

Atlas muss sowohl durch Menschen über einen grafischen Editor als auch durch Spiele und KI-Agenten über dokumentierte Schnittstellen verwendet werden können.

Atlas unterstützt insbesondere:

- Bildbasierte Karten
- Interaktive Kartenobjekte
- Erweiterbare Kartenregionen
- Dynamische Karteninhalte
- Räumliche Abfragen
- Prozedurale Platzierung von Objekten
- Grafische Kartenbearbeitung
- Programmatische Kartenbearbeitung
- Visuelle und technische Validierung
- Integration in konsumierende Spiele
- Nutzung durch KI-Agenten über MCP

Atlas ist eine eigenständige Bibliothek mit zugehörigen Werkzeugen, keine Game Engine und kein vollständiges GIS-System.

## 3. Referenzprojekt

Der erste konkrete Konsument ist Gold & Gischt.

Repository:

https://github.com/wlkns-dev/gold-gischt

Das Repository darf zur Analyse ausschließlich lesend verwendet werden.

Gold & Gischt ist keine technische Abhängigkeit von Atlas. Sämtliche spielbezogenen Regeln verbleiben im konsumierenden Spiel.

### 3.1 Referenzbilder

Die folgenden Referenzdateien sind unter `references/gold-gischt/` vorgesehen:

| Datei | Verwendung |
|---|---|
| seekarte-mockup.webp | Visuelle Referenz für eine interaktive Weltkarte |
| seekarte.png | Reines Kartenasset für die Implementierung |
| port-royal-mockup.webp | Visuelle Referenz für eine interaktive Stadtansicht |
| port-royal.webp | Optionales reines Stadtpanorama |

Prüfe zu Projektbeginn, welche Referenzdateien tatsächlich vorhanden sind.

Fehlende Dateien sind zu dokumentieren und anzufordern. Fehlende optionale Referenzbilder dürfen die Entwicklung des Core nicht blockieren.

Die Mockups dienen als Referenz für die Fähigkeiten des Renderers. Sie definieren nicht das allgemeine Design von Atlas.

### 3.2 Referenzszenario A – Seekarte

Die karibische Seekarte umfasst zunächst folgende Orte:

- Havanna
- Nassau
- Santiago de Cuba
- Tortuga
- San Juan
- Cala Azul
- Port Royal
- Spanish Town
- Nebelschlucht
- Willemstad
- Portobelo
- Maracaibo

Die tatsächlichen Ortsdaten und bestehenden Reiseverbindungen sind anhand des Referenzrepositories zu verifizieren.

Die Karte muss folgende Funktionen demonstrieren:

- Individuelles Kartenbild
- Interaktive Ortsmarker
- Grafische Reiserouten
- Aktueller Aufenthaltsort
- Dynamische Kartenobjekte
- Missionsmarker
- Gebietsdefinitionen
- Zoom und Verschieben
- Erweiterung um zusätzliche Regionen

Die Berechnung von Reisedauer, Reisekosten und spielbezogenen Risiken bleibt Aufgabe des konsumierenden Spiels.

### 3.3 Referenzszenario B – Stadtansicht

Eine bildbasierte Stadtansicht von Port Royal demonstriert die Verwendung von Atlas auf einer anderen räumlichen Ebene.

Interaktive Objekte können beispielsweise folgende Gebäude repräsentieren:

- Kai
- Markt
- Taverne
- Werft
- Bank
- Lagerhaus
- Kirche
- Stadttor

Gebäude können durch Punktmarker oder interaktive Flächen repräsentiert werden.

Dasselbe Kartenmodell und derselbe Renderer müssen für Weltkarten und Stadtansichten verwendbar sein.

### 3.4 Neutrales Referenzszenario

Erstelle zusätzlich ein kleines synthetisches Kartenbeispiel, das vollständig unabhängig von Gold & Gischt funktioniert.

Dieses dient als technischer Nachweis der Wiederverwendbarkeit und als automatisierte Testgrundlage.

## 4. Architekturprinzipien

Folgende Prinzipien sind verbindlich:

- Eigenständiges Repository
- Unabhängige Versionierung
- Keine Abhängigkeit von konkreten Spielen
- Klare Modulgrenzen
- Dokumentierte öffentliche Schnittstellen
- Datengetriebene Konfiguration
- Offlinefähigkeit
- Möglichst wenige externe Abhängigkeiten
- Kein verpflichtender Backend-Service
- Keine externen Laufzeitdienste
- Automatisierte Testbarkeit
- Reproduzierbare Ergebnisse
- Inkrementelle Entwicklung

Der Core muss unabhängig von Browser, DOM, grafischer Oberfläche und MCP verwendbar sein.

Editor, CLI, MCP Server und konsumierende Spiele verwenden dieselbe öffentliche Atlas-API.

Fachliche Logik darf nicht mehrfach in unterschiedlichen Schnittstellen implementiert werden.

Die Abhängigkeitsrichtung verläuft von den jeweiligen Schnittstellen und Konsumenten zum Atlas Core, niemals umgekehrt.

## 5. Technologieentscheidung

Bevorzugter Technologie-Stack:

- TypeScript
- HTML und CSS
- SVG-basierter Renderer
- Browserbasierter Editor
- JSON-basierte Datenformate
- npm-kompatible Bibliotheksdistribution
- Node.js für CLI und MCP Server
- Offizielles MCP SDK
- Vitest
- Playwright für Browser- und UI-Tests

Diese Auswahl ist ein Architekturvorschlag.

Prüfe vor der endgültigen Festlegung insbesondere:

- Kompatibilität mit Gold & Gischt
- Offline-Build
- Browserkompatibilität
- Paketdistribution
- Wartbarkeit
- Headless-Betrieb
- MCP-Kompatibilität
- Testbarkeit

Vermeide unnötig umfangreiche Frameworks.

Abweichungen sind durch Architecture Decision Records zu begründen.

## 6. Logische Modulstruktur

### 6.1 Atlas Core

Verantwortlich für:

- Kartenmodell
- Kartenregionen
- Koordinatensysteme
- Koordinatentransformationen
- Geometrien
- Kartenobjekte
- Gebiete
- Datenvalidierung
- Import und Export

### 6.2 Atlas Runtime

Verantwortlich für:

- Programmatische Objektverwaltung
- Dynamische Kartenobjekte
- Objektlebenszyklen
- Sichtbarkeit
- Räumliche Abfragen
- Zufällige gültige Positionen
- Ereignisschnittstellen
- Serialisierung dynamischer Zustände

### 6.3 Atlas Renderer

Verantwortlich für:

- Kartenhintergründe
- Kartenebenen
- Marker
- Beschriftungen
- Linien und Routen
- Flächen
- Zoom
- Verschieben
- Auswahlzustände
- Interaktionen
- Konfigurierbare Gestaltung

### 6.4 Atlas Editor

Verantwortlich für:

- Visuelle Kartenbearbeitung
- Objektplatzierung
- Regionsverwaltung
- Gebietsdefinitionen
- Bearbeitung von Geometrien
- Validierung
- Import und Export
- Vorschau und Testmodus

### 6.5 Atlas CLI

Verantwortlich für:

- Headless-Betrieb
- Skriptgesteuerte Kartenbearbeitung
- Automatisierung
- Validierung
- Import und Export
- Vorschaugenerierung

### 6.6 Atlas MCP

Verantwortlich für:

- Bereitstellung der Atlas-Funktionen für KI-Agenten
- Strukturierte Tool-Schnittstellen
- Bereitstellung von Projektinformationen
- Programmatische Kartenbearbeitung
- Validierung und visuelle Vorschauen

Diese logischen Module müssen nicht zwingend separate npm-Pakete sein.

Wähle die einfachste sinnvolle Paketstruktur mit klaren Modulgrenzen.

## 7. Koordinatensysteme

Atlas unterstützt drei getrennte Koordinatenräume.

### 7.1 Weltkoordinaten

Stabile, vom Kartenbild und der Bildschirmauflösung unabhängige Koordinaten.

Anforderungen:

- Keine Begrenzung auf eine einzelne Karte
- Erweiterbarkeit in alle Richtungen
- Keine erzwungene geografische Projektion
- Keine erzwungene Maßeinheit
- Unterstützung unabhängiger Koordinatenräume

Bestehende Weltkoordinaten dürfen durch das Hinzufügen neuer Regionen nicht ungültig werden.

### 7.2 Bildkoordinaten

Normalisierte Positionen innerhalb eines konkreten Kartenassets.

Der reguläre Wertebereich liegt zwischen 0 und 1.

Bildkoordinaten dienen der präzisen Platzierung von Objekten auf einem Kartenbild.

### 7.3 Bildschirmkoordinaten

Tatsächliche Positionen innerhalb der dargestellten Benutzeroberfläche.

Diese ergeben sich aus:

- Darstellungsgröße
- Bildabmessungen
- Zoom
- Verschiebung
- Sichtbarem Kartenausschnitt

Koordinatentransformationen sind zentral zu implementieren und umfassend zu testen.

Ein Austausch des Kartenbildes darf keine spielmechanischen Koordinaten verändern. Falls das neue Artwork geografisch abweicht, muss eine Anpassung der grafischen Zuordnung möglich sein.

## 8. Kartenmodell

Atlas muss mehrere Karten, Kartenregionen und unabhängige Koordinatenräume verwalten können.

Eine Kartendefinition enthält mindestens:

- Eindeutige ID
- Name
- Beschreibung
- Kartenasset
- Bildabmessungen
- Koordinatenraum
- Weltgrenzen
- Koordinatentransformation
- Kartenebenen
- Kartenobjekte
- Gebietsdefinitionen
- Metadaten
- Schema-Version

Mehrere Kartenassets können eine größere zusammenhängende Karte bilden.

Neue Regionen müssen ergänzt werden können, ohne vorhandene Objektpositionen neu definieren zu müssen.

Auch hierarchische Kartenbeziehungen sind zu berücksichtigen:

Weltkarte → Region → Stadt → Gebäude

Unterschiedliche Kartenebenen dieser Hierarchie dürfen unabhängige Koordinatenräume besitzen.

Ein komplexes Karten-Streaming-System ist nicht erforderlich.

## 9. Kartenobjekte

Atlas unterstützt generische Kartenobjekte.

Ein Kartenobjekt besitzt mindestens:

- Stabile eindeutige ID
- Konfigurierbaren Objekttyp
- Name
- Position oder Geometrie
- Karten- beziehungsweise Regionsreferenz
- Ebene
- Darstellungsinformationen
- Sichtbarkeit
- Interaktionsstatus
- Herkunft
- Lebenszyklus
- Optionale Referenzen
- Erweiterbare Metadaten

Unterstützte Geometrien:

- Punkt
- Linie
- Polygon

Objekttypen werden durch den Konsumenten oder das Kartenprojekt definiert.

Atlas enthält keine fest eingebauten spielbezogenen Typen wie Hafen, Pirat, Schatz oder Mission.

## 10. Statische und dynamische Kartenobjekte

### Statische Objekte

Werden durch die Kartendefinition bereitgestellt und können im Editor bearbeitet werden.

### Dynamische Objekte

Können während der Laufzeit programmatisch erzeugt, verändert, verschoben und entfernt werden.

Beispiele:

- Bewegliche Einheiten
- Temporäre Fundorte
- Missionsziele
- Ereignisse
- Gefahrengebiete

Dynamische Objekte dürfen die statische Kartendefinition nicht unbeabsichtigt verändern.

Dynamische Zustände müssen serialisierbar und wiederherstellbar sein.

Die eigentliche Spielstandverwaltung bleibt Aufgabe des konsumierenden Spiels.

Zeitabhängige Lebenszyklen müssen über eine vom Konsumenten kontrollierbare Zeitquelle beziehungsweise explizite Laufzeitoperationen steuerbar sein.

Atlas darf keine eigene Spielzeit erzwingen.

## 11. Öffentliche API

Die öffentliche API muss mindestens folgende Fähigkeiten bereitstellen:

- Karten registrieren und entfernen
- Regionen registrieren und abfragen
- Kartenobjekte erstellen
- Kartenobjekte aktualisieren
- Kartenobjekte entfernen
- Kartenobjekte verschieben
- Sichtbarkeit verändern
- Objekte nach Typ und Region abfragen
- Objekte innerhalb eines Radius abfragen
- Objekte innerhalb eines Gebiets abfragen
- Positionen validieren
- Koordinaten transformieren
- Zufällige gültige Positionen erzeugen
- Kartenebenen verwalten
- Linien und Flächen verwalten
- Karteninteraktionen abonnieren
- Kartendaten importieren und exportieren
- Dynamische Zustände serialisieren
- Dynamische Zustände wiederherstellen

Die API muss unabhängig von der grafischen Oberfläche verwendbar sein.

Sämtliche öffentlichen Schnittstellen sind zu dokumentieren und durch Vertragstests abzusichern.

Atlas entscheidet nicht, welche spielbezogene Aktion aus einer Karteninteraktion entsteht.

## 12. Gebiete und räumliche Regeln

Karten müssen benutzerdefinierte Gebiete unterstützen.

Beispiele:

- Land
- Wasser
- Küste
- Sperrgebiet
- Herrschaftsgebiet
- Missionsgebiet
- Gefahrenzone

Gebietstypen und deren fachliche Bedeutung werden vom Konsumenten definiert.

Gebiete werden zunächst durch Vektorgeometrien beschrieben.

Überlappende Gebiete müssen unterstützt werden.

Eine geografische Interpretation anhand der Farbe einzelner Bildpixel ist nicht ausreichend.

Gebiete müssen sowohl grafisch im Editor als auch programmatisch über die API bearbeitet werden können.

## 13. Prozedurale Platzierung

Atlas stellt generische Funktionen zur Ermittlung gültiger Zufallspositionen bereit.

Unterstützte Bedingungen:

- Innerhalb einer Karte
- Innerhalb einer Region
- Innerhalb bestimmter Gebiete
- Außerhalb bestimmter Gebiete
- Mindestabstand zu vorhandenen Objekten
- Mindestabstand zu einer Position
- Maximalabstand zu einer Position
- Einschränkung auf bestimmte Objekttypen
- Benutzerdefinierte Validierungsregeln

Der Konsument kann eine eigene deterministische Zufallsquelle bereitstellen.

Gleiche Ausgangsdaten und gleicher Zufallszustand müssen reproduzierbare Ergebnisse liefern.

Die Suche nach gültigen Positionen muss begrenzt sein und kontrolliert fehlschlagen können.

Atlas entscheidet nicht selbst, wann oder warum ein Objekt erzeugt wird.

Beispiel:

Ein Spiel möchte einen zufälligen Schatzfundort erzeugen. Das Spiel übergibt Atlas die gewünschten Gebietsbedingungen. Atlas ermittelt eine gültige Position. Das Spiel entscheidet anschließend über Inhalt, Belohnung, Missionslogik und Lebensdauer.

## 14. Renderer

Der Renderer stellt Kartenobjekte auf individuellen Kartenhintergründen dar.

### Funktionen

- Responsive Darstellung
- Zoom
- Verschieben
- Zentrieren auf Positionen
- Zurücksetzen der Ansicht
- Kartenebenen
- Individuelle Marker
- Icons
- Beschriftungen
- Linien
- Routen
- Flächen
- Auswahlzustände
- Hover- und Fokuszustände
- Mausinteraktion
- Tastaturinteraktion
- Touchinteraktion
- Ereignisschnittstellen

### Gestaltung

Konsumierende Anwendungen müssen eigene Darstellungsstile verwenden können.

Konfigurierbar sind insbesondere:

- Farben
- Schriftarten
- Icons
- Marker
- Linien
- Flächen
- Transparenz
- Beschriftungen
- Interaktionszustände

Atlas enthält keinen fest eingebauten Spielstil.

Das Artwork bleibt unabhängig von dynamischen Darstellungselementen.

Marker und Flächen müssen bei unterschiedlichen Bildschirmgrößen und Zoomstufen korrekt positioniert bleiben.

Grafische Routen können durch Wegpunkte beschrieben werden. Eine automatische spielbezogene Routenberechnung ist nicht Bestandteil von Atlas.

## 15. Eigenständiger Karteneditor

Der Atlas Editor ist eine eigenständig startbare Browseranwendung.

Ein konsumierendes Spiel muss nicht gestartet werden, um eine Karte bearbeiten zu können.

Der Editor verwendet dieselbe Atlas-API und denselben Renderer wie konsumierende Spiele.

### Bedienkonzept

- Linke Seitenleiste: Karten, Regionen, Ebenen und Objektliste
- Zentraler Bereich: interaktive Karte
- Rechte Seitenleiste: Eigenschaften des ausgewählten Objekts
- Werkzeugleiste: Auswahl, Verschieben, Marker, Linien und Gebiete
- Statusbereich: Koordinaten, Zoomstufe und Validierungshinweise

Die Oberfläche soll modern, professionell und übersichtlich sein.

### Funktionen

- Kartenprojekte erstellen und öffnen
- Kartenbilder importieren
- Karten und Regionen konfigurieren
- Kartenregionen erweitern
- Objekte erstellen und löschen
- Objekte per Drag & Drop positionieren
- Koordinaten manuell bearbeiten
- Objekttypen konfigurieren
- Marker konfigurieren
- Ebenen verwalten
- Objekte suchen und filtern
- Linien und Polygone bearbeiten
- Gebiete definieren
- Zoom und Verschieben
- Undo und Redo
- Validierung
- Import und Export
- Vorschau der Laufzeitdarstellung

### Testmodus

Der Editor bietet einen isolierten Testmodus für dynamische Kartenobjekte.

Dieser ermöglicht beispielsweise:

- Zufällige Positionen erzeugen
- Abstandsbedingungen prüfen
- Objekte verschieben
- Objekte entfernen
- Sichtbarkeit verändern
- Gebietsbedingungen überprüfen

Testobjekte dürfen nicht unbeabsichtigt in die produktive Kartendefinition übernommen werden.

## 16. CLI

Atlas stellt eine dokumentierte Kommandozeilenschnittstelle bereit.

Die CLI muss ohne grafische Oberfläche verwendbar sein.

Unterstützte Fähigkeiten:

- Kartenprojekt erstellen
- Projektinformationen abfragen
- Karten und Regionen verwalten
- Kartenobjekte verwalten
- Gebiete verwalten
- Koordinaten abfragen und transformieren
- Zufallspositionen erzeugen
- Kartendaten validieren
- Kartendaten importieren und exportieren
- Vorschauen generieren
- Selbsttests ausführen

Die CLI unterstützt menschenlesbare und maschinenlesbare JSON-Ausgaben.

Fehler werden über strukturierte Ausgaben und geeignete Exit-Codes kommuniziert.

Die CLI verwendet ausschließlich die öffentliche Atlas-API.

## 17. MCP Server

Atlas stellt einen eigenständigen MCP Server bereit.

Ziel ist die vollständige programmatische Nutzung der relevanten Kartenfunktionen durch KI-Agenten.

Der MCP Server ist keine Voraussetzung für die Nutzung von Atlas durch Spiele.

### 17.1 Transport

Für die erste Version ist STDIO vorzusehen.

Die Architektur soll eine spätere Unterstützung von Streamable HTTP ermöglichen, ohne diese bereits implementieren zu müssen.

### 17.2 MCP Tools

Folgende Werkzeuge sind im Schnittstellenkonzept zu berücksichtigen:

| Tool | Funktion |
|---|---|
| atlas_project_create | Kartenprojekt erstellen |
| atlas_project_inspect | Projektinformationen abfragen |
| atlas_map_create | Karte erstellen |
| atlas_map_list | Karten auflisten |
| atlas_map_preview | Visuelle Vorschau erzeugen |
| atlas_region_create | Region erstellen |
| atlas_region_update | Region bearbeiten |
| atlas_object_create | Kartenobjekt erstellen |
| atlas_object_update | Kartenobjekt bearbeiten |
| atlas_object_delete | Kartenobjekt entfernen |
| atlas_object_query | Kartenobjekte abfragen |
| atlas_object_batch | Mehrere Objektoperationen durchführen |
| atlas_area_create | Gebiet definieren |
| atlas_area_update | Gebiet bearbeiten |
| atlas_position_validate | Position validieren |
| atlas_position_random | Gültige Zufallsposition erzeugen |
| atlas_route_create | Grafische Route anlegen |
| atlas_validate | Projekt validieren |
| atlas_export | Kartendaten exportieren |

Die endgültige Benennung und Granularität der Tools sind anhand der öffentlichen API zu bestimmen.

Vermeide unnötig viele redundante Tools.

### 17.3 MCP Resources

Relevante Informationen sollen über geeignete MCP Resources abrufbar sein:

- Projektinformationen
- Kartendefinitionen
- Regionsdefinitionen
- Objekttypen
- Kartenobjekte
- Gebietsdefinitionen
- Datenformate
- Validierungsberichte

### 17.4 Tool-Verträge

Alle Tools benötigen:

- Eindeutige Beschreibung
- Dokumentiertes Eingabeschema
- Strukturierte Ergebnisse
- Aussagekräftige Fehlercodes
- Validierung der Eingabedaten
- Nachvollziehbare Änderungsinformationen

Schreibende Operationen sollen, wo sinnvoll, einen Dry-Run unterstützen.

Batch-Operationen müssen ein definiertes Fehler- und Transaktionsverhalten besitzen.

Bei fehlgeschlagenen Operationen darf kein unklarer oder teilweise beschädigter Projektzustand entstehen.

### 17.5 Sicherheit

Der MCP Server arbeitet innerhalb eines explizit konfigurierten Projektverzeichnisses.

Anforderungen:

- Keine unkontrollierten Dateisystemzugriffe
- Schutz vor Path Traversal
- Validierung importierter Daten
- Keine Ausführung beliebiger Shell-Befehle
- Keine automatische Ausführung importierter Skripte
- Kontrollierter Umgang mit überschreibenden Operationen
- Nachvollziehbare Änderungen

MCP-Protokollausgaben und Logging sind sauber zu trennen. Bei STDIO dürfen Logmeldungen den Protokolldatenstrom nicht beschädigen.

## 18. Visuelle Qualitätssicherung

Atlas muss Karten unabhängig von einer geöffneten Editoroberfläche als visuelle Vorschau rendern können.

Ein KI-Agent muss seine Arbeit anhand des tatsächlichen grafischen Ergebnisses überprüfen können.

Die Vorschaugenerierung unterstützt:

- Vollständige Kartenansicht
- Einzelne Regionen
- Definierte Kartenausschnitte
- Konfigurierbare Auflösung
- Sichtbare Kartenebenen
- Kartenobjekte und Beschriftungen
- Linien und Flächen
- Optionale Koordinatenraster
- Optionale Objekt-IDs
- Optionale Validierungshinweise

Die Vorschau muss die tatsächliche Renderer-Darstellung verwenden.

CLI und MCP müssen Vorschauen erzeugen und in einer für den jeweiligen Konsumenten nutzbaren Form bereitstellen können.

Für MCP ist eine geeignete Bildrückgabe oder abrufbare Bildressource vorzusehen.

## 19. KI-Nutzung

Atlas soll so gestaltet sein, dass ein KI-Agent ohne manuelle Bedienung des Editors einen vollständigen Kartenbearbeitungsworkflow durchführen kann.

Beispielworkflow:

1. Kartenprojekt erstellen.
2. Kartenasset registrieren.
3. Regionen definieren.
4. Gebiete definieren.
5. Kartenobjekte platzieren.
6. Positionen validieren.
7. Zufällige Objekte erzeugen.
8. Visuelle Vorschau erstellen.
9. Fehler korrigieren.
10. Projekt erneut validieren.
11. Fertige Kartendaten exportieren.

Hierfür sind bereitzustellen:

- Dokumentierte MCP Tools
- Dokumentierte CLI
- Maschinenlesbare JSON-Schemas
- Beispielprojekte
- Strukturierte Fehlermeldungen
- Ein kompakter Agenten-Skill beziehungsweise eine entsprechende Nutzungsanleitung

Atlas selbst benötigt kein Sprachmodell und keine KI-API.

Die Interpretation von Kartenbildern durch KI erfolgt außerhalb von Atlas. Atlas stellt die Werkzeuge bereit, um die daraus gewonnenen Informationen zu speichern, zu bearbeiten und zu validieren.

## 20. Datenhaltung

Atlas verwendet dokumentierte und versionierte Datenformate.

Zu unterscheiden sind:

- Projektdefinition
- Kartendefinition
- Regionsdefinition
- Statische Kartenobjekte
- Gebietsdefinitionen
- Darstellungsinformationen
- Dynamische Laufzeitdaten

Die Datenformate sollen menschenlesbar und Git-freundlich sein.

Anforderungen:

- JSON-Schemas
- Schema-Versionierung
- Definierte Validierungsregeln
- Reproduzierbare Exporte
- Stabile Objekt-IDs
- Nachvollziehbare Änderungen
- Relative Asset-Pfade
- Portable Projektverzeichnisse
- Dokumentierte Migrationen bei inkompatiblen Änderungen

Die technische Datenhaltung darf keine zwingende Datenbank oder Serverkomponente voraussetzen.

## 21. Integration in konsumierende Spiele

Atlas wird als eigenständige Bibliothek konsumiert.

Ziel ist eine npm-kompatible Distribution.

Zusätzlich ist ein geeigneter Browser-Build für Spiele ohne komplexe Build-Infrastruktur vorzusehen.

Die Bibliothek muss lokal integrierbar sein.

Ein Netzwerkzugriff während der Spielausführung darf nicht erforderlich sein.

Die Integration in Gold & Gischt erfolgt später über einen spielbezogenen Adapter.

Dieser übernimmt beispielsweise:

- Zuordnung vorhandener Orte
- Übergabe vorhandener Reiserouten
- Darstellung von Missionszielen
- Verarbeitung von Karteninteraktionen
- Integration dynamischer Kartendaten in den Spielstand
- Spielbezogene Gestaltung des Renderers

Dieser Adapter ist nicht Bestandteil des Atlas Core.

Im Rahmen dieses Entwicklungsauftrags dürfen keine Änderungen am Gold-&-Gischt-Repository vorgenommen werden.

## 22. Logging und Fehlerbehandlung

Professionelles Logging ist verpflichtend.

Anforderungen:

- Definierte Log-Level
- Austauschbare Logging-Schnittstelle
- Kontextinformationen
- Aussagekräftige Fehlermeldungen
- Strukturierte Fehlercodes
- Kontrollierte Fehlerbehandlung
- Keine unkontrollierten Konsolenausgaben
- Keine Protokollbeschädigung durch Logging

Jedes fachliche Modul erhält eine dokumentierte Selbsttest-Funktion.

Ein zentraler Selbsttest muss über die CLI ausführbar sein.

## 23. Qualitätssicherung

Von Beginn an vorzusehen:

- Unit-Tests
- Integrationstests
- API-Vertragstests
- CLI-Tests
- MCP-Protokolltests
- Browserbasierte UI-Tests
- Koordinatentransformationstests
- Tests der Zufallsgenerierung
- Tests der Datenvalidierung
- Tests der Serialisierung
- Tests der Editorfunktionen
- Tests unterschiedlicher Kartenabmessungen
- Tests der Kartenerweiterung
- Tests für Zoom und Verschieben
- Tests der Vorschaugenerierung
- Regressionstests
- CI-Pipeline
- Linter
- Formatter
- Reproduzierbare Builds

Test-Coverage ist zu erfassen und nachvollziehbar zu dokumentieren.

Besonders kritische Bereiche sind Koordinatentransformation, Datenvalidierung, Persistierung und reproduzierbare Zufallsgenerierung.

Keine künstliche Erhöhung der Coverage durch bedeutungslose Tests.

## 24. Entwicklungsroadmap

### v0.1.0 – Foundation

- Projektstruktur
- Architekturdokumentation
- Öffentlicher API-Vertrag
- Kartenmodell
- Koordinatensysteme
- Datenvalidierung
- Test- und CI-Infrastruktur

Quality Gate: Core funktioniert ohne Browser, MCP und Gold & Gischt.

### v0.2.0 – Renderer

- Kartenhintergründe
- Marker
- Linien
- Flächen
- Ebenen
- Zoom
- Verschieben
- Interaktionen
- Neutrale Beispielanwendung

Quality Gate: Unterschiedliche Karten können mit derselben Bibliothek dargestellt werden.

### v0.3.0 – Editor

- Eigenständige Editoranwendung
- Objektbearbeitung
- Gebietsdefinitionen
- Undo und Redo
- Import und Export
- Validierung

Quality Gate: Karten können ohne manuelle Quellcodeänderungen erstellt und bearbeitet werden.

### v0.4.0 – Runtime

- Dynamische Kartenobjekte
- Räumliche Abfragen
- Zufallspositionen
- Sichtbarkeit
- Lebenszyklen
- Serialisierung

Quality Gate: Ein Konsument kann Karten programmatisch verändern und Zustände wiederherstellen.

### v0.5.0 – Automation

- CLI
- MCP Server
- Strukturierte Tool-Verträge
- Batch-Operationen
- Dry-Run
- MCP Resources

Quality Gate: Ein KI-Agent kann ein Kartenprojekt ohne grafischen Editor erstellen und bearbeiten.

### v0.6.0 – AI Readiness

- Headless-Vorschaugenerierung
- Visuelle Validierung
- Agenten-Skill
- Vollständiger automatisierter Kartenworkflow
- Dokumentierte Nutzungsbeispiele

Quality Gate: Ein KI-Agent kann Karten erstellen, visuell prüfen, korrigieren und exportieren.

### v0.7.0 – Consumer Readiness

- Karibikkarte als Referenzanwendung
- Port-Royal-Stadtansicht
- Integrationsbeispiel
- Offline-Build
- Dokumentierter Integrationsvertrag

Quality Gate: Atlas kann anhand der Dokumentation in Gold & Gischt integriert werden.

### v0.8.0 – Integration Validation

- Auswertung der ersten realen Integration
- Kompatibilitätskorrekturen
- Nachweis der Wiederverwendbarkeit
- Prüfung unterschiedlicher Kartenkonfigurationen

Quality Gate: Die Bibliothek funktioniert in einem realen Konsumenten und im neutralen Referenzszenario.

### v0.9.0 – Release Candidate

- API-Konsolidierung
- Fehlerkorrekturen
- Performanceprüfungen
- Vollständige Dokumentation
- Regressionstests

### v1.0.0 – Stable Release

- Stabiler öffentlicher API-Vertrag
- Abgenommene Kernfunktionen
- Vollständige Beispielszenarien
- Dokumentierte Einschränkungen
- Reproduzierbare Distribution
- Funktionsfähiger Editor
- Funktionsfähige CLI
- Funktionsfähiger MCP Server

Die Freigabe von 1.0.0 setzt eine erfolgreiche Integration in mindestens einen realen Konsumenten voraus.

Die Roadmap darf nach der Architekturanalyse begründet angepasst werden.

## 25. Projektorganisation

Git-Workflow:

- main
- develop
- feature/*
- release/*
- hotfix/*

Commit-Nachrichten nach Conventional Commits.

Semantische Versionierung.

Keine eigenmächtigen Releases oder Merges nach main.

Alle wesentlichen Architekturentscheidungen werden als ADR dokumentiert.

Quellcodemodule erhalten aussagekräftige Header mit Modulbeschreibung und Versionsinformation.

Mindestens folgende Projektdokumente sind anzulegen:

- README.md
- AGENTS.md
- CLAUDE.md
- STATE.md
- ROADMAP.md
- CHANGELOG.md
- ARCHITECTURE.md
- API.md
- CONTRIBUTING.md
- docs/PROJECT-BRIEF.md
- docs/adr/
- docs/integration/
- docs/testing/
- docs/mcp/
- references/

STATE.md enthält jederzeit:

- Tatsächlichen Projektstand
- Abgeschlossene Arbeiten
- Offene Aufgaben
- Aktuelle Version
- Bekannte Probleme
- Architekturentscheidungen
- Testergebnisse
- Nächsten empfohlenen Arbeitsschritt

Dokumentation und tatsächlicher Implementierungsstand müssen übereinstimmen.

## 26. Scope-Grenzen

Nicht Bestandteil von Atlas sind:

- Vollständige Game Engine
- Handels- und Wirtschaftssimulation
- Missionsgenerator
- Kampfsystem
- NPC-Simulation
- Spielbezogene Reiseberechnungen
- Spielbezogene Wegfindung
- Vollständiges GIS-System
- Automatische Artwork-Generierung
- Vollständige prozedurale Weltgenerierung
- Komplexes Karten-Streaming
- Verpflichtender Backend-Service
- Eigene KI-Modelle

Atlas stellt ausschließlich die generische Karteninfrastruktur und die zugehörigen Bearbeitungswerkzeuge bereit.

Vermeide spekulative Funktionen ohne konkreten Anwendungsfall.

## 27. Verbindliche Produktabnahme

Atlas 1.0.0 gilt erst als fertig, wenn folgende Fähigkeiten nachgewiesen wurden:

- Eigenständiger Betrieb ohne konsumierendes Spiel
- Darstellung unterschiedlicher Kartenbilder
- Darstellung einer Weltkarte und einer Stadtansicht
- Erweiterung bestehender Kartenregionen
- Korrekte Koordinatentransformationen
- Interaktive Kartenobjekte
- Linien und Flächen
- Zoom und Verschieben
- Eigenständig nutzbarer Karteneditor
- Programmatische Objektverwaltung
- Reproduzierbare Zufallspositionen
- Validierung räumlicher Bedingungen
- Serialisierung dynamischer Zustände
- Funktionsfähige CLI
- Funktionsfähiger MCP Server
- Visuelle Vorschaugenerierung
- Vollständiger KI-gestützter Kartenbearbeitungsworkflow
- Offlinefähige Bibliotheksintegration
- Erfolgreiche Integration in einen realen Konsumenten
- Erfolgreiche automatisierte Tests
- Vollständige Nutzungs- und Integrationsdokumentation

## 28. Erster Arbeitsauftrag – ATLAS-001

Beginne mit einer strukturierten Projektinitialisierung und Architekturanalyse.

Führe folgende Arbeiten durch:

1. Prüfe den vorhandenen Projektordner und Repository-Status.
2. Sichere den vollständigen Projektauftrag unter docs/PROJECT-BRIEF.md.
3. Prüfe die vorhandenen Referenzbilder.
4. Analysiere Gold & Gischt ausschließlich lesend.
5. Identifiziere vorhandene Karten-, Orts- und Routendaten.
6. Prüfe die bestehende Build- und Offline-Architektur.
7. Konsolidiere die Anforderungen.
8. Erarbeite die Technologieentscheidung.
9. Definiere Modulgrenzen und Abhängigkeiten.
10. Entwirf das Kartenmodell.
11. Entwirf das Koordinatenkonzept.
12. Entwirf die öffentliche Atlas-API.
13. Entwirf den MCP-Vertrag.
14. Entwirf die CLI-Schnittstelle.
15. Definiere Datenformate und JSON-Schemas.
16. Erarbeite das Konzept für visuelle Vorschauen.
17. Erstelle den Integrationsvertrag für Gold & Gischt.
18. Überführe die Roadmap in konkrete Arbeitspakete.
19. Definiere Quality Gates und Abnahmekriterien.
20. Dokumentiere Risiken und offene Entscheidungen.
21. Initialisiere die Projekt- und Git-Struktur.
22. Erstelle die grundlegende Projektdokumentation.

### Erwartetes Ergebnis

Ein dokumentierter, überprüfbarer Architekturstand mit:

- Architekturübersicht
- Modulstruktur
- Technologieentscheidung
- API-Entwurf
- MCP-Entwurf
- CLI-Entwurf
- Datenmodell
- Koordinatenkonzept
- Integrationsvertrag
- Entwicklungsplan
- Teststrategie
- Risikobewertung
- Offenen Entscheidungen

Beende ATLAS-001 an einem dokumentierten Checkpoint.

Warte vor Beginn der umfangreichen Produktimplementierung auf die Freigabe der Architektur und des Integrationsvertrags.

Arbeite innerhalb des erteilten Mandats selbstständig.

Stelle Rückfragen bei Entscheidungen mit erheblichen Auswirkungen auf Architektur, Kompatibilität oder Produktumfang.

Das Ziel ist eine möglichst schnell praktisch nutzbare, professionell entwickelte und langfristig wiederverwendbare Kartenkomponente.

So einfach wie möglich, so komplex wie nötig.
