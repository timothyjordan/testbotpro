# Antigravity Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Antigravity a first-class runtime harness (`cleanSubagent: true`, `fileDeny: false`, `confidenceCap: 1.0`) and update the skill installer so `npx testbotpro skill` detects and installs to `~/.gemini/skills` on remote Antigravity VMs while preserving `~/.gemini/antigravity/skills` on desktop.

**Architecture:** Extend `AGENT_REGISTRY`'s existing `antigravity` entry with environment and optional filesystem awareness (passing `fs` from `skillsDirFor` in `src/skill/plan.ts`), add `"antigravity"` to `harness/common/capabilities.json` and CLI help, and document Antigravity's `invoke_subagent` workflow in `SKILL.md` (synced to `.agents/skills/testbotpro/SKILL.md`), `harness/antigravity/README.md`, `HOWITWORKS.md`, and `README.md`.

**Tech Stack:** TypeScript (ESM, Node 22+), Vitest, Commander, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-04-antigravity-support-design.md`

## Global Constraints

- `AGENT_REGISTRY` stays at 11 agents (pinned in `test/skill.registry.test.ts`).
- `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` must stay byte-for-byte identical, and `SKILL.md` `metadata.version` must remain `"0.7.0"` (in sync with `package.json`, checked by `test/version.test.ts`).
- `runInstall` (`src/skill/install.ts`) stays strict; do not add an `EROFS` fallback.
- License is Apache-2.0; do not name, import, or suggest any copyleft tool.
- Prose uses plain, direct English with no em dashes or spaced hyphens as sentence punctuation.
- Pre-commit checks: `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit` must be green.

## Review Focus

1. `ANTIGRAVITY_APP_DATA_DIR` set to whitespace only (`"   "`): must be treated as unset so it is neither added to `detectDirs` nor treated as a remote VM (tested in Task 1).
2. Both `~/.gemini/jetski` and `~/.gemini/antigravity` exist on disk without `ANTIGRAVITY_APP_DATA_DIR`: desktop path (`~/.gemini/antigravity/skills`) must win so desktop users are not redirected (tested in Task 1).
3. Both `gemini` and `antigravity` are passed to `computeInstallPlan` on a remote VM: `groupBySkillsDir` must deduplicate them into a single write at `~/.gemini/skills/testbotpro/SKILL.md` (tested in Task 1).
4. `computeUninstallPlan` with `agents: [antigravity]` on a remote VM: must remove `~/.gemini/skills/testbotpro` rather than `~/.gemini/antigravity/skills/testbotpro` (tested in Task 1).
5. `getCapabilities()` with no argument when `process.env.TESTBOTPRO_HARNESS = 'antigravity'`: must resolve the `antigravity` capability row rather than `unknown` (tested in Task 2).

---

### Task 1: Adaptive Antigravity detection and global skills path

**Files:**
- Modify: `src/skill/registry.ts:11-33,93-99`
- Modify: `src/skill/plan.ts:45-64,121-125,219-225`
- Test: `test/skill.registry.test.ts`
- Test: `test/skill.detect.test.ts`
- Test: `test/skill.plan.test.ts`

**Interfaces:**
- Consumes: `SkillFs` from `src/skill/fsFacade.ts` (specifically `Pick<SkillFs, 'exists'>` or `SkillFs`).
- Produces:
  - `AgentEntry.globalSkillsDir(ctx: PathCtx, fs?: Pick<SkillFs, 'exists'>): string`
  - `skillsDirFor(agent: AgentEntry, scope: SkillScope, ctx: PathCtx, fs?: Pick<SkillFs, 'exists'>): string`

- [ ] **Step 1: Write failing tests for Antigravity registry, detection, install plan, and uninstall plan**

In `test/skill.registry.test.ts`, add tests inside `describe('AGENT_REGISTRY', ...)`:

```ts
  it('resolves Antigravity desktop vs remote VM global skills dirs', () => {
    const ag = agentByName('antigravity')!;
    expect(ag.globalSkillsDir(ctx)).toBe('/home/u/.gemini/antigravity/skills');
    expect(ag.globalSkillsDir({ ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } })).toBe(
      '/home/u/.gemini/skills',
    );
    expect(ag.globalSkillsDir({ ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '   ' } })).toBe(
      '/home/u/.gemini/antigravity/skills',
    );
    expect(ag.detectDirs({ ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '   ' } })).toEqual([
      '/home/u/.gemini/jetski',
      '/home/u/.gemini/antigravity',
    ]);
    expect(ag.detectDirs({ ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } })).toEqual([
      '/opt/antigravity',
      '/home/u/.gemini/jetski',
      '/home/u/.gemini/antigravity',
    ]);
  });

  it('uses ~/.gemini/skills when ~/.gemini/jetski exists without ~/.gemini/antigravity, and desktop when both exist', () => {
    const ag = agentByName('antigravity')!;
    const vmOnly = { exists: (p: string) => p === '/home/u/.gemini/jetski' };
    const both = {
      exists: (p: string) => p === '/home/u/.gemini/jetski' || p === '/home/u/.gemini/antigravity',
    };
    expect(ag.globalSkillsDir(ctx, vmOnly)).toBe('/home/u/.gemini/skills');
    expect(ag.globalSkillsDir(ctx, both)).toBe('/home/u/.gemini/antigravity/skills');
  });
