# UI redesign

Confirmed on 2026-11-19. The user approved porting the BetterOCaml `ui-cleanup` interface and CodeMirror 6.
Reference revision: `2944851942197656ec80dc22a325b1793a0399d9`.
Source: <https://github.com/jbdoderlein/BetterOCaml/tree/2944851942197656ec80dc22a325b1793a0399d9>.

Use the new toolbar, tabs, native dialogs, themes, responsive layout, and CodeMirror 6 editor.
Keep the module editor on the left and the Rascal REPL on the right.
Keep automatic module reloads and preserved REPL bindings.
Ctrl/Cmd+S saves in browser storage. The toolbar Save action downloads a file.
Keep interruption, Content previews, optional library roots, and Pages isolation.
Do not add OCaml phrase execution or Merlin features.
Remove CodeMirror 5 and Materialize paths after integration.
Keep the static Python build. Commit the CodeMirror bundle with its reproducible build sources and upstream notices.

The coordinating contributor owns `src/js/app.js`, integration checks, and this record.
Editor and page tasks use separate writable files and the editor interface below.

## Editor interface

`new RascalEditor(parent, {value, label, autocomplete, onChange, onSubmit, onSave})` creates the editor.
The global class supplies `getValue()`, `setValue(text)`, `getModuleName()`, `setLabel(label)`, `setAutocomplete(enabled)`, `requestMeasure()`, `focus()`, `hasFocus()`, `hasSelection()`, and `destroy()`.
`onChange` runs for document changes. `onSubmit` reloads the complete active module. `onSave` saves in browser storage.
The class does not provide the old CodeMirror API.

## Integration checks

The final full browser checks pass in Chromium and Firefox: 94 checks per browser.
The checks cover native dialogs, completion, search, module header updates, saving, download, reloads, interruption, and Content output.
Desktop and mobile screenshots were inspected. The mobile viewport change keeps the command input visible.
The isolated editor check verifies keyboard actions, undo, metadata callbacks, syntax colors, accessibility, and editor destruction.
The editor bundle rebuild is reproducible with the locked dependencies.

All 16 Salix preview cases pass. Pages checks pass with the Salix pack in Chromium and Firefox.
The final static build selects no optional library pack.

A clean source export builds the static site from the SDK with the new bundle and license files.
The exported build contains no Materialize or CodeMirror 5 paths.
