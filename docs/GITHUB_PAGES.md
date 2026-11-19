# GitHub Pages setup

The source repository can remain private while the Pages site is public.
A private repository requires a GitHub plan that supports Pages for private repositories.
All files in the deployed site are public, including JavaScript, Wasm, Rascal sources, and assets.

## Required runtime change

The current build is not ready for GitHub Pages.
The runtime requires cross-origin isolation and `SharedArrayBuffer`.
The local server sets COOP and COEP response headers. GitHub Pages cannot set these headers directly.

An isolation service worker is the proposed next step. Its design and implementation remain pending.
It must supply the isolation headers and reload the page after its first activation.
Browser checks must cover worker startup, interruption, resource reads, and Salix frames.
Checks must also cover the repository URL prefix, first visits, updates, and cached versions.
No service worker or deployment workflow is included yet.

## Configure deployment after that change

1. Push this repository to its private GitHub repository.
2. In the repository, open **Settings > Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Build a versioned runtime archive in the private runtime repository. Store it as a private release asset.
4. Add an Actions secret that permits read access to that runtime release. Use a token with access only to the required repository. The workflow must use it only during the build.
5. Add a Pages workflow that downloads the selected runtime archive, extracts it, builds the IDE, uploads `dist/` with `actions/upload-pages-artifact`, and deploys it with `actions/deploy-pages`.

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
