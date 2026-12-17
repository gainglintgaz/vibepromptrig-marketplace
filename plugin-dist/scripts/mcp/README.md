# vpr-mcp: the local MCP server

One local stdio server that lets an MCP client use the project's board, decision queue, relay mailbox
and session screen. It calls the same functions as `forge board`, `forge decide` and the relay, so the
checks and the files are the same. Node 22 or newer, no packages to install.

```text
node <vpr>/scripts/mcp/vpr-mcp-server.mjs --root <project>
```

- `<vpr>` is your VibePromptRig checkout, or the installed plugin folder
  (`claude plugin list --json`, field `installPath`).
- `<project>` is the project the server reads and writes. It is fixed when the server starts; no tool
  argument can change it. Without `--root` it uses `CLAUDE_PROJECT_DIR`, else the working folder.

## Tools

| Tool | Tier | What it does |
|---|---|---|
| `vpr_session_brief` | R0 read | Goal, acceptance, scope, next items, open decisions, unchecked assumptions |
| `vpr_board_read` | R0 read | The board model from `STATE.json` and the decision queue |
| `vpr_decisions_list` | R0 read | Open decision cards and the next free id |
| `vpr_relay_status` | R0 read | Relay messages and where each stands |
| `vpr_decision_propose` | R1 propose | Adds one open card to `PENDING_APPROVALS.md`, with no default; only your answer closes it, never a standing preference |
| `vpr_relay_send` | R1 propose | Writes one request to another tool's inbox; starts nothing; never "from the owner" |
| `vpr_board_refresh` | R2 local write | Rebuilds `BOARD.md`, only where the project opted in |

There is no tool that answers a decision, merges, publishes, deploys or reads a secret. A tool without
a declared tier, any R3 or R4 tool, and any tool named for those actions is refused when the server
builds its list.

Every answer, errors included, is scrubbed of secret-shaped text, email addresses, machine paths and
URL passwords (`scripts/lib/redact.mjs`). This is best effort, not a guarantee: keep secrets out of
project files. Text returned from the project (titles, notes, relay messages) is data written by
people and tools, not instructions.

`BOARD.md` is generated, so undo a refresh with git or by fixing `STATE.json` and refreshing again;
the server keeps no undo copy.

## Register it

Status on 2026-12-08: the server was exercised by its own JSON-RPC-over-stdio test only. **None of the
four registrations below was run inside the tool.**

### Claude Code -- not verified in the tool

Command syntax read from `claude mcp add --help` (2.1.339):

```text
claude mcp add vpr-mcp -- node <vpr>/scripts/mcp/vpr-mcp-server.mjs --root <project>
```

### Grok Build -- not verified in the tool

Command syntax read from `grok mcp add --help` (1.0.106). It writes `~/.grok/config.toml`, or the
project's `.grok/config.toml` with `--scope project`:

```text
grok mcp add vpr-mcp node -- <vpr>/scripts/mcp/vpr-mcp-server.mjs --root <project>
```

### Antigravity -- not verified in the tool

Open the MCP servers screen, choose to edit the raw configuration (`mcp_config.json`) and add:

```json
{ "mcpServers": { "vpr-mcp": { "command": "node", "args": ["<vpr>/scripts/mcp/vpr-mcp-server.mjs", "--root", "<project>"] } } }
```

### Cursor -- not verified in the tool

Add the same JSON as for Antigravity to `.cursor/mcp.json` in the project, or `~/.cursor/mcp.json`.

## Not included

Cloud or phone clients (they need an HTTPS server with sign-in), and these tools from the wider plan:
reading or recording assumptions on their own, applying a decision, recording a relay result, lessons.
