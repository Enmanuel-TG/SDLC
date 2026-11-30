# AGENT.md

## Project purpose

Local, modular SDLC assistant in **TypeScript**: gather context deterministically, run typed agents, emit structured reports. Surfaces: **CLI**, **MCP (stdio)**, and editor commands (Cursor / others).

**v1 focus:** orchestrator + **review** + **security**. More stages (stories, plan, test, release, inception, pr) only when these three are solid.

**Reference (learn from, do not fork forever):** `/home/enmanueltg/Projects/sdlc-rig`.

---

## Decisions (locked)

| Topic | Choice |
|---|---|
| Engines | **Multi-engine** (cursor, anthropic, codex-like HTTP/CLI, mock, …) |
| Agent runtime | **Mini-rig propio** — no dependency on `githubnext/rig` |
| Sandbox / Code Mode | **Out of v1** — revisit only if huge contexts force a typed summarize step |
| v1 agents | **Orchestrator (think)** + **review** + **security** |
| Config | JSON for engines/roles/orchestration; **prompts in separate files** |
| Model routing | Optional **powerful “think”** model; **smaller workers** for review/security in parallel |
| Dependencies | Few, pinned, auditable; prefer Node stdlib + CLI/`fetch`; ask before adding any package |

---

## Non-negotiable principles

1. **Context is deterministic (pipeline).** Git/files/raw collection and secret redaction happen in Node before any model call.
2. **Judgment is the model.** Agents return schema-validated JSON only (repair on invalid output).
3. **Action is human / editor.** Agents are read-only; no auto-apply of fixes.
4. **Engines are interchangeable.** Same context package for every engine.
5. **Secrets never reach the model unredacted.** Redact and drop sensitive paths in the pipeline.
6. **Findings are suggestions.** Verify before applying; never echo secret values.
7. **Lazy / YAGNI.** Smallest design that works. No sandbox, no extra stages, no heavy SDKs until needed.

```
Pipeline (context) → Orchestrator / Agents (mini-rig + engines) → Report (JSON + MD) → Human / CI gate
```

---

## High-level architecture

### 1. Pipeline — `src/pipeline.ts`

Middleware that builds the **context package** before agents run.

**Input sources** (interchangeable; nothing requires `--base main` by default):

| Source | Meaning |
|---|---|
| `unstaged` | Working tree changes (+ policy for untracked; must be defined in impl) |
| `staged` | `git diff --cached` |
| `branch` | Optional `git diff <base>...HEAD` — never mandatory |
| `files` | Explicit repo paths |
| `raw` | User-supplied text / snippets |

Also: truncate/limits, secret redaction, filter `.env` / keys / credentials paths. Pipeline output is the only evidence workers see.

### 2. Mini-rig — `src/rig.ts` + engines

Thin harness we own:

- Build prompt from instructions + typed input
- Call engine `ask(prompt) → string`
- Validate output against schema; **repair** retries; timeout
- No Rig git dependency; engines are adapters only

**Engine interface (conceptual):**

```ts
ask(prompt: string, opts?: { signal?: AbortSignal; outputSchema?: unknown }): Promise<string>
close(): Promise<void>
```

| Engine | Typical transport | Notes |
|---|---|---|
| `cursor` | Cursor CLI headless JSON | Read-only (no force-edit); resume session across repair turns |
| `anthropic` | HTTPS API | User-supplied key |
| `codex` / OpenAI-compatible | CLI or API | As needed later |
| `mock` | In-process | Schema-shaped placeholders for offline tests |

Selection: config roles + CLI/env overrides (`--engine`, env vars). Multi-engine means **user-configured** destinations — no product telemetry; no undeclared third parties.

### 3. Orchestrator + agents

**Orchestrator (“think”)** — optional powerful model:

- May prioritize files, split work, or merge/triage findings into a go/no-go
- Speaks **typed JSON only** (e.g. `{ focusFiles: string[] }` or a final verdict object)
- Does **not** run git, read arbitrary disk, or edit code

**Workers (small models), v1:**

- `review` — correctness, edge cases, maintainability, scope; severity + file:line + suggestion
- `security` — OWASP-oriented review of the same (or focused) context; secrets/deps signals from pipeline when available

Default: run **review ∥ security** in parallel on the pipeline package (or on think-selected slices). Orchestrator merges results.

### 4. Surfaces — `src/cli.ts`, `src/mcp.ts`

- **CLI:** fast local runs and CI
- **MCP stdio:** tools for editors (no free-form shell from the client)
- Reports under `.sdlc/reports/` as `.json` + `.md` (paths configurable later)
- Optional `--fail-on` for CI gating when severities warrant it

### 5. Sandbox — not in v1

