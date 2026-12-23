# Contributing

Thanks for your interest in contributing. Switchboard is alpha: APIs, schemas and on-chain layouts may change between releases. Issues and PRs are welcome. Start with [AGENTS.md](AGENTS.md) for the exact commands CI runs and the repository layout. The org-wide guide is at https://github.com/cryptuon/.github/blob/main/CONTRIBUTING.md.

## Pick an issue

- All open work is on the roadmap board: https://github.com/orgs/cryptuon/projects/1
- Labels:
  - [`good first issue`](https://github.com/cryptuon/switchboard/labels/good%20first%20issue): small, self-contained, good for a first contribution
  - [`help wanted`](https://github.com/cryptuon/switchboard/labels/help%20wanted): work the maintainers would welcome
  - [`agent-ready`](https://github.com/cryptuon/switchboard/labels/agent-ready): names the files involved and has "Done when" criteria; suitable for a coding agent
- Comment on the issue to claim it before you start.
- Keep each PR to one issue and link it with `Fixes #N`.
- Questions go in [Discussions Q&A](https://github.com/cryptuon/switchboard/discussions/categories/q-a); design questions in [Ideas](https://github.com/cryptuon/switchboard/discussions/categories/ideas).

## Development setup

Node.js 22+ and npm. For the Anchor programs: Rust, the Solana CLI 4.4.1 and Anchor 1.2.2.

```bash
npm ci
npm run lint
npm run typecheck
npm run test:unit
```

## Reporting issues

When opening an issue, please include:

- The version (or commit) you're on
- Your platform / language runtime version
- A minimal reproduction
- What you expected vs. what happened

If you have a fix or workaround, mention it — even partial information helps.

## Pull requests

1. **Fork** the repository and create a feature branch from `main`.
2. **Make focused changes**: keep each PR scoped to one logical change.
3. **Add tests** for new behavior or bug fixes when there's a reasonable place to put them.
4. **Run existing tests** locally and ensure they pass.
5. **Write a clear commit message** that explains *why* the change is needed, not just *what* changed.
6. **Open a PR** with a description that covers motivation, approach, and any tradeoffs.

Smaller, well-described PRs are merged faster than large multi-purpose ones.

## Code style

- Match the existing style in the file you're editing.
- If the repo has a formatter or linter configured (`rustfmt`, `black`, `prettier`, etc.), run it before pushing.
- Add type annotations where the language supports them.
- Avoid drive-by reformatting unrelated code in the same PR.

## Tests

- Add tests for new behavior when there's a reasonable place to put them.
- Unit tests must not call real networks. Mock `fetch`, ethers providers and the Solana `Connection`.
- Do not add latency or throughput figures to docs without a reproducible benchmark in the repo.
- Update tests that the change breaks rather than deleting them; if behavior is genuinely deprecated, document why in the PR.

## Documentation

- Update the README or docs site (`documentation/`) when public behavior changes.
- New features that are reachable from the public API need at least a one-paragraph note.

## Areas that need help

- Documentation polish and missing examples
- Test coverage on edge cases
- Platform-specific bug reports
- Real-world usage notes

## Releasing

Maintainers only. Move the `[Unreleased]` entries in `CHANGELOG.md` under a new `## [X.Y.Z] - YYYY-MM-DD` heading, bump the package versions if needed, and merge that to `main`.
Then tag the merge commit `vX.Y.Z` and push the tag (`git tag vX.Y.Z && git push origin vX.Y.Z`).
The release workflow creates the GitHub Release with that `CHANGELOG.md` section as its notes, and fails if the section is missing.

## Code of conduct

This project follows the Cryptuon [code of conduct](https://github.com/cryptuon/.github/blob/main/CODE_OF_CONDUCT.md).

## Questions

Ask in [Discussions Q&A](https://github.com/cryptuon/switchboard/discussions/categories/q-a) if you're unsure about:

- Whether a contribution is in scope
- How to set up the development environment
- Architecture or design decisions
- Whether a feature is planned

Reaching the maintainers privately: **contact@cryptuon.com**. Security findings go in public issues with the `security` label (they are public on purpose while the project is pre-launch); see [SECURITY.md](SECURITY.md) for the private option.
