# crescent's window

crescent's window is a native app around the system's web view.

- `mac/KB25.swift` (WKWebView) is `~/Applications/crescent.app` itself.
- `windows/Program.cs` (WebView2, .NET Framework 4.8) is `KB25.exe`. Setup copies it out of `app/` into `<KB25_HOME>/shell/<version>/`, because Windows locks a running program's files and an update replaces `app/` while the window is open.

Each file's header says how it runs. These are the rules for changing them. The two windows behave alike, so a change to one is made in the other too, unless only one system needs it.

## Opening

The window runs the launcher (`app/installer/launcher.mjs`). The launcher starts the server unless one answers, and prints its address, which the window opens.

- The address is `/_launch`. While a newer release is out, an installed copy opens there on the update gate. The gate installs the update before the app opens, and lets the person in on the old version only if the update fails. Otherwise the window goes straight to `/`.
- Until that first page has loaded, the window stays hidden behind a small loading window, `splash.html`, which `build:shell` builds into both.
- Opening crescent while its window is open brings that window forward. On Windows, a named mutex keeps one `KB25.exe`. A copy that holds the mutex but neither answers nor shows a window that does is ended, and the new one opens in its place.

## Closing

- Closing the window, or quitting it, sends `POST /_quit?when=idle`.
- The power button stops the server, which says `quit` on `GET /_window`, and the window closes.
- A server restart ends that stream without `quit`, so the window stays open and listens again.
- An update goes further and restarts the window too (`app/installer/setup.mjs`), so that the new version's window code runs.

## Navigation

Navigation is part of crescent's security (Security, in the root `AGENTS.md`). Keep these rules when changing either window's navigation policy:

- Links that leave crescent, and links asked for in a new window, go to the default browser.
- Only http(s) and mailto go there.
- No sandbox stops a frame navigating itself, so both windows cancel any frame navigation that leaves crescent.

## Building and trying

- `npm run build:shell` builds both into `shell/build/`, each where its tools are: the macOS one with `swiftc`, and the Windows one with the .NET SDK, on any system. `--require mac,windows` fails instead of skipping.
- Both ship in `kb25.zip`, so `npm run build:release` runs on macOS with the .NET SDK (`DOTNET` names a `dotnet` not on `PATH`). CI builds each on its own system, and the release smoke test opens the installed one.
- To try a change in crescent dev, run `npm run app:install` from your worktree, so the dev window is the one you built. Run it again from the main checkout when the worktree goes (the `ship-change` skill).
- A change to the Windows window is tried in the maintainer's Windows VM too, with the `windows-vm` skill. Offer that to the maintainer rather than deciding it.
- `KB25`, `KB25.exe` and the `local.kb25.viewer` bundle id keep their names, because the macOS window's storage and position hang on the bundle id (`docs/naming.md`).
