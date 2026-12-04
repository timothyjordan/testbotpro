# Adding a coding agent to the skill installer

`testbotpro skill` installs the agent skill for a fixed set of coding agents ("harnesses"), all defined in one place: `src/skill/registry.ts`, in the `AGENT_REGISTRY` array. Detection, the interactive picker, `--agent`, copy and symlink installs, and `uninstall` all iterate over that array, so adding one entry flows through every code path automatically.

1. Append an entry to `AGENT_REGISTRY` with `name` (the stable `--agent` key), `label`, `detectDirs` (absolute dirs whose existence means the agent is configured; reuse the `inHome` / `xdgConfigHome` / `claudeConfigDir` / `codexHome` helpers), `globalSkillsDir`, and `localDir` (the project-local path; use `.agents/skills` if the agent reads that shared convention so it dedupes with the other shared-dir agents).
2. Update the pinned registry length in `test/skill.registry.test.ts` (the "offers every supported harness" test), then run `pnpm test:unit`.

The skill content is the same `SKILL.md` for every agent; the installer ships the bundled `SKILL.md` (no network), so `package.json` `version` and `SKILL.md` `metadata.version` must stay in sync (guarded by `test/version.test.ts`).
