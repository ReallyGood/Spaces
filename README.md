# Spaces by Really Good

Interactive interior-design visualization that each household runs as its own
Claude artifact, on its own Claude plan. This repo is the engine: the files a
household's Claude installs into a new artifact (the "Home").

Status: **engine 0.2.x** – the real app (plan, design, 3D) runs from these files,
installed into each household's own Home artifact. Add-ons (mods) let one Home
have features of its own without forking the engine.

## Layout

| Path | What |
|---|---|
| `manifest.json` | Product name, engine version, and every file to install, with sha256 |
| `changelog.json` | What changed per version, in the words a household reads |
| `npm/` | CSS-only package that tells a Home a new version exists; built by `tools/build-release-package.py` |
| `index.html` | The Home shell. Published as the Home's `index.html` |
| `engine/` | Engine code, styles and data, installed under `engine/` |
| `engine/guides/` | Guides the household's Claude follows (router: `engine/AGENT.md`) |
| `mods/` | Optional add-ons, not installed by default (`engine/guides/mods.md`) |
| `landing/index.html` | Landing page of the public Engine artifact (mirror) |

## Install

Open the landing page and follow it. A household's Claude downloads
`manifest.json` from this repo at a release tag, downloads every file it lists,
and publishes them as a new artifact in the household's own account.

License: MIT (see `LICENSE`).
