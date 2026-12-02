# AGENTS.md — Padrão Genérico de Agents de IA

> **Spec canônica** para configuração de agents de IA em qualquer projeto.
> Vendor-neutral: funciona com Claude Code, Cursor, Windsurf, Aider, Continue, Cline, GitHub Copilot Workspace e qualquer ferramenta que carregue arquivos Markdown como contexto de agent.

---

## §1. REGRA MANDATÓRIA — Padrão Genérico de Agents de IA

> ### ⛔ Esta regra é OBRIGATÓRIA e não pode ser desativada

**SEMPRE use o padrão genérico de agents de IA onde TODOS os agents podem interoperar entre si.**

Esta regra vale para todo agent (`.agents/agents/*.md`), toda skill
(`.agents/skills/`), todo workflow (`.agents/WORKFLOWS.md`) e toda execução
(manual, automatizada, CI/CD, hook, etc.).

**Princípios irrenunciáveis:**

1. **Nenhum agent é silo isolado.** Todo agent tem o direito e o dever de despachar trabalho para outros agents quando a tarefa exigir.
2. **Coordenação obrigatória.** Sempre que uma tarefa envolver mais de uma especialidade, use a skill `agents:coordinate` para estruturar o despacho.
3. **Handoff estruturado.** Toda transferência de trabalho entre agents DEVE seguir o formato definido em `.agents/skills/agents-coordinate/SKILL.md` (task, context, expected_output, success_criteria).
4. **Composição explícita.** Agents podem ser encadeados (sequential), paralelizados (parallel) ou organizados hierarquicamente (orchestrator → specialists) — mas o modo de composição DEVE ser documentado no despacho.
5. **Modelo-agnóstico.** Agents são definidos em Markdown puro. Não há acoplamento com vendor. Toda instrução específica de ferramenta (Claude Code, Cursor, etc.) vive em `docs/TEMPLATE_USAGE.md`, nunca no corpo do agent.

**Quando NÃO aplicar esta regra:** tarefa trivial de um único agent sem dependências
externas, interação puramente conversacional (sem execução), ou exploração read-only de um único arquivo ou trecho.

Em todos os outros casos, **coordene via `agents:coordinate`**.

## §1.2. REGRA MANDATÓRIA — A documentação é parte do código

> ### ⛔ Esta regra é OBRIGATÓRIA e não pode ser desativada

**A documentação é tão parte do código quanto o código** — não é acessório,
bônus ou "quando sobrar tempo". Um doc que **mente** é defeito (P0); um doc que
**falta** é lacuna nomeada (P1); doc desatualizada é dívida **com dono**.

1. **Toda unidade de código tem UM doc canônico** — o lugar está na matriz da
   convenção [`documentacao.md`](./.agents/specs/conventions/documentacao.md). O
   [`documentation-specialist`](./.agents/agents/documentation-specialist.md) é o dono da
   matriz e da escrita; o [`doc-writer`](./.agents/agents/doc-writer.md) escreve doc
   genérica e o [`doc-sync`](./.agents/agents/doc-sync.md) reage ao diff — os três se completam.
2. **O fato tem UM dono** (DRY,
   [`dry.md`](./.agents/specs/conventions/dry.md)); o resto **só referencia**.
3. **Frescor é obrigatório** — toda alteração de código avalia a doc afetada
   **no mesmo PR**; doc que envelhece é dívida com dono, nunca silêncio.
4. **Claim sem comando não entra** — número, contagem e versão precisam do
   comando que os reproduz
   ([`tamanho-e-revisao.md`](./.agents/specs/conventions/tamanho-e-revisao.md)).
5. **Regra sem instrumento é defeito** — `check-doc-coverage` cobra cobertura
   (unidade → doc canônico), `check-doc-claims` cobra que o número que o doc
   afirma bate com o código, `check-doc-refs` cobra links, `check-runbook-drift`
   cobra comandos e env citados que sumiram, `check-skill-coverage` cobra que a
   skill está indexada, alcançável e descobrível, e `check-pasta-unica` cobra
   que a pasta de tooling de IA do repo é só `.agents/`.

