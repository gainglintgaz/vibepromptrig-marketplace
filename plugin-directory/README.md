# VibePromptRig Lite

Reusable planning, review and diagnosis workflows for AI-assisted development, as plain Markdown. This is the Claude plugin directory edition of VibePromptRig. It contains skills and specialist agents only. It contains no code, starts nothing by itself, makes no network calls of its own, and asks before it uses any tool.

This README describes VibePromptRig Lite 5.6.1.

## Start here

Three skills cover most work. Run each as `/vibepromptrig-lite:<skill>`.

1. `second-look`: when a review or fix has failed, get written questions you can take to two or more other models for an independent diagnosis, plus a file to compare their answers.
2. `architect-probe`: before building something risky or unclear, stress-test the plan and record the decisions in one spec.
3. `next`: after any milestone, get the current state, the exact next steps and a recommendation.

New project? Run `setup-lite` first. Stopping for the day or out of usage? Run `handoff-lite`, then `resume-lite` when you come back.

## Getting it

Choose VibePromptRig Lite in the Claude plugin directory. The maintainer's own marketplace lists it too.

## What is included

Skills (run as `/vibepromptrig-lite:<skill>`):

- `architect-probe`: Stress-test a risky or unclear change before you build it.
- `assume`: Before building, see a short table of what was checked and what is only assumed.
- `board`: See everything open on one board: milestones with due dates, Now, Next and Later, the decisions waiting for you, and a ready-to-paste start prompt for each item.
- `budget`: Long session?
- `case-study-generate`: Draft a project case study from git history, closed bug fixes and project notes.
- `cross-pollinate`: Find bug types and proven patterns that show up in two or more of your projects, and suggest which ones deserve a shared rule.
- `decide`: Keeps one queue of open decisions with options, the norm, a recommendation and a default.
- `half-baked-scan`: Spot a stalled project: unfinished features, stale tasks, TODO markers and old open bugs.
- `lesson`: Turns a corrected mistake into a short lesson card with a rule and a check, loads only the cards that fit the task, records what each one caught or missed, and proposes retiring quiet ones.
- `next`: Answers \"what is next\" after a milestone: current state, exact commands and prompts for each AI tool, decisions with a recommendation, gaps and tracker updates.
- `preempt-project`: Before a new project starts, seed a short lessons file with the most likely mistakes, drawn from past projects and shared lessons.
- `rule-decay-scan`: Find project rules that were never used or not edited in over six months and propose which to archive.
- `second-look`: After a failed fix, write read-only diagnosis prompts for two or more AI tools and compare the answers.
- `start`: See one short screen at the start of a session: goal, how you will know it is done, what is in scope, the decisions still open and the assumptions nobody checked.
- `setup-lite`: Set up a project for AI-assisted work with five questions.
- `status`: Print a one-screen project status from git and project files: goal, recent changes, uncommitted work, open to-dos and blockers.
- `handoff-lite`: Write a short HANDOFF.md so another AI tool or a later session can continue: goal, what is done, decisions, what failed and the next step.
- `resume-lite`: Pick up from HANDOFF.md: read the note, re-check the repository against it, and propose one next step.
- `pre-ship-check`: On-demand checklist before you commit, merge or deploy: secrets, scope, tests, risky changes and a diff review.
- `relay-lite`: Hand a task to another AI tool, or answer one, through a shared folder of files in the project.

Specialist roles (chosen by task, or ask for one by name):

- `auditor`: Pre-ship audit: checks the build, tests, risky-pattern searches and registry freshness, then reports a structured pass or fail block.
- `coder`: Implements exactly the approved plan with small, additive changes and one commit per step.
- `debrief`: Writes an end-of-session summary from recent commits, open to-dos and notes into SESSION_DEBRIEF.md.
- `diagnostician`: Read-only root-cause analysis after a failed review: traces the exact failure, explains why tests missed it and proposes the smallest fix before anyone repairs it.
- `hostile-architect`: Stress-tests a plan or architecture before any code is written and returns findings ranked by severity.
- `marketer`: Drafts landing pages, case studies, posts and press copy in your voice, then self-checks for filler words and unsupported claims.
- `mcp-advisor`: Before you build a custom tool, checks whether an existing MCP server, skill or plugin already does the job, and asks for a written reason if you build anyway.
- `planner`: Turns a one-line task into an executable plan sized to the risk.
- `resolver`: When two existing patterns in your project contradict each other, picks one and explains why instead of blending them.
- `reviewer`: Final adversarial review of a diff against the project's done-criteria and risk searches, ending in a PASS or HOLD verdict.
- `schema-auditor`: Audits a Postgres or Supabase database: row-level security coverage, advisor findings, missing indexes, orphaned rows and drift between migrations and the live schema.
- `synthesizer`: Weekly look across projects for repeated pain points, matched against which rules helped, with specific rule changes proposed for your approval.
- `tech-radar`: Weekly scan of AI providers and public catalogs for new models, breaking changes, deprecations and price changes; anything needing your decision is flagged.
- `tester`: Writes tests that check intent, not just current behavior, runs the project's type-check and tests, and reports honestly when they fail.

Everything here is an instruction file. When one of them needs to read your project, search it or look at its history, Claude asks for your approval in the normal way. Nothing is approved in advance.

## What is not included

The full edition adds project setup, context checkups, session handoff, an operating-mode switch, a status dashboard, and automatic checks that stop destructive database and repository actions. Those parts need packaged code, so they are not part of this edition. Lite has Markdown versions of several of them (`setup-lite`, `status`, `handoff-lite`, `resume-lite` and `pre-ship-check`) that do the same job by asking and reading. Left out:

- `checkup`: skill; needs the packaged project checks
- `gear`: skill; reads the packaged model router
- `handoff`: skill; needs the packaged session tools
- `import-history`: skill; needs the packaged session tools
- `migrate-existing-projects`: skill; needs the packaged onboarding tools
- `project-author`: skill; needs the packaged project tools
- `project-goal`: skill; needs the packaged project checks
- `relay`: skill; needs the packaged relay tools; relay-lite is the Markdown version
- `refresh-context`: skill; needs the packaged context tools
- `resume`: skill; needs the packaged session tools
- `setup`: skill; writes rule cards and safety checks into the project
- `truth-audit`: skill; needs the packaged project checks
- `outcome-tracker`: agent; needs the packaged outcome report
- `dashboard`: command; needs the packaged dashboard
- `mode`: command; needs the packaged profile switch
- `ship`: command; needs the packaged ship workflow

## The full edition

The full edition is published from the maintainer's own marketplace, the `vibepromptrig-marketplace` repository of `gainglintgaz` on GitHub. That repository's README says how to add it.

The two editions have different plugin names (`vibepromptrig-lite` and `vibepromptrig`), so they can be installed side by side. The skills that exist in both then appear twice, once under each name. Most people want only one edition.

Source, issues and the full edition's documentation are in that same repository. Its link is on this plugin's listing page.

## Requirements

Claude Code, or another Claude product that loads plugins with skills and agents. Several skills read git history or project files, so they are most useful in Claude Code with a project folder open. Each skill says at the top what it needs.

## Data handling

This edition contains no code. It sends nothing anywhere and stores nothing by itself. Some agents (for example `tech-radar`, `marketer` and `hostile-architect`) ask Claude to search or read web pages with its own web tools; those requests follow the permissions you have given. Files that a skill asks Claude to write (for example a spec or a lessons file) are written into your project, after your approval.

Privacy policy: `PRIVACY.md`. Terms of use: `TERMS.md`. Both ship in this plugin.

## License

MIT. See `LICENSE`.
