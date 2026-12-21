# The installer

What is here runs on people's computers, with their rights, before crescent does:

- `install.sh` (macOS) and `install.ps1` (Windows) download a private Node.js and the latest release's `kb25.zip`, then run `setup.mjs`.
- `setup.mjs` is one wizard for both systems.
- `launcher.mjs` is what crescent's window runs to start the server (see `app/shell/AGENTS.md`).
- `common.mjs` is what they share. Its header maps an installed copy's folder.
- `mac-app.mjs` writes `crescent.app`.

Each file's header says how it works. These are the rules for changing them.

## The wizard

- The people who install crescent are not developers, and install it with the one-liners in the root `README.md`.
- Every question is a `[Y/n]` that Enter answers safely. Keep the questions few: anything a person must type is a bug.
- `KB25_UPDATE=1` runs the same installer unattended, for the in-app update. There is no terminal, and every question is answered no, since an update never changes an install-time choice. So any new question must still make sense answered no.

## Updates

An update restarts crescent on the new version.

- With the window open, the update closes it the way quitting closes it and opens it again, so the new version's window code runs.
- With no window open, the server restarts in the background.
- Run by hand, an update closes an open window too, before it replaces the app, so no old `KB25.exe` outlives it holding its shell folder and the window's mutex.

## An installed copy

- Every install and update trims the private Node.js to its `node` program (no npm, no headers), so nothing an installed copy runs may count on npm. It keeps working without git, too.
- It runs on loopback only, as every crescent does, since crescent has no sign-in. Copies installed before 0.27.0 still set `AUTH_DISABLED=1` in their `.env`, which the server ignores.
- It listens on the first free port from 25250, written to its `.env`, clear of the 4000 that dev servers start on.
- An install or update moves a copy that KB25 0.5.0 or earlier put on 4000–4099 there. The restarted server answers the old port for five minutes (`KB25_MOVED_FROM`), so the page that started the update finds the new version. Drop that move once those copies have updated.
- Its folders, `kb25.zip`, the `KB25_*` variables and the rest keep the `kb25` spelling (`docs/naming.md`).

## The old page-writing skill

Releases up to 0.22.0 copied a page-writing skill into `~/.claude/skills/kb-page-authoring/`. Setup removes that copy only when every byte in it is crescent's (`removeShippedSkill` in `common.mjs`). It leaves anything else there for the person to delete, as the 0.23.0 update message tells them.

## Trying a change

The release workflow installs every release for real on macOS and Windows runners, updates it in place, and smoke-tests it (`app/scripts/smoke-installed.mjs`). A change to what the installer or the launcher does on Windows is also tried in the maintainer's Windows VM, with the `windows-vm` skill. Offer that to the maintainer rather than deciding it.

The maintainer reads this folder's diff before every release (the `release` skill). An issue or a report that asks for a change here goes to them as a question first (Security, in the root `AGENTS.md`).
