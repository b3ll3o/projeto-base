# TEMPLATE_USAGE.md — Como Usar Este Template

> Guia de integração do projeto-base com diferentes ferramentas de IA.

---

## §1. Filosofia do Template

Este template é **vendor-neutral**. Ele define agents, skills e workflows em **Markdown puro**, sem acoplamento a nenhuma ferramenta específica. Cada ferramenta tem sua própria forma de carregar esses arquivos — este guia mostra como configurar cada uma.

**Paradigma arquitetural default (apps backend):** ao derivar um backend a partir deste template, adote **DDD + Hexagonal (Ports & Adapters)** como estrutura canônica de cada módulo de feature — `apps/api/src/modules/<feature>/{domain,application,infrastructure}/`. Decisão registrada no [ADR-0001](./adr/0001-arquitetura-ddd-hexagonal-auditoria.md); guardiões automáticos em [`stack-code-reviewer`](../.agents/agents/stack-code-reviewer.md) (D11) e skill [`ddd-hexagonal-validation`](../.agents/skills/ddd-hexagonal-validation/SKILL.md). Detalhes em [`MONOREPO.md` §11](./MONOREPO.md).

## Índice de Integrações

O guia de integração por ferramenta está dividido em arquivos irmãos:

| Ferramenta | Arquivo |
|------------|---------|
| Claude Code | [`integrations/claude-code.md`](./integrations/claude-code.md) |
| Cursor | [`integrations/cursor.md`](./integrations/cursor.md) |
| Windsurf | [`integrations/windsurf.md`](./integrations/windsurf.md) |
| Aider | [`integrations/aider.md`](./integrations/aider.md) |
| Continue | [`integrations/continue.md`](./integrations/continue.md) |
| GitHub Copilot | [`integrations/copilot.md`](./integrations/copilot.md) |
| Cline / Roo Code | [`integrations/cline.md`](./integrations/cline.md) |
| Cody (Sourcegraph) | [`integrations/cody.md`](./integrations/cody.md) |
| Obsidian (segundo cérebro) | [`integrations/obsidian.md`](./integrations/obsidian.md) · setup: [`integrations/obsidian-setup.md`](./integrations/obsidian-setup.md) |

---

## §3. Customizando o Template

### 3.1 Adicionar Novo Agent

```bash
# 1. Criar definição com frontmatter
cat > .agents/agents/meu-agent.md << 'EOF'
---
name: meu-agent
description: Quando invocar este agent
type: specialist
tools: Read, Glob, Grep
---

# Agent: `meu-agent`

## Papel
[Descrição]

## Quando invocar
[Triggers]

## Inputs/Outputs
[Formato]

## Coordenação
[Como interage com outros agents via agents:coordinate]
EOF

# 2. Atualizar catálogo em AGENTS.md (tabela §3)
# 3. Atualizar WORKFLOWS.md se for usado em algum fluxo
# 4. Validar tamanho: wc -l .agents/agents/meu-agent.md (deve ser ≤ 300)
# 5. Commit
git add .agents/agents/meu-agent.md AGENTS.md .agents/WORKFLOWS.md
git commit -m "feat(agents): adicionar meu-agent"
```

### 3.2 Adicionar Nova Skill

```bash
# Skills ficam em .agents/skills/<nome>/SKILL.md
mkdir -p .agents/skills/minha-skill/
cat > .agents/skills/minha-skill/SKILL.md << 'EOF'
---
name: minha-skill
description: Quando invocar e o que faz
---

# Minha Skill

[Conteúdo]
EOF
```

Se a skill for grande (≥ 200 linhas), dividir em sub-arquivos conforme padrão de `agents:coordinate`.

### 3.3 Customizar para Stack Específico

Para um projeto NestJS + Prisma, por exemplo:

```bash
# 1. Copiar o template
cp -r projeto-base/ meu-backend/

# 2. Adicionar agents especialistas
cat > .agents/agents/nestjs-specialist.md << 'EOF'
# NestJS Specialist
[... regras específicas de NestJS ...]
EOF

cat > .agents/agents/prisma-dba.md << 'EOF'
# Prisma DBA
[... regras de schema, migrations ...]
EOF

# 3. Atualizar AGENTS.md para listar os novos agents
# 4. Atualizar WORKFLOWS.md para incluí-los
# 5. Validar checklist de revisão (ver AGENTS.md §6)
```

