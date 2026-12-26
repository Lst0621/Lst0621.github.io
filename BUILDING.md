# Lst0621.github.io

## Prerequisites

- Node.js
- Emscripten (`emcc` / `em++`) for WASM builds
- CMake >= 3.15

## Install

```bash
cd lib && npm install
```

## Upgrade site dependencies

### npm packages

From `lib/`, run `npm outdated` to see available updates. Use `npm update <package>`
for an update within the range in `package.json`, or `npm install <package>@<version>`
to select a new range. Review the manifest and lockfile diff, then run
`npm ci`, `npm run build`, and `npm test`. Include the changed manifest or
lockfile in the upgrade commit so Pages builds use the tested versions.

### PDF.js viewer

The npm build downloads Mozilla’s prebuilt viewer during its `prebuild` step.
To upgrade it:

1. Choose a [Mozilla PDF.js release](https://github.com/mozilla/pdf.js/releases)
   and find the SHA-256 digest for its `pdfjs-<version>-legacy-dist.zip` asset.
2. In [prepare-pdfjs.sh](scripts/prepare-pdfjs.sh), set `version` and replace
   the checksum with the digest for that exact ZIP. In
   [paper_reader.ts](lib/page/paper_reader.ts), update the version in the
   `/assets/pdfjs/<version>/web/viewer.html` path to match.
3. From `lib/`, run `npm run build`. The first build for the new version
   downloads and verifies the archive. Later builds reuse the extracted viewer.
4. Serve the repository root and open `/paper/?id=2612.35538&viewer=pdfjs`.
   Confirm the PDF renders, advance to page two, and use the viewer switch
   to check native mode. Commit the script and reader changes together.
   Generated files under `assets/pdfjs/` stay out of Git.

## Build TypeScript

```bash
cd lib && npm run build
```

Bundles all `lib/page/*.ts` and `lib/common/*.ts` entry points with esbuild and writes outputs to `assets/js/`.

## Lean links in the paper reader

The HTML paper reader adds **Lean** links from a JSON file with three fields:
`paper` (versioned arXiv ID), `source` (base URL), and `links` (arXiv HTML element
ID to a file and line under `source`). The reader picks the file from the
paper's entry in `lib/data/papers.ts`, in this order:

1. `leanLinks`: a URL or site path, for a mapping kept elsewhere.
2. `leanCommit`: `lean_links.json` at that commit of the repository in the Lean link.
   The links open the same commit. To pick up newer Lean work, push the Lean
   repository, then update this SHA.
3. Neither: `lean_links.json` at the latest commit of that repository.

## Build website assets (local verification)

Build outputs are **not committed**; they are produced into `assets/` and can be served locally for quick verification.

```bash
# Build WASM to a CI-style folder
cd lib/tsl/wasm
cmake -S . -B wasm_out_ci -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=emcc -DCMAKE_CXX_COMPILER=em++
cmake --build wasm_out_ci -j

# Copy WASM to website assets
cd ../../../..
mkdir -p assets/wasm
cp -v lib/tsl/wasm/wasm_out_ci/*.js assets/wasm/
cp -v lib/tsl/wasm/wasm_out_ci/*.wasm assets/wasm/

# Build JS to website assets
cd lib && npm run build
```

Then serve the repo root with any static server and verify the site loads:

- `/assets/js/...`
- `/assets/wasm/wasm_*.js`
- `/assets/wasm/wasm_*.wasm`

## Build WASM

```bash
cd lib/tsl/wasm && ./build.sh
```

Compiles C++ sources to WebAssembly via Emscripten. Output goes to `lib/tsl/wasm/wasm_out_ci/` (same folder as `build.sh` / CI and `build_assets_local.sh`).

## Test

### TypeScript (Jest)

```bash
cd lib && npm test
```

Runs Jest and writes JSON results to `assets/test/results.json`.

For human-readable output only (no JSON file):

```bash
cd lib && npm run jest
```

### C++ unit tests (Google Test)

Core sources: `lib/tsl/core/gtest/` → `lib/tsl/core/native_build/`

```bash
cd lib/tsl/core && ./test_build.sh
```

Apps geometry (Voronoi): `lib/tsl/apps_geometry/gtest/` → `lib/tsl/apps_geometry/native_build/`

```bash
cd lib/tsl/apps_geometry && ./test_build.sh
```

## Feature branch workflow helpers

The repository includes shell helpers for the common site + `lib/tsl` branch
workflow:

```bash
./cut_feature_branch.sh [site-branch] [tsl-branch] [remote]
./cut_feature_branch.sh <site-branch> --site-only [remote]
./sync_feature_branch.sh [site-branch] [tsl-branch] [remote]
./push_feature_branch.sh [site-branch] [tsl-branch] [remote]
./push_feature_branch.sh --site-only [site-branch] [remote]
./fetch_bases.sh [remote]
./check_local_branches_merged.sh [--repo <path>]
```

Use `--site-only` when you want to cut a site branch without touching the
`lib/tsl` checkout.

Use `push_feature_branch.sh --site-only` when `lib/tsl` already has newer
commits and you only want to push the site repo.

