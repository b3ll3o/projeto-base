---
name: fluxo-desenvolvimento
description: Documento canonico do fluxo de desenvolvimento do repositorio, do primeiro comando ao merge — das 3 camadas (hooks locais, CI remoto, processo de agents) aos gates que cada uma dispara, com o estado real (wired / unwired) de cada mecanismo.
version: 1.5.0
updated: 2026-11-05
maintainer: stack-code-reviewer
---

# FLUXO DE DESENVOLVIMENTO — do primeiro comando ao merge

> Documento canônico do **fluxo**. Para *o que* o repo faz, veja [`MONOREPO.md`](./MONOREPO.md) e [`STACK.md`](./STACK.md); para *por que* existem 3 camadas, [`ci-defense-in-depth.md`](../.agents/specs/conventions/ci-defense-in-depth.md). Este documento é **factual**: onde um gate não existe ou não bloqueia, está escrito que não existe.

---

## §1. TL;DR

1. **Antes de qualquer coisa**: `pnpm install` e, se for planejar, gerar um *state-snapshot* (camada de agents). Quem vai **subir a aplicação** tem o `pnpm ambiente:check` como preflight: o `pnpm dev` não sobe nenhum app se o ambiente local não estiver pronto.
2. **Commit** dispara `commit-msg` (Conventional Commits — `exit 1` se a mensagem não segue `tipo(escopo?): descrição`) e `pre-commit`: `lint-staged` (só Prettier) + `stack-code-reviewer` (aborta em blocker) + `doc-sync` (aborta **só** quando um doc de referência mapeado está ausente — §7.2).
3. **Push** dispara `pre-push`: `pnpm ci:preflight` — os gates estruturais declarados em [`preflight.ts`](../.tooling/scripts/ci/preflight.ts) — e `pnpm ci:boot`, que sobe a aplicação local; ambos abortam com exit 1 se falhar.
4. **PR para `main`** dispara 3 jobs de CI (`preflight`, `quality`, `docker-build-prod`) + `stack-code-review` + `docs-sync`. **Pós-#44** os jobs `preflight` e `quality` rodam a suíte do tooling, que valida os próprios dentes dele — contagem por `pnpm tooling:test` (dois roots).
5. **PR aberto** dispara o job `review-comment` (workflow [`pr-review.yml`](../.github/workflows/pr-review.yml)): o PR **precisa de ≥ 1 comentário de revisão** — marcador `<!-- pr-review -->` — antes do merge. O check é `required` no ruleset `master`.
6. **Merge em `main`** só dispara `release-template` (auto-tag) **se** o commit tocar `docs/MONOREPO.md`.
7. **PR mergeado** dispara `delete-merged-branch` — a branch do PR é apagada do remoto na hora (regra [git-workflow.md](../.agents/specs/conventions/git-workflow.md) §"Branch Morta: Apagar Quando o PR Sai de OPEN"). PR **fechado sem merge** não apaga nada.

> **Ressalva crítica:** nenhum check de CI é *required_status_check* — só `quality` e `review-comment` são *required* no ruleset de `main` (ver §7.2). A garantia real é a cadeia do workflow (`preflight` bloqueia `quality` via `needs:`), não o check isolado.

---

## §2. As 3 camadas

```text
        git checkout main
               │
               ▼
┌──────────────────────────────────────────────────────────────┐
│ (C) PROCESSO DE AGENTS — antes de codar                      │
│     state-aware-planning → state-snapshot-<ts>.md            │
│     specialist-router  → classifica demanda                  │
│     specialist         → implementa (DDD/Hexagonal)          │
│     review-router      → emite N reviewers em YAML           │
│     pr-review-mode    → 1 specialist por parte → comenta o PR│
│     retrospective-mode → captura aprendizados                │
│  ⚠ MEDIDO 2026-11-27: 49 agents no catálogo; 2 por hook.     │
│  Só 2 rodam por hook (stack-code-reviewer, doc-sync); os 2   │
│  routers emitem despacho que ninguém consome; 5 são subagent │
└──────────────────────────────────────────────────────────────┘
               │
               ▼
┌──────────────────────────────────────────────────────────────┐
│ (A) ENFORCEMENT LOCAL — antes de qualquer push               │
│     commit-msg ─ Conventional Commits → exit 1 se violar     │
│     pre-commit ─ lint-staged      → prettier --write         │
│                  stack-code-reviewer → exit 1 se blocker     │
│                  doc-sync          → aborta se doc ausente    │
│     pre-push   ─ ci:preflight, ci:boot → exit 1 se falhar  │
│     pnpm dev   ─ ambiente:check (helper, NÃO é hook)        │
│   ✅ IMPOSTO localmente, burlável com --no-verify            │
└──────────────────────────────────────────────────────────────┘
               │
               ▼  git push / PR
┌──────────────────────────────────────────────────────────────┐
│ (B) CI/CD REMOTO — .github/workflows/                        │
│     ci.yml: preflight → quality (needs: preflight)           │
│            └ quality = db:generate, lint, typecheck,         │
│                        test:coverage, test:unit,             │
│                        integration, e2e                      │
│            └ docker-build-prod (paralelo, sem needs)         │
│     review-stack.yml  → stack-code-reviewer --mode=ci        │
│     sync-docs.yml     → doc-sync --mode=full                 │
│     pr-review.yml     → pr-review-gate (revisão; required)   │
│     release-template  → tag annotated no merge em main       │
│     delete-merged-branch → apaga a branch do PR mergeado     │
│   ⚠ Só `quality` e `review-comment` são required (§7)       │
└──────────────────────────────────────────────────────────────┘
```

