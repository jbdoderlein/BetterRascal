# GitHub Pages setup

The source repository can remain private while the Pages site is public.
A private repository requires a GitHub plan that supports Pages for private repositories.
All deployed files are public, including JavaScript, Wasm, Rascal sources, and assets.

## Deployment

`.github/workflows/pages.yml` builds and deploys `dist/` on pushes to `main` and on manual runs.
It downloads the private `v0.1.22` runtime release and checks its archive hash before extraction.
This SDK includes the checker. Enable **Type check on save** in Settings and help to use it.
The default deployment has no optional library packs.

In **Settings > Pages**, set **Source** to **GitHub Actions**.
In **Settings > Secrets and variables > Actions**, add `RUNTIME_READ_TOKEN`.
Use a fine-grained token with **Contents: read** permission for `jbdoderlein/rascal-wasm-interpreter`.
The workflow uses it only during the SDK download. It does not include the token in the site.

Push to `main`, or open **Actions > Deploy GitHub Pages > Run workflow**.
Wait for the `build` and `deploy` jobs to complete. Open the deployment URL.

## Browser isolation

The user confirmed the staged SharedArrayBuffer error and approved isolation on 2026-11-19.
The runtime requires cross-origin isolation. GitHub Pages cannot set COOP and COEP headers directly.
`isolation.js` registers `isolation-worker.js` within the deployment directory.
The worker supplies these headers for same-origin responses:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: cross-origin
```

On a first visit, the page reloads once after the worker takes control.
Editor startup waits, so this reload occurs before an editor session is created.
On subsequent visits, the page starts directly. A worker update does not force an active REPL to reload.
The worker uses network responses and does not keep an offline cache.
The browser can retain normal HTTP cache entries. The worker revalidates its requests.
The worker URL and its default scope follow the site directory, including `/BetterRascal/`.

HTTPS or localhost and service worker support are required on hosts without isolation headers.
If worker registration fails, startup displays an error. If isolation still fails after the first reload, startup stops instead of reloading again.
Hosts that already supply the isolation headers start directly without installing a worker.

Salix application frames remain opaque and allow scripts.
The runtime requests scripts and stylesheets with anonymous CORS unless the document specifies a `crossorigin` attribute.
Asset hosts must supply suitable CORS headers. GitHub Pages supplies `Access-Control-Allow-Origin: *`.

## Checks

Build `dist/`, then run:

```sh
npm test
npm run test:pages
```

The Pages check uses a server without isolation headers under `/BetterRascal/`.
It checks first visits, repeat visits, worker updates, REPL execution, preserved interruption context, on-demand module imports, and project resource reads.
To include the Salix frame check, build with the Salix pack, then run:

```sh
npm run test:pages -- --salix
```

Add `--firefox` to use the Playwright Firefox installation instead of Chromium.

## Workflow details

The build job needs `contents: read`. The deployment job needs `pages: write` and `id-token: write`.
The deployment job uses the `github-pages` environment.
Keep tokens out of source files, `dist/`, browser configuration, and uploaded artifacts.
Pin the runtime version and its archive hash for each deployment.

The static build uses Python. It does not require Rust or npm dependencies:

```sh
mkdir -p sdk
tar -xzf rascal-wasm-runtime-0.1.1.tar.gz -C sdk
python3 scripts/build.py sdk/runtime
```

Optional packs are selected with `--library`. SpaceTime requires the Salix pack too.
Deploy only `dist/`.

GitHub documents Pages workflows at:
<https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages>.

## Executed checks on 2026-11-19

The Pages checks pass in Chromium and Firefox, with and without the optional Salix pack.
They cover the first reload, repeat visits, worker updates without session loss, REPL execution, interruption, module imports, resource reads, and Counter events in an opaque frame.
The nine build checks, packaged SDK smoke check, and 87 IDE browser checks also pass.
