# AGENTS.md

Read [README.md](README.md) and [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) first; this file adds only what is specific to agents. Each package's `AGENTS.md` holds its boundary and invariants: read it before changing that package.

## Process

- You may open PRs in this repository. Out-of-scope work you notice: file an issue and move on.
- Use the GitHub MCP tools or `gh`, whichever is available. GitHub writes go to `thomasfosterau/prosekit-utilities` only.
- Run the gates in docs/CONTRIBUTING.md before pushing and say in the PR body which couldn't run.

## Pitfalls

- **Effect idioms.** Prefer Effect v4's own modules over hand-rolled utilities; read `node_modules/effect/` rather than guessing an API. Svelte components and measured hot paths are the exceptions.
- **Wire compatibility.** The consuming apps have stored documents. A change to the derivation, a node or mark spec, or the attribute overlay changes what they decode as; the golden fixtures in `packages/prosekit-utilities/tests/prosekit/document-models.test.ts` catch it, and it takes a major changeset.
- **Bundle boundaries.** The core's `.`, `./derive` and `./drizzle` must not reach ProseKit, and the flowchart's `./node` must not reach Svelte or xyflow. Type checks don't catch this; `vp run check:dist` does, on the built `dist/`.
- **Browser suites** need Chromium, and the pre-commit fallow audit runs them: in a session, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium`. On a fresh checkout run `vp run -r sync` before `vp check`.

## Git hooks

- **`VP_GIT_HOOKS=0` is the recommended way to skip Git hooks.** Use it only when a hook fails for a reason unrelated to the changes being made or committed, such as a sandbox or tooling failure. If a hook fails because of those changes, fix the changes and rerun the hook instead of skipping it.

## Tests

Follow the shared [testing policy](https://github.com/thomasfosterau/create/blob/trunk/docs/testing.md): lints and type checks first; unit tests only for what they can't check, and never trivial; integration tests with mocked collaborators before end-to-end tests. Say in the PR which level a new test belongs to.

## Pull requests

- **Write the PR body with the `pr` skill** from Matt Pocock's skills (`mattpocock-skills:pr`), filling in the repository's pull request template where there is one.
- **Size PRs by judgment, not rules.** Fewer PRs are better: each one costs a CI run and can conflict with others, so don't slice a change into many small PRs. But don't hold back work that's ready to merge while a small remaining piece is finished: open it, and follow up. Keep each PR reviewable. An issue or a thread can take one PR or several, and one PR can cover several issues; do what makes sense.
- **Resolve merge conflicts before you hand a PR over.** Rebase onto `origin/trunk` and push; a PR that conflicts with `trunk` isn't finished.
- **Mark the PR ready for review before CI runs.** As soon as the initial implementation is pushed, undraft the PR — do not wait for CI to finish, for reviews, or for the owner to do it.
- **Watch the PR through to merge.** Monitor CI runs and review activity without being prompted. Fix CI failures, resolve merge conflicts, and address review findings yourself. The task is not done until the PR is merged or explicitly closed; do not stop at "opened a draft and waited."
- **Identify yourself as an agent.** End every PR body and issue you open with a footer line: `— Opened by <agent name> (AI agent)`.

## Fallow

- `vp install` links the `fallow` skill into `.claude/skills/fallow` and `.agents/skills/fallow` from the installed package (approved under `permissions` in `pnpm-workspace.yaml`); the repository's own fallow rules are in [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).
