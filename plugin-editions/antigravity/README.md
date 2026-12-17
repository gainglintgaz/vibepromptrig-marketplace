# VibePromptRig Lite for Antigravity

Version 5.6.0. Reusable planning, review and diagnosis workflows for AI-assisted coding, as plain Markdown: skills and specialist agents. This is the Antigravity edition of VibePromptRig Lite. It runs no hooks, scripts or servers and has no account or telemetry.

## Start here

Skills appear as slash commands. Three cover most work.

1. `/second-look`: when a review or fix has failed, get written prompts for two or more other AI tools to diagnose the same problem independently, plus a file to compare their answers.
2. `/architect-probe`: stress-test a risky plan before any code is written.
3. `/next`: answer "what is next?" from the project's real state.

To keep work moving across sessions or tools, use `/handoff-lite` when you stop and `/resume-lite` when you start again. `/setup-lite` prepares a project folder in a few steps.

## Skills

- `architect-probe`: Stress-test a risky or unclear change before you build it.
- `assume`: Before building, see a short table of what was checked and what is only assumed.
- `board`: See everything open on one board: milestones with due dates, Now, Next and Later, the decisions waiting for you, and a ready-to-paste start prompt for each item.
- `budget`: Long session?
- `case-study-generate`: Draft a project case study from git history, closed bug fixes and project notes.
- `cross-pollinate`: Find bug types and proven patterns that show up in two or more of your projects, and suggest which ones deserve a shared rule.
- `decide`: Keeps one queue of open decisions with options, the norm, a recommendation and a default.
- `half-baked-scan`: Spot a stalled project: unfinished features, stale tasks, TODO markers and old open bugs.
- `handoff-lite`: Write a short HANDOFF.md so another AI tool or a later session can continue: goal, what is done, decisions, what failed and the next step.
- `lesson`: Turns a corrected mistake into a short lesson card with a rule and a check, loads only the cards that fit the task, records what each one caught or missed, and proposes retiring quiet ones.
- `next`: Answers \"what is next\" after a milestone: current state, exact commands and prompts for each AI tool, decisions with a recommendation, gaps and tracker updates.
- `pre-ship-check`: On-demand checklist before you commit, merge or deploy: secrets, scope, tests, risky changes and a diff review.
- `preempt-project`: Before a new project starts, seed a short lessons file with the most likely mistakes, drawn from past projects and shared lessons.
- `relay-lite`: Hand a task to another AI tool, or answer one, through a shared folder of files in the project.
- `resume-lite`: Pick up from HANDOFF.md: read the note, re-check the repository against it, and propose one next step.
- `rule-decay-scan`: Find project rules that were never used or not edited in over six months and propose which to archive.
- `second-look`: After a failed fix, write read-only diagnosis prompts for two or more AI tools and compare the answers.
- `setup-lite`: Set up a project for AI-assisted work with five questions.
- `start`: See one short screen at the start of a session: goal, how you will know it is done, what is in scope, the decisions still open and the assumptions nobody checked.
- `status`: Print a one-screen project status from git and project files: goal, recent changes, uncommitted work, open to-dos and blockers.

## Agents

- `auditor`: Pre-ship audit: checks the build, tests, risky-pattern searches and registry freshness, then reports a structured pass or fail block.
- `coder`: Implements exactly the approved plan with small, additive changes and one commit per step.
- `debrief`: Writes an end-of-session summary from recent commits, open to-dos and notes into SESSION_DEBRIEF.md.
- `diagnostician`: Read-only root-cause analysis after a failed review: traces the exact failure, explains why tests missed it and proposes the smallest fix before anyone repairs it.
- `hostile-architect`: Stress-tests a plan or architecture before any code is written and returns findings ranked by severity.
- `marketer`: Drafts landing pages, case studies, posts and press copy in your voice, then self-checks for filler words and unsupported claims.
- `mcp-advisor`: Before you build a custom tool, checks whether an existing MCP server, skill or marketplace plugin already does the job, and asks for a written reason if you build anyway.
- `planner`: Turns a one-line task into an executable plan sized to the risk.
- `resolver`: When two existing patterns in your project contradict each other, picks one and explains why instead of blending them.
- `reviewer`: Final adversarial review of a diff against the project's done-criteria and risk searches, ending in a PASS or HOLD verdict.
- `schema-auditor`: Audits a Postgres or Supabase database: row-level security coverage, advisor findings, missing indexes, orphaned rows and drift between migrations and the live schema.
- `synthesizer`: Weekly look across projects for repeated pain points, matched against which rules helped, with specific rule changes proposed for your approval.
- `tech-radar`: Weekly scan of AI providers and marketplaces for new models, breaking changes, deprecations and price changes; anything needing your decision is flagged.
- `tester`: Writes tests that check intent, not just current behavior, runs the project's type-check and tests, and reports honestly when they fail.

Agent model tiers were mapped for Antigravity: the five deepest-reasoning agents (`hostile-architect`, `planner`, `reviewer`, `auditor`, `diagnostician`) use `pro`, and the rest use `flash`. `hostile-architect` has command execution turned off because it only reads and reports. A compact `rules/AGENTS.md` kernel activates automatically while the plugin is enabled.

## What it reads and writes

Every skill and agent is an instruction file. When one wants to read your project, search it or run a command such as `git log`, Antigravity asks for approval according to your settings. Files are written only after you agree. See PRIVACY.md and TERMS.md.

## Install

Download or clone https://github.com/gainglintgaz/vibepromptrig-marketplace, then from this folder run `agy plugin install ./plugin-editions/antigravity`. Check it first with `agy plugin validate --strict ./plugin-editions/antigravity`.

## About this edition

Generated from the same sources as the Claude directory edition; do not edit by hand. Issues: https://github.com/gainglintgaz/vibepromptrig-marketplace/issues
