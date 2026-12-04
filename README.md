# sdlc

Local modular SDLC assistant (v1): **pipeline → mini-rig → review ∥ security**.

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

`sdlc init` copies `sdlc.config.json` + `prompts/` and adds `.sdlc/` to `.gitignore`. The `sdlc` command always runs the code in this repo, so pulling here updates the CLI. A project that already has those copies needs `sdlc init --force` to replace them. That overwrites `sdlc.config.json`, `prompts/review.md`, and `prompts/security.md`. Leave the rest of `prompts/` alone if the project uses that folder for something else. Delete a leftover `prompts/orchestrator.md`; nothing reads it.

With Cursor (after `agent login`):

```bash
sdlc run --engine cursor --source unstaged
```

## Commands

```bash
sdlc init
sdlc run [--engine mock|cursor|anthropic] [--source unstaged|staged|branch|files|raw]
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

Flujo interno de `run`:

```text
pipeline (1 vez)
    │
    ├── review  ─┐
    │            ├─ en paralelo ──► .sdlc/reports/run.md
    └── security ┘
```

`review` o `security` solos = mismo pipeline, pero un solo agente y su propio reporte (`review.md` / `security.md`).

El pipeline junta el diff en Node antes de llamar a un modelo: git, quita `.env` y llaves, redacta secretos. Review y security solo juzgan ese paquete. No aplican parches.

Para revisar una rama contra `main`, párate en esa rama y compara. Entran los commits que `main` no tiene. Lo que no está commiteado no entra.

```bash
git checkout la-rama
sdlc run --engine cursor --source branch --base main
```

Si `main` no existe, git falla en silencio y el review sale vacío. Sin `prompts/review.md` y `prompts/security.md` en esa carpeta (`sdlc init`), el comando se cae al leer el prompt. Con `--engine cursor` hace falta `agent` instalado y `agent login`.

### Tamaño del diff

El tope cómodo es `pipeline.maxDiffChars` (120.000). El pipeline mide el diff ya redactado y elige una escala:

| Escala | Tamaño | Qué pasa |
|---|---|---|
| cabe | hasta 120.000 | Se revisa entero. |
| se pasa un poco | hasta el doble | Revisa lo que cabe, por archivo entero. Arriba del reporte pide pull requests más fáciles de leer y nombra lo que no entró. |
| partirlo sale caro | hasta 1.000.000 | Igual, y escribe `.sdlc/reports/resume.md`: qué archivos ya vio, cuáles faltan y cómo seguir. El diff no va en ese archivo. |
| enorme | más de 1.000.000 | No guarda el diff. Si Code Mode arma un recorte, revisa solo eso y deja `resume.md`. Si no queda texto, no llama al modelo y sale con código 2. |

Si el diff trae un `index` o un `main`, ese archivo va en la pasada aunque quede al final.

### Code Mode

Corre solo cuando el diff no cabe y el engine no es `mock`. El modelo recibe la lista de archivos, no el diff, y devuelve una función. Esa función corre aislada, sin disco y sin red, con tres llamadas:

- `files()` — ruta y tamaño
- `entry()` — el `index` o `main`
- `hunk(path)` — el diff de un archivo, con tope

Solo valen rutas que ya estaban en el diff. El pipeline arma el recorte y review y security ven eso. Si la función falla, corta por archivo como en la tabla de arriba. `mock` no llama al modelo: usa ese corte directo.

El aislado es `node:vm` dentro de este CLI. El executor de Cloudflare (`DynamicWorkerExecutor`) pide un Worker y una cuenta; no corre aquí. El contrato es el mismo, por si más adelante se cambia el runner.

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

# run con gate de CI
sdlc run --source branch --base main --engine cursor --fail-on high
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
