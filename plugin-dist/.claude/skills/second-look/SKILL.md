---
name: second-look
description: After a review FAIL/HOLD, or after one repair of the same cause already failed, writes read-only outside-diagnosis prompts for 2+ different tools (grok, antigravity, claude, codex) plus a COMPARE.md to reconcile their answers. Rotates tools so one model's blind spot is not repeated. Writes prompts only; dispatches nothing. Also holds W2/W3 work until a second model or an owner waiver is on record.
allowed-tools:
  - Read
  - Glob
  - Grep
  - Write
  - Bash(git rev-parse *)
  - Bash(git log *)
  - Bash(git show *)
  - Bash(git ls-tree *)
  - Bash(git grep *)
argument-hint: "<review_path> [tools]"
arguments: [review_path, tools]
---

> **Needs Claude Code.** It reads the review file and git history from your project folder and writes prompt files into it. In chat, paste the review text and ask Claude for an outside-diagnosis prompt in the shape below instead.

# /second-look -- outside root-cause diagnosis, rotated across tools

## Arguments

- `review_path` (required): Repo-relative path to the review artifact that FAILed/HOLDed: a REVIEW.md, a ROOT-CAUSE.md, a PR review comment saved to a file, or the /ship blocked result saved as docs/diagnosis/<head12>/REVIEW.json (its reviewArtifactPath).
- `tools` (optional): Comma-separated outside tools to write prompts for. Default: grok,claude. Use at least two different vendors.

Use it when the in-pipeline `diagnostician` was refused or its repair still HOLDed, when two repairs
of the same cause failed, or when a stalled item is classified DEFECT by a stall census. Evidence
(owner record, 2026-10-02): two defects that survived two owner repairs each were solved first-pass by
read-only outside diagnosis that asked "trace the path and explain why the tests passed".

## Steps

1. **Freeze the reviewed head.** Read `review_path` first. Extract its recorded `head_sha`:
   use `review.head_sha` for a /ship blocked-result JSON, or the artifact's own `head_sha` for
   a standalone review (including an explicitly recorded `head_sha` field in Markdown).
   If the artifact has no recorded `head_sha`, refuse without writing prompts; ask for a review
   artifact that records the reviewed revision. Never substitute the current HEAD. Refuse
   conflicting recorded review SHAs, malformed SHAs (require a full 40-character hexadecimal
   commit SHA), or a SHA that `git rev-parse <review sha>^{commit}` cannot resolve locally.
   Run `git rev-parse HEAD` only to compare: when it differs, print both SHAs, labelled
   `review head_sha` and `current HEAD`, and keep the review SHA as the frozen head.
   Every historical read, including preparation and reconciliation, must use the review SHA:
   `git show <review sha>:<path>`, `git ls-tree -r <review sha>`,
   `git grep <pattern> <review sha>`, and `git log <review sha>`. Never read current working-tree
   source with Read/Glob/Grep as evidence for that review. Extract the blockers and every probe
   (command, input or test that demonstrates the failure). If the review has no probe, say so
   in each prompt: the outside tool must reproduce the failure first at the reviewed revision.
2. **Pick tools.** Parse `tools` (default `grok,claude`). Refuse with a one-line message if fewer than
   two distinct tools are named, or if the only tools named are the ones that authored the code.
3. **Write one prompt per tool** to `docs/diagnosis/<review-id>/<tool>/PROMPT.md`, where `<review-id>`
   is the review file's basename without extension plus the first 12 characters of the review SHA. Use
   exactly this shape, filling the brackets:

   ```text
   You are an independent, read-only diagnostician. You did not write this code.
   Repository: <repo name>, frozen review head <review sha>. Read code only at that revision: `git show <review sha>:<path>`,
   `git ls-tree -r <review sha>` to list files, `git grep <pattern> <review sha>` to search, and `git log <review sha>`. Do not edit files, install packages, use MCP tools, use the network, or read credentials or .env
   files. Write only to docs/diagnosis/<review-id>/<tool>/ROOT-CAUSE.md.
   The failing review (the probe is the specification):
   <blockers and probes, verbatim>
   Deliverables, in order: (1) line-level failure path with file:line at the frozen head; (2) why the
   author's tests passed, naming those test lines; (3) class audit of every analogous site (each await,
   settle point, multi-leg operation, retry path, clock read, cleanup before resolve) with same-defect
   yes/no/unknown; (4) minimal design and the files it touches; (5) ranked alternatives including defer;
   (6) red-first tests derived from the probe; (7) VERIFIED or HYPOTHESIS on every claim; (8) evidence
   limits. Recommend defer when nothing calls the code or two repairs of this cause already failed.
   ```

   For tools that cannot read the repository (consumer chats), add one line telling the owner to paste
   the files named in the review after the prompt, extracted with `git show <review sha>:<path>`.
