# sdlc

Local modular SDLC assistant (v1): **pipeline → mini-rig → review ∥ security** (optional think).

See [AGENT.md](./AGENT.md) for architecture. Future AI project-prep: [docs/v2-ai-project-prep.md](./docs/v2-ai-project-prep.md).

## Install (once on your machine)

Needs **Node.js 22+**. No `sudo`. No `npm link`.

```bash
cd ~/Projects/sdlc
./scripts/install.sh
```

Open a **new terminal**, then:

```bash
sdlc --help
```

Uninstall:

```bash
./scripts/install.sh --uninstall
```

### Use it in any project

```bash
cd /path/to/your-app
sdlc init
sdlc run --engine mock --source unstaged
```

`sdlc init` copies `sdlc.config.json` + `prompts/` and adds `.sdlc/` to `.gitignore`.

With Cursor (after `agent login`):

```bash
sdlc run --engine cursor --source unstaged
```

## Commands

```bash
sdlc init
sdlc run [--think] [--engine mock|cursor|anthropic] [--source unstaged|staged|branch|files|raw]
sdlc review …
sdlc security …
```

Reports land in `.sdlc/reports/`.

---

## Cómo se combinan (y qué no se combina)

Forma general:

```text
sdlc   <un solo comando>   [opciones…]
```

### Comandos: uno solo por invocación

| Comando | Qué hace | ¿Review? | ¿Security? |
|---|---|---|---|
| `init` | Copia config + prompts al proyecto | no | no |
| `review` | Solo code review | sí | no |
| `security` | Solo seguridad | no | sí |
| `run` | Orquestador: **review y security en paralelo** | sí | sí |

**Sí (lo correcto para los dos):**

```bash
sdlc run --engine cursor --source unstaged
```

**No:** no pegues dos comandos como si fueran flags:

```bash
# MAL — no existe "security review" como combo
sdlc security review --engine cursor
```

Ahí `security` es el comando y `review` sobra. Para ambos usa `run`.

Opcional solo en `run`:

| Flag | Efecto |
|---|---|
| `--think` | Antes del paralelo, un modelo “think” puede priorizar archivos |
| `--no-think` | Apaga think aunque el config diga `useThink: true` |

Flujo interno de `run`:

```text
pipeline (1 vez)
    │
    ├── (opcional) think
    │
    ├── review  ─┐
    │            ├─ en paralelo ──► .sdlc/reports/run.md
    └── security ┘
```

`review` o `security` solos = mismo pipeline, pero un solo agente y su propio reporte (`review.md` / `security.md`).

### `--source` y `--base`: qué va con qué

| `--source` | Qué contexto junta | ¿Usa `--base`? |
|---|---|---|
| `unstaged` | Working tree vs HEAD (+ untracked) | **No** — `--base` se ignora |
| `staged` | `git diff --cached` | **No** |
| `branch` | Diff de la rama vs base (`base...HEAD`) | **Sí** — p.ej. `--base main` |
| `files` | Archivos con `--file a --file b` | No |
| `raw` | Texto con `--raw "..."` | No |

**Sí:**

```bash
sdlc run --source branch --base main --engine cursor
```

**No (no significa “local vs main”):**

```bash
# MAL interpretar: unstaged NO compara con main
sdlc run --source unstaged --base main
```

Eso solo mira cambios locales; `main` no entra.

### `--engine` (se combina con review / security / run)

| Valor | Uso |
|---|---|
| `mock` | Sin LLM (pruebas) |
| `cursor` | Cursor CLI (`agent login`) |
| `anthropic` | API (`ANTHROPIC_API_KEY`) |

Sin `--engine`, cada rol usa lo de `sdlc.config.json`.

Otras opciones útiles con los tres: `--out`, `--fail-on`, `--json`, `--config`.  
`--force` solo con `init`.

### Recetas

```bash
# Setup en un repo
sdlc init

# Review + security de lo no commiteado (Cursor)
sdlc run --engine cursor --source unstaged

# Review + security de la rama vs main
sdlc run --engine cursor --source branch --base main

# Solo review de lo staged
sdlc review --engine cursor --source staged

# Solo security, mock (offline)
sdlc security --engine mock --source unstaged

# run con triage + gate de CI
sdlc run --think --source branch --base main --engine cursor --fail-on high
```

---

## Engines

| Name | Notes |
|---|---|
| `mock` | Offline placeholders |
| `cursor` | Cursor CLI `agent` — `curl https://cursor.com/install -fsS \| bash` then `agent login` |
| `anthropic` | `export ANTHROPIC_API_KEY=…` |

### Modelos (en `sdlc.config.json` → `roles`)

El default del repo usa Cursor así:

| Rol | Engine | Model (ejemplo) |
|---|---|---|
| `think` | `cursor` | `cursor-grok-4.6-high` |
| `review` | `cursor` | `composer-2.5` |
| `security` | `cursor` | `composer-2.5` |

Otros IDs típicos: `composer-2.5-fast`, `cursor-grok-4.5-high`, `default` (cuenta).  
Lista exacta de **tu** cuenta:

```bash
agent login
agent --list-models
```

Si un id no existe, el CLI puede fallar o sustituir otro modelo. Tras `sdlc init`, edita el `sdlc.config.json` **del proyecto**.

## Test (dev)

```bash
cd ~/Projects/sdlc
npm test
```