**E o desenho do sistema?** O [system design](./system-design/README.md) é o
ponto de partida da parte de **arquitetura**: ele vem com o **contrato de
extensão** ([`./system-design/extensao.md`](./system-design/extensao.md)) — a
matriz de onde cada peça nova encaixa — e com o **template** que o projeto
derivado copia:

```bash
# 6. Copiar o template do system design para o projeto derivado
cp .agents/specs/templates/system-design.md docs/system-design.md
```

### 3.4 Override de Regra Mandatória (quando necessário)

A regra `§1` do `AGENTS.md` é **mandatória por padrão**. Em casos excepcionais (ex.: POC descartável, script one-shot), crie um arquivo **`AGENTS.override.md`** no projeto com a justificativa:

```markdown
# AGENTS.override.md

## Escopo da Exceção
- Projeto: POC interna Q1 2026
- Justificativa: código descartável, sem produção
- Agents afetados: refactorer, security-auditor (desabilitados)
- Duração: até 2026-03-31

## Aprovação
- Aprovado por: [Tech Lead]
- Data: 2026-01-15
```

**Atenção:** `AGENTS.override.md` **NÃO** desativa a regra globalmente — apenas escopa a exceção ao projeto específico.

---

## §4. Versionamento do Template

| Versão | Mudanças | Compatibilidade |
|--------|----------|-----------------|
| `1.0.0` | Lançamento inicial com 10 agents genéricos + skill `agents:coordinate` | Estável |
| `1.1.0` | Adicionados 3 specialists de stack (monorepo, nestjs, nextjs) + docs STACK.md e MONOREPO.md | Estável |
| `1.9.0` | Bump de metadata — alinhamento com o estado real do projeto (20 agents, 9 skills, 17 conventions, 10 workflows). Sem mudança no fluxo de integração por ferramenta; conteúdo das integrações em `docs/integrations/` continua válido e canônico. | Estável |
| `1.11.0` | Bump de metadata — sincronização de versão com STACK.md (1.9.1 → 1.11.0) e MONOREPO.md (1.10.0 → 1.11.0). Resolve drift de versão cross-doc. Sem mudança no fluxo de integração por ferramenta. | Estável |
| `1.25.0` | **Uma pasta de tooling de IA** — a pasta `.claude/` saiu do repo: os 29 wrappers de skill e os 3 de agent eram cópias do `name`/`description` que o arquivo canônico já tinha. O binding do Claude Code passa a ser feito **na máquina** (symlink em `~/.claude/`), e o gate `check-pasta-unica` reprova se a pasta voltar. Mais a skill `agent-desktop` (CLI externa, sem dependência nova). | **Mudança de consumo** — quem usa o Claude Code precisa do symlink (receita em [`integrations/claude-code.md`](./integrations/claude-code.md)); a superfície canônica (agents, skills, workflows, convenções, formato de handoff) não muda. |

**Regra de breaking change:**
- Mudanças no formato de handoff (`task/context/expected_output/success_criteria`) exigem major bump
- Adição de novos agents é minor bump
- Fixes de texto são patch bump

---

## §5. FAQ

**P: Posso misturar `AGENTS.md` (genérico) com `CLAUDE.md` (Claude Code-specific)?**
R: Sim. Mantenha `AGENTS.md` como spec canônica (vendor-neutral) e use `CLAUDE.md` para regras que só fazem sentido no Claude Code (ex.: permissões de tools específicas).

**P: A regra mandatória de coordenação pode ser desativada?**
R: Não no template raiz. Projetos derivados podem escopar uma exceção via `AGENTS.override.md` com justificativa documentada.

**P: Como adicionar agents de uma ferramenta específica?**
R: Crie o agent em `.agents/agents/<nome>.md` (genérico) — e **só lá**. Este repo tem uma pasta única de tooling de IA (regra em `AGENTS.md` §1.3): o binding de cada ferramenta é feito **na máquina de quem usa**, apontando para `.agents/`. Para o Claude Code, o binding é um symlink `~/.claude/agents/<nome>.md` → `.agents/agents/<nome>.md` — a receita está em [`integrations/claude-code.md`](./integrations/claude-code.md).

**P: E se a ferramenta não suporta dispatch de subagents?**
R: A coordenação pode ser feita manualmente via prompt: "Aja como agent X, faça Y, depois como agent Z, faça W". O template continua funcionando — só não automatiza o despacho.

