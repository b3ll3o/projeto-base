# Catálogo de Agents — o índice nominal do padrão

> **Apêndice de** [`AGENTS.md`](./AGENTS.md) §3. O **catálogo** (agent,
> arquivo, memória, papel e quando invocar) vive aqui; o `AGENTS.md` guarda as
> **regras** e o link para cá.
>
> ⚠️ **A divisão é por TETO, não por gosto.** O `AGENTS.md` chegou a 299 de 300
> linhas — e a regra nova (`tamanho-e-revisao.md`) proíbe **cortar** conteúdo
> para caber. A saída é **dividir em arquivos irmãos** com referência cruzada
> nos dois sentidos, que é o que este arquivo é.

## §3. Catálogo de Agents Genéricos

| Agent              | Arquivo                                                                  | Memória                                            | Papel                                | Quando invocar                                       |
| ------------------ | ------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------ | ---------------------------------------------------- |
| **agent-architect**| [`.agents/agents/agent-architect.md`](./.agents/agents/agent-architect.md)| [memory](./.agents/memory/agent-architect.md)     | Cria/evolui agents, pesquisa refs    | Novo domínio, lacuna detectada, revisão periódica    |
| **orchestrator**   | [`.agents/agents/orchestrator.md`](./.agents/agents/orchestrator.md)      | [memory](./.agents/memory/orchestrator.md)        | Despacha tarefas para specialists    | Tarefas multi-step que exigem múltiplas especialidades |
| **explorer**       | [`.agents/agents/explorer.md`](./.agents/agents/explorer.md)              | [memory](./.agents/memory/explorer.md)            | Mapeia código, busca padrões         | "Onde fica X?", "Como funciona Y?"                   |
| **code-reviewer**  | [`.agents/agents/code-reviewer.md`](./.agents/agents/code-reviewer.md)    | [memory](./.agents/memory/code-reviewer.md)       | Revisa código (bugs, smells, qualidade)| Antes de merge, em PR, após feature completa         |
| **stack-code-reviewer**| [`.agents/agents/stack-code-reviewer.md`](./.agents/agents/stack-code-reviewer.md)| [memory](./.agents/memory/stack-code-reviewer.md)| Revisa código com lens de stack (NestJS, NextJS, Prisma, DDD/Hexagonal) | **Toda alteração de código** (pre-commit + CI automático) |
| **security-auditor**| [`.agents/agents/security-auditor.md`](./.agents/agents/security-auditor.md)| [memory](./.agents/memory/security-auditor.md)| Auditoria OWASP Top 10 + supply chain | Alterações em auth, secrets, payments, deps          |
| **doc-sync**        | [`.agents/agents/doc-sync.md`](./.agents/agents/doc-sync.md)              | [memory](./.agents/memory/doc-sync.md)            | Sincroniza docs após alteração de código (reativo) | **Toda alteração de código** (pre-commit + CI automático) |
| **refactorer**     | [`.agents/agents/refactorer.md`](./.agents/agents/refactorer.md)          | [memory](./.agents/memory/refactorer.md)          | Refatoração incremental TDD-driven   | "Refatorar X", code smells, débito técnico           |
| **test-writer**    | [`.agents/agents/test-writer.md`](./.agents/agents/test-writer.md)        | [memory](./.agents/memory/test-writer.md)         | Criação de testes (TDD/BDD/ATDD)     | Cobertura < 80%, nova feature, bug fix               |
| **tdd-enforcer**   | [`.agents/agents/tdd-enforcer.md`](./.agents/agents/tdd-enforcer.md)      | [memory](./.agents/memory/tdd-enforcer.md)        | Valida ciclo Red→Green→Refactor      | Antes de merge, em PR, em git hooks                  |
| **doc-writer**     | [`.agents/agents/doc-writer.md`](./.agents/agents/doc-writer.md)          | [memory](./.agents/memory/doc-writer.md)          | Geração de documentação sem dono no kit | User guides, propostas, doc de módulo — **README, ADR, CHANGELOG e os outros itens do kit são dos seus donos** (§3.3) |
| **task-manager**   | [`.agents/agents/task-manager.md`](./.agents/agents/task-manager.md)      | [memory](./.agents/memory/task-manager.md)        | Gestão de tarefas e backlog          | "Todo", "tarefa", priorização                        |
| **review-router**  | [`.agents/agents/review-router.md`](.agents/agents/review-router.md)       | [memory](./.agents/memory/review-router.md) | Orquestrador de revisão pós-task | Após cada task (implementer DONE) — classifica diff e dispara reviewers em paralelo |
| **specialist-router**| [`.agents/agents/specialist-router.md`](./.agents/agents/specialist-router.md)  | [memory](./.agents/memory/specialist-router.md)         | Orquestrador de demanda — identifica specialist(s) para planejar/executar. Bloqueia se `gap_detected`. | Demanda com escopo técnico definido (qualquer task exceto housekeeping trivial ou docs isolada) |

