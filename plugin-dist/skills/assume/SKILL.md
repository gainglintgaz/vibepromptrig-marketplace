---
name: assume
description: Before building, show a short table of what was checked and what is only assumed, ask one batched question about the unverified items that would change the result, and re-plan only what a "no" or a correction affects. Use before any build step, and when the user answers lines such as "A2 no".
argument-hint: "[task or reply]"
---

> **Needs Claude Code with your project folder open.** It reads project files to check each line. In chat, paste the files that matter and ask for the same table, then answer it the same way.

# /assume -- say what you are guessing before you build

## When

Before building anything that rests on a fact nobody checked. Also when the user answers a line
(`A2 yes`, `A2 no: use Neon Auth`). For risky or unclear designs use `/architect-probe`; this is the
light version for everyday work.

## 1. Check first, cheaply

For each thing the plan relies on, try to settle it yourself: read the file, search the code, run a
read-only command. A line is `VERIFIED` only with evidence you looked at in this session. Everything
else is `ASSUMED`, including what you remember or what seems obvious. Never open secret or
credential files to check a line.

## 2. Write the table

Plain words, one line per item, and only items that matter: aim for six lines or fewer. Two or more
spaces separate the columns. The second block lists the plan steps and the lines each one needs.

```text
A1  VERIFIED  Settings page file exists   evidence: src/settings.tsx line 1
A2  ASSUMED   Sign-in stays on Clerk   if wrong: HIGH (rework sign-in)   check: read the auth config   -> question
A3  ASSUMED   New files go under src/features/   if wrong: low   check: list src/   -> proceeding

S1  Protect the settings page   needs: A2
S2  Add the settings screen   needs: A3
S3  Add the menu link   needs: S2
```

- `if wrong:` is `HIGH` or `low`. HIGH means the result changes, work is thrown away, or it touches
  money, production, deletion, publishing, security or personal data. Those areas are always HIGH.
  If you cannot tell, it is HIGH.
- `check:` says how anyone could verify the line.
- `needs:` names lines or earlier steps; write `needs: -` for none.

Save it as `.vibepromptrig/assumptions.md` (add a `Task:` line above it) when the project already
keeps that file or the user agrees to it; otherwise keep it in your reply or the plan document.
Start a fresh table for a new task. A completion receipt marks the list as unmatched unless the
`Task:` line is the same as the receipt's scope name or description.

## 3. Ask once, or proceed

- **Unverified and HIGH:** ask. Put all of them in **one batched question**, then stop work on the
  steps that need them. A HIGH line that no step names holds every step.
- **Unverified and low:** do not ask. Mark it `-> proceeding`, use your stated default and keep the
  line as the record of what you chose.
- **Verified:** nothing to ask.

Show the table, then the question, ending with how to answer:

> Reply in one message: `A2 yes`, `A2 no`, or `A2: <what is true>`.

Steps that do not depend on an open question may go ahead.

## 4. Apply the answer

One reply can answer several lines (`A2 yes, A3: put them in app/`). Any line can be answered,
verified ones too.

| Reply | Record on the line | Then |
|---|---|---|
| `A2 yes` | `-> yes` | Continue as planned |
| `A2 no` | `-> no` | Re-plan the steps that needed A2; if you do not know the right answer, ask for it |
| `A2 no: use Neon Auth` or `A2: use Neon Auth` | `-> changed: use Neon Auth` | Re-plan the steps that needed A2 around the correction |

Re-plan **only** the steps that name that line, and the steps that build on them. Leave the others
as they are. The exception: a `no` or a correction on a HIGH line that no step names holds every
step until the plan is redone. Then rewrite the line to match the new plan. If a reply is unclear or names a line that
does not exist, say so and ask again; do not guess what was meant.

Silence is not a yes. A HIGH line stays open until it is answered or you verify it yourself.

## 5. Report what stayed unverified

When you report the work, list every line that was never checked against evidence, including the
ones the user said yes to: a yes is their decision, not proof. Where the project has the completion
tools, the completion receipt copies these lines from `.vibepromptrig/assumptions.md` by itself, and
`assumption-ledger.mjs gate <file>` in that tools folder checks the table. Without them, copy the
lines into your report.
