---
name: budget
description: Budget mode for a long session. Shows a green, amber or red stage, says how to spend fewer tokens without lowering quality, and at red writes a handoff and stops before unverified delivery.
allowed-tools:
  - Read
  - Glob
  - Grep
  - Write
  - Edit
argument-hint: "[stage]"
arguments: [stage]
---

> **Needs Claude Code with the project folder open to save the handoff.** In chat, ask for the handoff as text and save it yourself.

# /budget -- spend less, keep the quality

## What this can and cannot know

- A script can only **estimate** token use from the conversation transcript.
- It cannot see the real usage limit of your plan, such as a 5-hour window. A session can hit that limit while the stage still reads green.
- Never state a usage number you did not read from a budget notice, a status screen or the user. With no number, say "unknown".

## Arguments

- `stage` (optional): `green`, `amber` or `red`, when the user wants to set it. With no argument, use the latest budget notice.

## Which stage applies

| Stage | By default | Where it comes from |
|---|---|---|
| green | under 80% of the session budget | no notice |
| amber | from 80% | a `[BUDGET STAGE: AMBER]` notice, or the user |
| red | from 95% | a `[BUDGET STAGE: RED]` notice, or the user |

In the full edition a hook prints the notice. The session budget is `session_budget_tokens` in the project's `.forge/profile.json`, and `budget_amber_pct` and `budget_red_pct` there change the thresholds. A budget of 0 turns budget mode off. Without the hook, the stage is whatever the user says, or amber after the host warns about usage.

When asked about the budget, answer in three lines: the stage and where it came from, what you are doing about it, and that the number is an estimate (or unknown).

## Quality floor

**Planning, architecture, security and review never move to a cheaper model, in any stage.** Treat a task you cannot classify the same way. If the model already in use is stronger than the project default, keep it.

Only mechanical work may use a cheaper model, and only in amber or red: renames, reformatting, repeating an already settled pattern, collecting search results. A change that needs a correctness decision is not mechanical.

If a budget notice names a `route` command, run it before moving work to a cheaper model and follow its answer.

## Amber: narrow down

- Read the lines you need, not whole files. Search before opening.
- Run the tests that cover the change. The full check still runs before delivery.
- Give mechanical work to a cheaper model, within the floor above.
- Finish what is started before starting anything new.

## Red: hand off and stop

1. Finish the current step. Start nothing new.
2. **Do not commit, push, open a pull request, merge, deploy or publish** unless the full check already passed on exactly what you would deliver. If the budget cannot cover that check, hand off. Unverified work is not delivered.
3. Complete the handoff. The hook may already have written `HANDOFF.md` (or `.vibepromptrig/HANDOFF.md`); fill in its last section. Otherwise propose the text and ask before writing a file into the project. Never overwrite a handoff someone else wrote.

   ```markdown
   # Handoff
   - Goal:
   - Done, with the command and result that prove it:
   - Not done or not verified:
   - Next step:
   - Branch and last commit:
   ```

4. Keep secrets, keys, passwords, email addresses, personal paths and customer data out of the note. The hook screens for common secret shapes only, so read the note before sharing it.
5. Say that you stopped, why, and where the handoff is. Permissions from this session do not carry over to the next one.

Nothing restarts a session that ran out. The user starts the next one and points it at the handoff.
