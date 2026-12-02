---
generated_at: 2026-12-02T00:13:43Z
agent: specialist-router
demand_slug: "obsidian-segundo-cerebro"
branch_at_snapshot: feat/obsidian-segundo-cerebro
main_sha: c130cf416abcf38faec53b43a18c84890a9b59e9
template_version_tag: v1.41.0
working_tree: clean
working_tree_files:
  - "(nenhuma — branch criada a partir de c130cf41, árvore limpa)"
last_commit:
  sha: c130cf416abcf38faec53b43a18c84890a9b59e9
  author: Leonardo Andreazzi
  message: "feat(web): o perfil vira card, e o card leva às pessoas que o têm (#205)"
  conventional: true
schema_drift_prisma: none
schema_drift_prisma_evidence: "a demanda NÃO toca `apps/api/prisma/` — nenhum arquivo de schema ou migration no diff"
coverage_aggregate_lines: nao_mediado
coverage_aggregate_branches: nao_mediado
coverage_aggregate_funcs: nao_mediado
coverage_threshold_met: nao_mediado
preflight_checks: all_passed
preflight_checks_evidence: "pnpm ci:preflight — baseline medido ANTES de qualquer mudança: 0 error(s); 2 check(s) não rodaram (skipped)"
health_endpoint:
  api: not_running
  web: not_running
otel_env_vars_declared: []
otel_collector_running: false
matrix_specialist_routing_lint: passed
written_at: 2026-12-02T00:13:43Z
preflight_skipped:
  - "cobertura (aggregate de linhas/branches/funcs): exige o `ci:local` completo (Postgres local + e2e web); a demanda não toca código de produção"
  - "health endpoint (api/web): a aplicação não sobe nesta demanda — o `ci:boot` exige o Postgres local, que é pré-requisito do ambiente, não do repo"
matrix_specialist_routing_warnings: 0
matrix_specialist_routing_warnings_detail: ""
proceed: true
gaps_detectados:
  - "**O vault registrado pelo Obsidian não existia no disco.** MEDIDO 2026-12-01: `cat ~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` → `{\"vaults\":{\"9a278e2fbe4d78a4\":{\"path\":\"/home/leo/Documentos/Obsidian Vault\",\"ts\":1777947809149,\"open\":true}}}` e `ls \"/home/leo/Documentos/Obsidian Vault\"` → `No such file or directory`. Um vault que o app aponta e que não existe é um ponteiro quebrado: o Obsidian abre e não acha o vault."
  - "**O CLI do Obsidian não serve para um agente sem tela.** MEDIDO 2026-12-01: `flatpak run --command=sh md.obsidian.Obsidian -c '/app/obsidian-cli --help'` → `The CLI is unable to find Obsidian. Please make sure Obsidian is running and try again.` — o binário existe no flatpak, mas exige o app GUI rodando e a opção de CLI ligada na Settings. A integração do agente tem de ser sobre ARQUIVOS, não sobre o CLI."
  - "**Não existe no repo qualquer artefato de Obsidian.** MEDIDO 2026-12-01: `ls .agents/skills | grep -i obsidian` → vazio; `grep -rli obsidian .agents/ docs/ AGENTS.md README.md` → 0 resultado. O segundo cérebro, se existe, não está registrado em lugar nenhum do padrão."
  - "**A contagem de skills aparece em três lugares e uma delas já mente.** MEDIDO 2026-12-01: `README.md:16` diz 35 skills, `README.md:36` e o rodapé dizem 36, e `.agents/skills/find-skills/SKILL.md:28` diz 35 skills e 48 agents. A contagem é um claim: ela morre com a próxima skill."
---

# State snapshot — Obsidian como segundo cérebro

> Gerado pela camada 0 do pre-planner (convenção
> [`state-aware-planning`](../specs/conventions/state-aware-planning.md)),
> em 2026-12-02T00:13:43Z, na branch `feat/obsidian-segundo-cerebro`.

## 1. O estado do repositório (AS-IS)

| medida | valor | comando |
|--------|-------|---------|
| agents | **49** | `ls .agents/agents/*.md \| wc -l` |
| memórias | **51** | `ls .agents/memory/*.md \| wc -l` |
| skills | **36** | `ls .agents/skills/*/SKILL.md \| wc -l` |
| workflows | **18** | `ls .agents/workflows/*.md \| wc -l` |
| convenções | **31** | `ls .agents/specs/conventions/*.md \| grep -vE 'README\|gaps\|examples\|historico\|apendice' \| wc -l` |
| hooks | **2** | `ls .agents/hooks/ \| wc -l` |
| módulos da API | **6** | `ls apps/api/src/modules/ \| wc -l` |
| versão do template | **1.41.0** (tag `v1.41.0`) | `git tag --list 'v*' --sort=-v:refname \| head -1` |
| preflight (baseline) | **0 erro(s); 2 check(s) não rodaram** | `pnpm ci:preflight` |

## 2. O estado do Obsidian nesta máquina (AS-IS)

| medida | valor | comando |
|--------|-------|---------|
| instalação | flatpak `md.obsidian.Obsidian`, **1.15.1** | `flatpak info md.obsidian.Obsidian` |
| vault registrado | `/home/leo/Documentos/Obsidian Vault` (`open: true`) | `cat ~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` |
| pasta do vault | **não existia** (criada nesta demanda) | `ls \"/home/leo/Documentos/Obsidian Vault\"` |
| CLI do app | `/app/obsidian-cli` existe, mas exige o GUI rodando | `flatpak run --command=sh md.obsidian.Obsidian -c '/app/obsidian-cli --help'` |
| core plugins | `bases: true` (Bases é core desde 1.9) | `cat "<vault>/.obsidian/core-plugins.json"` |

## 3. Gap analysis (AS-IS → TO-BE)

| gap | natureza | onde o TO-BE cabe |
|-----|----------|------------------|
| vault apontado pelo app não existe no disco | ambiente | pasta criada + estrutura |
| CLI do Obsidian exige GUI | limitação de ferramenta | a integração é sobre **arquivos** |
| nenhum artefato do Obsidian no padrão | lacuna nomeada | skill + doc de integração + ADR |
| knowledge em dois lugares sem dono | risco de DRY | a regra: repo = fato canônico, vault = rascunho/ponteiro |

`proceed: true` — nenhum dos gaps é bloqueante: os três se resolvem nesta
demanda (pasta, artefatos do repo, regra de dono).
