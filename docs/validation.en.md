# Validation record

[简体中文](validation.md) | English

## v0.1.1 — 2026-11-09

Environment: Windows, Node v24.22.1.

- Reinstalled locked dependencies with `npm ci` in the release repository.
- `npm test`: 72 passed, 0 failed, including metro filtering and layers, site-name visibility, circle/boundary markers, save/import behavior, and off-frame SITE-label recovery.
- `npm run check`: local dependencies, sharp PNG output, local HTTP service, static assets, unconfigured startup, site-confirmation gate, and private-file isolation passed.
- Compared release-file contents with local map credentials; no matching secrets were found. Personal configuration/projects, installed dependencies, and runtime caches are excluded.
- These are release regression checks. Live map queries and browser satellite downloads were not rerun for this release; this does not establish complete city coverage or acceptance in every network environment.

## v0.1.0

Date: 2026-10-27. Environment: Windows, Node v24.19.0.

- Installed locked dependencies successfully with `npm ci` in a clean release directory.
- `npm test`: 62 passed, 0 failed.
- `npm run check`: all dependencies resolve from this repository's node_modules; sharp generated an actual 8 × 8 PNG; the working directory is writable.
- Real local HTTP checks passed for the home page and static assets, unconfigured startup, rejection of unconfirmed site input, and isolation of private files.
- The committed repository excludes local map credentials, personal projects, node_modules, tile caches, and reference PDFs. A comparison against the local credential values found no keys in release files.
- Existing map visuals and application source were preserved from the development copy. Runtime dependencies, documentation, and the agent entry point were organized for portable use.

This release preparation did not retest live search, place queries, or satellite downloads using a real map account, and did not perform a complete real-browser interaction check. Other operating systems, map-provider authorization, and public multi-user deployment were outside this validation scope.

The English documentation update does not change application code. The results above describe the v0.1.0 release validation; they are not a claim of new live-provider or browser tests.
