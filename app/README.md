# KB Viewer

A lean web viewer/editor for the markdown knowledge base in `../kb`. Node +
TypeScript + Fastify. No build step — TypeScript runs directly via `tsx`.

## Run

```bash
cp ../.env.example ../.env   # fill in the AUTH_* trio; the server exits without it
cd app
npm install
npm run dev      # http://localhost:4000, auto-reloads on file changes
npm run mcp      # stdio MCP server for local agent/client integrations
```

In a checkout the server opens a sample knowledge base in `../kb`: two spaces
on quantum mechanics, copied from `dev/seed/`, each its own git repo.
`npm run dev` makes it on its first run, and `npm run dev:reset` makes it
again from scratch, so a test can change anything in it. Keep real pages
somewhere else: the server refuses to open the KB an installed crescent on
this computer uses, unless `KB25_DEV_REAL_KB=1` is set, and `dev:reset` only
ever deletes a KB it made itself.

On macOS, `npm run app:install` adds `~/Applications/crescent dev.app`, so the
viewer opens like any other app (Cmd+Space, "crescent dev"). It has its own
name and bundle id, so an installed `crescent.app` stays as it is beside it,
with its own window position and storage. It starts the server
if it is not already running and opens the viewer in its own window, the native
app in `shell/mac/`, which it builds with `swiftc` (Xcode or its Command Line
Tools).
The server runs in the background and logs to `~/Library/Logs/kb25-viewer.log`;
closing the window quits it. A server you started yourself with `npm run dev`
keeps running. Re-run `npm run app:install` after moving the checkout or
switching Node versions.

`npm run uat:install` adds a third app, `~/Applications/crescent UAT.app`, for
the maintainer to use `main` every day on their own pages. It runs the main
checkout's server on the knowledge base the installed crescent uses, on port
25251, with the Node the installed copy ships. It also points the `crescent`
connector in Claude Code and the Claude app at the main checkout's MCP server.
`npm run uat:update` fast-forwards the main checkout to `origin/main`, and
crescent UAT runs the new code from its next start. `npm run uat:uninstall`
removes the app and gives the connector back to the installed copy. Keep the
installed crescent: it is how a checkout knows which KB to refuse, and the
fallback when `main` breaks. `scripts/uat.mjs` says more.

It binds to `localhost` only, so nothing outside this machine can reach it.
Keep it that way. Sign-in is one static username/password: repeated wrong
answers cost that caller a cooldown, which slows guessing without making the
form safe to publish, and a wider bind puts it on the network in cleartext
unless something in front of it terminates TLS. To share a knowledge base with
the team, give each person their own copy and let the
`kb/` space repos sync through their own git remotes (`KB_SYNC=1`) rather than
pointing everyone at one exposed process.

## Configuration (env vars)

| Var          | Default        | Meaning                                  |
|--------------|----------------|------------------------------------------|
| `KB_DIR`     | `../kb`        | Path to the content folder; in a checkout, `../kb` is the sample KB. The MCP server also reads it from `~/.config/kb25/.env`. |
| `KB25_DEV_REAL_KB` | off     | Let a checkout's server open the KB an installed crescent uses. Every edit made there is a real commit. |
| `PORT`       | `4000`         | Port to listen on.                       |
| `HOST`       | `localhost`    | Bind address. Leave it — a wider bind exposes the login form (see Run). |
| `SITE_TITLE` | `Knowledge Base` | Name shown in the sidebar/title.       |
| `AUTH_USERNAME` | required   | Username for browser sign-in.            |
| `AUTH_PASSWORD` | required   | Password for browser sign-in.            |
| `AUTH_SESSION_SECRET` | required | Secret used to sign session cookies. |
| `TRUST_PROXY` | off          | Believe `x-forwarded-*`. Only behind a real reverse proxy. |
| `KB25_UPDATE_CHECK` | on    | Installed copies check GitHub for a newer release (at most every 6 hours) and offer an Update button. `0` turns that off. |
| `KB25_RELEASES_URL` | the GitHub releases | Where that check and the update look. For testing updates against a local copy. |
| `KB25_FEEDBACK_RELAY` | the feedback relay | Where the feedback dialog's reports go: a relay built from [`@elmir-mamedov/feedback`](https://github.com/elmir-mamedov/feedback). For testing against `wrangler dev` (`http://localhost:8787`). |
| `KB25_TELEMETRY_URL` | the collector | Where the daily usage report goes once the person has agreed to send one (`src/telemetry.ts`). A checkout sends none unless this is set, for testing against a local collector. |
| `KB25_CLAUDE_PATH` | searched | The `claude` program the chat runs. Unset, the viewer looks on `PATH` and in the usual install folders; set, it uses only this. |
| `KB25_CODEX_PATH` | searched | The same for `codex`. |