### §3.1 Specialists de Stack (incluso a partir de v1.1.0)

| Agent                  | Arquivo                                                                          | Memória                                                  | Papel                                       | Quando invocar                                              |
| ---------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------- |
| **docker-specialist** | [`.agents/agents/docker-specialist.md`](.agents/agents/docker-specialist.md) | [`.agents/memory/docker-specialist.md`](.agents/memory/docker-specialist.md) | Specialist em containerização (Dockerfile, Compose, hardening, runtime, integração monorepo). | Demandas de Docker — criar/editar Dockerfile, docker-compose, multi-stage builds, runtime hardening, integração com pipelines monorepo |
| **monorepo-specialist**| [`.agents/agents/monorepo-specialist.md`](./.agents/agents/monorepo-specialist.md)| [memory](./.agents/memory/monorepo-specialist.md)        | Arquiteto de monorepo (workspaces, pipelines) | Adicionar/remover/mover apps ou packages, configurar turbo  |
| **nestjs-specialist**  | [`.agents/agents/nestjs-specialist.md`](./.agents/agents/nestjs-specialist.md)    | [memory](./.agents/memory/nestjs-specialist.md)          | Arquiteto backend NestJS                    | Criar/refatorar módulo NestJS, DI, validação, Swagger       |
| **nextjs-specialist**  | [`.agents/agents/nextjs-specialist.md`](./.agents/agents/nextjs-specialist.md)    | [memory](./.agents/memory/nextjs-specialist.md)          | Arquiteto frontend Next.js                  | Criar rota/página, decidir RSC vs. Client, Server Actions    |
| **e2e-specialist**    | [`.agents/agents/e2e-specialist.md`](./.agents/agents/e2e-specialist.md)      | [memory](./.agents/memory/e2e-specialist.md)            | Dono da cobertura e2e de fluxos de usuário (Playwright): audita, planeja, revisa o plano, implementa o spec faltante, roda a suíte e commita/pusha na branch | Quando a demanda é roteada a ele — a matriz `specialist-routing.md` v1.8 roteia uma **tela** (`apps/web/app/**/page.tsx`) ou um **spec e2e** (`apps/web/e2e/**`); "os fluxos têm e2e?", "falta teste e2e" |
| **telemetry-specialist**| [`.agents/agents/telemetry-specialist.md`](./.agents/agents/telemetry-specialist.md)| [memory](./.agents/memory/telemetry-specialist.md)        | Arquiteto de telemetria/observabilidade cross-stack (OpenTelemetry SDK init, exporters OTLP, propagação W3C, sampling, web-vitals, collector) | Decisões de instrumentação em backend/frontend/infra; correlação Pino↔OTel; bridge `request.id` → W3C `traceparent`; config OTel Collector Compose |
| **ux-design-specialist**| [`.agents/agents/ux-design-specialist.md`](./.agents/agents/ux-design-specialist.md)| [memory](./.agents/memory/ux-design-specialist.md)        | Specialist em UX/design de interface (tokens, estados, formulários, a11y, microcopy) | Criar/revisar a aparência e o comportamento de telas e componentes, definir tokens, auditar a11y de UI |
| **multi-tenant-specialist**| [`.agents/agents/multi-tenant-specialist.md`](./.agents/agents/multi-tenant-specialist.md)| [memory](./.agents/memory/multi-tenant-specialist.md)        | Arquiteto de tenancy (shared-schema + `tenant_id` + RLS, contexto de tenant na fronteira, escopo de query, cache por tenant, backfill, gate cross-tenant) | Criar/alterar tenancy: `Tenant`/`Membership`/`Invitation`, `tenant_id` em model, filtro de tenant em repositório, RLS, chave de cache por tenant, migração de dados pré-tenancy, spec de isolamento |
| **documentation-specialist**| [`.agents/agents/documentation-specialist.md`](./.agents/agents/documentation-specialist.md)| [memory](./.agents/memory/documentation-specialist.md)        | Dono da documentação da aplicação, ciente das stacks (NestJS DDD/Hexagonal, Prisma, Next.js App Router, OpenTelemetry, Docker, pnpm/turbo): matriz de cobertura, drift, frescor e escrita no formato certo; e dono do **segundo cérebro** (o vault do Obsidian — rascunho, pergunta e ponteiro), com a skill `obsidian-vault` | Demanda que toca `docs/**` **de unidade de código** (`docs/api/<bc>.md`, catálogo de rotas, README de package), gap de cobertura acusado por gate, auditoria periódica — **README, CONTRIBUTING, GLOSSARY, CHANGELOG, ADR, runbooks, PRD, TDR e post-mortems são do kit** (§3.3) |

