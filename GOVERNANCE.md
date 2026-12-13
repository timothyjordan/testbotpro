# Governance

This document describes how `testbotpro` is maintained, how decisions are made, and how contributors can take on greater responsibility as the project grows.

## Model

During `0.x`, `testbotpro` uses a single-maintainer (BDFL) model led by Timothy Jordan (`@timothyjordan`). Decisions are made in the open through GitHub Issues, GitHub Discussions, and pull requests, with final merge and release authority held by the maintainer.

As recurring contributors and language-adapter owners emerge, `testbotpro` will transition to shared maintainership with documented area owners.

## Roles

- **Users:** Anyone who installs, runs, or evaluates `testbotpro`, reports bugs, asks questions, or shares feedback.
- **Contributors:** Anyone who submits pull requests, documentation updates, benchmark data, specs, or issue triage.
- **Area / Adapter Maintainers:** Trusted contributors who own a specific subsystem, such as a language adapter under `src/languages/` and its prompts and tests. Area maintainers review PRs in their scope and are listed in [`.github/CODEOWNERS`](.github/CODEOWNERS).
- **Maintainers:** Contributors with merge and release authority across the repository.

### Current Maintainer

- Timothy Jordan (`@timothyjordan`)

## Decision Process

All architectural decisions must preserve the three core invariants documented in [`CONTRIBUTING.md`](CONTRIBUTING.md):

1. The test oracle never comes from the code under test (the body-stripped public façade barrier stays intact).
2. The CLI stays keyless by default for deterministic workflows.
3. The repository and dependency graph remain Apache-2.0 compatible (no copyleft-licensed tools or dependencies).

How changes move forward:

- **Bug fixes, docs, and small improvements:** Open a pull request directly against `main`.
- **Larger features, breaking CLI/manifest changes, or new language adapters:** Open a GitHub Issue or Discussion first to agree on scope and design before investing implementation time. Once feedback settles and the maintainer approves the direction, open a PR referencing the issue.
- **Disagreements:** Discussion happens publicly on the relevant issue or PR. When consensus is not reached, the maintainer makes the final call and records the rationale in the thread.

## Becoming an Area Maintainer or Co-Maintainer

There is no formal application process. Contributors who consistently submit high-quality PRs, help review or triage issues, and uphold the project's architectural invariants and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) may be invited by the maintainer to become an Area Maintainer (for example, owning a language adapter) or a Co-Maintainer.

Maintainers who become inactive for an extended period may step down to emeritus status so permissions reflect active stewardship.

## Releases and Versioning

`testbotpro` follows Semantic Versioning (`0.x` minor bumps may include breaking changes, documented in [`CHANGELOG.md`](CHANGELOG.md)). Releases are automated via `release-please` and published to npm with OIDC provenance from GitHub Actions.

## Code of Conduct

All participants, including maintainers, are bound by [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Conduct reports are handled privately by the maintainer as described in that policy.

## Continuity

If the maintainer can no longer actively maintain `testbotpro`, the project will either transfer maintainership to an active co-maintainer or clearly mark the repository and documentation with its maintenance status so users are not surprised.
