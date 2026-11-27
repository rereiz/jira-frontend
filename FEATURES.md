# Features

## List view
- **Structured filters** that compile to JQL: involvement (assigned / reported / watching), assignee
  (one or several: me, unassigned, named people),
  project, status or status category, issue type, epic, sprint (active / future / named / none),
  labels (any / all), components, Tempo account, text, updated within N days, unresolved only, sort field and direction.
  Filtering on an epic lists the epic itself too, even when the other filters would leave it out.
  Typing an issue key in the search box lists that issue and its direct children (open ones only
  with "unresolved only"); the other filters are ignored.
  With labels chosen, the Epic filter only offers epics carrying them (or none of them, with "is not").
- **Project-aware options**: statuses and types come from the selected projects' workflows, epics
  from those projects, labels present in the results are listed first, and the assignee list shows
  people active in the project first (suspended and deactivated accounts are hidden).
- **JQL escape hatch**: "Show JQL" reveals the generated query; edit it and press Enter to run
  your own, then jump back to the structured filters. Your saved Jira filters are one click away.
- **Active filters stand out** (blue outline) and "Reset filters" returns to the default view.
- **Saved views** (localStorage) and **URL-mirrored state**, so any view is bookmarkable.
- **Grouping** by status category, sprint or epic (epics in rank order); approximate total count;
  load more.
- **Nesting**: a ticket whose parent is also listed (in the same group) sits indented under it,
  at any depth, e.g. epic → story → subtask. The ▾ / ▸ toggle on a parent hides or shows
  everything nested below it; `j` / `k` skip hidden rows.
- **Epic progress**: epics show a `⤷ done/total` badge for their child issues, like stories do for subtasks.
- **Drag to re-rank** when sorted by rank; epic groups can be re-ranked too.
- **Keyboard**: `j`/`k` move, `Enter` open, `x` select, `c` copy prompt, `o` open in Jira,
  `n` new issue, `/` focus text search, `Esc` close, `?` shows this list in the app.

