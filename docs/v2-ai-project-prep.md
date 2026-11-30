# v2 — Preparar proyectos para IA (memoria local)

**Estado:** idea para **después** de v1 (orquestador + review + security).  
**Por qué después:** hay que estudiar arquitecturas reales antes de generar layouts que mientan.

No implementar en el esqueleto actual. Este archivo existe para no olvidar el producto.

---

## Aviso importante (Django ≠ el modelo universal)

El ejemplo con **Django apps + `app.md`** es solo **una forma de colocar** la memoria. Encaja porque Django ya parte el mundo en apps con carpeta propia.

Eso **no** va de la mano automáticamente con otros modelos:

| Si fuerzas el molde Django… | …rompe cuando el repo es |
|---|---|
| Un `*.md` por carpeta tipo “app” | Un monolito sin apps (`src/` plano) |
| Memoria al lado de cada app | Monorepo donde la unidad es `packages/*` |
| Zonas = apps de negocio | Nest (modules), Next (routes/route groups), Go (`cmd`/`internal`) |
| Árbol = project/apps | Hexagonal / clean (domain ≠ carpetas 1:1 con “apps”) |

**Conclusión:** el producto no debe ser “generar app.md al estilo Django”. Debe ser:

1. Un **modelo abstracto** de memoria navegable (grafo índice → nodos).
2. Un **adaptador por arquitectura** que decide *qué* es un nodo y *dónde* vive el `.md`.

Hasta tener 4–6 adaptadores bien pensados, no hardcodear el layout Django como default global.

---

## Qué es (producto)

Dos comandos / flujos:

1. **`init-project`** — repo **nuevo** listo para agentes: mapa de memoria + convenciones + stub de config sdlc, según plantilla de arquitectura elegida.
2. **`attach` / `adopt`** — repo **existente**: detectar forma → proponer red de `.md` (humano aprueba) sin reescribir código.

Valor: **memoria durable en el árbol** para que la IA navegue docs, no todo el código. Distinto del `init` de editor (MCP/comandos) y distinto de un informe inception de un solo uso.

---

## Modelo abstracto (sí es universal)

Independiente del framework:

```text
        [MD raíz / índice]
              │
    ┌─────────┼─────────┐
    ▼         ▼         ▼
 [nodo A]  [nodo B]  [nodo C]
    │
    └──► [subnodo…]   (opcional)
```

- **Raíz:** router. Lista nodos + enlace a su MD + “por dónde empezar”.
- **Nodo:** una unidad de comprensión (no necesariamente una “app”).
- **Contrato de cada MD de nodo** (igual en todas las arquitecturas):
  - Qué es (1–3 frases)
  - Qué contiene (sin pegar código largo)
  - Dónde profundizar (links a otros MD o 3–5 paths canónicos)
  - Invariantes / peligros
  - Qué **no** está aquí

La IA hace: índice → nodo → detalle. El humano mantiene la verdad cerca del código.

Lo que **cambia** por arquitectura es solo el **mapeo**:

| Concepto abstracto | Django (ejemplo) | Monorepo JS | Nest | Next | Go típico |
|---|---|---|---|---|---|
| Nodo | app | package | module | route group / package | árbol bajo `cmd`/`internal` |
| Dónde va el MD | `cms/cms.md` | `packages/foo/PACKAGE.md` | junto al module | `app/(marketing)/AREA.md` | `internal/auth/AREA.md` |
| Cómo detectar nodos | `INSTALLED_APPS` / dirs app | `package.json` workspaces | `*.module.ts` | `app/` groups | dirs + `go.mod` |

Si no hay detección fiable → plantilla **generic** (pocos nodos manuales o un solo mapa en `/docs/ai/`) y open questions; no inventar apps.

---

## Ejemplo Django (un adaptador, no el estándar)

Útil como primer caso de estudio porque el particionado ya existe:

```text
proyecto/
├── AGENT.md / PROJECT.md     # raíz: mapa global
├── base/base.md
├── cms/cms.md                # apunta a md hijos si hace falta
└── accounts/accounts.md
```

```text
base → base.md → “CMS + auth; ver cms.md, accounts.md”
cms  → cms.md  → N páginas; links a md de zona
```

Otros adaptadores tendrán **otra** colocación de archivos; mismo contrato de contenido.

---

## Comandos futuros (UX)

| Flujo | Entrada | Salida |
|---|---|---|
| Iniciar | nombre + **arquitectura/plantilla** (django \| nest \| … \| generic) | árbol + MD según **ese** adaptador |
| Adoptar | path del repo | arquitectura detectada (o `unknown`) + diff propuesto de MDs |

Reglas:

- Solo lectura hasta aprobación.
- No inventar nodos sin evidencia.
- Merge seguro con docs existentes (bloques marcados).
- Nunca copiar secretos a los MD.

---

## Trabajo previo obligatorio

1. Catalogar arquitecturas y **señales** de detección (baratas, en Node).
2. Definir adaptador = `{ detect, listNodes, mdPathFor(node), templates }`.
3. Empezar por 1–2 adaptadores bien hechos (p.ej. Django + generic), no por diez a medias.
4. Criterio de éxito por adaptador: con solo el MD raíz, un agente nombra los nodos reales de *ese* tipo de repo.

Sin ese catálogo, un generador único estilo Django produce mapas inútiles o mentirosos en el resto de stacks.

---

## Encaje con sdlc v1

| Pieza v1 | Uso futuro |
|---|---|
| Pipeline `files` / `raw` | Acotar review a paths que el mapa marca |
| Orchestrator think | Leer raíz + un nodo, no todo el diff |
| Agent tipo inception | Borrador de MDs **vía el adaptador detectado** |

v1 primero (review + security). Esto después.

---

## Checklist cuando toque implementar

- [ ] Separar modelo abstracto (grafo) de adaptadores
- [ ] Adaptador `generic` + al menos uno real (p.ej. Django)
- [ ] Catálogo + detectores (sin forzar Django)
- [ ] `init-project` elige plantilla; `adopt` detecta o pregunta
- [ ] Merge seguro; no secretos en MD
- [ ] Opcional: pipeline/orquestador consumen el índice
- [ ] Opcional: check “MD stale vs paths citados”

---

## Recordatorio

La idea buena no es “como Django”.  
La idea buena es **índice navegable para IA**, con **plugins de arquitectura** que saben qué es un nodo en cada mundo.