> **Lens DDD/Hexagonal (v1.2.0+, ADR-0001):** o `nestjs-specialist` aplica a lens DDD/Hexagonal (boundary `domain/application/infrastructure` + audit fields); a mesma lens é ato do `stack-code-reviewer` (D11) em pre-commit e em CI. Ver [`estrutura-e-versionamento.md`](./.agents/specs/conventions/estrutura-e-versionamento.md).
>
> **Status:** Estável

## §3.2 Specialists de Auditoria e Triagem (v2.0+)

| Agent | Arquivo | Memória | Papel | Quando invocar |
|---|---|---|---|---|
| **prisma-db-specialist** | [`.agents/agents/prisma-db-specialist.md`](./.agents/agents/prisma-db-specialist.md) | [memory](./.agents/memory/prisma-db-specialist.md) | Schema Prisma, migrations, queries N+1, audit fields, lens DDD/H1-H6 | Code review de `apps/api/prisma/`, migration nova, query lenta diagnosticada |
| **openapi-contract-specialist** | [`.agents/agents/openapi-contract-specialist.md`](./.agents/agents/openapi-contract-specialist.md) | [memory](./.agents/memory/openapi-contract-specialist.md) | Spec OpenAPI 3, drift DTO↔Prisma, breaking changes, cobertura de endpoints | PR que toca `apps/api/src/modules/*/controllers/` ou `*.dto.ts`, renomeação de endpoint |
| **otelcol-infra-specialist** | [`.agents/agents/otelcol-infra-specialist.md`](./.agents/agents/otelcol-infra-specialist.md) | [memory](./.agents/memory/otelcol-infra-specialist.md) | OTel Collector config, sampling, profiles Compose, propagação W3C | PR que toca `infra/otelcol/**`, mudança de exporter/sampling |
| **docker-prod-specialist** | [`.agents/agents/docker-prod-specialist.md`](./.agents/agents/docker-prod-specialist.md) | [memory](./.agents/memory/docker-prod-specialist.md) | Hardening runtime (non-root, read-only, cap-drop), healthchecks prod, secrets, image pinning | PR que toca `Dockerfile`, `docker-compose*.yml`, `.dockerignore` |
| **release-versioning-specialist** | [`.agents/agents/release-versioning-specialist.md`](./.agents/agents/release-versioning-specialist.md) | [memory](./.agents/memory/release-versioning-specialist.md) | Drift entre docs canônicos, Conventional Commits, semver, workflow release-template | Pré-tag, bump de versão, diagnóstico de release-template |
| **finding-orchestrator** | [`.agents/agents/finding-orchestrator.md`](./.agents/agents/finding-orchestrator.md) | [memory](./.agents/memory/finding-orchestrator.md) | Dispara specialists em paralelo, agrega findings, dedup contra issues abertas, abre issues via `gh` | Cron semanal (sextas 02:00 UTC), pré-tag, on-demand do user |
| **event-driven-auditor** | [`.agents/agents/event-driven-auditor.md`](./.agents/agents/event-driven-auditor.md) | [memory](./.agents/memory/event-driven-auditor.md) | Auditor da regra event-driven: nome canônico e versionamento do evento, quem emite, quem consome (handler), efeito colateral escrito direto, segredo no payload, atomicidade mutação↔registro | PR que toca `domain/events/`, criação/renomeio de evento, decisão de handler, auditoria da arquitetura de eventos |

