# MONOREPO-scriptarios.md — Catálogo dos Scripts da Raiz

> Catálogo canônico dos scripts declarados no `package.json` da raiz do
> monorepo. As convenções estruturais (layout, aliases, versionamento) estão em
> [`MONOREPO.md`](./MONOREPO.md); a stack e as versões ficam em
> [`STACK.md`](./STACK.md).

---

## §1. A lista e o comando que a reproduz

**MEDIDO em 2026-12-03.** A contagem e a lista saem do próprio `package.json` —
nenhuma delas é escrita à mão:

```bash
# contagem
node -p "Object.keys(require('./package.json').scripts).length"   # → 35

# a lista inteira, com o comando de cada script
node -p "Object.entries(require('./package.json').scripts)
  .map(([k,v])=>'| `'+k+'` | `'+v+'` |').join('\n')"
```

> ⚠️ **A tabela anterior vivia em `docs/MONOREPO.md` §7 e listava 9 dos 29
> scripts que existiam em 2026-10-29** — `dev`, `build`, `test`, `lint`,
> `typecheck`, `format`, `clean`, `ci:preflight` e `ci:local`. Os outros 20 (incluindo `ci:boot`,
> `pr:refresh`, `review:route`, `specialist:route`, `tooling:test` e
> `format:check`) não apareciam em lugar nenhum. Um catálogo de scripts que
> lista um terço do que existe não é catálogo.

## §2. Scripts canônicos (35)

### 2.1 Build, dev e limpeza

| Script | Comando | O que faz |
|--------|---------|------------|
| `pnpm build` | `turbo run build` | Build de tudo, com cache do Turborepo (`dist/**` e `.next/**`). |
| `pnpm dev` | `pnpm ambiente:check && turbo run dev` | Sobe os 2 apps em watch (api :3000, web :3001), **depois** do preflight do ambiente local (`pnpm ambiente:check`). |
| `pnpm clean` | `turbo run clean && rm -rf node_modules .turbo` | Limpa cache de build e dependências. |
| `pnpm prepare` | `husky` | Instala os hooks do git — roda no `pnpm install`. |

### 2.2 Qualidade (lint, tipos, formatação, testes)

| Script | Comando | O que faz |
|--------|---------|------------|
| `pnpm lint` | `turbo run lint` | ESLint em todos os workspaces. |
| `pnpm typecheck` | `turbo run typecheck` | `tsc --noEmit` em todos os workspaces. |
| `pnpm typecheck:tooling` | `tsc --noEmit -p .tooling/tsconfig.json` | Tipos do **próprio tooling** (`.tooling/`), que não faz parte do `turbo.json`. |
| `pnpm format` | `prettier --write "**/*.{ts,tsx,json,yaml,yml}"` | Formata o código (escreve). |
| `pnpm format:check` | `prettier --check "**/*.{ts,tsx,json,yaml,yml}"` | Verifica a formatação **sem escrever** — roda como step do job de preflight no CI (`.github/workflows/ci.yml`, antes do `ci:preflight`). |
| `pnpm test` | `turbo run test:unit && pnpm tooling:test` | Unit dos 2 apps + a suíte do tooling. |
| `pnpm test:unit` | `turbo run test:unit` | Só os testes unitários. |
| `pnpm test:integration` | `turbo run test:integration` | Testes de integração (Postgres real via Testcontainers). |
| `pnpm test:coverage` | `turbo run test:coverage` | Testes unitários com relatório de cobertura. |
| `pnpm test:e2e` | `turbo run test:e2e` | E2E dos 2 apps: Playwright no web, `app.inject` do Fastify na api. |
| `pnpm tooling:test` | `vitest run --root tooling/scripts && vitest run --root .tooling/scripts/ci` | Suíte do tooling (`tooling/scripts` **e** `.tooling/scripts/ci`). |
| `pnpm estilo:contraste` | `tsx tooling/scripts/contraste-token.ts` | Mede a razão de contraste WCAG dos tokens reais do `@theme` de `apps/web/app/globals.css` — é o instrumento da tabela da convenção [`estilizacao.md`](../.agents/specs/conventions/estilizacao.md) §2.2. |

### 2.3 Gates e CI

| Script | Comando | O que faz |
|--------|---------|------------|
| `pnpm ci:preflight` | `tsx .tooling/scripts/ci/preflight.ts` | Roda os checks estruturais registrados em [`preflight-gates.ts`](../.tooling/scripts/ci/preflight-gates.ts) e aborta com exit 1. É o que o `.husky/pre-push` roda. |
| `pnpm ci:boot` | `tsx .tooling/scripts/ci/boot-local.ts` | **Sobe a aplicação local** (api + web) e confere o health. O banco local é pré-requisito — a etapa não o sobe. |
| `pnpm ci:local` | `preflight` + `db:generate` + `lint`/`typecheck`/`test:*` + `tooling:test` + `ci:boot` | Atalho manual da Camada 1 completa. Não está em hook nenhum. |
| `pnpm ambiente:check` | `tsx .tooling/scripts/ci/ambiente-local.ts` | **Preflight do ambiente local**: verifica o `DATABASE_URL`/`JWT_SECRET`, o Prisma Client gerado, o banco no ar e as **duas** portas do `pnpm dev` (a da API, do `PORT`, e a do web, do `apps/web/package.json`) — e religa o container do banco local parado. **NÃO é gate**: roda só no `pnpm dev` (o `ci:boot` é o gate, e não sobe o banco). |
| `pnpm pr:marker` | `tsx tooling/scripts/pr-refresh-gate.ts` | Gate do marcador `<!--pr-refresh:live-->` no corpo do PR. Bloqueia no **CI** (não no hook). |
| `pnpm deps:major-scan` | `tsx .tooling/scripts/ci/scan-dependency-majors.ts` | Mede quais dependências têm **major** mais nova no registro e grava `.tooling/scripts/ci/dependencias-major-disponiveis.json` — o passo com **rede**, fora do CI (o gate que consome o arquivo é hermético). |