**Ordem de encadeamento dentro do CI:** `preflight` → (`quality` | `docker-build-prod`). Só o `quality` declara `needs: preflight`; o `docker-build-prod` roda em paralelo e tem `if: github.event_name == 'pull_request'`.

---

## §3. Fluxo detalhado, passo a passo

| # | Passo | Comando | Gate que dispara |
|---|-------|---------|------------------|
| 1 | Sincronizar a base | `git pull --ff-only origin main` | nenhum — [git-workflow.md](../.agents/specs/conventions/git-workflow.md) classifica a base atualizada como **convenção**, não hook |
| 2 | Criar branch | `git switch -c feature/<nome-descritivo>` (o prefixo e o comando são do dono: [`git-workflow.md`](../.agents/specs/conventions/git-workflow.md) §Padrão de Nomeação de Branches) | nenhum |
| 3 | Instalar / validar deps | `pnpm install` | nenhum |
| 4 | (Camada C) Snapshot de estado | ver §5 | nenhum — prosa em [`state-aware-planning.md`](../.agents/workflows/state-aware-planning.md) |
| 5 | Codar com o specialist | ver `.agents/agents/<specialist>.md` | nenhum — prosa |
| 6 | Commit | `git add <arquivos> && git commit -m "…"` — **por caminho, nunca `-A`**: o `-A` stageia o que estiver na árvore, inclusive o trabalho de outra sessão | **commit-msg**: Conventional Commits · **pre-commit**: lint-staged, stack-code-reviewer, doc-sync |
| 7 | Verificação completa local | `pnpm ci:local` | **nenhum** — o `ci:local` inteiro não está em nenhum hook (§7). A EXCEÇÃO é a etapa `ci:boot`, que o `pre-push` roda: ela sobe a aplicação local |
| 8 | Push | `git push -u origin <branch>` | **pre-push**: `pnpm ci:preflight` + `pnpm ci:boot` (sobe a aplicação local) |
| 9 | Abrir PR | `gh pr create` | — |
| 10 | CI do PR | automático em `pull_request` | `preflight` → `quality`; `docker-build-prod` em paralelo; `stack-code-review` e `docs-sync` em workflows separados |
| 11 | Revisão do PR | workflow [`pr-review-mode`](../.agents/workflows/pr-review-mode.md) — 1 specialist por parte do diff | **job `review-comment`** (workflow `pr-review.yml`) — o PR precisa de ≥ 1 comentário de revisão, com o marcador `<!-- pr-review -->` |
| 12 | Revisão / fix loop | `gh pr merge` só após CI verde | os checks `required` do ruleset `master`: `quality` **e** `review-comment` (§7) |
| 13 | Release | automático | `release-template` roda **só** em push para `main` que toque `docs/MONOREPO.md` |
| 14 | Apagar a branch | automático | workflow `delete-merged-branch` — dispara no PR **mergeado**; PR fechado sem merge não apaga (exame de conteúdo obrigatório) |

### 3.1 Detalhe do pre-commit

O hook filtra por extensão. São dois blocos independentes:

```sh
# Bloco 1 — se houver staged casando com \.(ts|tsx|json|yaml|yml|css|js|mjs)$
pnpm exec lint-staged || exit 1

# Bloco 2 — se houver staged casando com \.(ts|tsx|prisma)$
pnpm tsx tooling/scripts/stack-code-reviewer.ts --files="$changed" --mode=pre-commit || exit 1
pnpm tsx tooling/scripts/doc-sync.ts --files="$changed" --mode=incremental || exit 1
```

**Consequência prática:** um commit que mexa só em `.md` ou `Dockerfile` **não passa por nenhum dos dois** (`.yml`/`.yaml`/`.css`/`.js`/`.mjs` passam pelo Bloco 1, mas só como `prettier --write`). O gate que poderia ver esses arquivos (`checkDocRefs`) não roda no `pre-commit`: roda no `pre-push` e no job `preflight` do CI, e desde a correção do escopo (§F2-T2) ele cobre **todo `.md` versionado** (`git ls-files '*.md'`).

### 3.2 Detalhe do pre-push

`.husky/pre-push` roda `pnpm ci:preflight` e `pnpm ci:boot` — a etapa que **sobe a aplicação local** (API + web) e a derruba; o veredito é `/api/v1/health` 200 com `checks.database: "ok"` e `/api/health` 200 com `status: "ok"`, e o banco local é pré-requisito (§1.1 do [runbook](./como-rodar.md)). Ele **não** roda lint, typecheck nem teste — apesar de [`git-workflow.md`](../.agents/specs/conventions/git-workflow.md) recomendar `pnpm ci:local` como "Pre-Push Quality Gate".

Os gates registrados são os `name:` de
[`preflight-gates.ts`](../.tooling/scripts/ci/preflight-gates.ts) — **essa lista
é a fonte de verdade, não este doc**. Uma cópia enumerada aqui envelhece a cada
gate novo sem aviso nenhum; o veredito sai de `pnpm ci:preflight`, que separa `✓`
/ `✗` / `skipped`. Para quantos são agora:

```bash
grep -cE "^\s+name: '" .tooling/scripts/ci/preflight-gates.ts
```

> MEDIDO 2026-10-15: o comando apontava para `preflight.ts`, que só importa o
> registro e não tem nenhum literal `name:` — devolvia **0** com exit 1, e o
> documento publicava um 0 como se fosse a contagem. O sintoma (contagem que não
> se move) é indistinguível de "não mudou nada desde a última vez".
>
> **MEDIDO 2026-11-27: 57.** As contagens anteriores eram de revisões antigas — a lista cresce a cada gate novo. Por isso a contagem vive do lado do comando (`grep -cE "^\s+name: '" .tooling/scripts/ci/preflight-gates.ts` → **57**) e a lista **completa** vive no próprio `preflight-gates.ts`; a §4 enumera os gates com **comando próprio**.

### 3.4 Fan-out por fase — onde paralelizar dá ganho, e onde dá conflito

O pedido "mais agents" esbarra num fato medido: **o despacho era emitido e nunca executado.**
`review-router.ts` emitia 8 reviewers para um diff de 87 arquivos e terminava em `console.log`;
`git grep -nE 'review:route' -- .husky .github` devolvia **vazio**. O executor chegou em 2026-11-17: o
workflow [`pr-review-mode`](../.agents/workflows/pr-review-mode.md) despacha em paralelo e publica a revisão.

| Fase | Fan-out | Por que |
|------|---------|---------|
| Análise / pesquisa | N agentes **read-only**, domínios disjuntos por `path_glob` | sem escrita, sem colisão; a matriz já separa `nestjs` de `nextjs` |
| Auditoria | N reviewers em paralelo, todos read-only | o roteador já resolve quem; falta o executor |
| `.agents/memory/*.md` | 1 agente por arquivo | 51 arquivos (`find .agents/memory -name '*.md' | wc -l`), convenção 1:1 verificável |
| Implementação | **1 por vez no mesmo codebase** | ver paredes abaixo |
| Gates do preflight | 57 gates | hoje serial (`preflight.ts:446`), nenhum escreve |

**Paredes — aqui paralelizar não é ganho, é conflito garantido:**

- **`apps/api/prisma/schema.prisma`** — fonte única, e `db:generate` é `cache: false` (`turbo.json:8`, não o `package.json` — o cache é do turbo). Dois agents no schema não dão conflito de merge: dão **veredito sobre dado stale**, porque o typecheck de um roda contra o client que o outro ainda edita.
- **`pnpm-lock.yaml`** — já tem `permissionDecision: "deny"` no PreToolUse (`.agents/hooks/pretooluse-block-pnpm-lock.mjs`). Um `pnpm add` paralelo destrói o guard.
- **`package.json` raiz, `turbo.json`, `pnpm-workspace.yaml`** — `check-package-json-drift` mede exatamente esses arquivos.
- **`specialist-routing.md`** — fonte da verdade de **todo** o roteamento. Dois `agent-architect` colidem no arquivo que decide quem é chamado.
- **Branches paralelas** — `check-branch-up-to-date` bloqueia contra `origin/main`: a segunda branch nasce desatualizada por construção. O histórico já escolheu o lado oposto: PR #81 (167 arquivos), #95 (10 issues).

**Não converta gate determinístico em prompt.** Os 57 gates são regex + TypeScript com spec própria; §5 já registra que a camada "agentic" é *"regra determinística com prosa em volta"*. Reescrever um como LLM é a classe 6 de `guard-classes.md` — spec verde, sistema inerte.

**As 2 peças que ainda faltam** — nenhuma delas é "mais agents":

1. **Registro** — os 49 agents vivem em `.agents/agents/`, e o binding do Claude Code (symlink `~/.claude/agents/<nome>.md` → `.agents/agents/<nome>.md`) é o que os registra na máquina. Sem o symlink, o orquestrador não tem handle: agent não registrado não é invocado nem por LLM.
2. **Relógio** — `grep -rn 'Date.now()' tooling/ .tooling/ | wc -l` devolve **12** ocorrências (4 no `ambiente-local.ts`, 3 no `boot-local.ts`, 2 no `check-audit-skills.ts`, 3 em specs) — sem cronômetro, "mais agents é mais rápido" é raciocínio.

---

## §4. Tabela de gates