```

In `test/skill.detect.test.ts`, add tests inside `describe('detect', ...)`:

```ts
  it('detects Antigravity via ANTIGRAVITY_APP_DATA_DIR or ~/.gemini/jetski on remote VMs', () => {
    const envFs = new FakeFs().seedDir('/opt/antigravity');
    expect(
      detectAgents({ ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } }, envFs).map(
        (a) => a.name,
      ),
    ).toEqual(['antigravity']);

    const jetskiFs = new FakeFs().seedDir('/home/u/.gemini/jetski');
    expect(detectAgents(ctx, jetskiFs).map((a) => a.name)).toEqual(['antigravity']);
  });
```

In `test/skill.plan.test.ts`, add two tests (one in `computeInstallPlan - copy mode`, one in `computeUninstallPlan`):

```ts
  it('deduplicates gemini and antigravity into ~/.gemini/skills on a remote VM', () => {
    const gemini = agentByName('gemini')!;
    const antigravity = agentByName('antigravity')!;
    const vmCtx: PathCtx = { ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } };
    const plan = computeInstallPlan(base({ agents: [gemini, antigravity], ctx: vmCtx }));
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      agent: 'gemini+antigravity',
      op: 'write',
      path: '/home/u/.gemini/skills/testbotpro/SKILL.md',
      status: 'create',
    });
  });
```

```ts
  it('removes ~/.gemini/skills/testbotpro for antigravity on a remote VM', () => {
    const antigravity = agentByName('antigravity')!;
    const vmFile = '/home/u/.gemini/skills/testbotpro/SKILL.md';
    const desktopFile = '/home/u/.gemini/antigravity/skills/testbotpro/SKILL.md';
    const fs = new FakeFs().seedDir('/home/u/.gemini/jetski').seedFile(vmFile, SRC).seedFile(desktopFile, SRC);
    const plan = computeUninstallPlan({ scope: 'global', ctx, fs, agents: [antigravity] });
    expect(plan.map((e) => e.path)).toEqual(['/home/u/.gemini/skills/testbotpro']);
  });
