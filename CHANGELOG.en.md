# Changelog

[简体中文](CHANGELOG.md) | English

## v0.2.0 — 2026-11-30

- Added building-use maps with transport buildings, satellite roof tracing, duplicate detection, and controls to move, delete and undo footprint edits.
- Added surface railways, bridge decks and roads under construction. Existing projects can refresh their transport layers.
- Export grouped SVG or high-resolution PNG and save building corrections in project files.

## v0.1.1 — 2026-11-09

- Added operating metro line and station queries, independent line/station/name layers, and editable station labels. Incomplete results are reported; coverage is not a complete transit survey.
- Added circle or confirmed-boundary site markers and independent site-name visibility, preserved in saved projects and exports.
- Fixed out-of-frame or duplicate SITE labels and removed the site-name leader line.
- Removed oversized reservoir names while retaining water geometry and attribution; refreshed dynamic cache keys and bundled basemaps.
- Updated bilingual guides. Existing projects remain importable; regenerate analysis to query metro data.


- 2026-10-28: Adopted Apache-2.0, added standard LICENSE / NOTICE, and aligned bilingual licensing documentation and the creator page; third-party materials retain their terms.
- Added creator attribution, Xiaohongshu links, and the project source page.

- Added English documentation and two-way language links for the repository overview, agent instructions, workflow, architecture, validation, distribution, and third-party notices.
- Preserved the v0.1.0 tag. This release remains a local tool; functional zoning V2 and cloud hosting are not included.

## v0.1.0 — 2026-10-27

First private development baseline:

- Separate reference-location search from design-boundary confirmation, with independent project naming.
- Query important places by city and output extent; rank annotations and allow manual refinement.
- Light, Moss, Dark, and Satellite styles in a large-map workspace with floating tools.
- Solid and dashed lines, arrows, areas, text, undo, and redo.
- PNG/SVG export of the current output frame, browser saving, and JSON import/export.
- Standard npm installation, locked dependencies, local checks, and an agent entry point.

Release preparation excluded personal credentials, caches, and development-process materials without modifying the running development copy. See [Validation record](docs/validation.en.md) for the scope of testing.