```bash
KB_DIR=/path/to/kb PORT=8080 SITE_TITLE="Team Wiki" npm start
```

The session cookie is `HttpOnly` and `SameSite=Lax`, and picks up `Secure` when
the request arrives over HTTPS. Behind a proxy that terminates TLS, set
`TRUST_PROXY=1` so `x-forwarded-proto` and `x-forwarded-for` are believed — the
viewer reads the first to know it is on HTTPS and the second to tell callers
apart for the sign-in cooldown. Leave it off otherwise: unproxied, a caller
writes those headers itself.

## What it does

- Walks `kb/` and builds the sidebar tree (folder + `index.md` = a section).
- Requires sign-in before viewing or editing pages.
- Renders each `.md` page: frontmatter title + tags, markdown body, `[[wiki-links]]`,
  code highlighting.
- Gives every heading an anchor, a hover `#` that copies `space/page#anchor`, and an
  "On this page" rail listing the page's `##`/`###` sections.
- Carries inline notes: select a phrase and leave a `task`, `remark` or `highlight`
  on it, stored as a comment in the page's own Markdown. An `agent` note is the
  fourth kind — written over MCP, drawn pink, and resolve-only in the browser.
- Searches the current space from the sidebar box (Cmd/Ctrl+K), optionally
  narrowed to pages carrying chosen labels.
- Labels pages: the ⋯ menu's "Labels" sets coloured markers such as "Draft" or
  "Needs review". A page lists their names in frontmatter (`labels: [Draft]`);
  each space's palette, `<space>/_labels.json`, owns their colours (ten named
  swatches). Labels show as chips under the page title and dots in the sidebar.
- Opens a Dashboards hub per space from the chart button in the corner
  (`/_dashboard?space=<key>`):
  - `/_dashboard/tasks` — open task notes, grouped by page.
  - `/_dashboard/labels` — pages filtered by label (a page must carry every
    ticked one) and searched; the state is in the URL. Labels are created,
    renamed, recoloured and deleted here, and a rename or delete rewrites every
    page carrying the label, archived ones included, in one commit.
- Shows the page's last-updated date from `git log` (falls back gracefully).
- Edits existing pages in the browser at `/_edit/<slug>`.
- Validates frontmatter before saving.
- Auto-commits saved page changes in the `kb/` Git repo as
  `Update <path>.md via web`.