```

- [ ] **Step 2: Run the new tests to verify they fail**

Run: `pnpm exec vitest run test/skill.registry.test.ts test/skill.detect.test.ts test/skill.plan.test.ts`
Expected: FAIL (desktop path returned instead of `~/.gemini/skills`, `detectDirs` missing `ANTIGRAVITY_APP_DATA_DIR` and `~/.gemini/jetski`).

- [ ] **Step 3: Implement adaptive Antigravity paths in `src/skill/registry.ts` and wire `fs` through `src/skill/plan.ts`**

In `src/skill/registry.ts`:
- Import `type { SkillFs } from './fsFacade.js'`.
- Update `AgentEntry.globalSkillsDir` signature to `globalSkillsDir(ctx: PathCtx, fs?: Pick<SkillFs, 'exists'>): string;`.
- Add helper `antigravityAppDataDir(ctx: PathCtx): string | undefined` that returns `ctx.env.ANTIGRAVITY_APP_DATA_DIR?.trim() || undefined`.
- Add helper `isAntigravityRemoteVm(ctx: PathCtx, fs?: Pick<SkillFs, 'exists'>): boolean` that returns `true` when `Boolean(antigravityAppDataDir(ctx))` or when `Boolean(fs?.exists(inHome(ctx, '.gemini', 'jetski')) && !fs.exists(inHome(ctx, '.gemini', 'antigravity')))`.
- Update the `antigravity` entry:
  - `detectDirs: (c) => { const appData = antigravityAppDataDir(c); return [...(appData ? [appData] : []), inHome(c, '.gemini', 'jetski'), inHome(c, '.gemini', 'antigravity')]; }`
  - `globalSkillsDir: (c, fs) => isAntigravityRemoteVm(c, fs) ? inHome(c, '.gemini', 'skills') : inHome(c, '.gemini', 'antigravity', 'skills')`

In `src/skill/plan.ts`:
- Update `skillsDirFor(agent: AgentEntry, scope: SkillScope, ctx: PathCtx, fs?: Pick<SkillFs, 'exists'>): string` to call `agent.globalSkillsDir(ctx, fs)` when `scope === 'global'`.
- Update `groupBySkillsDir` to accept `fs: SkillFs` and pass it to `skillsDirFor(a, scope, ctx, fs)`.
- Update `computeInstallPlan` and `computeUninstallPlan` to pass `fs` to `groupBySkillsDir` and `skillsDirFor`.

- [ ] **Step 4: Run tests, lint, and typecheck**

Run: `pnpm exec vitest run test/skill.registry.test.ts test/skill.detect.test.ts test/skill.plan.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/skill/registry.ts src/skill/plan.ts test/skill.registry.test.ts test/skill.detect.test.ts test/skill.plan.test.ts
git commit -m "feat(skill): support Antigravity remote VM detection and ~/.gemini/skills"
```

---

### Task 2: Add `antigravity` to runtime capabilities and CLI help

**Files:**
- Modify: `harness/common/capabilities.json`
- Modify: `src/cli.ts:213-223`
- Test: `test/capabilities.test.ts`

**Interfaces:**
- Consumes: `getCapabilities(harnessId?: string): HarnessCapabilities` and `listHarnesses(): string[]` from `src/harness/capabilities.ts`.
- Produces: `"antigravity"` entry in `harness/common/capabilities.json` (`{ cleanSubagent: true, fileDeny: false, confidenceCap: 1.0, notes: ... }`).

- [ ] **Step 1: Write failing tests in `test/capabilities.test.ts`**

Add tests inside `describe('getCapabilities', ...)`:

```ts
  it('reports clean-subagent isolation at full confidence for antigravity (without fileDeny)', () => {
    const c = getCapabilities('antigravity');
    expect(c.cleanSubagent).toBe(true);
    expect(c.fileDeny).toBe(false);
    expect(c.confidenceCap).toBe(1);
  });

  it('reads TESTBOTPRO_HARNESS when no harness id is passed', () => {
    const prev = process.env.TESTBOTPRO_HARNESS;
    process.env.TESTBOTPRO_HARNESS = 'antigravity';
    try {
      const c = getCapabilities();
      expect(c.cleanSubagent).toBe(true);
      expect(c.fileDeny).toBe(false);
      expect(c.confidenceCap).toBe(1);
    } finally {
      if (prev === undefined) delete process.env.TESTBOTPRO_HARNESS;
      else process.env.TESTBOTPRO_HARNESS = prev;
    }
  });
```

Update the `lists the known harnesses` test to expect `['claude-code', 'antigravity', 'codex', 'cursor', 'unknown']`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm exec vitest run test/capabilities.test.ts`
Expected: FAIL (`antigravity` falls back to `unknown` with `cleanSubagent: false`, `confidenceCap: 0.6`).

- [ ] **Step 3: Add `antigravity` to `harness/common/capabilities.json` and update `src/cli.ts`**

In `harness/common/capabilities.json`, add after `"claude-code"`:

```json
  "antigravity": {
    "cleanSubagent": true,
    "fileDeny": false,
    "confidenceCap": 1.0,
    "notes": "Can spawn a fresh subagent with isolated context via invoke_subagent; no per-file read deny, so isolation relies on fresh context and @subject."
  },
```

In `src/cli.ts` line 216, update the option description:
- `.option('--harness <id>', 'harness id (claude-code | antigravity | codex | cursor)')`

- [ ] **Step 4: Run tests, lint, and typecheck**

