# Mitwirken

## Git-Workflow
- `main`: nur Releases, Merge ausschließlich durch den Projektinhaber
- `develop`: Integrationszweig
- `feature/atlas-0xx-<kurz>`: ein Arbeitspaket, PR nach `develop`
- `release/x.y.z`, `hotfix/x.y.z`: nach Git-Flow

## Commits
[Conventional Commits](https://www.conventionalcommits.org/): `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`. Scopes: `core`, `runtime`, `ops`, `renderer`, `editor`, `cli`, `mcp`, `schemas`, `adr`, `examples`.
Breaking Changes mit `!` und `BREAKING CHANGE:` im Body.

## Versionierung
SemVer. Bis 1.0 sind Breaking Changes in Minor-Versionen erlaubt, aber im CHANGELOG mit Migrationshinweis zu dokumentieren.

## Quellcode-Header
Jedes Modul beginnt mit:
```ts
/**
 * @module core/coords
 * Coordinate transformations between world, image and screen space.
 * @since 0.1.0
 */
```
Die aktuelle Version steht nur in `package.json` (OD-08), damit Header nicht veralten.

## Definition of Done (pro Arbeitspaket)
- Tests grün, Coverage-Schwellen erfüllt (`docs/testing/TESTSTRATEGIE.md`)
- Lint, Format, Typecheck sauber
- `API.md` bzw. Schemas aktualisiert, falls Verträge betroffen sind
- `STATE.md` und `CHANGELOG.md` fortgeschrieben
- ADR für Architekturentscheidungen
