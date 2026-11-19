# GitHub Pages setup

The source repository can remain private while the Pages site is public.
A private repository requires a GitHub plan that supports Pages for private repositories.
All files in the deployed site are public, including JavaScript, Wasm, Rascal sources, and assets.

## Staged deployment before isolation

The user selected this order on 2026-11-19: deploy the page first, confirm the expected runtime error, then implement isolation.
`.github/workflows/pages.yml` builds and deploys `dist/` on pushes to `main` and on manual runs.
It downloads the private `v0.1.0` runtime release and checks its archive hash before extraction.
The default deployment has no optional library packs.
No isolation service worker is included.

## Configure the first deployment

1. In **Settings > Pages**, set **Source** to **GitHub Actions**. This step is complete.
2. In **Settings > Secrets and variables > Actions**, add `RUNTIME_READ_TOKEN`. Use a fine-grained token with **Contents: read** permission for `jbdoderlein/rascal-wasm-interpreter`. The workflow uses this token only to download the private SDK.
3. Push the workflow to `main`, or open **Actions > Deploy GitHub Pages > Run workflow**.
4. Wait for the `build` and `deploy` jobs to complete. Open the URL shown by the deployment job.
5. Check that the editor loads, the status is **Error**, and the transcript contains **This REPL requires SharedArrayBuffer**. Report this result before isolation work starts.

Do not treat an Actions failure, missing asset, or blank page as the intended runtime error.
If the workflow reports a missing token, add the secret and rerun it.

## Pending isolation work

The runtime requires cross-origin isolation and `SharedArrayBuffer`.
The local server sets COOP and COEP response headers. GitHub Pages cannot set these headers directly.
An isolation service worker is the proposed next step. Its implementation remains pending until the user confirms the staged result.
It must supply the isolation headers and reload the page after its first activation.
Browser checks must cover worker startup, interruption, resource reads, Salix frames, repository URL prefixes, first visits, updates, and cached versions.

`npm run test:pages` checks the current staged behavior locally without isolation headers under `/BetterRascal/`.
It checks the visible error, editor loading, SDK asset URL, and absence of a service worker.

The workflow needs `contents: read`, `pages: write`, and `id-token: write` permissions.
Its deployment job uses the `github-pages` environment.
Keep tokens out of `src/`, `dist/`, browser configuration, and uploaded artifacts.
Pin the selected runtime version so that each deployment uses a known SDK.

The build step can use Python directly. It does not require Rust or npm dependencies:

```sh
mkdir -p sdk
tar -xzf rascal-wasm-runtime-0.1.0.tar.gz -C sdk
python3 scripts/build.py sdk/runtime
```

To include optional libraries, download and extract their archives too. Pass each extracted pack with `--library`.
Select both Salix and SpaceTime when adding the SpaceTime pack.
The default build has no optional library pack.

Deploy only `dist/`. Do not deploy the source checkout or private release credentials.

GitHub documents Pages workflows at:
<https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages>.
