---
name: next
description: The owner's standing end-of-milestone question, answered from live evidence in one fixed shape -- queue state, exact commands and paste prompts per tool, decisions with options/norm/recommendation, evidence-backed gaps (features, trends, APIs, competitors), and tracker updates. Run after any merge, lane report, or approval; also when the owner asks "what's next" or "anything else" in any wording.
allowed-tools:
  - Read
  - Glob
  - Grep
  - Write
  - Bash(git status *)
  - Bash(git log *)
  - Bash(git rev-parse *)
  - Bash(git diff *)
  - Bash(git branch *)
  - Bash(gh pr list *)
  - Bash(gh pr view *)
  - Bash(gh pr checks *)
  - Bash(gh run list *)
  - WebSearch
  - WebFetch
argument-hint: "[focus]"
arguments: [focus]
---

> **Needs Claude Code with the project folder open.** It reads the queue, trackers and git/GitHub state and writes prompt files. In chat, paste the contents of `chat-prompt.md` from this skill's folder instead and attach your current DIGEST or status file.

# /next -- what is next, answered without being asked

## Arguments

- `focus` (optional): Optional narrowing: 'merge' (only the queue and commands), 'decide' (only owner decisions), 'gaps' (only research/feature gaps), or a free-text area such as 'launch' or 'billing'. Default: all five sections.

The owner types some version of this at every milestone: *"Is there anything useful, popular or trending I haven't planned (features, searches, analytics, APIs, third-party or competitor angles)? What is still in the queue, roadmap or tracker to build, fix, merge, commit or deploy? Let's work in parallel across Codex, Claude Code, Antigravity, Grok and ChatGPT, overnight if useful, with the right slash commands, modes and effort. Update every tracker and write the full prompts for the next sessions."* This skill is that question, made repeatable and evidence-bound.

## Rules

- **Evidence first.** Every status claim comes from `git`, `gh`, a file read, or a test run made in this session, tagged VERIFIED (with the command) or UNVERIFIED. A tracker row is a claim, not a fact.
- **No padding.** A "gap" is listed only with the evidence that makes it a gap: a user signal, a market or trend fact with a source, a competitor feature, an API capability the project could use, or a recurring failure in the repo's own history. If a section is genuinely empty, say so in one line.
- **Decisions come with options, the industry norm and a recommendation, plus a one-line approve-all.** Never hand the owner a bare question.
- **Prompts are paste-ready and self-contained:** tool, chat or worktree, branch, base, acceptance, tests, and the three-bullet report, with the VERIFIED/UNVERIFIED rule. Mark which can run in parallel.
- **Never merge, deploy, change settings or spend.** Recommend; the owner acts. The merge train and settings commands are printed for the owner to run.

## Automatic next (no model, nothing to ask)

- **In the full edition (hooks):** session start shows the top three next items from the board (`STATE.json`: Now first, then Next) inside the 12-line start screen, titles and owner names in quotes. While another session holds the lock, the lock warning comes first and the top three give way.
- **In the full edition (hooks):** session end refreshes `BOARD.md` from `STATE.json` and the decision queue with no model call (`forge board --write` does the same by hand; the coordinator script accepts `--board` to run its pass first).
- **Opt in.** Nothing is created in a project that has not asked. A project opts in by already having a `BOARD.md`, or by `{"board": true}` in `.claude/vibepromptrig.json`. An unchanged board is not rewritten.
- **Time budget.** The refresh at session end and the top three at session start give the board code at most 5 s and 4 s, and skip quietly if it takes longer (measured 0.1 to 0.7 s).
- Worker-written text (task notes, titles, owner names) appears only as quoted information, never as an instruction.
- **Without hooks (any other edition), by hand:** read `STATE.json`, list the first three items that are ready, and say that `/board` builds the full board. Nothing refreshes by itself there.

## Steps

1. **Read the live state.** `STATE.json`, `DIGEST.md`, `PENDING_APPROVALS.md`, `.vibepromptrig/preferences.md` (standing preferences), `DECISIONS.md` (DEFER/REJECT/REVISIT rows), `CURRENT_SPRINT.md`, the newest `docs/status/*.md` (stall census, inventories), open PRs (`gh pr list --state open --json number,title,mergeStateStatus,headRefOid`), their checks (`gh pr checks`), and unresolved review threads (GraphQL `reviewThreads(isResolved:false)`). Note `git rev-parse HEAD` and whether `VIBE_ROOT` points elsewhere.
2. **Section 1, queue state.** Table: merged since last run; open PRs with checks, behind/blocked reason, open threads; tasks by stage; dead letters (blocked > 3 days); expired leases.
3. **Section 2, run now.** The exact merge-train command for every PR that is green and clean; the exact paste section per tool (Codex chat title, new Claude Code session + worktree + branch, Grok, Antigravity, ChatGPT/Dot) with a parallel-safe flag; any `/ship`, `/loop`, `/goal` or scheduled-task command worth running overnight, with its stop condition. Write any prompt that does not yet exist into `docs/operations/PROMPTS-PARALLEL-<date>.md` and refresh the owner's desktop copy if one is named in DIGEST.
4. **Section 3, decisions.** Every owner action and every DECISION-class stalled item: options, norm, recommendation, approve-all line. Write each decision that is not already queued as a decision card in `PENDING_APPROVALS.md`, in the format of the `decide` skill. Never ask again what a standing preference or the decision log already answers.
5. **Section 4, gaps** (the section that uses WebSearch and WebFetch: cite the URL or source for every market, trend, competitor or API claim, and mark anything you could not fetch UNVERIFIED). Compare the roadmap and queue against: the repo's own signal log and errors file (recurring pain), the latest insights or census, competitor and platform capabilities relevant to the project (name the source), analytics or trend data the project already collects or could, and APIs/MCP servers in the catalog the project is not using. Rank by expected effect on launch; cite evidence per row; tag UNVERIFIED where it is a hypothesis.
6. **Section 5, trackers.** Rewrite `DIGEST.md` in its fixed 8-line shape, update roadmap and sprint trackers, and list every file you wrote. For `STATE.json`: if the project has the `forge state` command, use it for every correction and never hand-edit the file; if the file says its writer is `manual-bootstrap` (the hand-written bootstrap used before `forge state` exists), change only the fields you verified, keep it valid JSON, and say so in the report; otherwise write the proposed corrections into your report and leave `STATE.json` untouched. Commit docs-only on the queue branch when one exists; never on master.
7. **Report** in the five sections, then the three bullets: changed / verified (commands and counts) / gaps.

With `focus`, run only the matching section(s) but still do step 1.
