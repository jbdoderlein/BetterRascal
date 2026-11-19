# IDE migration report

Status: complete on 2026-11-19. No commit, remote change, or deployment was made.
The existing `.git` directory and history remain in place.
All changes are inside BetterRascal.
The old runtime IDE prototype is not a build or test dependency.

## Changed paths

- `AGENTS.md`: shared contributor instructions.
- `README.md`, `src/INTEGRATION.md`, `THIRD_PARTY.md`, `LICENSE`: usage, contracts, and license information.
- `package.json`, `package-lock.json`, `.gitignore`: local scripts, dependencies, and generated-file exclusions.
- `scripts/build.py`, `scripts/serve.py`: Python build and isolated serving of `dist/`.
- `src/`: copied IDE source, local interface assets, and licenses.
- `src/js/app.js`: SDK entry import, SDK Wasm URL, and selected library roots.
- `tests/test_build.py`, `tests/sdk-smoke.cjs`, `tests/browser.cjs`: build, SDK, and IDE checks.
- `tests/preview.cjs`, `tests/fixtures/`: preview check and local Counter sources with provenance and licenses.

## Interface changes

The build requires an explicit SDK directory. It does not run Rust tools.
Repeat `--library` to select packs and their dependencies.
The build copies generated files only into `dist/`.
`dist/libraries.json` contains an array of selected library manifests in command-line order.
The default array is empty.
The app resolves module, project, and asset roots relative to each packaged library directory.
It passes asset roots explicitly to `mountContent`.
It uses `runtime/index.js` and the SDK's exported URL object, `wasmURL`.
Sources load on demand.
The IDE treats incomplete REPL input separately from module-load failure.
Core protocol tests were not copied into this repository.

## Executed checks

- Nine Python build checks passed.
- SDK 0.1.0 smoke passed with the core-only and Salix builds.
- The final core-only `BROWSER_CONTENT_EXPECTED=1 npm test` passed.
- Its 87 IDE browser checks passed in Chromium 157.0.8103.78 with no page errors.
- The Salix build passed the preview check with 16 cases, including the resolved asset URL and Counter events.
- SpaceTime alone failed with the required missing-Salix error. The failed build preserved `dist/`.
- The combined Salix and SpaceTime build passed manifest and root checks, including the external Cytoscape asset prefix.
- JavaScript syntax checks passed. Copied upstream assets and license files retain their original whitespace.

Final generated state: core-only `dist/`, `libraries.json` contains `[]`, and `dist/libraries/` does not exist.
Reports and screenshots are local generated files under `tests/artifacts/`.

## Remaining limits

No full SpaceTime application check was executed through this IDE.
The preview check requires a build with the Salix pack and interactive Content support.
Static Content checks require `BROWSER_CONTENT_EXPECTED=1` when the SDK enables that feature.
GitHub Pages isolation still requires coordinated deployment work. No service worker was added.
The coordinator must review and commit the changes.

## Coordinator review

The coordinator reviewed the SDK imports, library root construction, dependency checks, and source independence.
The browser check reads Content features from the SDK manifest. It requires no separate feature environment variable.
The final `npm test` checks this change against the core-only SDK build.
Local commits are created after verification. No push or deployment is included.

The coordinator also built an isolated source export against an extracted runtime archive.
That build required no Rust tools or sibling source checkout. The final core-only `npm test` passed.
