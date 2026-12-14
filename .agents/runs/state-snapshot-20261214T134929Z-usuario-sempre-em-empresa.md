---
generated_at: 2026-12-14T13:49:29Z
agent: orchestrator
demand_slug: usuario-sempre-em-empresa
branch_at_snapshot: feature/usuario-sempre-em-empresa
main_sha: 212ed76536bf6758e1d249594249c1e80bcf16f7
template_version_tag: v1.43.0
working_tree: dirty
working_tree_files:
  - ".agents/runs/20261205T153653Z-git-status.txt"
  - ".agents/runs/20261214T134929Z-git-status.txt"
  - ".agents/runs/20261214T134929Z-branch.txt"
  - ".agents/runs/20261214T134929Z-ultimo-commit.txt"
  - ".agents/runs/20261214T134929Z-tag.txt"
  - ".agents/runs/20261214T134929Z-prisma-migrate-status.txt"
  - ".agents/runs/20261214T134929Z-preflight.txt"
  - ".agents/runs/20261214T134929Z-coverage.txt"
  - ".agents/runs/20261214T134929Z-specialist-lint.txt"
  - ".agents/runs/state-snapshot-20261214T134929Z-usuario-sempre-em-empresa.md"
last_commit:
  sha: 212ed76536bf6758e1d249594249c1e80bcf16f7
  author: GitHub
  message: "fix(infra,ci): a homologação volta sozinha e avisa quando cai (#221)"
  conventional: true
schema_drift_prisma: none
coverage_aggregate_lines: 85.34
coverage_aggregate_branches: 91.05
coverage_aggregate_funcs: 86.28
coverage_threshold_met: true
preflight_checks: all_passed
health_endpoint:
  api: not_running
  web: not_running
otel_env_vars_declared:
  - OTEL_SERVICE_NAME
  - OTEL_SERVICE_VERSION
  - OTEL_EXPORTER_OTLP_ENDPOINT
  - OTEL_METRICS_EXPORTER
  - OTEL_LOGS_EXPORTER
  - OTEL_SDK_DISABLED
otel_collector_running: true
matrix_specialist_routing_lint: passed
written_at: 2026-12-14T13:55:00Z
preflight_skipped:
  - "archive integrity (diretório .agents/runs/archive vazio — 0 arquivo .md)"
  - "drift agent↔memória (nenhum agent alterado em origin/main...HEAD)"
matrix_specialist_routing_warnings: 2
matrix_specialist_routing_warnings_detail: "path_glob com blocking:true sem rationale (pnpm-workspace.yaml, turbo.json) — preexistente, não toca esta demanda"
proceed: true
proceed_rationale: "Baseline limpo: preflight 0 erro (2 checks skipped), schema Prisma em dia, cobertura agregada api 85,34% e web 97,89% (>= 80%), matriz de roteamento lintada. O app local está fora do ar; o Postgres local precisou ser religado (`docker start projeto-base-pg-local`) para o `prisma migrate status`."

gaps_detectados:
  - id: G-001
    categoria: "Postgres local fora do ar no início"
    severity: minor
    file: "docker-compose.dev.yml"
    rationale: "O container `projeto-base-pg-local` estava parado e o `projeto-base-postgres` do compose não publica a porta 5432 no host. Foi religado antes de medir; `prisma migrate status` respondeu 'Database schema is up to date!'."
    source: "Passo 1 do state-aware-planning (pnpm exec prisma migrate status)"
    status: closed
  - id: G-002
    categoria: "App local fora do ar"
    severity: major
    file: "docs/como-rodar.md"
    rationale: "curl /api/v1/health e /api/health falham. O pre-push roda `pnpm ci:boot`, que sobe API+web e exige o Postgres local no ar."
    source: "Passo 1 do state-aware-planning (curl /api/v1/health, /api/health)"
    status: open
  - id: G-003
    categoria: "Teto de 300 linhas em docs/web/rotas.md"
    severity: major
    file: "docs/web/rotas.md"
    rationale: "O arquivo está em 300 linhas exatas (gate check-doc-size, LIMITE_DE_LINHAS=300). A tela `/admin/users` muda de tabela para cards; a atualização da rota exige troca de linhas, não acréscimo."
    source: "wc -l docs/web/rotas.md"
    status: open
  - id: G-004
    categoria: "Muitos specs de integração criam membership sem perfil"
    severity: major
    file: "apps/api/src/modules/tenancy/infrastructure/persistence/tenancy-migration.integration.spec.ts"
    rationale: "Cerca de 40 `tenantMembership.create` em 8 specs de integração não informam `profileId`. Um `SET NOT NULL` na coluna exige que cada um passe a informar perfil, ou que o default do banco seja exercitado de propósito."
    source: "grep -rn 'tenantMembership.create' apps/api/src"
    status: open

gap_blocker: false
---

# State snapshot — usuario-sempre-em-empresa

A base está em `main` (212ed765, v1.43.0), sem mudança local além dos artefatos
deste snapshot. Preflight 0 erro, schema Prisma em dia, cobertura agregada
acima do teto. A demanda mexe em tenancy, RBAC, banco e na tela
`/admin/users`; os dois gaps que importam para o plano são o app local fora do
ar (G-002) e o volume de specs de integração que criam membership sem perfil
(G-004).

## Comandos executados

- `.agents/runs/20261214T134929Z-git-status.txt` — `git status --short`
- `.agents/runs/20261214T134929Z-branch.txt` — `git branch --show-current` + `git rev-parse origin/main`
- `.agents/runs/20261214T134929Z-ultimo-commit.txt` — `git log -1 --pretty=fuller`
- `.agents/runs/20261214T134929Z-tag.txt` — `git tag --list 'v*' --sort=-v:refname | head -1`
- `.agents/runs/20261214T134929Z-prisma-migrate-status.txt` — `pnpm exec prisma migrate status` (em `apps/api`)
- `.agents/runs/20261214T134929Z-preflight.txt` — `pnpm ci:preflight`
- `.agents/runs/20261214T134929Z-coverage.txt` — `pnpm test:coverage`
- `.agents/runs/20261214T134929Z-specialist-lint.txt` — `pnpm specialist:lint`

## Gaps principais

1. **G-002** — API e web fora do ar; o `ci:boot` do pre-push vai exigir o
   Postgres local religado.
2. **G-003** — `docs/web/rotas.md` no teto de linhas.
3. **G-004** — os specs de integração que criam membership sem perfil.

## Decisão

`proceed: true`
