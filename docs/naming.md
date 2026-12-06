# crescent and KB25

The app was called KB25 through 0.12.0, and KB25 stays its internal name. Its name is written crescent, in lowercase, even where a sentence, a heading or a menu starts with it.

## What says crescent

Only what people see is renamed:

- page text, window titles and menus, and the installer's messages;
- `crescent.app` and `crescent.lnk`. They were `Crescent.app` and `Crescent.lnk` through 0.22.0, and an update removes those first, since a disk that ignores case takes either name for the other;
- the name Claude Code and the Claude app register the MCP server under, `crescent`, which they show and their Claude knows it by. It was `kb25` through 0.22.0, and an update renames it without asking, as the person chose to connect it then.

The folder new installs keep their pages in stays `~/Crescent`, as installed copies already use it.

## What keeps kb25

Everything else keeps the `kb25` spelling, because installed copies and stored data depend on it:

- the `KB25_*` environment variables (an update from 0.12.0 hands the new installer `KB25_UPDATE` and `KB25_HOME`);
- the install folders and `kb25.zip`;
- the `KB25`/`KB25.exe` executable, and the `local.kb25.viewer` bundle id, which the macOS window's storage and position hang on (crescent dev's is `local.kb25.viewer.dev`);
- `.kb25/` and `~/.config/kb25/`;
- browser storage keys;
- the `kb25:note` marker;
- the `kb25` MCP server id the chat drawer attaches;
- the feedback app id.