| Gate | Comando | Camada | O que bloqueia | Buraco coberto pelo CI? |
|------|---------|--------|----------------|------------------------|
| `lint-staged` | `pnpm exec lint-staged` | A (pre-commit) | Nada semântico: as 2 entradas são `prettier --write` | Sim — `format:check` roda no `ci.yml` |
| `commit-msg-gate` | `pnpm exec tsx tooling/scripts/commit-msg-gate.ts` | A (commit-msg) | Mensagem fora de `tipo(escopo?): descrição` (`exit 1`). Commits do git (`Merge`/`Revert`/`fixup!`/`squash!`) saem liberados **com o motivo impresso**, nunca em silêncio | Não — nenhum job de CI o invoca; é gate deliberadamente local |
| `stack-code-reviewer` | `pnpm tsx tooling/scripts/stack-code-reviewer.ts` | A (pre-commit) | `blocker` > 0 ou `major` > 3 (`exit 1`) | Sim — `review-stack.yml` chama o mesmo script |
| `doc-sync` | `pnpm tsx tooling/scripts/doc-sync.ts` | A (pre-commit) + B (job `docs-sync`) | Aborta (`exit 1`) **só** quando um doc de referência **mapeado** está ausente (alerta `major`) — §7.2 | Sim — o job `docs-sync` roda o mesmo script e falha junto |
| `ci:preflight` | `pnpm ci:preflight` | A (pre-push) + B | os checks estruturais | Sim — `ci.yml` roda o mesmo script |
| `ci:boot` | `pnpm ci:boot` | A (pre-push) + (via `ci:local`) | A aplicação local **não sobe** (`exit 1`): `tsx src/main.ts` + `next dev` em portas livres, e o veredito é `/api/v1/health` 200 com `checks.database: "ok"` + `/api/health` 200 com `status: "ok"` | Não — nenhum job de CI sobe o app local; é gate deliberadamente local (o e2e sobe a API em `tsx` e o web no BUILD de produção, que é outro caminho) |
| `ambiente:check` | `pnpm ambiente:check` | **NENHUMA** — helper de start, não é hook nem gate | O **ambiente local** não está pronto: falta `DATABASE_URL`/`JWT_SECRET`, falta o Prisma Client gerado, o banco não responde ou uma das **duas** portas do `pnpm dev` (a da API ou a do web) está ocupada. Ele **religa o container do banco local parado** e diz o que falta. Bloqueia o **start**, não o push | Não — depende do Docker e do Postgres **da máquina**; no CI seria verde por inércia (classe 1 de `guard-classes.md`) |
| `format:check` | `pnpm format:check` | B (preflight job) | Arquivo não formatado | — |
| `test:coverage` | `pnpm turbo run test:coverage` | B (quality job) | Cobertura de `apps/api` < 80% (`COVERAGE_FLOOR`, só quando `isCoverageEnforced`) | — |
| `test:integration` / `test:e2e` | `pnpm turbo run test:integration test:e2e --filter=@projeto/api` | B (quality job) | Teste falhando (exige Docker) | — |
| `playwright install` | `pnpm --filter @projeto/web exec playwright install --with-deps chromium` | B (quality job) | Nada por si — é o que dá binário ao passo seguinte. ⚠️ o `--filter` é o que impede o pior modo de falha de CI: na raiz, `pnpm exec playwright` não resolve e sai **0 sem instalar nada** | — |
| `test:e2e` (frontend) | `pnpm turbo run test:e2e --filter=@projeto/web` | A (via `ci:local`) + B (quality job) | Spec Playwright falhando. Sobe Postgres + API + `next build` (~40s) + Next standalone por conta própria (`apps/web/e2e/global-setup.ts`) — **não** reaproveita o container do passo de API | Sim — `ci:local` roda desde 2026-10-08, e `check-ci-local-e2e` impede a regressão (task ausente, pacote fora dos `--filter`, ou `test:e2e` sem `pretest:e2e` instalando o browser) |
| `stack-code-review` (job) | `pnpm stack:review --files=… --mode=ci` | B (PR job) | Mesmo `blocker`/`major` do local | — |
| `docker-build-prod` | `docker buildx build … --target prod` | B (só PR) | Dockerfile quebrado | Não — não roda em push |
| `release-template` | automático | B (merge em main) | Nada — e o noop foi desfeito: o footer pede `1.9.0`, tag `v1.9.0` não existe, então a criação sairia. O que falta é o check que amarra footer↔tag (**BL1**) | — |
| `specialist:lint` | `pnpm specialist:lint` | **NENHUMA** | Nada — script existe, 13 testes verdes, fora do preflight | Não |
| `review:lint` | `pnpm review:lint` | A+B (gate `lint-review-routing`) | YAML inválido, LOC, regex, reviewer inexistente | Sim |
| `archive:lint` | `pnpm archive:lint` | A+B (gate `check-archive-integrity`) | Frontmatter canônico; com o diretório vazio (só `.gitkeep`) o check se declara `skipped` em vez de verde | Sim |
| `tooling:test` | `pnpm tooling:test` | B (job `preflight` do `ci.yml`) | Spec vermelho da própria camada de tooling | Sim |
| `check-flow-mermaid-sync` | `pnpm ci:preflight` | A+B (gate `check-flow-mermaid-sync`) | Diagrama Mermaid de `docs/flows/` que não é o que a IR do mesmo diretório gera — **o `flow.md` editado à mão ou a IR mudada sem `--write`**. O conserto vem no erro: `pnpm tsx tooling/scripts/flow-ir-to-mermaid.ts --diagram=sequence --write`. Não alcança `código → IR` (a IR é autoral e não tem âncora de código); essa direção é humana, documentada em [`docs/flows/README.md`](./flows/README.md) | Sim |
| `check-test-set-covered` | `pnpm ci:preflight` | A+B (gate `check-test-set-covered`) | Script `test*` declarado num pacote do workspace que nenhuma invocação `turbo run` do `ci:local` executa (task pedida **e** pacote alcançado por `--filter`), e exceção declarada em [`tdd.md`](../.agents/specs/conventions/tdd.md) que deixou de valer. **Mede o conjunto, não a execução**: suíte instável continua "verde" para quem olha uma execução só | Sim |
| `check-doc-coverage` | `pnpm ci:preflight` | A+B (gate `check-doc-coverage`) | Unidade de código **sem doc canônico**: bounded context do NestJS sem `docs/api/<bc>.md`, rota do App Router ausente de `docs/web/rotas.md`, package do workspace sem `packages/<pkg>/README.md`. Mede **cobertura**, não frescor | Sim |
| `check-doc-claims` | `pnpm ci:preflight` | A+B (gate `check-doc-claims`) | Claim numérico de doc que **mente**: o doc cita um comando e afirma um valor ao lado, e a derivação (o código real) produz outro número. A derivação é TypeScript — o gate **não executa shell**, porque o registry (`.tooling/scripts/ci/doc-claims.json`) é versionado e um PR pode editá-lo. A derivação mede **exatamente** o caminho que o comando cita (`dir/*.controller.ts` resolve o glob; um `*.spec.ts` não conta) e o **tying** exige que o caminho medido esteja no comando (registry desamarrado é erro), e o valor tem que estar **adjacente** ao comando — a janela antiga sangrava para o claim vizinho, e um doc que MENTIA passava verde. Escopo: os 6 docs de API | Sim |
| `check-doc-kit` | `pnpm ci:preflight` | A+B (gate `check-doc-kit`) | Item do **kit de documentação moderna** sem doc canônico, sem âncora mínima, sem índice que o cite, ou sem dono (specialist e auditor). A matriz é lida da convenção `kit-documentacao.md` (fonte única, por nome de coluna) — os 14 itens, 5 pilares. Os **condicionais** são medidos nas **três** direções: gatilho dispara → o doc é exigido e a não-aplicabilidade tem que ter saído; gatilho não dispara → a não-aplicabilidade tem que estar **declarada**; a não-aplicabilidade declarada com o gatilho disparado → a declaração parou de valer. Mede **cobertura**, não frescor | Sim |
| `check-doc-size` | `pnpm ci:preflight` | A+B (gate `check-doc-size`) | Documentação **viva** acima de 300 linhas. As 3 categorias fora do escopo estão declaradas em `tamanho-e-revisao.md` §O que o teto cobre. A contagem é o número de linhas que o arquivo tem — `wc -l` subestima em 1 os arquivos sem `\n` final | Sim |
| `check-path-alias` | `pnpm ci:preflight` | A+B (gate `check-path-alias`) | Alias de `compilerOptions.paths` de **todos** os tsconfigs do repo apontando para um local que **não existe** — o gate exige que o **alvo** exista (arquivo, diretório ou padrão com `*` — e o `*` do alvo só é slot de substituição quando a **chave** também tem `*`; sem ele o `*` é nome de arquivo e o TS dá TS2307), e com vários destinos basta um existir; ele **não** exige que o import resolva. O `paths`/`baseUrl` são os efetivos (após `extends`), e o `paths` **não** é mesclado: o filho substitui o do pai, e o gate julga cada **declaração** por si. O tsconfig é lido **como o `tsc` lê** (JSONC); config que o TS não parseia vira **advisory** com motivo (e o gate só fica `skipped` quando NENHUM config pôde ser medido). Não mede alias não usado — alias válido e sem import é decisão | Sim |
| `check-dependency-drift` | `pnpm ci:preflight` | A+B (gate `check-dependency-drift`) | O MESMO pacote declarado em **versões diferentes** em workspaces diferentes — o lockfile instala 2 cópias e cada app typecheca contra a sua | Sim |
| `check-dependency-freshness` | `pnpm ci:preflight` | A+B (gate `check-dependency-freshness`) | Major pendente **sem declaração de motivo**, ou pendência **envelhecida** (o pacote saiu do workspace, ou a faixa já permite a major, ou a major foi **adotada** — a faixa já é a major que a pendência diz que não sobe; MEDIDO 2026-11-10, com a árvore plantada no `eslint` `^10.14.0`, o gate devolvia `ok=true`) | Sim |
| `check-dependency-audit` | `pnpm ci:preflight` | A+B (gate `check-dependency-audit`) | Advisory **crítica ou alta** de dependência que não está na lista de exceções versionada; exceção cuja verificação (o motivo medido) parou de valer; e a **claim** do total de advisories (`advisoriesEsperadas`) que declara **mais** do que o `pnpm audit` mede — o que o REGISTRO publica a mais é **aviso**, não erro (dado externo não é mudança do repo) | Sim |
| `check-version-footers` | `pnpm ci:preflight` | A+B (gate `check-version-footers`) | Os **seis** footers de versão divergirem, a versão atrás da última tag, ou o **rodapé** ter mudado sem a versão acompanhar (o rótulo nomeando DOIS conteúdos). A âncora da 3ª regra é o **commit que instalou a versão atual**, não a última tag | Sim |
| `check-e2e-flow-coverage` | `pnpm ci:preflight` | A+B (gate `check-e2e-flow-coverage`) | Paridade **declarativa** dos fluxos e2e: toda tela do disco tem linha no inventário de [`e2e-playwright.md`](../.agents/specs/conventions/e2e-playwright.md), e todo fluxo tem spec. A semântica é do [`e2e-specialist`](../.agents/agents/e2e-specialist.md) | Sim |
| `check-action-version-comment` | `pnpm ci:preflight` | A+B (gate `check-action-version-comment`) | Comentário de versão da action que **mente** sobre a major do pin (MEDIDO 2026-11-09: o PR #154 do Dependabot subia `pnpm/action-setup` para 6.1.1 e deixava `# v3`), ou a mesma action em SHAs diferentes | Sim |
| `check-ci-prisma-client-ready` | `pnpm ci:preflight` | A+B (gate `check-ci-prisma-client-ready`) | Job que roda `pnpm tooling:test` **sem** gerar o client do Prisma antes — o job só passa quando o cache do pnpm o traz pronto | Sim |
| `turbo-redirect-differential` | `.tooling/scripts/ci/turbo-redirect-differential.sh` | A+B (gate `turbo-redirect-differential`) | Forma de `pnpm turbo run …` que o parser extrai diferente do turbo real — **classe 6** (especificação local diverge do sistema real) | Sim (se Node ≥ 22.6) |
| `pr-review-gate` | `pnpm pr:review-check` | B (job `review-comment`) | PR **sem** comentário de revisão (marcador `<!-- pr-review -->`) em nenhum dos 3 canais da API — o PR **não pode ser mergeado**. Sai 1 também quando **não deu para medir** (sem PR, sem token, API caída, ou **o número não é um PR** — o 404 da API, que é um caminho com conserto próprio): pular com `0` seria verde sem medir | Não — é gate de PR, roda no workflow `pr-review.yml`, e é `required` no ruleset |
| `check-pr-review-wired` | `pnpm ci:preflight` | A+B (gate `check-pr-review-wired`) | O **processo** de revisão de PR desligado: o workflow `pr-review.yml` não existe, não escuta `pull_request_review`, não invoca o gate, o script `pr:review-check` falta no `package.json` ou aponta para outro path, a convenção `pr-review.md` não está indexada nos **dois** índices, ou o doc do workflow não está em `.agents/WORKFLOWS.md` | Sim |
| `check-event-driven` | `pnpm ci:preflight` | A+B (gate `check-event-driven`) | A arquitetura event-driven: nome canônico e versionado do evento, quem emite (o aggregate), quem consome (referência à classe do evento na camada `application`), efeito colateral escrito direto pela `application` e segredo no payload. Violação **declarada** no registro (`excecoes-event-driven.json`) é advisory; violação nova é `exit 1` | Sim |

## §5. Estratégias de fluxo e classificação de problemas

Derivado do framework de Rojas (*vetorial = similaridade, grafo = relação multi-hop, fine-tuning = comportamento, e às vezes a resposta é software convencional*).

| Tipo de regra | Onde vive | Como falha | Exemplos neste repo |
|---------------|-----------|------------|---------------------|
| **Determinística** (regra fixa, verificável) | `.tooling/scripts/ci/*.ts`, `.husky/*`, `tooling/scripts/*.ts` | Erra **alto e nomeado**: exit 1, arquivo, linha, regra | `stack-code-reviewer` (DDD imports bloqueados), `checkTsconfigDrift`, `checkPackageJsonDrift` |
| **Agente / roteamento** (YAML + regex executado por TS — *não* é IA) | `.agents/specs/conventions/{review,specialist}-routing.md` + `tooling/scripts/*-router.ts` | Erra **baixo e anônimo**: classifica para o reviewer errado, sem sinal | `review-router.ts` (30 testes), `specialist-router.ts` (39 testes) |
| **Memória / prosa** | `.agents/memory/*.md`, `.agents/runs/*.md` | **Evapora** — não existe evento detectável quando envelhece | 50 memórias versionadas (`find .agents/memory -name '*.md' | wc -l`); as retrospectivas `b<N>-result.md` gravam **fora** do repo |

> **Tese honesta:** nenhum problema medido neste repo pede IA. `grep -rniE 'embedding\|openai\|langchain\|pgvector\|neo4j' apps/*/package.json packages/*/package.json` retorna zero. A camada "agentic" é regex em YAML executado por TypeScript — é **regra determinística com prosa em volta**. O custo do rótulo errado já apareceu: `review:lint` está dentro do preflight, `specialist:lint` (mesma família, 13 testes verdes) está fora.

**Regra de bolso:** se a pergunta é "esse valor é igual ao esperado?" ou "esse import é proibido?", a resposta é regra determinística. Se o dado expira com o tempo (contagem de agents, versão de um footer, existência de um arquivo), ele pertence a um **check de drift**, não a um `.md` versionado.

---

## §6. Referência rápida de comandos

| Comando | O que faz | Camada |
|---------|-----------|--------|
| `pnpm ci:preflight` | checks estruturais de drift; aborta com exit 1 | A + B |
| `pnpm ci:local` | `ci:preflight` + `turbo run lint typecheck test:unit test:coverage test:integration test:e2e --filter=@projeto/api --filter=@projeto/web --filter=@projeto/shared-types` + `pnpm tooling:test` + `ci:boot` — o tempo **envelhece**: re-meça, não cite (n=3 em 2026-10-08, antes do 3º filtro e do tooling, deu 69,5 s / 69,6 s / 74,1 s) | manual (não está em hook) — mas a etapa `ci:boot` **é** rodada pelo `pre-push` |
| `pnpm format:check` | Prettier em modo check sobre ts/tsx/json/yaml/yml/css/js/mjs — o `.html` de `docs/flows/**` é artefato gerado e fica no `.prettierignore` | B |
| `pnpm stack:review` | `stack-code-reviewer` standalone (mesmo gate do pre-commit e do CI) | A + B |
| `pnpm docs:sync` | `doc-sync` standalone — aborta (`exit 1`) só quando um doc de referência mapeado está ausente | A + B |
| `pnpm review:lint` | Valida a matriz `review-routing.md` (YAML, LOC, reviewer refs) | A + B |
| `pnpm specialist:lint` | Idem para a matriz `specialist-routing.md` — **fora do preflight** | nenhuma |
| `pnpm archive:lint` | Valida frontmatter de `.agents/runs/archive/*.md` — ainda **sem arquivo** no repo | nenhuma |
| `pnpm tooling:test` | Suíte de testes do próprio tooling, em **dois roots** — a contagem total é `pnpm tooling:test \| grep -E 'Test Files\|Tests '`, e ela **envelhece**: re-meça, não cite | nenhuma |
| `pnpm review:route` / `pnpm specialist:route` | Roteamento headless: emite YAML de despacho | nenhuma |
| `pnpm test:unit` / `test:coverage` / `test:integration` / `test:e2e` | Suítes via turbo | B |
| `pnpm lint` | `turbo run lint` — real nos dois apps (`eslint .`, ESLint 9.39.5 medido em 2026-10-13). **A versão anterior desta linha dizia que o `apps/api` era um stub `echo … && exit 0`** — o stub foi trocado pelo lint real e a linha envelheceu sem ninguém re-medir | B |
| `pnpm typecheck` | `turbo run typecheck` — real em `apps/api` (`tsc --noEmit`) | B |

---

## §7. Estado atual (AS-IS)

### 7.1 Wired e funcionando

- `commit-msg` / `pre-commit` / `pre-push` instalados e executando.
- `stack-code-reviewer` — gate com dentes reais em pre-commit: `process.exit(1)` em blocker.
- `ci:preflight` — registrado e executando. **O veredito não é um número fixo:** rode `pnpm ci:preflight` e leia a linha final — ela separa `✓` / `✗` / `skipped`, e "todos passaram" é mentira enquanto houver skip (o skip vem por **ausência de alvo**, não por aprovação).
- Job `quality` do CI — encadeado por `needs: preflight`, roda cobertura 80% de `apps/api#unit` (gate era inerte até #40/#41).
- Job `preflight` do CI — **pós-#44** roda a suíte `pnpm tooling:test`, que valida os próprios dentes do tooling (dois roots; a contagem por `grep -E 'Test Files|Tests '` envelhece a cada spec nova).
- `docker-build-prod` — build real dos 2 Dockerfiles `prod` em toda PR.
- `release-template` — syntaticamente correto (idempotência via `git rev-parse --verify`, `concurrency`, `contents: write`) e **já não é noop**: quando a tag existe ele emite `::warning::` em vez de encerrar em silêncio. O que falta: check que amarra footer↔tag (**BL1**).
- Boundary DDD/Hexagonal **existe de fato** em `apps/api/src/modules/users/{domain,application,infrastructure}`.
- **Pós-2026-10-29**: 4 gates de documentação entraram no preflight — `check-doc-coverage` (BC do NestJS sem `docs/api/<bc>.md`, rota do App Router fora de `docs/web/rotas.md`, package sem `packages/<pkg>/README.md`), `check-doc-claims` (claim numérico que **mente**), `check-doc-size` (teto de 300 linhas da doc viva) e `check-path-alias` (alias de `paths` para diretório inexistente). Nenhum mede frescor: o doc existir não quer dizer que ele ainda diz a verdade. **Pós-#44**: 5 gates novos sobre as 7 classes de guard, incluindo o `turbo-redirect-differential` (classe 6) e o `check-self-firing-guard` (classe 3). Detalhes em [`guard-classes.md`](./superpowers/plans/2026-10-03-guard-classes.md) e [`guard-classes-decisoes.md`](./superpowers/plans/2026-10-03-guard-classes-decisoes.md).
- **Pós-2026-11-09**: 3 gates de dependência entraram no preflight — `check-dependency-drift` (o mesmo pacote em versões diferentes entre workspaces), `check-dependency-freshness` (a major pendente tem dono e motivo) e `check-action-version-comment` (o comentário de versão da action não pode mentir sobre o pin).
- **Pós-2026-11-17**: a **revisão de PR virou regra** — todo PR aberto precisa de ≥ 1 comentário de revisão (marcador `<!-- pr-review -->`) antes do merge. O processo é o workflow [`pr-review-mode`](../.agents/workflows/pr-review-mode.md): classifica o diff, despacha **1 specialist por parte alterada em paralelo**, consolida e publica **1 comentário** no PR. Dois instrumentos: o job `review-comment` (workflow `pr-review.yml`) mede a regra e é `required` no ruleset `master`; o gate `check-pr-review-wired` (preflight) mede se o **processo** continua ligado.

### 7.2 Unwired / aspiracional

> **Re-medido em 2026-10-06 pós-#44 (`249ad9a`), pós-#50 (`af6af0a`) e 2026-10-29.** Os 5 itens residuais da auditoria original caíram para **2** que permanecem unwired (sem mudança de fato). Os fechados estão em [`backlog-2026-10-02.md`](../.agents/runs/backlog-2026-10-02.md) §Remissões + §Achados durante a execução, e o que segue adiado está em `BL1`–`BL10` + `X1`–`X15`. Toda linha abaixo foi **re-medida** no merge — não copiada da auditoria.

| Item | Evidência de que não funciona |
|------|------------------------------|
| **Nenhum check bloqueia merge** *(parcialmente corrigido)* | O ruleset `master` (id 23853096) tem `required_status_checks: [{context: "quality"}, {context: "review-comment"}]` e `main` só é atualizável por PR. O que sobra: `required_approving_review_count = 0` e `required_reviewers = []` (contribuidor único). A garantia real é a cadeia do workflow (`preflight` bloqueia `quality` via `needs:`) **e** o `review-comment`, que exige a revisão — não o check isolado. |
| `lint-staged` não é linter | `node -e "console.log(Object.values(require('./package.json')['lint-staged']).join(' \| '))"` → `prettier --write \| prettier --write`. Nenhum eslint, tsc ou vitest. O ESLint entra pelo turbo. |
| `doc-sync` aborta — mas **só** por doc ausente | MEDIDO 2026-10-29: `grep -c 'process.exit' tooling/scripts/doc-sync.ts` → **3** (era **0** até 2026-10-06): 2 dos 3 são o comentário que explica o número, e **1** é o `exit(1)` do código (`tooling/scripts/doc-sync.ts:293`). O `exit(1)` só dispara com `alerts > 0`, e `alerts` só sobe no `checkMissingDoc` — doc de referência mapeado e ausente. Severidade `minor` não bloqueia, e `docs_health_score` sozinho não reprova. Doc **gerado** (`apps/api/openapi.json`, versionado desde o #125) fica de fora do `existsSync` via `GENERATED_DOC_FILES`, ou todo PR que toca controller reprovaria em checkout limpo. O job `docs-sync` do CI roda o mesmo script, então **ele também** falha nesse caso. |
| `specialist:lint` fora do preflight | `grep -c specialist .tooling/scripts/ci/preflight.ts` → **0**: não há nem invocação nem comentário que cite o nome. `review:lint` roda no preflight, `specialist:lint` não: duas matrizes de routing, dois scripts, um só no gate. |
| Limite de 300 linhas **imposto** (desde 2026-10-29) | O gate `check-doc-size` mede o teto sobre a documentação **viva**. As 3 categorias fora do escopo (`registro-datado` = `docs/superpowers/**` · `artefato-de-execucao` = `.agents/runs/**` · `vendor` = `.agents/skills/graphify/**`) estão declaradas em `tamanho-e-revisao.md` §O que o teto cobre. **Cuidado com o path**: procurar por `MAX_LOC` em `tooling/scripts/ .tooling/scripts/` não acha o gate novo — ele mede o teto pelo **número de linhas do arquivo**, não por uma constante `MAX_LOC`. |

### 7.3 Regra que resume a camada

> **Gate não ligado não é gate fraco — é pior que ausência, porque consome confiança.** E o token de sucesso não pode ser o mesmo para "verifiquei e passou" e "não havia nada para verificar": todo check que faz short-circuit por ausência do alvo precisa de um terceiro estado (`skipped`) com motivo.

---

## §8. Referências

- [`ci-defense-in-depth.md`](../.agents/specs/conventions/ci-defense-in-depth.md) — a estratégia de 3 camadas
- [`git-workflow.md`](../.agents/specs/conventions/git-workflow.md) — regras de branch/PR/merge
- [`cobertura-testes.md`](../.agents/specs/conventions/cobertura-testes.md) — o piso de 80% e suas exceções
- [`tamanho-e-revisao.md`](../.agents/specs/conventions/tamanho-e-revisao.md) — limite de 300 linhas
- [`guard-classes.md`](../.agents/specs/conventions/guard-classes.md) — as 7 classes pelas quais um controle falha reportando verde
- [`MONOREPO.md`](./MONOREPO.md) · [`STACK.md`](./STACK.md) · [`TEMPLATE_USAGE.md`](./TEMPLATE_USAGE.md)

### Planos e backlog ativos

- [`docs/superpowers/plans/2026-09-21-cadastro-usuario-com-auditoria-plan.md`](./superpowers/plans/2026-09-21-cadastro-usuario-com-auditoria-plan.md) — plano de fundação do BC `users`
- [`docs/superpowers/plans/2026-10-16-multi-tenant-plan.md`](./superpowers/plans/2026-10-16-multi-tenant-plan.md) — plano da demanda multi-tenant (perfil por empresa)
- [`.agents/runs/backlog-2026-10-02.md`](../.agents/runs/backlog-2026-10-02.md) — backlog vivo de itens adiados + achados durante a execução (BL1–BL10 + X1–X15)

---

**Mantido por:** projeto-base contributors
**Licença:** MIT
**Versão do documento:** 1.5.1
**Última atualização:** 2026-11-30