Run: `pnpm exec vitest run test/capabilities.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add harness/common/capabilities.json src/cli.ts test/capabilities.test.ts
git commit -m "feat(harness): add antigravity runtime capability profile"
```

---

### Task 3: Update `SKILL.md`, add `harness/antigravity/README.md`, and update docs

**Files:**
- Modify: `SKILL.md`
- Modify: `.agents/skills/testbotpro/SKILL.md` (exact copy of `SKILL.md`)
- Create: `harness/antigravity/README.md`
- Modify: `HOWITWORKS.md:328-348,574-578`
- Modify: `README.md:108-125`

**Interfaces:**
- Consumes: `"antigravity"` capability row from Task 2 and adaptive `antigravity` skill installer from Task 1.
- Produces: Synchronized `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` (preserving `metadata.version: "0.7.0"`), plus `harness/antigravity/README.md`.

- [ ] **Step 1: Update `SKILL.md` and copy to `.agents/skills/testbotpro/SKILL.md`**

Update `SKILL.md` while keeping `metadata.version: "0.7.0"` and the existing dispatch prompt intact:
- Frontmatter `description`: broaden "billing your Claude Code subscription via clean subagents" to "using your coding agent's clean subagents (no API key)".
- Frontmatter `compatibility`: note that Claude Code and Antigravity both report `cleanSubagent: true`; other harnesses fall back to advisory mode.
- `## Keyless by default`:
  - Broaden "billed to your Claude Code subscription" to "billed to your host coding agent (Claude Code, Antigravity, etc.)".
  - Update the capability check bullet to `npx testbotpro capabilities --harness <id>` (e.g. `claude-code` or `antigravity`), explaining that when `cleanSubagent` is `true`, use the subagent step below and findings keep full confidence.
- `## Step 2: generate via clean subagents (no key)`:
  - Specify the subagent dispatch per harness: Claude Code uses the `Task` tool; Antigravity uses `invoke_subagent` with `TypeName: "self"` and `Model: "inherit"`. Keep the dispatch prompt and `property` / `e2e-*` rules unchanged.

Copy `SKILL.md` directly to `.agents/skills/testbotpro/SKILL.md` so both files are byte-for-byte identical.

- [ ] **Step 2: Create `harness/antigravity/README.md`**

Mirror `harness/claude/README.md` for Antigravity:
- Capabilities: `cleanSubagent: true`, `fileDeny: false`, `confidenceCap: 1.0`; fresh context via `invoke_subagent`, `@subject` hides the implementation path.
- Generation: one clean subagent per request using `invoke_subagent` (`TypeName: "self"`, `Model: "inherit"`), parallelizable across requests, with the same spec-only dispatch prompt.
- Classification: host agent fills `classify --list` verdicts against the spec, then runs `report`.
- Skill install on desktop vs remote VM: `npx -y testbotpro skill` installs to `~/.gemini/antigravity/skills` on desktop and `~/.gemini/skills` on remote VMs (use `npx -y testbotpro skill` rather than `testbotpro install` when `/usr/local` is read-only).

- [ ] **Step 3: Update `HOWITWORKS.md` and `README.md`**

- In `HOWITWORKS.md`:
  - Add `"antigravity": { "cleanSubagent": true, "fileDeny": false, "confidenceCap": 1.0 }` to the capability table around line 334 and update the surrounding prose (`--harness <id>`).
  - Add `antigravity` to the **Harness** glossary entry around line 575.
- In `README.md`:
  - In the "Install the skill" section (lines 108-125), add a short note that in read-only or ephemeral environments (such as remote Antigravity VMs), run `npx -y testbotpro skill` directly to install the skill without attempting a global `npm install -g`.

- [ ] **Step 4: Run full verification suite**

Run:
```bash
diff -u SKILL.md .agents/skills/testbotpro/SKILL.md
pnpm lint && pnpm typecheck && pnpm test:unit && pnpm site:agents:check && pnpm check:agent-readability
```
Expected: empty diff; lint, typecheck, all unit tests (including `test/version.test.ts`), and both site checks pass with exit code 0.

- [ ] **Step 5: Commit**

```bash
git add SKILL.md .agents/skills/testbotpro/SKILL.md harness/antigravity/README.md HOWITWORKS.md README.md
git commit -m "docs(harness): document Antigravity subagent dispatch and VM skill install"
```
