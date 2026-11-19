# Third-party notices

The original BetterRascal code is licensed under MIT. See `LICENSE`.
The copied components listed below retain their upstream licenses.

BetterRascal uses local copies of the following files from the BetterOCaml reference used by the original IDE.
The IDE source was copied from `rascal-wasm-interpreter/betterrascal` under decision D28.
The original library headers remain in the copied files.

| Component | Files | License and source |
| --- | --- | --- |
| BetterOCaml, by Jean-Baptiste Doderlein and contributors | `src/css/index.css`, `src/css/theme/*.css`, `src/css/icon.css`, `src/js/resizer.js`, interface layout | Apache License 2.0. See `src/licenses/Apache-2.0.txt`. Source: <https://github.com/jbdoderlein/BetterOCaml>. |
| CodeMirror 5.61.1, by Marijn Haverbeke and others | `src/js/codemirror/*`, `src/css/codemirror/*` | MIT. See `src/licenses/CodeMirror-MIT.txt`. Source: <https://codemirror.net/5/>. |
| Materialize 1.0.0, by the Materialize contributors | `src/js/materialize.min.js`, `src/css/materialize/materialize.min.css` | MIT. See `src/licenses/Materialize-MIT.txt`. Source: <https://github.com/Dogfalo/materialize/tree/1.0.0>. |
| Material Icons, by Google | `src/css/iconfont/MaterialIcons-Regular.*` | Apache License 2.0. See `src/licenses/Apache-2.0.txt`. Source: <https://github.com/google/material-design-icons>. |

The copied BetterOCaml styles retain their theme variables and layout rules.
The Rascal frontend adds responsive toolbar rules and REPL styles in `src/css/app.css`.
The copied themes remove the unused OCaml color variable.
The copied base stylesheet removes the unused OCaml result class.
The interface markup and application logic use Rascal module and worker operations.
The original resizer remains unchanged.

The Apache license text in `src/licenses/Apache-2.0.txt` comes from the BetterOCaml reference.
The MIT license texts come from the upstream CodeMirror and Materialize repositories.
BetterRascal does not include the OCaml runtime, OCaml mode, reference helper scripts, or service worker.

The build copies runtime and optional library notices into their own directories in `dist/`.
These packages supply their own provenance and licenses.
