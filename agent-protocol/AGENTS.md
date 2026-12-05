# AGENTS.md

This file defines the local agent protocol for `Humm Voice Dictation Mobile`.

## Mandatory Rule

- Never leave anything immaturely. Always complete the task fully before marking it done.

## Session Start Order

Before planning or executing work, read these files in order:

1. `agent-protocol/lessons.md`
2. `agent-protocol/workflow-orchestration.md`
3. `agent-protocol/CLAUDE.md`

## Execution Rules

- Finish the requested scope end to end.
- Verify changes before reporting completion.
- If a correction reveals a mistake, update `agent-protocol/lessons.md`.
- Prefer the smallest correct change over speculative refactors.
- Mobile dictation is paused pending the Android trigger and cloud integration redesign.
