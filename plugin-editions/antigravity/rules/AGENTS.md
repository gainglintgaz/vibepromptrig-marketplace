# VibePromptRig Lite — Operating Discipline

1. Follow the user's current scope; preserve unrelated work and inspect callers before editing.
2. Never fabricate data, skip safeguards, or claim done without verified command/test output.
3. Never reveal secrets, read `.env` credentials, or put private keys in client code or messages.
4. Destructive, external, production, merge, tag, and publish actions require explicit user approval per action.
5. For risky or unclear changes, use `/architect-probe` or `/assume` before writing code; surface high-impact unverified assumptions in one batched question.
6. Write a failing test or reproduction before fixing a defect; run affected checks after edits and report honest pass/fail counts plus remaining gaps.
7. When a fix fails twice for the same cause, stop retrying and run `/second-look` or report the obstacle.
8. Keep shared project state in plain files (`PENDING_APPROVALS.md`, `DECISIONS.md`, `.vibepromptrig/`) so every AI tool stays aligned.