Documented for later: isolated runner with a tiny SDK if truncation alone is not enough. **No `agent runners` inside a sandbox.** Until then, aligerar carga = pipeline limits + think/worker split + parallel workers.

---

## Config and prompts

### Config (JSON) — e.g. `sdlc.config.json`

Holds engines, role → engine/model, orchestration flags, timeouts, fail-on. Example shape:

```json
{
  "engines": {
    "cursor": { "type": "cursor-cli" },
    "anthropic": { "type": "anthropic", "apiKeyEnv": "ANTHROPIC_API_KEY" },
    "mock": { "type": "mock" }
  },
  "roles": {
    "think": { "engine": "anthropic", "model": "powerful-model-id" },
    "review": { "engine": "cursor", "model": "default" },
    "security": { "engine": "cursor", "model": "default" }
  },
  "orchestrator": {
    "useThink": true,
    "parallel": ["review", "security"]
  },
  "pipeline": {
    "defaultSource": "unstaged",
    "maxDiffChars": 120000
  }
}
```

### Prompts — separate files

e.g. `prompts/orchestrator.md`, `prompts/review.md`, `prompts/security.md`.

Code loads paths from config or convention; iterating prompts must not require rewriting TypeScript schemas every time (schemas stay in code or sibling schema files).

---

## Expected directory structure (v1)

```text
├── AGENT.md
├── package.json
├── tsconfig.json
├── sdlc.config.json          # or config/sdlc.json
├── prompts/
│   ├── orchestrator.md
│   ├── review.md
│   └── security.md
└── src/
    ├── pipeline.ts           # sources + redaction + limits
    ├── rig.ts                # mini-rig: invoke, validate, repair, timeout
    ├── orchestrator.ts       # think + fan-out workers + merge
    ├── engines/
    │   ├── cursor.ts
    │   ├── anthropic.ts
    │   └── mock.ts
    ├── agents/
    │   ├── review.ts         # schema + bind prompt
    │   └── security.ts
    ├── report.ts             # JSON + Markdown emitters
    ├── mcp.ts
    └── cli.ts
```

Editor `init` templates and extra engines: after CLI + mock path works.

---

## Dependencies policy

**Prefer:** Node built-ins (`fetch`, `child_process`, `fs`, …).

**Accept only when justified (ask before add):** small pinned libs (e.g. Zod for schemas, MCP SDK when wiring MCP).

**Avoid in v1:** `githubnext/rig`, opaque git dependencies, Copilot SDK, Bun binary packaging, mandatory semgrep/gitleaks (optional later if installed on PATH), sandbox/vm stacks.

“100% safe” does not exist; target is **few, pinned, reviewable** dependencies and **no undeclared network**.

---

## Quality bar for agent prompts (workers)

Borrow Karpathy-style pressure where it helps coding judgment:

1. Think before judging — surface ambiguity; don’t invent business facts.
2. Simplicity — don’t demand speculative abstractions.
3. Surgical scope — flag drive-by changes; don’t demand deleting unrelated dead code.
4. Goal-driven — suggestions should be concrete and verifiable.

Security prompts stay evidence-oriented (pipeline hits + diff), no secret echo.

---

## Build order

1. Package skeleton + **mock** engine + pipeline (`raw` / `staged`) + **review** end-to-end offline.
2. **security** worker + parallel run + merged report.
3. **Orchestrator** + `useThink` path (typed focus/merge).
4. **cursor** + **anthropic** engines; config JSON + external prompts.
5. CLI flags for source (`unstaged|staged|branch|files|raw`) and `--fail-on`.
6. MCP tools mirroring CLI.
7. Only then: more stages or sandbox discussion with real size pain.

Each non-trivial piece leaves one runnable check (mock). No framework sprawl.

---

## Out of scope (v1)

- Sandbox / Code Mode
- Auto-applying patches
- Full sdlc-rig stage set (stories, plan, test, release, inception)
- Blind copy of sdlc-rig file layout (five-file stage scatter)
- Touching consumer `.env` files beyond documented key loading (if we add dotenv later)
- **AI project prep / local MD memory map** (`init-project`, adopt existing) — see [docs/v2-ai-project-prep.md](docs/v2-ai-project-prep.md)

---

## Open details (decide at implement time)

- [ ] Exact untracked-file policy for `unstaged`
- [ ] Zod vs hand-rolled JSON Schema in mini-rig
- [ ] Package/CLI publish name
- [ ] Whether think always runs or only when `useThink: true` / diff over threshold

---

## Working rules for agents in this repo

- Read this file before changing architecture.
- Ask before adding dependencies or unsolicited work.
- Do not touch `.env`.
- Prefer deletion and reuse over new layers.
- Keep pipeline as the only source of evidence; models only judge and structure.
