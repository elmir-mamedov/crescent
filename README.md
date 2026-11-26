# crescent

crescent is a personal knowledge base that runs on your
computer. Pages are Markdown files in a folder you own, organised into spaces,
and you browse and edit them in your web browser. A built-in chat, driven by
Claude Code or Codex, answers questions and writes pages, and the Claude app
and Claude Code can work with the same pages through an MCP connection.

## Features

- **Spaces and pages.** Each space is a folder of Markdown files and its own
  git repository. Folders group pages into sections, and the sidebar shows the
  tree; pages are moved and reordered by dragging them.
  A new knowledge base starts with an example space, on quantum field theory,
  that shows what pages can hold; it can be changed or deleted like any other.
- **Reading.** Pages render with code highlighting, math (KaTeX) and Mermaid
  diagrams. Links between pages keep working when a page is moved or renamed.
  Every heading has a link, and longer pages get an outline beside the text.
- **Editing and history.** Pages are edited in the browser as Markdown, and
  each save is committed to the space's repository. The Diff view shows a
  page's past revisions. A page can be downloaded as a Markdown file or a
  PDF, and a page with the pages under it, or a whole space, as a website to
  put online or open from disk.
- **Organising.** Labels mark pages with coloured tags such as "Draft". Search
  covers the current space and can be narrowed by label. Pages can be
  archived and restored, and pages you haven't opened yet are marked in the
  sidebar. A page opened by accident can be marked unread again.
- **Notes.** Tasks, remarks and highlights can be attached to a passage of a
  page. A dashboard collects open tasks, and another lists pages by label.
- **Chat.** A side panel on every page sends questions to Claude Code or Codex
  and shows the answers. On request, it writes or updates pages, then lists
  the pages it changed, with links.
- **Space instructions.** Each space can carry standing instructions (such as
  language, tone or format) that the chat and other AI clients follow when
  they write there.
- **Light and dark themes.**

## Requirements

- macOS or Windows. The installer brings its own copy of Node.js, so nothing
  needs to be installed beforehand, and it doesn't need administrator rights.
- For the chat: Claude Code 2.1.259 or later, or Codex 0.157.0 or later,
  installed and signed in.

## Installation

**macOS**: in Terminal, run:

```bash
curl -fsSL https://github.com/elmir-mamedov/crescent/releases/latest/download/install.sh | bash
```

**Windows**: in PowerShell, run:

```powershell
irm https://github.com/elmir-mamedov/crescent/releases/latest/download/install.ps1 | iex
```

The installer asks a few yes/no questions; pressing Enter accepts each default.
It installs crescent into `~/Library/Application Support/KB25` on macOS or
`%LOCALAPPDATA%\KB25` on Windows, and keeps pages in a `Crescent` folder in
your home folder. If it finds an existing knowledge base, it offers to use
that instead. It can also connect crescent to the Claude app and to Claude
Code.

After installation, crescent opens from Spotlight on macOS or the Start menu on
Windows.

## Using crescent

crescent is an app with a window of its own and its own icon in the Dock or
the taskbar. It runs a small server on your computer, which accepts
connections from this computer only. Closing the window quits crescent, as
quitting any app does, and so does the power button in the top-right corner;
links to other sites open in your default browser. It needs macOS 13 or
later, or Windows 10 or 11 with the Microsoft Edge WebView2 Runtime, which
comes with Edge; without WebView2, crescent opens in your default browser
instead and quits with the power button.

**Getting started.** On first launch, a short animated walk around the
example space shows how to find your way. The rest of onboarding comes in a
few more short parts, which the **Onboarding checklist** in the top-right
corner starts whenever you like. **Help**, in the top-right corner, opens the
checklist again and has a short guide to crescent, read-only and up to date
with each version.

**Writing pages.** Create a space from the spaces page, then add pages and
folders from the sidebar. **Edit** opens a page's Markdown. Saved changes are
committed to the space's git repository, so earlier versions stay available.

**Using the chat.** The sparkles button in the top-right corner opens the
chat. The chat answers questions in the panel. It writes to the knowledge base
only when asked directly, for example "write a page about…", "add this to the
KB", or "write it down" after an answer, or when **Write to KB** is switched
on under the message box. New pages go into the space being viewed, and the
chat lists every page it created or changed when it finishes.

The chat runs the Claude Code or Codex installed on your computer, under the
account it is signed in with, so its use counts against that account's plan.
When both are available, a switch under the message box picks one for each
new chat. Two menus under the message box set the model and effort level for
the next message, from those that Claude Code or Codex offers. The chat starts
on Opus 5.5 for Claude Code and on GPT-6-Sol for Codex (GPT-6-Luna while
GPT-6-Sol isn't available to the account), both at extra high effort, and
keeps your last choice for each program. The model settings in your own
Claude Code or Codex configuration don't apply to the chat. To show the chat
an image, attach it with the paperclip under the message box or drop it onto
the chat; it can then describe it, or put it on a page. Conversations, and the
images attached to them, are stored in the `.kb25/chat` folder of your
knowledge base, separate from the spaces.

**Using crescent from Claude.** Once connected during installation, the Claude
app and Claude Code can search, read and write your pages through crescent's
MCP server, which they list as crescent. Changes made this way are committed
like any other edit, and the sidebar marks the new pages until you open them.
To have Claude answer by writing pages instead of in the chat, run crescent's
**write-up** command: in the Claude app it is in the **+** menu under crescent,
where you can type a question for it to write up; in Claude Code, type
`/mcp__crescent__write-up`, and every question you ask after it becomes a page.
**write-up-off** (`/mcp__crescent__write-up-off`) goes back to answers in the
chat.

## Updating and removing

When a new version is available, crescent installs it before it opens: the
next time you open it, it asks you to **Install update** and opens once that
is done. If the update can't be installed, for example without an internet
connection, crescent says so and opens on the version you have. While
crescent is already open, a notice appears in its bottom-right corner instead,
whose **Update** installs it in the background and reloads the page. Pages and
settings are kept.

Running the install command again also updates crescent when a newer version
exists. When crescent is already up to date, the command offers to remove it.
Removing crescent leaves your pages in place.

## Feedback

The speech-bubble button in the top-right corner sends a bug report or
suggestion to the developer, with optional screenshots and an optional email
address for a reply. Each report includes crescent's version, the operating
system, the browser and its window size. Errors crescent ran into are added
unless you untick them, and **Diagnostic logs**, the end of crescent's log,
only if you tick it. The dialog shows everything that goes before you send.
Reports written while offline are sent once a connection is available.

## Usage statistics

crescent asks once whether it may send anonymous usage statistics. Until you
answer, and if you say no, it sends nothing, and it works the same either way.
With them on, it sends one small report a day while it's open: its version
and your system, and for each day of the week before that you used crescent,
how many pages you opened and how many were written in the editor, by the chat
and by other AI apps, each as a range such as 2-4 rather than the number. A
report carries no ID and nothing from your pages, their names, your files or
your searches, and the server keeps only daily totals, not the reports or
where they came from.
**See exactly what's sent**, in the card that asks and in **Help**, shows the
report as it would go. You can turn statistics on or off in **Help** at any
time. The code that builds the report is
[`app/src/telemetry.ts`](app/src/telemetry.ts).

## Development

The application is in [`app/`](app/README.md), and repository guidelines are
in [`AGENTS.md`](AGENTS.md).

## License

crescent is licensed under the [Apache License 2.0](LICENSE); see also
[`NOTICE`](NOTICE). The software by others that it includes is listed, with
the text of each license, in `THIRD_PARTY_NOTICES.txt`, in the `app` folder
of an installed copy (see [Installation](#installation)).
