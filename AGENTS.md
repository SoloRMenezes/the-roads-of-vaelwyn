# Project instructions for Freecode

At the start of every task in this repository, read `skills.md`, `HANDOVER.md`, the recent Git history, and the relevant source. Follow the user's latest request and the project's existing collaboration rules.

## Every user prompt

- Treat each request that changes the game as a small, complete, reviewable version.
- Consider how to optimize the game in the area being changed: preserve gameplay while reducing unnecessary CPU/GPU work, memory use, loading cost, or draw calls. Make optimizations only when they are relevant and safe; do not make unrelated rewrites. If no useful optimization fits the task, say so briefly.
- After making a change, review what you just did for correctness, regressions, and performance. Verify the affected behavior using the existing project checks and playtest guidance in `skills.md`.
- After finishing the requested work, run a broad game playtest and look for concrete gameplay, stability, visual, and performance improvements. Fix and verify safe, relevant issues before declaring the task done; list any remaining improvements with evidence.
- Commit each completed, verified version locally in Git with a descriptive message. Include the commit hash in the completion report. Do not commit unfinished or failing work, overwrite another agent's uncommitted changes, or publish/push unless the user asks.
- In every completion report, state what changed, what optimization was made or considered, what checks were run and their result, and any remaining work or limits. Do not claim unverified improvements or tests.

If a prompt asks a question or requests planning only, answer it without inventing code changes or a commit.