- Serves attachments from `kb/_assets/` at `/_assets/...`.
- Sends feedback to the developer from the corner's speech-bubble dialog:
  a message, screenshots and opt-in diagnostics, through the shared feedback
  relay ([`@elmir-mamedov/feedback`](https://github.com/elmir-mamedov/feedback)
  draws the dialog and runs the relay). Reports that can't go yet wait in a
  `feedback-outbox` folder (in KB25's home when installed, else
  `~/.config/kb25/`) and are retried.

## Chat

The sparkles button in the corner opens a chat drawer on every page. It runs
the person's own Claude Code (`claude -p`) or Codex (`codex exec`)
non-interactively, one process per message, with the kb25 MCP server
attached, so the chat can answer questions and, when asked in so many words or
with the **Write to KB** toggle, write pages. Each thread runs on one engine
for life; with both ready, the drawer offers a switch for new chats. It needs
Claude Code 2.1.259 or Codex 0.157.0 or newer, installed and signed in; the
drawer says what is missing.

- `src/agent-cli.ts` holds what both engines share: finding the program (a
  launcher-started server has a bare `PATH`, so the usual install folders are
  searched too), checking it, and running a turn as a child process, through a
  shell for a Windows `.cmd` shim. Turns run from a folder in the system temp
  directory, one per KB, because both programs read `CLAUDE.md` and
  `AGENTS.md` files in the folders above where they run, and a KB inside a
  repository would hand them the repository's.
- `src/claude-cli.ts` runs Claude Code: `--session-id` starts a thread's
  session and `--resume` continues it; `--strict-mcp-config` attaches kb25
  alone; `--tools WebSearch,WebFetch` leaves no shell or file tools;
  `--setting-sources project` keeps the person's plugins and hooks out while
  still using their sign-in (`--bare` would not, and `--safe-mode` drops
  `--mcp-config`).
- `src/codex-cli.ts` runs Codex: `exec --json`, resumed by the session id
  Codex reports; kb25 attached with `-c mcp_servers.kb25.*`, its tools
  approved up front (exec has nobody to approve a write);
  `--ignore-user-config` keeps the person's config out but not their sign-in;
  the shell, apps, browser and computer tools are disabled and the sandbox is
  read-only, leaving kb25 and live web search. The chat's instructions go in
  an `AGENTS.md` in Codex's own working folder. Codex sends messages whole, and
  one followed by a tool call is shown as activity rather than as the reply.
- `src/chat.ts` runs turns on the server, so one survives the page that started
  it: a page that loads mid-turn replays it from `/_chat/threads/<id>/events`.
  It also holds the system prompt. When a turn writes, the server reads its
  kb25 tool calls and appends a report of the pages created, updated, moved or
  deleted, and the images added or deleted, with links; the model only adds a
  caveat.
- Images can go with a message, picked with the paperclip under the box or
  dropped onto the drawer. The model sees a JPEG copy the browser draws (no
  more than 1568 pixels a side, since the server cannot shrink an image), as
  base64 image blocks for Claude Code and `-i` for Codex, and gets each
  original's path in a `<kb25-attachments>` block, so it can put one on a page
  with `kb_add_image`. That path is the only file outside the KB the chat can
  reach; it still has no file tools.
- `src/chat-store.ts` keeps each thread as JSON in `<KB_DIR>/.kb25/chat/threads`,
  beside the spaces rather than in one, so no space commits a conversation.
  A message's images are kept in `<KB_DIR>/.kb25/chat/images/<thread>`, and
  deleted with the thread.
- The chat's MCP server commits as `... via chat` (`KB25_COMMIT_VIA=chat`).
- A launcher-started server does not quit when KB25's window closes while a
  turn is still running; it waits for the turn to end, and stays if a page is
  opened again before then.

## MCP server

The MCP server runs over stdio and exposes the same Markdown knowledge base to
MCP clients for both reading and writing. Every write is auto-committed in the
`kb/` Git repo as `... via mcp` (mirroring the web editor's `... via web`).
`KB25_COMMIT_VIA` changes that suffix; the viewer's chat starts its copy with
`chat`, so its edits commit as `... via chat`.

```bash
cd app
npm run mcp
```

Read tools:

- `kb_list_spaces` — returns the spaces (top-level containers).
- `kb_get_space_instructions` — reads a space's standing instructions and its
  write token.
- `kb_list_pages` — returns the navigation tree. Supports `space`.
- `kb_get_page` — reads one page by slug. Supports `format`: `parsed` or `raw`.
  The parsed form lists the page's `sections` with the anchor each heading links by,
  and as `archivedLinks` the links on it that lead into the archive.
- `kb_list_notes` — returns the inline notes left on pages. Supports `slug`,
  `space`, `kind` and `limit`.
- `kb_search` — searches titles, slugs, tags, summaries, and Markdown body text.
  A body hit also reports the `section` it fell under.

These see live pages only: `kb_get_page` refuses a page in the archive (an
archived page, or one an archived page, folder or space holds). The archive has
tools of its own, for work that is about it, which read_me's `archive` module
says how to use:

- `kb_list_archive` — lists the pages in the archive. Supports `space`.
- `kb_search_archive` — searches them as `kb_search` searches the live ones.
- `kb_get_archived_page` — reads one, as `kb_get_page` reads a live one.

Write tools (auto-commit to Git):

- `kb_create_page` — single-shot create from `parent` + `title` + `body`
  (optional `tags`, `summary`).
- `kb_create_folder` — create a section (a folder with its own `index.md`).
- `kb_rename_folder` — rename a section, moving the pages under it.
- `kb_update_page` — replace a page's full raw Markdown (frontmatter validated).
- `kb_add_image` — copy an image file on this machine (an absolute `file` path)
  into a space's `_assets/` and return the `_assets/…` link a page shows it by.
- `kb_delete_image` — delete an image from a space's `_assets/` by that link.
  Refuses while any page still links to it, and names those pages.
- `kb_add_agent_note` — leave a pink note on the block containing a quoted
  passage. Refuses a quote it cannot find, or finds in more than one block.
- `kb_resolve_agent_note` — take back one of those notes by id. Agent notes only;
  a person's note is closed by addressing it in a `kb_update_page` call.
- `kb_archive_page` / `kb_restore_page` — toggle archived frontmatter flags
  (reversible; works on section subtrees).
- `kb_move_page` — move a page or section under a new parent (collisions auto-suffix).
- `kb_rename_page` — change a page's URL slug (its last path segment) in place.
- `kb_delete_page` — permanently delete a page or section subtree.
- `kb_create_space` — create a new top-level space with its own `index.md`.

Prompts (commands the person runs; the model cannot call them):

- `write-up` — have the agent write a page instead of answering in the chat.
  With a `topic`, writes up that; without one, writes up every question after
  it in the conversation. Claude Code runs it as `/mcp__crescent__write-up` and
  passes only one word per argument, so there it is run without a topic.
- `write-up-off` — back to answers in the chat.

> The stdio server has no auth, so it trusts its local client with these writes.
> If it is ever exposed beyond a single trusted user, gate the write tools.

Resources:

- `kb://page/{+slug}` — read raw Markdown for a live page as `text/markdown`.

Example Claude / Claude Desktop config:

```json
{
  "mcpServers": {
    "crescent": {
      "command": "/Users/elmir.mamedov/dev/flux/app/node_modules/.bin/tsx",
      "args": ["/Users/elmir.mamedov/dev/flux/app/src/mcp.ts"],
      "env": {
        "KB_DIR": "/Users/elmir.mamedov/dev/flux/kb"
      }
    }
  }
}
```

Example Codex CLI config (`~/.codex/config.toml`):

```toml
[mcp_servers.crescent]
command = "/Users/elmir.mamedov/dev/flux/app/node_modules/.bin/tsx"
args = ["/Users/elmir.mamedov/dev/flux/app/src/mcp.ts"]

[mcp_servers.crescent.env]
KB_DIR = "/Users/elmir.mamedov/dev/flux/kb"
```

### Where it finds the knowledge base

`KB_DIR` comes from the environment first, then from the `.env` files beside
the server (a checkout's, or an install's), and last from a per-user file that
works wherever the server runs from:

```bash
mkdir -p ~/.config/kb25
echo 'KB_DIR=/absolute/path/to/kb' > ~/.config/kb25/.env
```

When `KB_DIR` does not exist the server refuses to start, rather than serve an
empty knowledge base. The crescent installer reads the per-user file too, and
offers to use the knowledge base it names. An installed crescent registers its
own bundled copy of this server with Claude Code and the Claude app, so neither
needs a hand-written entry.

## Scripts

- `npm run dev` — watch + reload, on the sample KB (made first if missing).
- `npm run dev:reset` — replace `../kb` with a fresh copy of the sample KB.
- `npm start` — run once.
- `npm run app:install` — install the `crescent dev.app` launcher (macOS).
- `npm run uat:install` — install `crescent UAT.app`, `main` on your own KB, with the connector on `main` too (macOS).
- `npm run uat:update` — fast-forward the main checkout that crescent UAT runs.
- `npm run uat:uninstall` — remove crescent UAT and give the connector back to the installed copy.
- `npm run typecheck` — type-check with `tsc --noEmit`.
