# BetterRascal

BetterRascal is a browser IDE for the Rascal Wasm runtime.
The module editor occupies the left panel. The REPL occupies the right panel.
The interface uses the BetterOCaml `ui-cleanup` design and a CodeMirror 6 editor.
It includes scrollable tabs, native dialogs, and a responsive split layout.
Execution occurs in a local browser worker.

## Build and start

Use Python 3.10 or later to build the IDE. Use Node 20 or later for browser checks.
Obtain a built runtime SDK directory from the runtime project.
The IDE does not compile Rust or require a runtime source checkout.
The CodeMirror bundle is committed. Rebuild it with `npm ci` and `npm run build` inside `editor_build/` only when editor dependencies or bundle exports change.

```sh
npm ci
npm run build -- /path/to/dist/runtime
npm start
```

Open `http://127.0.0.1:8001`.
The server serves `dist/` with the required isolation headers.
The build replaces `dist/`. It does not write runtime files into `src/`.
The default build includes no optional library pack.
The SDK determines which language and Content features are available.

To include libraries, select their built directories explicitly:

```sh
npm run build -- /path/to/dist/runtime \
  --library /path/to/dist/libraries/salix \
  --library /path/to/dist/libraries/spacetime
```

Select every declared dependency. For example, select Salix when SpaceTime declares a dependency on Salix.
The build rejects missing dependencies, duplicate names, and conflicting project or asset roots.
The build copies each complete pack, including its notices, into `dist/libraries/<name>/`.
The app reads `dist/libraries.json` to configure module, project, and asset roots.
Module sources load only when the runtime requests them.

See [the integration contract](src/INTEGRATION.md) for the SDK and library formats.

## Editor and REPL

Each tab contains one module. All open tabs supply local module sources.
The active module loads its imports from open tabs, the SDK standard library, or selected library packs.

```rascal
module Main

public int factor = 2;
int multiply(int n) = n * factor;
```

Enter `multiply(3);` in the REPL. The result is `6`.
Change `factor` to `3`. Enter the command again. The result is `9`.
The IDE reloads changed sources before the command. It retains unrelated REPL bindings.
A failed reload blocks the command and identifies the source error.
Edits made during execution apply to the next command.

The toolbar supplies new tabs, module reload, file download, file open, and settings.
The Play button and Ctrl/Cmd+Enter in the editor load the complete active module.
Tab names follow module declarations. The asterisk identifies unsaved changes.
Ctrl/Cmd+S saves the active file in browser storage. Page reload restores saved files.
The toolbar Save button downloads a copy. It does not replace the browser save.

### Type check on save

Use an SDK built with `scripts/package.py --checker`. Open Settings and help
and select **Type check on save**. Ctrl/Cmd+S saves the module and starts its
check. The editor underlines diagnostics in the checked source. Hover over
an underline to read the message, or select a diagnostic below the editor
to go to its source range. Editing the source clears its old marks.
Hover over a checked expression or name to see its inferred type. Save
after an edit to refresh the type information.
Ctrl+click a checked reference to go to its definition in a saved workspace
module. Use Cmd+click on macOS. When the checker finds several targets, choose
one from the list. After editing the definition, save its module and save
the caller again to refresh the link.

The first check loads the checker in a separate worker. Later saves reuse it.
The REPL has its own worker and session. Clear the setting to stop the checker
and remove its results. The checker can use saved editor sources and the
standard-library type models in the SDK. It loads library models on demand.
Some import groups reach interpreter limits. The IDE reports the failure and
keeps the worker ready for another save.

Enter evaluates a REPL command. Incomplete input continues on a new line.
Ctrl/Cmd+Enter submits input without automatic continuation.
The arrow keys recall command history. Ctrl+C or the Stop button interrupts execution.
Interrupt preserves session context. Reset discards the session and retains editor text.
Clear removes the transcript.

Static Content results display when the SDK supports them.
Interactive Content opens in an isolated iframe when the SDK supports Salix.
Selected packs supply explicit asset roots for that iframe.
Successful source reload closes a preview. Failed reload pauses it.

## Checks

Build `dist/` first. Then run:

```sh
npm test
```

The checks cover the Python build, the packaged SDK, and IDE browser interactions.
The browser checks use `/usr/bin/chromium`. Set `CHROMIUM_PATH` to use another executable.
The checks read enabled Content features from the SDK manifest.
To run only the build checks, use `npm run test:build`.
To run only the browser checks, use `npm run test:browser`.
With a checker SDK, run `npm run test:checker` for the opt-in, save, and worker check.
Run `node tests/browser.cjs --firefox` to check the UI with the Playwright Firefox installation.
Build with the Salix pack and an SDK with interactive Content support. Then run `npm run test:preview`.
This check uses the local Counter fixture and the selected Salix asset root.
Browser reports and screenshots go into `tests/artifacts/`.
Core protocol and language comparison checks belong in the runtime repository under `tests/wasm/`.
The IDE checks do not read runtime fixtures or sibling source directories.

## Hosting

See [GitHub Pages setup](docs/GITHUB_PAGES.md) for deployment steps and the isolation service worker.

Serve `dist/` through localhost or HTTPS. Supply these response headers:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

The runtime requires cross-origin isolation and `SharedArrayBuffer`.
GitHub Pages cannot set these headers directly.
The Pages service worker supplies the isolation headers. A first visit reloads once before editor startup.
Subsequent visits start directly. Worker updates do not force an active REPL to reload.
No remote service is required for evaluation.

See [third-party notices](THIRD_PARTY.md) for the copied interface assets and licenses.
Runtime and library notices remain in their packaged directories.

## License

Original project code is licensed under [MIT](LICENSE).
Copied upstream code and assets retain their own licenses. See [third-party notices](THIRD_PARTY.md).

The startup overlay uses the supplied animated logo. It remains visible until the first runtime is ready.
Startup errors remove the overlay and keep the diagnostic visible. Reset does not show the initial overlay again.
The IDE keeps its loader assets in `src/`. It does not require a newer SDK for this animation.
Run `npm run test:loading` after the build to check delayed startup, failure, and reduced motion.
