# IDE integration

The Python build consumes a built SDK directory. It does not compile Rust.
Run `npm run build -- /path/to/dist/runtime` from this repository.
The build copies IDE files from `src/` to `dist/`.
It copies the complete SDK to `dist/runtime/`, including the manifest and notices.
Generated runtime files must not enter `src/`.

## SDK contract

The SDK directory contains:

- `index.js`.
- `rascal_wasm_interpreter.wasm`.
- Flat browser modules used by the entry module.
- `manifest.json` with a nonempty string `version`.
- License and notice files.

The entry module exports these names:

```js
export { RascalRuntime, mountContent, launchSalix };
export const wasmURL = new URL('./rascal_wasm_interpreter.wasm', import.meta.url);
```

`wasmURL` must be a URL object.
The IDE imports `./runtime/index.js` relative to its packaged page.
It passes the SDK URL directly to `new RascalRuntime({wasmURL, moduleRoots, projectRoots})`.
The SDK owns worker creation, Wasm loading, module discovery, and protocol details.
The IDE supplies editor snapshots through `runtime.evaluate({source, code, workspace, captureContent})`.
It does not access the Wasm ABI directly.
Reset creates a new runtime with the same configured roots.

## Optional libraries

Repeat `--library /path/to/pack` for every selected library.
The default selection is empty.
Each directory contains a `library.json` file. For example:

```json
{
  "name": "sample",
  "version": "1.0.0",
  "dependencies": [],
  "moduleRoot": "src/",
  "assetRoots": {"/sample/": "assets/"},
  "projectRoots": {"sample": "project/"}
}
```

Root values identify existing directories inside the pack. Each value ends with `/`.
Library names contain letters, digits, underscores, or hyphens.
Dependencies identify selected packs by name. The build does not download or select dependencies automatically.
Duplicate pack names and duplicate project or asset keys cause a build error.
Input validation occurs before the build replaces the previous `dist/` directory.

The build copies each pack into `dist/libraries/<name>/`.
It writes `dist/libraries.json` as an array of the selected manifests, in command-line order.
With no selected pack, the file contains an empty array: `[]`.
The app resolves every root against `libraries/<name>/` relative to the IDE page.
It passes module and project roots to `RascalRuntime`.
It passes asset roots explicitly to `mountContent({runtime, preview, target, assetRoots, onError})`.
There is no implicit Salix asset root.
A project key such as `sample` supplies reads through `project://sample/...`.
An asset prefix such as `/sample/` maps document resources to the selected pack.
An absolute HTTP or HTTPS directory prefix can also map a remote resource URL to a local pack.
The SDK requests module sources on demand. The IDE does not fetch all Rascal files at startup.

## Host requirements

Serve `dist/` through HTTPS or localhost with these headers:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Use `python3 scripts/serve.py --port 8001` for local checks.
The server serves only `dist/`.
GitHub Pages needs separate isolation work. No service worker is implemented here.

## Browser interface

Tests can use these editor globals:

```js
const editor = window.editors[window.current_editor()];
editor.setValue('module Main\nint answer()=42;\n');
```

The `reload`, `reset`, `status`, `output`, and `userinput` element identifiers expose the main controls.
The reload control becomes Stop during execution.
Tabs report `edited`, `loaded`, or `error` through `data-state`.
Diagnostics retain runtime source locations.
Ctrl/Cmd+S stores snapshots under `betterrascal-workspace` in localStorage.
Toolbar Save downloads a file without changing that snapshot.

`tests/browser.cjs` checks the packaged IDE, including module reload, interruption, storage, layout, and library roots.
Its small library example uses local HTTP routes. It does not use runtime repository fixtures.
`tests/sdk-smoke.cjs` checks the SDK exports and one module evaluation through `dist/runtime/`.
Core protocol tests and language comparisons belong to the runtime repository under `tests/wasm/`.

`tests/preview.cjs` checks the IDE preview with local Counter sources and the packaged Salix script.
Run it through `npm run test:preview` after a build with the Salix pack and an SDK that supports interactive Content.
The test configures the asset root explicitly and checks the resolved script URL.

The editors are RascalEditor objects backed by CodeMirror 6.
The page uses native dialog and select controls.
Read `docs/UI_REDESIGN.md` for the editor interface and pinned UI reference.
The static build uses the committed editor bundle. It does not require Node or Rust.
