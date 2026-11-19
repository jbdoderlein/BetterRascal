# Rascal editor bundle

The static Python IDE build copies the committed browser bundle. It does not run npm.
Use this private package only to rebuild the editor dependencies.

```sh
npm ci --prefix editor_build --ignore-scripts
npm run build --prefix editor_build
```

The lock file pins the dependency versions and integrity hashes.
The build writes `src/js/codemirror6.js` and `src/licenses/CodeMirror6-MIT.txt`.
The original build sources use the MIT license in `LICENSE`.
The adapted BetterOCaml editor theme and features retain their Apache attribution in `src/licenses/CodeMirror6-NOTICE.txt`.

Load the browser scripts in this order:

1. `js/codemirror6.js`, which defines `CM`.
2. `js/rascal.js`, which defines `RascalLanguage`.
3. `js/editor.js`, which defines `RascalEditor`.

## Editor contract

```js
const editor = new RascalEditor(parent, {
  value: 'module Main\n',
  label: 'Module Main',
  autocomplete: false,
  onChange(editor) {},
  onSubmit(editor) {},
  onSave(editor) {},
});
```

The constructor does not call `onChange`.
The native CM6 `EditorView` is available as `editor.view`.
The class supplies only the confirmed methods. It does not supply a CM5 interface.

- `getValue()` returns the current document text. CM6 normalizes line separators to LF.
- `setValue(text)` replaces the document through a normal undoable transaction. It preserves the label, completion setting, and undo history.
- `onChange(editor)` runs synchronously after a document transaction, including `setValue`. The callback can call `setLabel` safely.
- Selection, focus, label, and completion-setting changes do not call `onChange`.
- `getModuleName()` reads the current header and returns its qualified name, or `null`. It removes identifier backslashes. It does not change file metadata.
- `setLabel(label)` sets the editable element's accessible label.
- `setAutocomplete(enabled)` controls completion on typing. Ctrl+Space remains available when automatic completion is disabled.
- `hasSelection()` checks all CM6 selection ranges. `hasFocus()` reports native editor focus.
- `focus()`, `requestMeasure()`, and `destroy()` use the native view operations.

The editor does not store file names, source URIs, or saved-file state. The application owns that metadata.
Ctrl/Cmd+Enter calls `onSubmit(editor)` for the whole document, including when text is selected.
Ctrl/Cmd+S calls `onSave(editor)`.
The editor includes search, undo, two-space indentation, bracket matching, and bracket closure.
It does not include OCaml phrase execution or Merlin.

## Isolated check

Install the repository's Playwright development dependency first. Then run:

```sh
npm run check --prefix editor_build
```

The check serves an isolated editor page. It does not build or serve the IDE's `dist/`.
It uses `/usr/bin/chromium`. Set `CHROMIUM_PATH` for another Chromium executable.
The check covers module headers, callback timing and metadata changes, keyboard actions, completion, accessibility, and the native view lifecycle.
