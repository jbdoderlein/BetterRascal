# Third-party notices

The original BetterRascal code is licensed under MIT. See `LICENSE`.
The copied components below retain their upstream licenses.

## BetterOCaml UI

Source: <https://github.com/jbdoderlein/BetterOCaml/tree/2944851942197656ec80dc22a325b1793a0399d9>.
Revision: `2944851942197656ec80dc22a325b1793a0399d9`, branch `ui-cleanup`.
Copyright: Jean-Baptiste Doderlein and contributors.
License: Apache License 2.0. See `src/licenses/Apache-2.0.txt`.

The page layout, base stylesheet, themes, icon stylesheet, resizer, and parts of the editor setup are adapted from this revision.
The interface uses Rascal modules and a Rascal REPL. It excludes OCaml phrase execution, Merlin, and the OCaml runtime.
The obsolete Materialize and CodeMirror 5 assets are removed.

## CodeMirror 6

Source: <https://codemirror.net/>, by Marijn Haverbeke and contributors.
License: MIT. See `src/licenses/CodeMirror6-MIT.txt` and `src/licenses/CodeMirror6-NOTICE.txt` for the copied dependency notices.
`editor_build/package-lock.json` pins the editor dependencies and build tool.
`editor_build/entry.js` specifies the bundle exports.
`src/js/codemirror6.js` is the generated local bundle. It needs no CDN at runtime.

## Material Icons

Source: <https://github.com/google/material-design-icons>, by Google.
The local WOFF and WOFF2 files use Apache License 2.0. See `src/licenses/Apache-2.0.txt`.

## Runtime and optional libraries

The build copies the runtime and optional library notices into their own directories in `dist/`.
Those packages supply their own provenance and licenses.
The isolation worker belongs to BetterRascal. It is not copied from the BetterOCaml offline worker.