**Quando NÃO aplicar:** artefato gerado, histórico (`docs/superpowers/plans/**`,
`.agents/runs/**`), teste e fixture.

## §1.3. REGRA MANDATÓRIA — Uma pasta só: `.agents/`

> ### ⛔ Esta regra é OBRIGATÓRIA e não pode ser desativada

**`.agents/` é a ÚNICA pasta de tooling de IA deste repo** — agents, skills, memórias, workflows, convenções, hooks e o binding de toda ferramenta. **Não existe `.claude/`**: se uma ferramenta criar a dela por acidente (o Claude Code cria `.claude/` sozinho), o conteúdo é **migrado para `.agents/`** e a pasta removida. O gate `check-pasta-unica` reprova (§1.2, item 5) — a única exceção é a pasta que só tem o `.claude/settings.local.json` (o registro local de permissões que o Claude Code escreve no projeto; não é cópia da árvore canônica). O binding de cada ferramenta é feito na máquina de quem usa — ver [`docs/integrations/claude-code.md`](./docs/integrations/claude-code.md).

---

## §2. Como Usar Este Template

Este repositório é um **template reutilizável**. Para começar um novo projeto:

```bash
# 1. Copie o template
cp -r projeto-base/ meu-novo-projeto/ && cd meu-novo-projeto/
# 2. Customize: edite AGENTS.md, adicione agents em .agents/agents/, ajuste .agents/WORKFLOWS.md
# 3. O padrão genérico permanece intacto: os agents interoperam via agents:coordinate
```

Veja `docs/TEMPLATE_USAGE.md` para detalhes de integração com cada ferramenta (Claude Code, Cursor, Windsurf, etc.).

---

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

> **Skills de auditoria (1:1):** cada specialist de auditoria carrega uma skill de processo
> determinístico (`.agents/skills/<name>-audit/SKILL.md`) — `prisma-audit`, `openapi-audit`, `otelcol-audit`,
> `docker-prod-audit`, `release-versioning-audit`, `findings-orchestration`, `documentation-audit`,
> `multi-tenant-audit` (do `multi-tenant-specialist`, que **não** é despachado pelo orchestrator), `event-driven-audit` (do `event-driven-auditor`) e as **5 do kit**
> (`onboarding-docs-audit`, `architecture-docs-audit`, `decision-docs-audit`, `contract-docs-audit`, `operations-docs-audit`). A skill encapsula o **processo**; o agent, o **papel**.

> **Skills de UI (a maior relação 1:N do repo, v1.11.0+):** o `ux-design-specialist` carrega **8** skills —
> `ui-review` (processo) → `ui-modes` (propósito) → `ui-craft` (tokens, anti-slop) → `ui-break` (pior caso) → `motion` (movimento), mais
> `design-taste-frontend` (página **pública**), `agent-browser` (página web) e `agent-desktop` (app nativo). `ui-modes` roda primeiro.

> **Par DURANTE → DEPOIS:** [`learning-observation`](./.agents/skills/learning-observation/SKILL.md) classifica em T1/T2/T3 no checkpoint de review+fix e [`retrospective-capture`](./.agents/skills/retrospective-capture/SKILL.md) drena essas memórias; o destino de cada uma é uma linha no ledger [`memory-triage.md`](./.agents/runs/memory-triage.md).