4. **Write `docs/diagnosis/<review-id>/COMPARE.md`** with this template:

   | Question | <tool A> | <tool B> | Agree? | Verified by me (command or file:line) |
   |---|---|---|---|---|
   | Failure path | | | | |
   | Why tests passed | | | | |
   | Affected sites | | | | |
   | Minimal design | | | | |
   | Repair or defer | | | | |

   Under it: "Decision: repair / defer, by <owner> on <date>", and "Red-first tests to import" as a list.
5. **Report** the paths written, the frozen review head (and both SHAs when current HEAD differs),
   and which tools to paste each prompt into. Dispatch
   nothing and change no source. After the answers arrive, fill the "Verified by me" column by
   re-reading each cited line with `git show <review sha>:<path>` before any repair starts.

## Second-model verdict before W2 or W3 work is done

W2 means sign-in, database schema, AI output, sensitive data or a change that cuts across the project.
W3 means production, destructive or regulated release work. Neither is done until a **different model**
from the one that did the work has reviewed the exact commit, or the owner has written an explicit
waiver. Do this without waiting to be asked. It needs no failing review and no `review_path`.

1. Write a read-only review prompt for the second model. Give it the commit SHA, the diff and the done
   criteria, not your own conclusion. This skill dispatches nothing by itself: ask the owner to paste
   the prompt, or hand it to a second-model review step your tool is already allowed to run.
2. Save its answer as a verdict file with your other evidence files (a folder git ignores). Copy the
   verdict and its reasoning from what the second model wrote. Never write a verdict for it.

   ```json
   {
     "kind": "second-model-review",
     "scope_id": "<scope id>",
     "reviewed_commit_sha": "<40-character commit SHA>",
     "author_model": "model that wrote the change",
     "reviewer_model": "different model that reviewed it",
     "verdict": "hold",
     "reviewed_at": "2026-01-05T14:00:00Z",
     "author_hypothesis": "The retry is safe because the insert is idempotent.",
     "reviewer_hypothesis": "A second retry writes a duplicate row.",
     "reproduce": "node --test tests/retry.test.mjs"
   }
   ```

   `verdict` is `pass` or `hold`. A `hold` needs the last three lines; a `pass` may leave them out.
3. **On a hold, the two models disagree.** Draft a Decision Card in `PENDING_APPROVALS.md` in the
   `decide` skill's card format, and ask before the first write into a project without that file:

   ```text
   ## <date> -- [D<n>] Two models disagree on <scope id>: whose reading is right? (HIGH)

   **Status:** PENDING
   - Due: <date>
   - Reversible: no
   - Impact: high
   - Touches: none
   - Topic: review-disagreement-<scope id>-<first 12 characters of the SHA>
   - a) the reviewer is right (<model>): <its hypothesis> -- repair before the work is done
   - b) the author is right (<model>): <its hypothesis> -- record an owner waiver, then finish
   - Reproduce: `<one command that shows which reading holds>`
   - Norm: independent review before delivery; a disagreement is settled by a check anyone can repeat, not by which side argues better.
   - AI-native: each model states one testable reading; you run one command and choose.
   - Recommendation: a) because a hold stands until the check shows it is wrong.
   - Default if no answer by the due date: none
   ```

   One command, on one line. Never apply a default to this card.
4. **Owner waiver.** Only the owner can waive. When the owner does, in their own words, record them:

   ```json
   {
     "kind": "owner-waiver",
     "scope_id": "<scope id>",
     "waived_commit_sha": "<40-character commit SHA>",
     "owner_statement": "I waive the second-model review for this change.",
     "source": "where the owner wrote it: a decision card, message or review link",
     "recorded_at": "2026-01-05T15:00:00Z"
   }
   ```

   Silence, a general "go ahead" or an approval of something else is not a waiver. Never draft the
   owner's words for them.
5. **Report.** Say `Independent review: <reviewer model>, pass or hold` or `owner waiver: <source>`.
   With neither, say the work is not done and what is missing. A new commit needs a new verdict.

If the project has the completion tools (`tools/` or `scripts/completion/`), they enforce this: the
receipt generator takes `--risk W2 --review-file <verdict file>` or `--waiver-file <waiver file>` and
refuses without one, and `review-gate.mjs card <verdict file> --write` adds the card for you.
Without them, follow the steps above by hand. Either way these records show what was written down;
they cannot prove who the reviewer or the owner was.
