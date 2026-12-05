# Spaces by Really Good

Interactive interior-design visualization that each household runs as its own
Claude artifact, on its own Claude plan. This repo is the engine: the files a
household's Claude installs into a new artifact (the "Home").

Status: **v0.0.1 – install pipeline test only.** The files here are a stub that
proves the install path (manifest, download, publish). The real engine arrives
after the code split.

## Layout

| Path | What |
|---|---|
| `manifest.json` | Product name, engine version, and every file to install, with sha256 |
| `index.html` | The Home shell (8 lines). Published as the Home's `index.html` |
| `engine/` | Engine code, styles and data, installed under `engine/` |
| `landing/index.html` | Landing page of the public Engine artifact (mirror) |

## Install

Open the landing page and follow it. A household's Claude downloads
`manifest.json` from this repo at a release tag, downloads every file it lists,
and publishes them as a new artifact in the household's own account.

License: MIT (see `LICENSE`).
