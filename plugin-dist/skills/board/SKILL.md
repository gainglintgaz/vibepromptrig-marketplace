---
name: board
description: Shows one board of everything open - milestones with due dates, then Now, Next and Later - with the decisions waiting for you and a paste-ready start prompt for each item. Use when asked what is open, what is due, what to start next, or to refresh BOARD.md.
allowed-tools:
  - Read
  - Glob
  - Grep
  - Write
  - Edit
argument-hint: "[refresh]"
arguments: [refresh]
---

> **Needs Claude Code with the project folder open.** It reads `STATE.json` and `PENDING_APPROVALS.md` and can write `BOARD.md`. In chat, paste those two files and ask for the same board.

# /board -- what is open, when it is due, and how to start it

## Arguments

- `refresh` (optional): write the board to `BOARD.md`. With no argument, show it and write nothing.

## Where the board comes from

The board is a view. It keeps no data of its own, so it cannot drift from the files it reads.

| File | Gives the board |
|---|---|
| `STATE.json` | `milestones` (id, title, due date) and `tasks`: id, title, owner tool, stage, `type`, `due`, `horizon`, `milestone`, owned `paths`, `acceptance`, `dependsOn`. Also `ownerActions`: steps only you can do. |
| `PENDING_APPROVALS.md` | Open decision cards (see `/decide`). Each shows on the board with its options and recommendation. |

If the project has the `forge board` command, use it: `forge board` prints the board, `forge board --write` saves `BOARD.md`, `forge board --check` lists what is missing and exits 1 when something is. The steps below give the same result by hand.

## The fields

- **Owner tool:** `claude-code`, `grok-build`, `grok-bot` or `antigravity`. Anything else is shown, with a warning that it is not one of the four. Items for you (owner actions and decisions) show as "You".
- **Type:** `build`, `review`, `research`, `docs`, `release`, `decision`, `owner` or `probe`. A task with no type counts as `build`.
- **Due date:** the task's own `due` (YYYY-MM-DD), else its milestone's due date, else `unscheduled`. Every `unscheduled` item is listed as a problem: ask for a date, never invent one.
- **Horizon:** the task's `horizon` (`now`, `next` or `later`) when set. Otherwise stage decides: `ready`, `active`, `review` is Now; `queued` or `blocked` is Next; `parked` is Later. Open decisions and owner actions are Now.
- Tasks in stage `done` are not listed. They count toward the milestone's progress: done tasks divided by all tasks that name the milestone.

## Build it by hand

1. Read `STATE.json`. If it is missing, say so and stop; do not make one up.
2. Make the milestone table: id, title, due date, progress (`40% (2/5)`). Mark a milestone `OVERDUE` when its due date has passed and tasks remain.
3. Put every open item in one of **Now**, **Next**, **Later**. Within a lane sort overdue items first, then by due date (`unscheduled` last), then by priority number (lower first), then by id.
4. One table row per item: id, title, type, tool, due date, note (`OVERDUE`, `waits for T3`, `blocked`).
5. Add **Decisions waiting for you**: one line per open card with its due date and the answer to type, such as `D7a`.
6. Add **Problems**: items with no due date, an owner that is not one of the four tools, an unknown milestone.
7. Add **Start prompts**: one block per item (below).

## The start prompt

Each item gets text that can be pasted into the tool named on it. Use this shape and fill in only what the file says:

```text
You are working on <project> as <tool>. Task <id>: <title>.
Type: <type>. Due: <date> (milestone <id>: <title>).
Files you own (touch only these): <paths>.
Done when: <acceptance>
Wait for: <unfinished dependencies>
First read <CLAUDE.md, GEMINI.md or AGENTS.md> in the project root. Start from a fresh branch off <the project's default branch, e.g. origin/main>. Write the failing test first, then the change, then run the targeted tests.
Open one pull request. Do not merge, publish, deploy or force push. Put open questions into PENDING_APPROVALS.md as decision cards, not into chat.
Report: the pull request link, test results with counts, and what remains.
```

For a decision, the prompt is the card (options, norm, recommendation, due date) and the line `Answer with: D7a`. For an owner action, say that an agent cannot do the step and ask for the link, the steps, the time and how to undo it.

Say plainly that a one-click start is not confirmed on any host: the board gives a command or a prompt to paste, nothing starts by itself.

## Rules

- Never copy a secret, key, token or an absolute path on your machine into the board. Replace it with `[removed]`.
- Never change a stage, a due date or an owner to make the board look better. To change the plan, change `STATE.json` (`forge state set T1 due 2026-12-09`, `forge state milestone M2 --title "Board" --due 2026-12-10`) or ask.
- Writing `BOARD.md` into a project that has none needs a yes first. Rewriting an existing `BOARD.md` is fine; it is generated.
- A board lists work and decisions. It does not grant permission to do any of them: merging, publishing, deploying and spending still need their own approval.
