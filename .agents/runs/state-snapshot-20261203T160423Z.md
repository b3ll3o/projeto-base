---
generated_at: 2026-12-03T16:04:23Z
agent: orchestrator
demand_slug: email-transacional
branch_at_snapshot: main
main_sha: 5e76862354e8552ca49487e3b35b60dfac7f59b1
template_version_tag: v1.43.0
working_tree: clean
working_tree_files: []
last_commit:
  sha: 5e76862354e8552ca49487e3b35b60dfac7f59b1
  author: leonxlnx
  message: "feat(users): o detalhe de uma pessoa também é do dono da empresa, e a lista de empresas é do escopo dele (#207)"
  conventional: true
schema_drift_prisma: none
coverage_aggregate_lines: 87.02
coverage_aggregate_branches: 91.48
coverage_aggregate_funcs: 88.36
coverage_threshold_met: true
preflight_checks: all_passed
health_endpoint:
  api: not_running
  web: not_running
otel_env_vars_declared:
  - OTEL_EXPORTER_OTLP_ENDPOINT
  - OTEL_LOGS_EXPORTER
  - OTEL_METRICS_EXPORTER
  - OTEL_SDK_DISABLED
  - OTEL_SERVICE_NAME
  - OTEL_SERVICE_VERSION
otel_collector_running: true
matrix_specialist_routing_lint: passed
written_at: 2026-12-03T16:12:00Z
preflight_skipped: []
matrix_specialist_routing_warnings: 0
matrix_specialist_routing_warnings_detail: ""
proceed: true
proceed_rationale: "Sem gap blocker: preflight verde, Prisma sem drift, cobertura agregada 87.02% (>= 80%), working tree limpa. Os gaps abaixo sao trabalho a planejar, nao estado quebrado."

gaps_detectados:
  - id: G-001
    categoria: "Sem modulo de email na aplicacao"
    severity: major
    file: "apps/api/src/modules/"
    rationale: "Nao existe modulo mail: zero porte de envio, zero nodemailer, zero template. O disparo nasce do zero."
    source: "Passo 1 (busca por mail/smtp/nodemailer no repo e no package.json)"
    status: open
  - id: G-002
    categoria: "Fila exige Redis que nao existe no compose"
    severity: major
    file: "docker-compose.yml"
    rationale: "A escolha de BullMQ exige servico Redis; o compose so tem postgres, api, web, otel-collector, tempo, prometheus, grafana."
    source: "Passo 1 (inventario de servicos do compose)"
    status: open
  - id: G-003
    categoria: "Os 7 eventos de dominio nao tem consumidor na camada application"
    severity: major
    file: "apps/api/src/modules/users/domain/events/, apps/api/src/modules/profiles/domain/events/"
    rationale: "O gate check-event-driven reporta ED5 em excecao declarada para os 7 eventos: nenhum handler os drena. O email entra como handler, entao a Fase 1 do plano event-driven e pre-requisito deste plano."
    source: "Passo 1 (saida do preflight: 'medido: 7 evento(s) de dominio em 2 modulo(s); 0 com consumidor na camada application, 7 sem')"
    status: open
  - id: G-004
    categoria: "ED6 pendente: auditoria gravada fora da transacao da mutacao"
    severity: major
    file: "apps/api/src/modules/users/application/user-use-cases.ts"
    rationale: "O caminho de tenancy grava auditoria fora da transacao (TODO(#184)). A regra ED8 exige que mutacao e efeito colateral sao a mesma transacao; um email enfileirado precisa de outbox na mesma transacao para nao perder envio."
    source: "Passo 1 (saida do preflight, excecao ED6)"
    status: open
  - id: G-005
    categoria: "Nao existe fluxo de recuperacao de senha nem de convite"
    severity: major
    file: "apps/api/src/modules/auth/"
    rationale: "Os gatilhos escolhidos incluem recuperacao de senha e convite; o modulo auth so tem login e refresh, sem emissao de token nem endpoint de reset."
    source: "Passo 1 (arvore de apps/api/src/modules/auth)"
    status: open
  - id: G-006
    categoria: "API nao esta rodando no ambiente"
    severity: info
    file: "apps/api/src/main.ts"
    rationale: "/api/v1/health respondeu DOWN; Postgres e o OTel collector estao de pe. Bloqueia verificacao manual do email, nao o trabalho de codigo."
    source: "Passo 1 (curl /api/v1/health e docker compose ps)"
    status: open

gap_blocker: false
---

# State snapshot — email-transacional

O repo esta integro: preflight verde (todos os checks estruturais, incluindo a
matriz de roteamento e o gate event-driven), Prisma sem drift (28 migrations
aplicadas), cobertura agregada em 87.02% de linhas na API e 97.7% no web. O
que o snapshot revela e que **a capacidade de enviar email nao existe**: nao ha
modulo de mail, nao ha Redis no compose para a fila, e os 7 eventos de dominio
ja emitidos ainda nao tem consumidor na camada `application` (ED5 em excecao
declarada). Ou seja: a demanda e, ao mesmo tempo, construcao do entregador e
fechamento da Fase 1 do plano event-driven.

## Comandos executados

- `.agents/runs/20261203T160423Z-wt.txt` — working tree
- `.agents/runs/20261203T160423Z-branch.txt` — branch e `main_sha`
- `.agents/runs/20261203T160423Z-last-commit.txt` — ultimo commit
- `.agents/runs/20261203T160423Z-template-tag.txt` — tag do template (`v1.43.0`)
- `.agents/runs/20261203T160423Z-deps.txt` — dependencias de `apps/api` e `apps/web`
- `.agents/runs/20261203T160423Z-prisma-migrate.txt` — `prisma migrate status`
- `.agents/runs/20261203T160423Z-preflight.txt` — `pnpm ci:preflight` (exit 0)
- `.agents/runs/20261203T160423Z-coverage.txt` — `pnpm test:coverage` (api 87.02 / web 97.7)
- `.agents/runs/20261203T160423Z-health.json` — `/api/v1/health`
- `.agents/runs/20261203T160423Z-otel-keys.txt` — chaves `OTEL_*` declaradas

## Gaps principais

1. **G-001** — nao ha modulo de email (porte, transporte, template) no repo.
2. **G-002** — BullMQ exige Redis, ausente do compose.
3. **G-003** — os 7 eventos de dominio nao tem handler; o email seria o primeiro
   consumidor, o que amarra este plano a Fase 1 do plano event-driven.
4. **G-004** — ED6/ED8: a trilha de auditoria ainda grava fora da transacao; um
   envio enfileirado sem outbox na mesma transacao perde email no crash.
5. **G-005** — recuperacao de senha e convite nao existem no modulo auth.
6. **G-006** — API fora do ar no ambiente (informativo).

## Decisao

`proceed: true` — nenhum gap com severity `blocker`. O plano pode ser escrito,
com as tasks ordenadas para fechar G-003/G-004 antes de G-002/G-005.