## Issue panel
- Fields (parent, components, Tempo account, due date, original estimate, time remaining), sprint,
  labels, rendered description and comments (Jira's own HTML).
- **Relations**: where the ticket sits (epic › story › this), its children (an epic's issues or a
  ticket's subtasks, with done counts) and its issue links grouped as they read from this ticket
  ("is blocked by" first, open blockers highlighted). Click any of them to open it in the panel.
  "+ link" links this ticket to several keys at once (type or paste them, spaces or commas), with
  the link type read from this ticket ("blocks", "is blocked by", …; "relates to" by default).
  Hover a link for × to remove it, after a confirm.
- **Quick edits**: transition status, change or clear assignee ("assign to me"), move to another
  active or future sprint of the project's board or to the backlog, add/remove labels, post a comment.
- **Comments**: write in a Markdown subset (`**bold**`, `*italic*`, `` `code` ``, `[text](url)`, `<url>` link
  cards, `-` and `1.` lists, `#` headings, ``` code blocks). Your own comments have Edit, which opens
  them as that Markdown in place (Ctrl+Enter saves, Esc cancels). A comment the subset can't express
  exactly (tables, mentions, mixed formatting) gets "Edit in Jira" instead, so it is never changed by
  accident. Edited comments are marked "edited".
- **Time**: logged vs estimate with a progress bar, everyone's worklogs, and a log-time form
  (`1h 30m`, `45m` or hours like `1.5`, any past date, optional note). Your own entries have Edit
  (duration, date or note, in place) and Delete (confirmed in the row) links. These are Jira worklogs,
  which is where Tempo stores its time, so entries show up in Tempo timesheets.
- **Edit fields…**: a form built from the issue's edit metadata — summary, description, priority,
  parent, sprint, story points, dates, versions, custom selects, Tempo Account, Team, original and
  remaining estimate, request language, and more. Only changed fields are
  sent. Descriptions use the same Markdown as comments; ones it can't express exactly stay read-only
  with a link to Jira, so nothing is flattened.

## Create issue
`+ New issue` (or `n`): choose project and type; the form shows the required fields plus summary,
description, priority, labels, parent, assignee and sprint. The new issue opens in the panel.

## Bulk change
Check rows (checkbox, header select-all, or `x`) and a bar appears: add or remove a label, set or
clear the parent epic, or link every selected issue to one ticket (e.g. all "is blocked by" QBD-5),
for all selected issues at once, with per-issue results. Clear parent skips subtasks (Jira keeps a
subtask's parent whatever it is told; change the type to detach one) and lists them as failed.
**Convert N subtasks to task…** turns the selected subtasks into Task (or another standard type) in
their own project via Jira's bulk move, keeping each status (same id, else name, else category).
They leave their story and go under its epic, if it has one; those not done stay in the story's open
sprint (active, else future). A subtask's panel has the same "Convert to task…" next to its type, and its
parent is read-only in Edit fields. Watchers get no
update emails unless "Notify watchers" is ticked (skipping emails needs Jira or project admin rights).

**Move to project…** moves the selected issues to another project with Jira's bulk move: issue
types and statuses are matched by name, anything without a match must be mapped by hand, and the
dialog lists what changes before you confirm: new keys, a table of tickets whose parent is not
selected (they would arrive without one), each linked with its parent, with buttons to add those
parents (epics) to the move or deselect the tickets, and fields that exist only in a team-managed
source project, whose values are lost. Children of a moving ticket that are not selected are
listed as well, because Jira removes their parent link the moment the parent moves: add them to
the move or knowingly leave them, and the move waits for that choice. Selected subtasks whose
parent is not selected are listed with a button to add their parents (each parent brings all its
subtasks). Parents move before their children so epic links survive; subtasks move with their
parent. Large selections are split into requests and progress is shown per request.

## Board view
- Mirrors any Jira board's own column configuration; sprint boards get a sprint selector and show
  the sprint goal, kanban boards show open work plus recently resolved.
- **Drag a card to another column** to transition it (into that column's first status); drag onto
  a card in the same column to re-rank.
- Client-side filters: text, assignee (one or several, defaults to you), epic, labels, components and Tempo
  account, the last four with "is not".
  All but text and epic are kept when you switch views; the board you picked and the assignee are
  also remembered across reloads and restarts.
- **Hide columns** you don't use: the – on a column header (shown on hover) hides it on that board;
  hidden columns are listed with their card counts in the bar above, click one to bring it back.
- **Card colors**: under `?` → "Board card colors…", pick a color per label; cards carrying one
  get a tinted background and a colored edge. A card with several uses the top row (reorder with ↑).

## Timeline
- The board's project's open epics in rank order on a time axis (Weeks, Months or Quarters), with
  a today line and the board's recent and coming sprints along the top. Drag the date header to
  stretch or squeeze the scale anywhere between those presets, and the name column's right border
  to resize it; both are remembered. The axis always reaches the right edge of the window. ▸ on an epic (or Expand all)
  shows its child issues, each on its own row; a label filter narrows the epics.
- A bar runs from **Start date** to **Due date**. Without dates it is drawn dashed: from the sprint
  the issue is planned in (its latest), or for an epic from its child issues. A lone Due date is a
  short marker.
- **Drag a bar** to move it, drag an edge to change one date, or drag across an empty row to give an
  issue dates; Start and Due date are saved on release (the bar snaps back if Jira refuses).
  Clicking a bar or a name opens the issue in the panel.

## Planning
Your own priority order of the board's project's open epics, for display only: nothing is written to
Jira. Drag a row (or use ↑ ↓) to reorder; each row shows its labels, status and child issues done /
total, and clicking it opens the epic in the panel. The order is kept per project in this browser
(not shared with other browsers or people). Epics that appear later go to the bottom marked "new";
epics that are done drop off. "Reset to Jira order" (confirmed) starts over from Jira's rank.

## Reports
- **Burndown** for the board's active sprint: remaining work per day against an ideal line, with
  tiles for remaining, done, days left and average velocity.
- **Velocity** for the last 5–20 closed sprints: committed vs completed per sprint, with a
  3-sprint rolling average of completed work.
- **Throughput**: issues resolved per week in the board's project over the last 13–52 weeks, a
  4-week rolling average, and a trend tile comparing the last four complete weeks with the four before.
- Measured in issues by default, or in the board's estimation field (story points) when at least
  half the issues are estimated; switchable. Hover for values; every chart has a table view.

## Hand off to Claude Code
Every row and card carries a filled prompt as drag text — drop it on a terminal running Claude
Code and it pastes. Or click the `⧉ prompt` button beside a key, `Copy prompt` in the panel, or
press `c`. The template is editable (`?` menu → "Edit prompt template") with `{key}`, `{summary}`, `{url}`.

**▶ Claude** in the issue panel runs the ticket's Claude Code session in a tmux session named after
the key (`tmux attach -t QBD-133` reaches the same one from any terminal). It attaches when that
session is running, otherwise lists the worktrees whose directory or branch names the key (in the
repos under `CLAUDE_REPOS_ROOT`, default `~/git`) with Resume for their latest session, or starts a
new session in a repo you pick (the last one is remembered) with the filled prompt.

The session opens in a terminal dock inside the app window, one tab per ticket. Tabs stay connected
in the background, closing one only detaches, and the open tabs come back after a reload. The dock
sits at the bottom, left or right (the layout buttons in its tab bar); drag its inner edge to resize
it, and the arrow minimizes it to its tabs. Side, size and minimized state are remembered.

Needs the backend on the host with tmux and claude on PATH (`./start.sh`; `nix develop` provides
tmux); in the container the button says so. It only answers to pages served from this machine.
