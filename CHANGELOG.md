# Changelog

All notable changes to testbotpro are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Per the project's release
policy, the version is bumped in the same PR as the change it ships, so `main` runs ahead
of the published npm version.

## [Unreleased]

## [0.7.1] - 2026-11-09
### Fixed
- Antigravity global skill installer now writes to `~/.gemini/config/skills/` instead of `~/.gemini/antigravity/skills/` so installed skills are discovered and shown in Antigravity Customizations.

## [0.7.0] - 2026-08-31
### Added
- Anonymous, opt-out usage analytics via Google Analytics (TJ-1279): CLI events (command,
  mode, success/failure, testbotpro and Node versions, OS) through the GA4 Measurement
  Protocol, and website analytics via Partytown. Gated by a GA destination and inert until
  configured; opt out with `TESTBOTPRO_NO_ANALYTICS` or `DO_NOT_TRACK`, and off in CI. No
  code, paths, or content are ever sent.

## [0.6.0] - 2026-08-28
### Added
- M1: property/metamorphic plugin with a staged classifier, confidence triage, and SARIF
  output (TJ-683).
- Opt-in tracking of the catches your regular test suite missed (TJ-1278).

### Changed
- The CLI `--modes` help is derived from the plannable mode list, so it can't drift (TJ-1455).

## [0.4.1] - 2026-08-06
### Fixed
- Packaging and CLI follow-ups to the 0.4.0 release.

## [0.4.0] - 2026-08-06
### Changed
- Maintenance and packaging improvements; version bumped per the bump-in-PR release policy.

## [0.3.0] - 2026-06-16
### Added
- `testbotpro install` / `skill` installer for Claude Code, Cursor, GitHub Copilot, Gemini
  CLI, Codex, and more.
- Provider seam (anthropic, OpenAI-compatible, and shell `command`) and the clean-subagent
  handshake; `npx testbotpro` publishability.
- `e2e-cli` mode; the spec engine reaches untyped packages and object/class/namespace members.

## [0.2.0] - 2026-06-16
### Added
- Benchmark corpus, scorer, and leaderboard; property mode; SKILL and harness docs.

## [0.1.1] - 2026-06-12
## [0.1.0] - 2026-06-12
### Added
- Initial release: spec-only black-box test generation, with the oracle taken from the
  spec and never from the code under test.