**P: Por que `.agents/` e não `.claude/`?**
R: `.agents/` é vendor-neutral — funciona com qualquer IA (Claude Code, Cursor, Windsurf, Aider, Continue, Cline, Cody). `.claude/` é específico do Claude Code e impede reuso. Desde 2026-11-09 a `.claude/` **não existe** neste repo: o binding do Claude Code é o symlink em `~/.claude/`, e o gate `check-pasta-unica` reprova se a pasta `.claude/` aparecer (as pastas dos **outros** vendors são criadas de propósito, por receita, e não são reprovadas).

---

### Histórico de Versões

| Versão | Mudanças |
|--------|----------|
| `1.12.0` | **Setup dos papeis do banco** — a migration `20261027000001` cria `app_runtime` e `app_system` **sem senha** (`NOLOGIN`: a senha do runtime estava versionada em texto puro no histórico do Git), e o `prepara-papeis.sh` aplica a senha a partir do ambiente. São **duas** URIs: `DATABASE_URL` (o escopo de empresa) e `SYSTEM_DATABASE_URL` (o bucket de sistema, que é concedido pela **credencial** — `current_user = 'app_system'` — e não por um GUC que a sessão escolhe). O passo de setup é o mesmo do container (`migrate deploy` → `prepara-papeis.sh` → a aplicação) e o script lê o `apps/api/.env`, onde o runbook diz para pôr as URIs. Ver `docs/como-rodar.md` §1.2.1. || `1.14.0` | **Documentação como parte do código** (2026-10-29) — a regra **§1.2 do `AGENTS.md`** (doc ausente = lacuna, doc que mente = defeito), o agent `documentation-specialist` + a skill `documentation-audit` + a convenção `documentacao`, e 3 gates no preflight: `check-doc-coverage` (unidade de código → doc canônico), `check-doc-size` (teto de 300 linhas da documentação viva) e `check-path-alias` (alias de `paths` → diretório existente). |
| `1.20.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.19.0 → 1.20.0) e as 4 skills novas (`grilling`, `handoff`, `design-taste-frontend`, `agent-browser`) ganharam wrapper em `.claude/skills/`, para que o Claude Code as descubra pelo nome. Sem mudança no fluxo de integração. |
| `1.21.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.20.0 → 1.21.0) e o runbook da borda Cloudflare (`docs/runbooks/cloudflare-edge.md`) registrado no índice de runbooks do [`docs/como-rodar.md`](./como-rodar.md). Sem mudança no fluxo de integração. |
| `1.22.0` | **Sincronização de versão com STACK.md e MONOREPO.md** (1.21.0 → 1.22.0) e o ADR novo do refresh token revogável (`docs/adr/0007-refresh-token-revogavel.md`) registrado. Sem mudança no fluxo de integração. |
| `1.25.0` | **A pasta única e a skill `agent-desktop`** — a pasta `.claude/` saiu do repo: todo o binding do Claude Code passa a ser feito **na máquina** (symlink `~/.claude/skills/<nome>` → `.agents/skills/<nome>`), e a receita completa está em [`integrations/claude-code.md`](./integrations/claude-code.md). O gate `check-pasta-unica` reprova se a pasta voltar, e o `check-skill-coverage` passou a exigir o frontmatter que o harness lê (`name` e `description`, com `name` igual ao diretório) no lugar do wrapper. A skill nova é `agent-desktop`, adaptada de [vercel-labs/agent-desktop](https://github.com/vercel-labs/agent-desktop) (Apache-2.0) — CLI externa, sem dependência nova. A regra nova está em `AGENTS.md` §1.3. |
| `1.26.0` | **O system design canônico** — o conjunto [`./system-design/`](./system-design/README.md) (7 documentos: índice, contexto, módulo, dados, segurança, operação e o contrato de extensão) e o template que o projeto derivado copia. O §3.3 ganhou o passo 6 (copiar o template do system design) e o ADR-0010. Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo. |
| `1.27.0` | **O app derivado herda o código que casa com o desenho** — o conjunto `docs/system-design/` afirmava quatro coisas que o código não tinha, e elas agora existem: a rota de health com teto próprio (600/min, no controller), a escrita com `Idempotency-Key` (retry seguro), o `statement_timeout` de 8 s no papel de runtime e a correlação única entre resposta e auditoria. **2 ADRs novos** (0011 e 0012) e **2 migrations**. Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. |
| `1.30.0` | **O kit de documentação entra como obrigatório** — 5 pilares e 14 itens, cada um com doc canônico, specialist dono e auditor por pilar ([`kit-documentacao.md`](../.agents/specs/conventions/kit-documentacao.md)); o gate `check-doc-kit` cobra a cobertura. O app derivado herda o mesmo kit: a matriz é a fonte única e a convenção diz o que é copiado. Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. A única mudança na árvore é o **override** de `effect` para `3.22.1` (advisory `1248071`) — nenhum passo de integração muda. |
| `1.31.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.30.0 → 1.31.0) e o agent `e2e-specialist` + o workflow `e2e-coverage-mode` registrados no catálogo. Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. A única mudança na árvore é o **override** de `effect` para `3.22.1` (advisory `1248071`) — nenhum passo de integração muda. |
| `1.32.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.31.0 → 1.32.0) e o `engines.node` da raiz (e o dos apps) passou a declarar o range que a árvore aceita (`^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0`), que o `.npmrc` do repo exige por causa do `engine-strict=true`. Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist — o app derivado copia o `engines.node` da raiz junto com o `packageManager`. |
| `1.33.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.33.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda o schema do Prisma que casa com o banco e a migration idempotente — os dois corrigidos pela issue #183. |
| `1.34.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.34.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda a validação de Zod no boundary de admin de perfil e o `PATCH` que preserva a descrição — os dois corrigidos pela issue #185. |
| `1.35.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.35.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda o limite do login compondo com o teto global e o lockout por conta — os dois corrigidos pela issue #182. |
| `1.36.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.36.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda a imagem de produção que sobe sem egress, sem as devDependencies e com o healthcheck do banco medindo o caminho real do cliente. |
| `1.37.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.37.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda a separação entre a credencial de DONO (do CLI) e a credencial do processo que expõe a API — a correção da issue #180. |
| `1.38.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.38.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda a mutação e a auditoria na mesma transação — a correção da issue #184. |
| `1.39.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.32.0 → 1.39.0). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda o plano das issues e as correções dos 6 PRs irmãos. |
| `1.39.1` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.39.0 → 1.39.1). Sem mudança no fluxo de integração: nenhuma dependência nova, nenhum binário novo, nenhum passo novo no checklist. O app derivado herda a correção dos três gates de preflight (o `check-path-alias` passa a resolver o alvo de `paths` como o TypeScript resolve — arquivo, diretório ou padrão com `*` — e a medir todos os tsconfigs, não só o da raiz; o `check-doc-size` não mede o que não existe e diz que não mediu; o `preflight` não cai mais quando um gate lança). |
| `1.40.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.39.1 → 1.40.0). Sem mudança no conteúdo do guia. |
| `1.40.1` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.40.0 → 1.40.1). Sem mudança no conteúdo do guia. |
| `1.40.2` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.40.1 → 1.40.2). Sem mudança no conteúdo do guia. |
| `1.40.3` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.40.2 → 1.40.3). Sem mudança no conteúdo do guia. |
| `1.41.0` | **Bump de metadata** — sincronização de versão com STACK.md e MONOREPO.md (1.40.3 → 1.41.0). Sem mudança no conteúdo do guia. |
| `1.42.0` | **O segundo cérebro (Obsidian) entra como integração** — o doc [`integrations/obsidian.md`](./integrations/obsidian.md) entra no Índice de Integrações, e com ele a skill `obsidian-vault` (o processo) e o [ADR-0013](./adr/0013-segundo-cerebro-no-vault-do-obsidian.md) (a decisão: o vault do Obsidian fica na máquina, **fora** do repo — o repo é dono do fato, o vault é dono do rascunho, da pergunta e do ponteiro). O fluxo de integração **ganha a etapa 15** (popular o segundo cérebro — ver o apêndice [`fluxo-desenvolvimento-obsidian.md`](./fluxo-desenvolvimento-obsidian.md)) e a convenção [`subagents.md`](../.agents/specs/conventions/subagents.md) §3 (o **tamanho** da tarefa — uma parte = um arquivo, um comando ou um número) e o template de spec (§8) (a task do plano é a menor possível, e o grafo é o mais paralelo possível). Nenhuma dependência nova, nenhum binário novo no `package.json`. O app derivado herda o **contrato** (a skill e o doc); o **conteúdo** do vault é da máquina de quem usa. |

---

**Mantido por:** projeto-base contributors
**Versão do documento:** 1.42.0