> **Stack vs. auditoria:** stack specialists **criam** código novo e são despachados antes de implementar; auditoria specialists **revisam** o existente, sob demanda ou via orchestrator.


---

### §3.3 Especialistas do Kit de Documentação (v1.30.0+)

> Os **14 itens** do kit de documentação moderna (5 pilares) têm um **specialist dono**; cada pilar tem um
> **auditor** e uma **skill de auditoria**. A matriz é a convenção [`kit-documentacao.md`](./.agents/specs/conventions/kit-documentacao.md)
> — o gate [`check-doc-kit`](./.tooling/scripts/ci/check-doc-kit.ts) cobra a cobertura.

| Pilar | Itens | Specialist dono | Auditor | Skill de auditoria |
|---|---|---|---|---|
| 1 — Onboarding | README · CONTRIBUTING · Glossário | [`readme-specialist`](./.agents/agents/readme-specialist.md) · [`contributing-specialist`](./.agents/agents/contributing-specialist.md) · [`glossary-specialist`](./.agents/agents/glossary-specialist.md) | [`onboarding-docs-auditor`](./.agents/agents/onboarding-docs-auditor.md) | [`onboarding-docs-audit`](./.agents/skills/onboarding-docs-audit/SKILL.md) |
| 2 — Arquitetura | HLD · C4 | [`hld-specialist`](./.agents/agents/hld-specialist.md) · [`c4-specialist`](./.agents/agents/c4-specialist.md) | [`architecture-docs-auditor`](./.agents/agents/architecture-docs-auditor.md) | [`architecture-docs-audit`](./.agents/skills/architecture-docs-audit/SKILL.md) |
| 3 — Decisões | PRD · TDR · ADR | [`prd-specialist`](./.agents/agents/prd-specialist.md) · [`tdr-specialist`](./.agents/agents/tdr-specialist.md) · [`adr-specialist`](./.agents/agents/adr-specialist.md) | [`decision-docs-auditor`](./.agents/agents/decision-docs-auditor.md) | [`decision-docs-audit`](./.agents/skills/decision-docs-audit/SKILL.md) |
| 4 — Contratos | OpenAPI · AsyncAPI · ERD | [`openapi-doc-specialist`](./.agents/agents/openapi-doc-specialist.md) · [`asyncapi-specialist`](./.agents/agents/asyncapi-specialist.md) · [`erd-specialist`](./.agents/agents/erd-specialist.md) | [`contract-docs-auditor`](./.agents/agents/contract-docs-auditor.md) | [`contract-docs-audit`](./.agents/skills/contract-docs-audit/SKILL.md) |
| 5 — Operação | Runbooks · Post-mortem · CHANGELOG | [`runbook-specialist`](./.agents/agents/runbook-specialist.md) · [`postmortem-specialist`](./.agents/agents/postmortem-specialist.md) · [`changelog-specialist`](./.agents/agents/changelog-specialist.md) | [`operations-docs-auditor`](./.agents/agents/operations-docs-auditor.md) | [`operations-docs-audit`](./.agents/skills/operations-docs-audit/SKILL.md) |

A **memória** de cada agent é `.agents/memory/<nome>.md` (um por agent).

---

**Ver também:** [`AGENTS.md`](./AGENTS.md) — as regras do padrão ·
[`AGENTS.md` §6](./AGENTS.md) — as convenções.

---

**Mantido por:** projeto-base contributors