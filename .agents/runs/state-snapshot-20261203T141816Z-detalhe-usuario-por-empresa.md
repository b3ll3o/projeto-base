---
generated_at: 2026-12-03T14:18:16Z
agent: orchestrator
demand_slug: detalhe-usuario-por-empresa
branch_at_snapshot: feature/detalhe-usuario-por-empresa
main_sha: 8d5f09cd4108b5b9fa12ce0427224c7dc69c99eb
template_version_tag: v1.42.0
working_tree: dirty
working_tree_files:
  - ".agents/runs/20261203T141816Z-preflight.txt"
  - ".agents/runs/20261203T141816Z-coverage.txt"
  - ".agents/runs/state-snapshot-20261203T141816Z-detalhe-usuario-por-empresa.md"
last_commit:
  sha: 8d5f09cd4108b5b9fa12ce0427224c7dc69c99eb
  author: CEO Agent
  message: "feat(agents): o Obsidian vira o segundo cérebro, e o contrato fica no repo (#206)"
  conventional: true
schema_drift_prisma: none
coverage_aggregate_lines: 87.63
coverage_aggregate_branches: 91.41
coverage_aggregate_funcs: 88.64
coverage_threshold_met: true
preflight_checks: all_passed
health_endpoint:
  api: not_running
  web: not_running
otel_env_vars_declared:
  - OTEL_SERVICE_NAME
  - OTEL_EXPORTER_OTLP_ENDPOINT
  - OTEL_EXPORTER_OTLP_PROTOCOL
  - OTEL_TRACES_EXPORTER
  - OTEL_METRICS_EXPORTER
  - OTEL_LOGS_EXPORTER
otel_collector_running: false
matrix_specialist_routing_lint: passed
written_at: 2026-12-03T14:18:16Z
preflight_skipped:
  - "archive integrity (diretório .agents/runs/archive vazio — 0 arquivo .md)"
  - "drift agent↔memória (nenhum agent alterado em origin/main...HEAD)"
matrix_specialist_routing_warnings: 2
matrix_specialist_routing_warnings_detail: "path_glob com blocking:true sem rationale (pnpm-workspace.yaml, turbo.json) — preexistente, não toca esta demanda"
proceed: true
proceed_rationale: "Baseline limpo: preflight 0 erro (2 checks skipped), schema Prisma em dia, cobertura agregada 87,63% (>= 80%), matriz de roteamento lintada. O app local está fora do ar, o que é esperado fora do horario de boot — mas o pre-push roda ci:boot e vai exigir o Postgres local no ar (G-001)."

gaps_detectados:
  - id: G-001
    categoria: "Ambiente local fora do ar"
    severity: major
    file: "docs/como-rodar.md"
    rationale: "curl /api/v1/health e /api/health falham: o pre-push roda `pnpm ci:boot`, que sobe API+web e exige Postgres local com porta publicada (`docker start projeto-base-pg-local`). Sem ele, o push é recusado."
    source: "Passo 1 do state-aware-planning (curl /api/v1/health, /api/health)"
    status: open
  - id: G-002
    categoria: "Teto de 300 linhas em docs/web/rotas.md"
    severity: major
    file: "docs/web/rotas.md"
    rationale: "O arquivo está em 300 linhas exatas (gate check-doc-size, LIMITE_DE_LINHAS=300). Qualquer linha nova o reprova — a atualização da rota /users/[id] exige corte de prosa ou descida de conteúdo para arquivo irmão."
    source: "Exploração do gate (explorer: gates/e2e/docs)"
    status: open
  - id: G-003
    categoria: "Contadores de contrato HTTP afirmados em 6 docs"
    severity: major
    file: "docs/api/users.md"
    rationale: "check-doc-claims deriva os números de paths/operations do OpenAPI: um endpoint novo muda 24->25 paths e 30->31 operations, e os 6 docs de API (users, auth, tenancy, profiles, feature-flags, health) afirmam esses números. O openapi.json versionado precisa ser regerado."
    source: "Exploração do gate (explorer: gates/e2e/docs)"
    status: open

gap_blocker: false
---

# State snapshot — detalhe-usuario-por-empresa

O snapshot mede o estado do repo na branch `feature/detalhe-usuario-por-empresa`
(criada a partir de `origin/main` = `8d5f09cd`), na demanda que abre a tela
`/users/[id]` para o administrador DE EMPRESA (o `gerente`), mantendo as
empresas da pessoa em cards.

## Comandos executados

- `.agents/runs/20261203T141816Z-preflight.txt` — `pnpm ci:preflight` (exit 0;
  0 erro, 2 checks skipped)
- `.agents/runs/20261203T141816Z-coverage.txt` — `pnpm test:coverage` (exit 0;
  api 87,63% / web 98,7% de linhas)
- `.agents/runs/20261203T141816Z-branch.txt` — `git branch --show-current`
- `.agents/runs/20261203T141816Z-main-sha.txt` — `git rev-parse origin/main`
- `.agents/runs/20261203T141816Z-last-commit.txt` — `git log -1 --pretty=fuller`
- `.agents/runs/20261203T141816Z-deps.txt` — as dependências de `apps/api` e
  `apps/web`
- `git status --short`, `git rev-parse origin/main`, `git log -1`, `git tag`
- `pnpm exec prisma migrate status` (em `apps/api/`) — "Database schema is up to
  date!" (28 migrations)
- `curl /api/v1/health`, `curl /api/health` — DOWN (app local não está no ar)
- `pnpm specialist:lint` — 2 warnings preexistentes

## Gaps principais

1. **G-001** — o app local está fora do ar; o `pre-push` roda `ci:boot` e exige
   o Postgres local no ar.
2. **G-002** — `docs/web/rotas.md` está no teto de 300 linhas: a linha da rota
   `/users/[id]` muda, e a prosa precisa ir para arquivo irmão.
3. **G-003** — um endpoint novo muda os contadores do contrato HTTP afirmados em
   6 docs de API; o `openapi.json` versionado precisa ser regerado.

## Decisão

`proceed: true` — nenhum gap bloqueante; os três gaps são de preparação
(ambiente, teto de doc, contadores) e entram como tarefa do plano.
