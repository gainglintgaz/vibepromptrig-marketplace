---
name: decide
description: Keeps one queue of open decisions, each with options, the industry norm, a recommendation and a default. Records your answers with a date and does not ask a standing question twice.
allowed-tools:
  - Read
  - Glob
  - Grep
  - Write
  - Edit
argument-hint: "[answer]"
arguments: [answer]
---

> **Needs Claude Code with the project folder open.** It reads and edits three Markdown files in your project. In chat, paste your queue file and your answer, and ask Claude for the updated text.

# /decide -- one queue of decisions, answered once

## Arguments

- `answer` (optional): A reply such as `D7a`, `D7b D8a`, `D7: your own answer`, optionally followed by `always`. With no answer, list the open decisions.

## Files

| File | Holds |
|---|---|
| `PENDING_APPROVALS.md` | The queue. A decision card is one dated section in it, next to any other approvals. |
| `DECISIONS.md` | The log. Answered cards move here, newest on top. |
| `.vibepromptrig/preferences.md` | Standing preferences: answers given with `always`. |

Create a file only when you first need to write to it, and ask before the first write into a project that has none of them.

If the project has the `forge decide` command, use it (`forge decide list`, `forge decide apply "D7a"`, `forge decide apply --auto`) instead of editing by hand. The steps below are the same.

## The card

One section per decision, one line per field, ids numbered `D1`, `D2`, ... and never reused (look in all three files for the highest).

```markdown
## 2026-12-04 -- [D7] Where do project notes live? (LOW)

**Status:** PENDING
- Due: 2026-12-08
- Reversible: yes
- Impact: low
- Touches: none
- Topic: notes-location
- a) one Markdown file in the repo -- effort S, risk low
- b) an issue tracker -- effort M, risk low, needs network
- Norm: a short record per decision, kept with the code, because decisions get lost in chat.
- AI-native: the agent researches the options and drafts the record; you only approve.
- Recommendation: a) because every tool can read a file, and it works offline.
- Default if no answer by the due date: a)
```

- The priority in the heading is `LOW`, `MEDIUM`, `HIGH` or `URGENT`. `Reversible` is `yes` or `no`. `Impact` is `low`, `medium` or `high`.
- `Touches` is `none`, or any of `money`, `production`, `deletion`, `publishing`, `security`.
- `Topic` is a short stable name, so the same question is recognized when it comes back.
- Do the research before writing the card. A card without options, the norm and why it exists, the AI-native way and a recommendation with its reason is not ready.
- Use `Default if no answer by the due date: none` when no default should ever apply.

## Before asking anything

1. Read `.vibepromptrig/preferences.md`. If it answers the question (same topic or same question, and the chosen option is still offered, compared with its punctuation: `C++` is not `C#`), do not ask: follow it and record it in the log, unless the card must always be asked (see below). If two stored answers could apply, ask.
2. Read `DECISIONS.md` and the open cards. If the question is already answered or already waiting, do not add it again.
3. Otherwise add one card. Ask by impact: if a choice is small and easy to undo, act and note it rather than opening a card.

## Defaults and standing preferences

A default applies only when **all** of these hold: the card is complete with no field written twice, the due date has passed (the day after it, or later), `Reversible: yes`, `Impact: low`, priority `LOW` or `MEDIUM` written in the heading, `Touches: none`, and neither the question nor any option is about money (any price or currency amount counts), production, deletion, publishing or security. Judge "past the due date" by today's real date. When anything is missing or unclear, ask.

**Money, production, deletion, publishing and security are always asked.** Neither a default nor a standing preference answers them. An earlier standing answer is shown next to the card as a reminder. A standing preference also does not answer a card that is not marked reversible, or one marked `Impact: high`.

## Listing

Print each open card in full, then the answers that standing preferences or due defaults can settle now, and end with one line:

`Approve all recommendations: D7a D8b`

## Applying an answer

1. Check every answer first: the id is open exactly once and the letter names exactly one of its options. If any answer is unclear, change nothing and ask.
2. Add to `DECISIONS.md`, above the newest dated section:

   ```text
   ## 2026-12-09 (decision D7)

   - [APPROVE] [project-name] **D7: Where do project notes live?** -> a) one Markdown file in the repo
     - Context: card opened 2026-12-04; answered
     - Status: PERMANENT
     - Card:
       > (the card's lines, quoted)
   ```

   For a default write `default, due date <date> passed` and `Status: TEMPORARY`. For a standing preference write `standing preference <date>`.
3. If the answer ended in `always`, add or replace a section in `.vibepromptrig/preferences.md`. Change only that section: the file is yours to edit, so keep your notes and every other section as they are.

   ```text
   ## notes-location
   - Question: Where do project notes live?
   - Answer: one Markdown file in the repo -- effort S, risk low
   - Kind: option
   - Since: 2026-12-09 (from D7)
   ```

   Copy the option's full text; use `Kind: own words` for an answer that is not one of the options.
4. Remove the card from `PENDING_APPROVALS.md`. Leave every other section as it was.

Apply one answer set at a time. `forge decide apply` holds `PENDING_APPROVALS.md.lock` while it writes; if a stopped run left that file behind, check that no other run is active, then delete it.

A card records a choice. Doing what was chosen still needs the usual permission for that action.
