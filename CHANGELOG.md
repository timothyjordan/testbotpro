# Changelog

All notable changes to testbotpro are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). New release entries are
generated automatically from Conventional Commits by `release-please`.

## [0.8.0](https://github.com/timothyjordan/testbotpro/compare/testbotpro-v0.7.0...testbotpro-v0.8.0) (2026-12-07)


### Features

* add first-class Antigravity runtime capability and remote VM skill install ([#69](https://github.com/timothyjordan/testbotpro/issues/69)) ([d9b9d73](https://github.com/timothyjordan/testbotpro/commit/d9b9d73b20ceacd296ef03ce1a2dbccbd3e26a5b))
* anonymous usage analytics via Google Analytics, opt-out (TJ-1279) ([#60](https://github.com/timothyjordan/testbotpro/issues/60)) ([24c2d06](https://github.com/timothyjordan/testbotpro/commit/24c2d066d0383bc429e3db82ffa69ec511e7c13d))
* **brand:** testbotpro visual identity + design system (TJ-1272) ([#43](https://github.com/timothyjordan/testbotpro/issues/43)) ([c57a57d](https://github.com/timothyjordan/testbotpro/commit/c57a57d9e71ce75c9a6b264f7bee50a07c3b91da))
* **ci:** agent-readability check for the site (TJ-1280) ([#45](https://github.com/timothyjordan/testbotpro/issues/45)) ([96d2177](https://github.com/timothyjordan/testbotpro/commit/96d2177e833b4492c8d290d6ce2ee0332abd3a4a))
* **cli:** add e2e-cli generation mode (TJ-891) ([#37](https://github.com/timothyjordan/testbotpro/issues/37)) ([3a953cc](https://github.com/timothyjordan/testbotpro/commit/3a953cc9ea5d2924f24bb61d428876bb8a9daf19))
* **cli:** testbotpro install (global npm install + skill install) (TJ-850) ([#31](https://github.com/timothyjordan/testbotpro/issues/31)) ([112f797](https://github.com/timothyjordan/testbotpro/commit/112f79778385ba4f68fc4275e844dec5eb0765c2))
* **cli:** testbotpro skill installer (TJ-847, TJ-848) ([#30](https://github.com/timothyjordan/testbotpro/issues/30)) ([e75a140](https://github.com/timothyjordan/testbotpro/commit/e75a1401d1171c19c639d3f2dcdc3091068e299f))
* **deploy:** Cloudflare Workers static-assets config (TJ-1275) ([#46](https://github.com/timothyjordan/testbotpro/issues/46)) ([be745ff](https://github.com/timothyjordan/testbotpro/commit/be745ffbaababcd2d16de8c6f7168a6f9a79b385))
* Feature: track catches your regular test suite missed (TJ-1278) ([#51](https://github.com/timothyjordan/testbotpro/issues/51)) ([6825e02](https://github.com/timothyjordan/testbotpro/commit/6825e021126e480fb832dafbb1cc368200e10732))
* **harness:** reach real packages, not just .ts source (TJ-806) ([#23](https://github.com/timothyjordan/testbotpro/issues/23)) ([1ae5a31](https://github.com/timothyjordan/testbotpro/commit/1ae5a313972fd10507ad196a54894fbf50a20337))
* M1 — Property/metamorphic plugin + classifier/confidence triage + SARIF (TJ-683) ([6f05110](https://github.com/timothyjordan/testbotpro/commit/6f05110eb504a3703883c370f84653280a90e34e))
* reach namespace-default + export* barrels (TJ-829) ([#27](https://github.com/timothyjordan/testbotpro/issues/27)) ([6b3b17d](https://github.com/timothyjordan/testbotpro/commit/6b3b17d926d2a493783860ad808effead285faf8))
* **release:** CHANGELOG + tag-triggered npm publish (TJ-1276) ([#58](https://github.com/timothyjordan/testbotpro/issues/58)) ([96ec4a0](https://github.com/timothyjordan/testbotpro/commit/96ec4a096c45738edd1a42bfa50491f1814dd163))
* **site:** front-page website + agent-readable source of truth (TJ-1274) ([#44](https://github.com/timothyjordan/testbotpro/issues/44)) ([d2385a8](https://github.com/timothyjordan/testbotpro/commit/d2385a856bc1e11145e0b6f6fac6aa5b7f167485))
* **spec:** broaden comparator, soften totality, add templates + input-domain hint (TJ-828) ([#26](https://github.com/timothyjordan/testbotpro/issues/26)) ([6aa91aa](https://github.com/timothyjordan/testbotpro/commit/6aa91aa02e81b946627c3f7fbc249ce30a220ab9))
* **spec:** deterministic spec engine layer 1 (types + invariants) (TJ-814/815/816) ([#20](https://github.com/timothyjordan/testbotpro/issues/20)) ([c318907](https://github.com/timothyjordan/testbotpro/commit/c31890754ca994a233f72993b4f098d62d908f38))
* **spec:** reach object/class/namespace members in the façade extractor (TJ-892) ([#38](https://github.com/timothyjordan/testbotpro/issues/38)) ([03996cb](https://github.com/timothyjordan/testbotpro/commit/03996cb5fc71d631dcb409cdbe782e128f924282))
* **spec:** reach untyped packages via a JS type-source fallback (TJ-893) ([#39](https://github.com/timothyjordan/testbotpro/issues/39)) ([f38cbb5](https://github.com/timothyjordan/testbotpro/commit/f38cbb5222df46b713aac90ae06a3743de95ff83))
* **study:** Phase 2 sweep — resolver + fan-out + first results (TJ-808) ([#24](https://github.com/timothyjordan/testbotpro/issues/24)) ([0b22031](https://github.com/timothyjordan/testbotpro/commit/0b22031bd9d29e2b5164b8a8131c0fa94fe99186))
* **triage:** classify import/module-resolution failures as environment (TJ-894) ([#40](https://github.com/timothyjordan/testbotpro/issues/40)) ([901ada3](https://github.com/timothyjordan/testbotpro/commit/901ada368ab00deab21fa9c5903c964a8d6fe692))
* **triage:** lint generated tests for absolute-path imports bypassing [@subject](https://github.com/subject) (TJ-1601) ([#72](https://github.com/timothyjordan/testbotpro/issues/72)) ([f45937f](https://github.com/timothyjordan/testbotpro/commit/f45937f5bc564cd0c8af0c71058b646f0a3e82e8))


### Bug Fixes

* **cli:** derive --modes help from the plannable mode list (TJ-1455) ([#49](https://github.com/timothyjordan/testbotpro/issues/49)) ([10d8542](https://github.com/timothyjordan/testbotpro/commit/10d8542f0bd30e2b08739f9c500eab4a08c45a45))
* **facade:** follow named re-export barrels (TJ-821) ([#25](https://github.com/timothyjordan/testbotpro/issues/25)) ([fe3912d](https://github.com/timothyjordan/testbotpro/commit/fe3912d38464611e44c23adc139b180565b705f0))
* **facade:** scope to the unit instead of the whole import graph ([#3](https://github.com/timothyjordan/testbotpro/issues/3)) ([154fdca](https://github.com/timothyjordan/testbotpro/commit/154fdca86753e09c7a7ff2f4bf1d6db09ca1b0ad))
* **mutation:** correct Stryker 0-based line offset (TJ-801) ([#15](https://github.com/timothyjordan/testbotpro/issues/15)) ([98399e9](https://github.com/timothyjordan/testbotpro/commit/98399e9dade167bdafc5e3c213d71113119fedd2))
* **site:** parseFrontMatter stores keys prototype-safely (TJ-1274) ([#59](https://github.com/timothyjordan/testbotpro/issues/59)) ([97af494](https://github.com/timothyjordan/testbotpro/commit/97af494dbf5bdc941af3a3578393853425a762c3))
* triage test-sanity demotion and generator preamble stripping ([#4](https://github.com/timothyjordan/testbotpro/issues/4)) ([5b4eed1](https://github.com/timothyjordan/testbotpro/commit/5b4eed1785877c52d16748b44a2486166e086010))
* **triage:** attribute spec-fidelity per test case, not per file ([#7](https://github.com/timothyjordan/testbotpro/issues/7)) ([2fcdab7](https://github.com/timothyjordan/testbotpro/commit/2fcdab7223e4f062bd63ffa90dba2e4b7951734a))
* **triage:** demote matcher crashes to test-wrong ([#5](https://github.com/timothyjordan/testbotpro/issues/5)) ([1ea4ea8](https://github.com/timothyjordan/testbotpro/commit/1ea4ea8048fade67340a89c28c3b53ba577eb8aa))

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
