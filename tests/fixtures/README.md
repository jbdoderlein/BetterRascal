# IDE preview fixture

`counter-source.json` supplies the Counter example and its required source modules to editor tabs.
It excludes the original core protocol test module, `CounterChecks`.
The preview check uses only these local copies. It does not read another repository.

The source came from the runtime project's `experiments/content-runtime/counter-source.json` on 2026-11-19.
The original preparation removed source documentation where required by the earlier runtime subset.
The source paths in the JSON are test identifiers. They are not local filesystem paths.

The Salix modules came from `cwi-swat/salix-core`, revision `3a803dfd11ede584201f43a741a9ef56b62da5c2`.
See `LICENSE.salix` for their BSD license.
The `vis::Text` module came from `usethesource/rascal`, revision `92135ec11c531a9d92697ba4ea158f16a496d119`.
Its license header identifies EPL 1.0. See `LICENSE.rascal`.

The test uses the selected Salix pack in `dist/` for JavaScript assets.
The IDE configures its asset root explicitly from the packaged manifest.
It checks preview events, source reload, failed reload, close, and reset.
It does not implement a Salix runtime or a general source library.