### 2.4 Agents, roteamento e lint das matrizes

| Script | Comando | O que faz |
|--------|---------|------------|
| `pnpm stack:review` | `tsx tooling/scripts/stack-code-reviewer.ts` | Review com lens de stack (NestJS/Next.js/Prisma/DDD). Sai 1 quando há blocker. |
| `pnpm docs:sync` | `tsx tooling/scripts/doc-sync.ts` | Mapeia arquivos de código para docs de referência e dispara `review`/`update`/`create`/`alert`. |
| `pnpm review:route` | `cd tooling/scripts && pnpm review:route` | Classifica o diff e despacha os reviewers segundo a matriz de review. |
| `pnpm review:lint` | `cd tooling/scripts && pnpm review:lint --matrix=../../.agents/specs/conventions/review-routing.md --agents=../../.agents/agents/` | Lint da matriz de review contra os agents existentes. |
| `pnpm specialist:route` | `cd tooling/scripts && pnpm specialist:route` | Identifica o(s) specialist(s) de uma demanda (camada 1 do pre-planner). |
| `pnpm specialist:lint` | `cd tooling/scripts && pnpm specialist:lint --matrix=../../.agents/specs/conventions/specialist-routing.md --agents=../../.agents/agents/` | Lint da matriz de specialist contra os agents existentes. |
| `pnpm archive:lint` | `cd tooling/scripts && pnpm archive:lint` | Valida o frontmatter canônico das demandas arquivadas em `.agents/runs/archive/`. |
| `pnpm repeticao:analisa` | `cd tooling/scripts && pnpm repeticao:analisa` | Mede os literais de texto que se repetem em vários arquivos (regra DRY). É **analisador**, não gate: sai 0 mesmo achando repetição. |
| `pnpm weekly:docs-sync` | `tsx tooling/scripts/weekly-docs-sync.ts` | Gera o relatório semanal de documentação (`.agents/runs/weekly-docs-sync-<ts>.md`) que o cron semanal abre como PR. |
| `pnpm supervisao:subagents` | `tsx tooling/scripts/supervisao-subagents.ts` | Lê o **transcript** do subagent e mede **4** sinais (`agente-sem-falar`, `prazo-estourado`, `erro-de-tool`, `eco-de-credencial`) — o instrumento da supervisão do trabalho dos agents (protocolo [`supervisao.md`](../.agents/skills/agents-coordinate/protocolos/supervisao.md)). **Não** é gate: o transcript vive fora do repo, então nenhum job do CI o lê. |

### 2.5 PR e release

| Script | Comando | O que faz |
|--------|---------|------------|
| `pnpm pr:refresh` | `tsx tooling/scripts/pr-refresh-hook.ts` | Reescreve as claims numéricas do corpo do PR a cada push. **Nunca bloqueia** (advisory): o exit code é capturado e não propagado. |
| `pnpm tooling:bump-version` | `tsx tooling/scripts/bump-version.ts` | Bump **mecânico** dos 6 footers de versão de uma vez: `pnpm tooling:bump-version 1.14.0`. |
| `pnpm pr:review-check` | `tsx tooling/scripts/pr-review-gate.ts` | Exige **≥ 1 comentário de revisão** no PR (marcador `<!-- pr-review -->`) antes do merge — a regra de [`pr-review.md`](../.agents/specs/conventions/pr-review.md). |

## §3. Onde cada script é disparado

O mapa de "quem roda o quê, e o que bloqueia" está em
[`fluxo-desenvolvimento.md`](./fluxo-desenvolvimento.md) (documento factual,
re-medido a cada merge). O resumo, medido nos hooks em 2026-10-29:

| Hook | Scripts | Bloqueia? |
|------|---------|-----------|
| `.husky/pre-commit` | `lint-staged` → `stack-code-reviewer` → `doc-sync` | Sim, por arquivo staged. |
| `.husky/commit-msg` | `commit-msg-gate` | Sim (Conventional Commits). |
| `.husky/pre-push` | `ci:preflight` → `ci:boot` → `pr:refresh` | `ci:preflight` e `ci:boot` sim; `pr:refresh` é advisory. |

**Nenhum hook executa `tdd-enforcer`** — ele existe como agent
([`.agents/agents/tdd-enforcer.md`](../.agents/agents/tdd-enforcer.md)), mas
`grep -rn "tdd-enforcer" .husky/ .github/workflows/` volta vazio.

---

**Mantido por:** projeto-base contributors
**Doc irmão:** [`MONOREPO.md`](./MONOREPO.md) (estrutura, aliases, versionamento)

> Este arquivo **não** tem footer de versão: os 6 footers canônicos são os de
> [`MONOREPO.md`](./MONOREPO.md), [`STACK.md`](./STACK.md),
> [`TEMPLATE_USAGE.md`](./TEMPLATE_USAGE.md),
> [`estrutura-e-versionamento.md`](../.agents/specs/conventions/estrutura-e-versionamento.md),
> [`AGENTS.md`](../AGENTS.md) e [`README.md`](../README.md)
> — a lista é a do gate `check-version-footers` (`FOOTERS_DE_VERSAO`), e a spec
> dele a prende: cresceu de 4 para 6 na v1.15.0, quando o `AGENTS.md` já tinha
> divergido sem ninguém ver.
