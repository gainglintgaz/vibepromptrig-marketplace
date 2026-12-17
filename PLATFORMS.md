# Platform status

Updated 2026-11-20. VibePromptRig 5.6.0 is packaged as a Claude Code plugin. A public GitHub repository makes its source available to read or adapt. The Markdown-only edition, VibePromptRig Lite, is also built for several other AI tools (see `plugin-editions/`); none of them is listed in that tool's directory yet.

| Platform | Verified status |
|---|---|
| Claude Code | Direct marketplace installation is the supported path. Automated setup writes are supported on Windows; macOS and Ubuntu receive a manual checklist. Authenticated first use of setup is pending. |
| Claude plugin directory | VibePromptRig Lite (`plugin-directory/`) was submitted for review on 2026-11-20. It is not listed until a reviewer approves it. |
| Grok Build | Lite (`plugin-directory/`) passes `grok plugin validate` and installs with `grok plugin install ./plugin-directory --trust` (Grok CLI 1.0.89, tested 2026-11-20 in an isolated home folder: 13 skills, 14 agents). Not listed in an xAI marketplace. |
| OpenAI (ChatGPT, Codex) | An OpenAI edition is built in `plugin-editions/openai` (skills only; each agent is packaged as a skill). Not yet submitted and not tested by OpenAI. |
| Antigravity | An edition is built in `plugin-editions/antigravity` from Google's published plugin format. Not yet run through `agy plugin validate`; not listed. |
| Cursor | An edition is built in `plugin-editions/cursor`, with `.cursor-plugin/marketplace.json` at the repository root. Not yet installed in Cursor or submitted. |
| Grok Bot, Meta Muse, Instinct | No installation, parity, connector, or directory listing has been verified. Muse accepts connectors, not skill bundles. |

A prompt can ask an assistant with file and network access to inspect this repository, but cannot by itself install a native plugin or grant permissions. Each additional host needs its own supported format, permission review, real installation test, and separately verified publication route. Platform names belong to their owners; no endorsement is claimed.
