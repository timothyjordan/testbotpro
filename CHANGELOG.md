# Changelog

All notable changes to testbotpro are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1] - 2026-08-01
### Added
- Public alpha website on Cloudflare Pages, with an agent-readable source of truth
  (`index.md`, `llms.txt`, `sitemap.md` / `sitemap.xml`, `.md` endpoints) and a CI
  agent-readability check.
- `e2e-cli` generation mode.
- Brand and visual identity; README refreshed for the alpha.

### Changed
- Spec engine reaches untyped packages via a JS type-source fallback, and object, class,
  and namespace members via the façade extractor.

### Fixed
- Triage classifies import and module-resolution failures as environment.

## [0.3.0] - 2026-06-16
### Added
- Provider seam (anthropic, OpenAI-compatible, and shell `command`), the clean-subagent
  handshake, and `npx testbotpro` publishability.
- Mutation-scored benchmark (Stryker with a zero-dependency fallback) and leaderboard.

## [0.2.0] - 2026-06-16
### Added
- Benchmark corpus, scorer, and leaderboard; property mode; SKILL and harness docs.

## [0.1.1] - 2026-06-12
## [0.1.0] - 2026-06-12
### Added
- Initial release: spec-only black-box test generation, with the oracle taken from the
  spec and never from the code under test.