> **Skills de descoberta (v1.15.0+):** [`find-skills`](./.agents/skills/find-skills/SKILL.md) procura a skill mais adequada: **repo → registro → fazer na mão**, com a adaptação ao padrão do repo por último. De [vercel-labs/skills](https://github.com/vercel-labs/skills) (MIT).

> **Skills de grafo (v1.16.0+):** [`graphify`](./.agents/skills/graphify/SKILL.md) — o `explorer` consulta o grafo de conhecimento quando a pergunta é sobre a estrutura do código.

> **Skills de terceiro adaptadas (v1.20.0+):** [`grilling`](./.agents/skills/grilling/SKILL.md) e [`handoff`](./.agents/skills/handoff/SKILL.md) no `orchestrator`; [`design-taste-frontend`](./.agents/skills/design-taste-frontend/SKILL.md), [`agent-browser`](./.agents/skills/agent-browser/SKILL.md) e [`agent-desktop`](./.agents/skills/agent-desktop/SKILL.md) no `ux-design-specialist`. **Adaptadas, não vendorizadas** — o método é o do repo. De [mattpocock/skills](https://github.com/mattpocock/skills) (MIT), [leonxlnx/taste-skill](https://github.com/leonxlnx/taste-skill) (MIT), [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) e [vercel-labs/agent-desktop](https://github.com/vercel-labs/agent-desktop) (Apache-2.0).
>
> **Skills de stack (o processo que o specialist segue):** [`docker`](./.agents/skills/docker/SKILL.md) e [`ddd-hexagonal-validation`](./.agents/skills/ddd-hexagonal-validation/SKILL.md) — carregadas por mais de um agent cada.
>
> **State-Aware Planning (camada 0 do pre-planner, a partir de v1.8.0):** a convenção
> [`state-aware-planning.md`](./.agents/specs/conventions/state-aware-planning.md) obriga gerar `state-snapshot-<ts>.md` ANTES de planejar.
>
> **Segundo cérebro (v1.42.0+):** [`obsidian-vault`](./.agents/skills/obsidian-vault/SKILL.md) — o vault do Obsidian (na máquina, **fora** do repo) é dono do **rascunho, da pergunta e do ponteiro**; o repo é dono do **fato**. Decisão e preço: [ADR-0013](./docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md) · receita: [`docs/integrations/obsidian.md`](./docs/integrations/obsidian.md).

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

## §4. Mecanismo de Coordenação

Toda coordenação multi-agent passa pela skill **`agents:coordinate`**.

**Definição:** [`.agents/skills/agents-coordinate/SKILL.md`](./.agents/skills/agents-coordinate/SKILL.md)

**Resumo do protocolo:** A recebe a tarefa e identifica que precisa de B; A
invoca B (Agent tool · Skill tool · handoff estruturado); B devolve
`{ task, context, expected_output, success_criteria }`; A consolida ou encadeia o próximo agent.
O diagrama completo, os campos e a validação do despacho estão na skill — este arquivo é o **índice**, não a fonte.

**Modos de composição:** *sequential* (`A → B → C`), *parallel* (`A, B, C → merge`) e *hierarchical* (`orchestrator → specialists`).

---

## §5. Workflows Padrão

Workflows genéricos prontos para uso estão em [`.agents/WORKFLOWS.md`](./.agents/WORKFLOWS.md). Workflows detalhados por stack estão em [`.agents/workflows/`](./.agents/workflows/).

| Workflow             | Trigger                | Agents encadeados                                       |
|----------------------|------------------------|---------------------------------------------------------|
| `feature-mode`       | "implementar X"        | orchestrator → explorer → test-writer → code-reviewer   |
| `bugfix-mode`        | "corrigir bug"         | orchestrator → explorer → test-writer → code-reviewer   |
| `refactor-mode`      | "refatorar"            | refactorer → test-writer → code-reviewer                 |
| `security-mode`      | "auditoria segurança"  | security-auditor → code-reviewer                         |
| `docs-mode`          | "documentar"           | specialist do **item** do kit (ou `doc-writer` para doc sem dono) → code-reviewer |
| `task-mode`          | "todo / tarefa"        | task-manager                                            |
| `backend-feature`    | "endpoint NestJS"      | nestjs-specialist → test-writer → code-reviewer          |
| `frontend-feature`   | "página/rota Next.js"  | nextjs-specialist → test-writer → code-reviewer          |
| `monorepo-change`    | "adicionar app/package"| monorepo-specialist → code-reviewer                      |
| `release-mode`       | "preparar release / bumpar versão" | doc-writer → code-reviewer → task-manager    |
| `ci-defense-mode`    | "blindar CI / auditar pipeline" | monorepo-specialist → ci-defense-in-depth → code-reviewer |
| `state-aware-planning` | "planejar / state-aware / snapshot antes de planejar" (v1.8.0+) | state-aware-planning (skill) → specialist-router (camada 1; opcional) |
| `retrospective-mode` | "capturar aprendizados / post-mortem" | explorer → retrospective-capture → doc-writer (+ task-manager em paralelo) |
| `feedback-to-spec` (v1.9.0+) | "feedback to spec / próxima spec de finding / T1/T2/T3 → spec" | task-manager → orchestrator (state-aware) → specialist-router → specialist (template spec) → task-manager (loop close) |
| `pr-refresh` (v1.10.0+) | "atualizar título/descrição do PR" | pr-refresh-scan (mede) → agente (reclassifica + reescreve) — hook local, nunca bloqueia |
| `pr-pendencias` (v1.11.0+) | "revisar pendências do PR / o que ficou para depois" | 1 agente por pendência (mede) → adversarial (reroda o comando) → consolida; cada uma sai como `resolvida`, `viva`, `mudou-de-forma` ou `decisão-de-não-construir` |
| `pr-review-mode` (v1.30.0+) | "revisar o PR" / **todo PR aberto** | parallel→merge — review-router (roteia o diff) → **1 specialist por parte alterada, em paralelo** → consolidação (dedup + severidade) → **1 comentário no PR** com o marcador `<!-- pr-review -->`; a regra está em [`pr-review.md`](./.agents/specs/conventions/pr-review.md) e é cobrada pelo gate `pr-review-gate` (CI) + `check-pr-review-wired` (preflight) |
| `ui-review-mode` (v1.11.0+) | "revisar a UI / essa tela está feia / auditar a11y" | ux-design-specialist (`ui-review` → `ui-modes` · `ui-craft` · `ui-break` · `motion`) |
| `audit-mode` (v2.0+) | "auditar stack / rodar scan / revisar saúde" | finding-orchestrator (8 specialists em paralelo → agrega → dedup → abre issues via `gh`) |
| `release-pre-tag` (v2.0+) | "auditar antes de tag vX.Y.Z" | release-versioning-specialist + finding-orchestrator (subset focado em versioning) |
| `doc-audit-mode` (v1.14.0+) | "a documentação está em dia? / auditar a doc / revisar, atualizar e criar documentações" | documentation-specialist (`documentation-audit` → escreve → `check-doc-coverage` + `check-doc-refs`) |
| `kit-doc-mode` (v1.30.0+) | "o kit de documentação está em dia? / auditar um item do kit / o doc do item X envelheceu" | specialist do item (`<item>-specialist`) → auditor do pilar (`<pilar>-docs-auditor`) → `check-doc-kit`; a matriz do kit está em [`kit-documentacao.md`](./.agents/specs/conventions/kit-documentacao.md) |
| `e2e-coverage-mode` (v1.31.0+) | "os fluxos da aplicação têm e2e?" / quando a demanda é roteada ao `e2e-specialist` (tela `apps/web/app/**/page.tsx` ou spec `apps/web/e2e/**`) | sequential — e2e-specialist (auditar → planejar) → code-reviewer (revisar o plano) → e2e-specialist (implementar → verificar) → code-reviewer (revisar o spec) → e2e-specialist (commitar/pushar); o detalhe está em [`e2e-coverage-mode.md`](./.agents/workflows/e2e-coverage-mode.md) |

---

## §6. Convenções do Template

As convenções estão detalhadas em arquivos próprios sob [`.agents/specs/conventions/`](./.agents/specs/conventions/README.md) para manter este spec ≤ 300 linhas.

| Convenção             | Sub-spec                                                                  | Resumo                                                |
|-----------------------|---------------------------------------------------------------------------|-------------------------------------------------------|
| Idioma pt-BR          | [`idioma.md`](./.agents/specs/conventions/idioma.md)                      | pt-BR obrigatório em toda prosa                       |
| Tamanho & Revisão     | [`tamanho-e-revisao.md`](./.agents/specs/conventions/tamanho-e-revisao.md)| `.md` ≤ 300 linhas (medido pelo gate `check-doc-size`; as 3 categorias fora do escopo estão declaradas na convenção) + checklist de revisão obrigatório. ⛔ **O conteúdo NÃO se reduz por causa do teto**: arquivo acima do limite vira **arquivos irmãos** de nome semântico, com referência cruzada nos dois sentidos |
| TDD                   | [`tdd.md`](./.agents/specs/conventions/tdd.md)                            | Red→Green→Refactor de Kent Beck, bloqueia merge       |
| Evolução de Agents    | [`evolucao-agents.md`](./.agents/specs/conventions/evolucao-agents.md)    | Agents/skills evoluem com a aplicação + memória       |
| Git Workflow          | [`git-workflow.md`](./.agents/specs/conventions/git-workflow.md)          | `main` protegida; merge apenas via PR; branch cujo PR saiu de `open` (merged **ou** closed) é apagada ([apêndice](./.agents/specs/conventions/git-workflow-apendice.md)) |
| Estrutura & Versionamento | [`estrutura-e-versionamento.md`](./.agents/specs/conventions/estrutura-e-versionamento.md) | Layout de diretórios + versionamento semântico |
| Cobertura de Testes   | [`cobertura-testes.md`](./.agents/specs/conventions/cobertura-testes.md)| Mínimo 80% agregado, declarado **no config raiz** (no Vitest 2.1.9 o threshold de um projeto `defineWorkspace` é inerte — issue #40); hard fail CI |
| E2E Playwright (v1.11.0+) | [`e2e-playwright.md`](./.agents/specs/conventions/e2e-playwright.md) | Todo fluxo de usuário **com tela** é coberto por spec e2e Playwright que atravessa o backend; inventário de fluxos (`## Inventário de Fluxos`) reconciliado com os cabeçalhos `// FLUXO:` dos specs pelo `check-e2e-flow-coverage` |
| Release Automático    | [`post-merge-release.md`](./.agents/specs/conventions/post-merge-release.md) | Auto-tagging `vX.Y.Z` em main via `.github/workflows/release-template.yml` |
| CI Defense in Depth   | [`ci-defense-in-depth.md`](./.agents/specs/conventions/ci-defense-in-depth.md) | 3 camadas: pre-push local + preflight CI + quality CI gated |
| ↳ Registro de dentes | [`ci-defense-in-depth-dentes.md`](./.agents/specs/conventions/ci-defense-in-depth-dentes.md) | Tabela de dentes (taxonomia dos níveis de prova + 11 comandos de mutação), reconciliada por `check-teeth-registry` |
| ↳ Pendências conhecidas | [`ci-defense-in-depth-pendencias.md`](./.agents/specs/conventions/ci-defense-in-depth-pendencias.md) | Companion da de cima: itens medidos que ainda não foram corrigidos, com o comando e a data de cada um |
| ↳ Pendências fechadas | [`ci-defense-in-depth-pendencias-fechadas.md`](./.agents/specs/conventions/ci-defense-in-depth-pendencias-fechadas.md) | Companion das pendências: o que já foi medido e corrigido — uma pendência que fecha sai para cá |
| Retrospective Capture | [`retrospective-capture.md`](./.agents/specs/conventions/retrospective-capture.md) | Captura estruturada de aprendizados pós-atividade (T1/T2/T3 + threshold confidence ≥ 70). Para a camada **DURANTE** (`learning-observation`) e exige uma linha por memória no ledger [`memory-triage.md`](./.agents/runs/memory-triage.md) — o gate `check-memory-crystallization` lê nas duas direções |
| State-Aware Planning (v1.8.0+) | [`state-aware-planning.md`](./.agents/specs/conventions/state-aware-planning.md) | Camada 0 do pre-planner — obriga gerar `state-snapshot-<ts>.md` antes de planejar (gap analysis AS-IS→TO-BE); alimenta `specialist-router` camada 1 |
| Subagents (v1.41.0+)        | [`subagents.md`](./.agents/specs/conventions/subagents.md) | O **prazo** de cada subagent e o **tamanho** da tarefa que ele recebe (uma parte = um arquivo, um comando ou um número; a task do plano é a **menor** possível e o grafo é o mais **paralelo** possível — §3.1); o 429 **pausa** o trabalho e o reset o retoma do ponto nomeado. A **supervisão** do trabalho (medir, corrigir, registrar para não voltar) é o protocolo [`supervisao.md`](./.agents/skills/agents-coordinate/protocolos/supervisao.md) |
| Evals (v1.9.0+)               | [`evals.md`](./.agents/specs/conventions/evals.md)                         | Framework canônico dos 7 tipos (Domain, Architecture, Contract, Integration, Regression, Security, Observability); path `specs/<feature>/evals/*.evals.yaml`; gate rules por severidade |
| Engineering Loop (v1.9.0+)    | [`engineering-loop.md`](./.agents/specs/conventions/engineering-loop.md)  | Convenção unificadora do ciclo UNDERSTAND → IMPLEMENT → TEST → REVIEW → OBSERVE → LEARN; 6 templates de fase em `.agents/specs/templates/engineering-loop/`; integra retro + archive + state-aware; fecha o loop via workflow `feedback-to-spec` |
| Demand Archiving   | [`demand-archiving.md`](./.agents/specs/conventions/demand-archiving.md) | Quando e como arquivar uma demanda; frontmatter canônico de 8 campos validado por `archive:lint` |
| Review Routing     | [`review-routing.md`](./.agents/specs/conventions/review-routing.md) | Matriz que decide **quem revisa o quê**; apêndice de exemplos em [`review-routing-examples.md`](./.agents/specs/conventions/review-routing-examples.md) |
| Revisão de PR      | [`pr-review.md`](./.agents/specs/conventions/pr-review.md) | Todo PR precisa de **≥ 1 comentário de revisão** antes do merge; a revisão é **orquestrada** (1 specialist por parte do diff) e o processo é ligado por 2 gates |
| Specialist Routing | [`specialist-routing.md`](./.agents/specs/conventions/specialist-routing.md) | Roteamento por especialidade; apêndice de exemplos em [`specialist-routing-examples.md`](./.agents/specs/conventions/specialist-routing-examples.md) |
| Guard Classes | [`guard-classes.md`](./.agents/specs/conventions/guard-classes.md) | As 7 classes pelas quais um controle falha reportando verde; receita de detecção por classe **e a coluna "não pega"** |
| Migração de Dados | [`migracao-de-dados.md`](./.agents/specs/conventions/migracao-de-dados.md) | Regra dos 3 passos (add nullable, backfill, drop) + quando **não** há backfill a fazer; promovida de `prisma-db-specialist.md:160` na v1.12.0 |
| DRY | [`dry.md`](./.agents/specs/conventions/dry.md) | Don't Repeat Yourself — o conhecimento tem UMA representação. No código: um termo de domínio tem UM dono (constante exportada) e quem usa importa; a medição é `npx tsx tooling/scripts/analisa-repeticao.ts`, e 2 gates cobram (`check-repeticao`, `check-bloco-duplicado`); adicionada na v1.13.0 |
| Documentação | [`documentacao.md`](./.agents/specs/conventions/documentacao.md) | A documentação é parte do código: doc ausente = lacuna, doc que mente = defeito. Matriz de cobertura (unidade → doc canônico), fato com UM dono, frescor verificável; medida pelo gate `check-doc-coverage`; adicionada na v1.14.0 |
| **Kit de documentação** | [`kit-documentacao.md`](./.agents/specs/conventions/kit-documentacao.md) | O kit completo de documentação moderna (5 pilares, 14 itens) é **obrigatório**: cada item tem doc canônico, specialist dono e auditor por pilar; a matriz (item → doc → âncoras → dono) é a fonte única, medida pelo gate `check-doc-kit`; adicionada na v1.30.0 |
| **Event-Driven** | [`event-driven.md`](./.agents/specs/conventions/event-driven.md) | A aplicação é event-driven: a mudança de estado publica evento versionado e o efeito colateral é do handler — medido pelo gate `check-event-driven`, papel no `event-driven-auditor` |
| Estilização | [`estilizacao.md`](./.agents/specs/conventions/estilizacao.md) | Padrão de estilo do frontend: tokens semânticos no `@theme` do Tailwind 4 (valores em `apps/web/app/globals.css`), primitivas em `apps/web/components/ui/`, o que é proibido numa tela, como um app derivado adota — e o instrumento que cobra (regra ESLint `estilizacao/no-estilizacao-informal`) |
| **Estilização — acessibilidade** | [`estilizacao-acessibilidade.md`](./.agents/specs/conventions/estilizacao-acessibilidade.md) | O mínimo de acessibilidade do padrão (foco visível, erro por cor E texto, nome acessível, reflow) — a §5 da convenção `estilizacao.md`, extraída para caber no teto de 300 linhas |
| **Estilização — contraste** | [`estilizacao-contraste.md`](./.agents/specs/conventions/estilizacao-contraste.md) | A medida de contraste do padrão (17 pares medidos, o comando que os reproduz) — a §2.2 da convenção `estilizacao.md`, extraída para caber no teto de 300 linhas |

> **Os dois índices são o mesmo índice.** Este §6 e o [`README.md`](./.agents/specs/conventions/README.md) listam os mesmos arquivos: uma convenção nova entra **nos dois, no mesmo PR**. Eles já divergiram (7 convenções órfãs de índice), corrigido pela task 2.2 do plano [`guard-classes`](./docs/superpowers/plans/2026-10-03-guard-classes.md). **Templates:** [`.agents/specs/templates/`](./.agents/specs/templates/) contém templates canônicos versionados (ex.: [`spec.md`](./.agents/specs/templates/spec.md) — template de Spec de feature — e [`system-design.md`](./.agents/specs/templates/system-design.md) — o desenho do sistema que o app derivado copia). Toda spec deve derivar de um template; criar templates novos via PR com bump major da convenção relacionada.

- **Pre-push obrigatório:** rodar `pnpm ci:local` antes de push (ver [git-workflow.md §Pre-Push Quality Gate](./.agents/specs/conventions/git-workflow.md))
- **Fluxo canônico end-to-end:** [`docs/fluxo-desenvolvimento.md`](./docs/fluxo-desenvolvimento.md) — documento factual que lista cada gate (3 camadas: hooks locais, CI remoto, processo de agents), em qual comando/hook dispara, e o que **de fato** bloqueia. Re-medido a cada merge.

---

## §7.5. Captura de Aprendizados Pós-Atividade (v1.4.0+)

Após cada **grande atividade** (plano multi-task, bugfix não-trivial, ou adoção de novo padrão), o workflow
[`retrospective-mode`](./.agents/workflows/retrospective-mode.md) DEVE ser disparado — metodologia em
[convenção dedicada](./.agents/specs/conventions/retrospective-capture.md).

---

## §7. Garantias do Padrão

✅ **Interoperabilidade** — qualquer agent pode chamar qualquer outro agent
✅ **Vendor-neutrality** — funciona em Claude Code, Cursor, Windsurf, Aider, etc.
✅ **Reusabilidade** — copy-paste em novos projetos mantém a regra
✅ **Rastreabilidade** — todo despacho tem task, context, expected_output, success_criteria
✅ **Componibilidade** — workflows são compostos de agents simples
✅ **Observabilidade** — chain of dispatch é explícita e auditável

## Agent skills

- **Issue tracker** — GitHub Issues deste repo, via CLI `gh` ([`docs/agents/issue-tracker.md`](./docs/agents/issue-tracker.md)).
- **Triage labels** — sete papéis canônicos ([`docs/agents/triage-labels.md`](./docs/agents/triage-labels.md)).
- **Domain docs** — single-context: `GLOSSARY.md` na raiz + `docs/adr/` ([`docs/agents/domain.md`](./docs/agents/domain.md)).
- **System design** — topologia, módulos, dados, segurança, operação e o **contrato de extensão** ([`docs/system-design/README.md`](./docs/system-design/README.md)).

---

**Mantido por:** projeto-base contributors
**Licença:** MIT
**Versão do documento:** 1.42.0
**Status:** Estável
