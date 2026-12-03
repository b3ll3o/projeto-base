---
name: plano-obsidian-segundo-cerebro
description: "O plano para usar o Obsidian como segundo cérebro do projeto-base — o vault fica na máquina (fora do repo), o repo guarda o contrato (skill, doc de integração, ADR), e a regra de dono evita que o mesmo fato viva nos dois lugares. Medido em 2026-12-01: Obsidian 1.15.1 flatpak, vault registrado em `<vault>` (que não existia no disco), CLI do app exigindo GUI."
version: 1.0.0
updated: 2026-12-01
status: executado
state_snapshot: .agents/runs/state-snapshot-20261202T001343Z-obsidian-segundo-cerebro.md
---

# Plano — o Obsidian como segundo cérebro do projeto-base

> **Demanda:** *"tenho o obsidian instalado nesse computador, pesquise sobre usar
> o obsidian como segundo cérebro para esse projeto, faça um plano para usar o
> obsidian como segundo cérebro, revise o plano e corrija os erros, implemente
> o plano, commit, push e pr"*.
>
> **Composition:** camada 1 = **o contrato** (o que este PR entrega no repo);
> camada 2 = **o conteúdo** (o vault, que vive na máquina e não é versionado).
>
> **Uma frase:** *o vault fica fora do repo; o repo guarda o contrato; a máquina
> guarda o material.*

## 1. O ESTADO MEDIDO (AS-IS)

Medido em 2026-12-01/02 (snapshot:
[`.agents/runs/state-snapshot-20261202T001343Z-obsidian-segundo-cerebro.md`](../../../.agents/runs/state-snapshot-20261202T001343Z-obsidian-segundo-cerebro.md)):

| medida | valor | comando |
|--------|-------|---------|
| Obsidian instalado | flatpak `md.obsidian.Obsidian`, **1.15.1** | `flatpak info md.obsidian.Obsidian` |
| vault registrado pelo app | `<vault>` (`open: true`) — path redigido | `cat ~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` |
| pasta do vault | **não existia** | `ls "<vault>"` |
| CLI do app | existe (`/app/obsidian-cli`), mas **exige o GUI rodando** | `flatpak run --command=sh md.obsidian.Obsidian -c '/app/obsidian-cli --help'` → `The CLI is unable to find Obsidian. Please make sure Obsidian is running and try again.` |
| core plugins do vault | `bases: true` — medido **depois** da criação do vault nesta demanda (antes ele não existia) | `cat "<vault>/.obsidian/core-plugins.json"` |
| skills no repo | **36** | `ls .agents/skills/*/SKILL.md \| wc -l` |
| menção a Obsidian no repo | **2 arquivos** (a skill `graphify` e o seu `references/exports.md` — o export `--obsidian` já escreve um arquivo por nó num vault) | `git grep -l -i obsidian c130cf41 -- .agents/ docs/ AGENTS.md README.md` |
| artefato de **CONTRATO** de Obsidian no repo | **0** | `grep -rl "obsidian-vault" .agents/ docs/ AGENTS.md README.md` |
| preflight (baseline) | **0 erro(s)**; os checks pulados variam com o ambiente (**2** no baseline — cobertura e integridade de archive; **1** com o Postgres local no ar — só o de archive, cujo diretório está vazio) | `pnpm ci:preflight` |

Três gaps, nenhum bloqueante:

1. **O app aponta para um vault que não existe** — ponteiro quebrado.
2. **O CLI não serve para um agente sem tela** — a integração tem de ser sobre
   arquivos.
3. **O repo não tem CONTRATO de Obsidian** — lacuna nomeada (§1.2 do
   `AGENTS.md`). O `graphify` já exporta para um vault (`--obsidian`), mas
   ninguém define **quem é o dono do que** mora lá — que é o gap real.

## 2. A DECISÃO

### 2.1 A regra de dono (a parte que evita o caos)

> **O repo é o dono do fato. O vault é o dono do rascunho, da pergunta e do
> ponteiro.**

Um fato sobre o código, a arquitetura ou o processo **vive no repo** (ADR,
doc canônico, issue). No vault vive o que o repo **não** guarda: pergunta
aberta, decisão em rascunho, material externo, contexto pessoal, ponteiro
para uma fonte. A nota do vault **aponta** para o doc canônico; ela não o
copia. Sem essa regra, "segundo cérebro" vira "segunda fonte da verdade" — e
a convenção [`dry.md`](../../../.agents/specs/conventions/dry.md) diz que o
conhecimento tem **uma** representação.

### 2.2 Por que o vault fica FORA do repo

| alternativa | veredito | por quê |
|---|---|---|
| **A** — vault versionado dentro do repo | rejeitada | publica nota pessoal num repo **público**; duplica o dono de todo fato; cria três gates novos (`check-doc-refs`, `check-doc-size`, `prettier` em `vault/.obsidian/*.json`) sem ganho |
| **B** — vault dentro do repo, ignorado pelo git | rejeitada | o repo passa a descrever uma pasta que **não existe num clone limpo**; sem histórico, sem backup, e o `.gitignore` esconde o segundo cérebro do time |
| **C** — vault na máquina, contrato no repo | **escolhida** | privacidade; **um** vault para todos os projetos (PARA); o repo descreve o contrato em vez de conter o material; o binding (o path) é feito na máquina, como o do Claude Code (ADR-0009) |

O precedente do repo é explícito: o binding do Claude Code é um symlink em
`~/.claude/` que aponta para `.agents/` (receita em
[`docs/integrations/claude-code.md`](../../integrations/claude-code.md)). O
vault é a mesma ideia — **o conteúdo na máquina, o contrato no repo**.

### 2.3 O que o repo entrega (camada 1)

| arquivo | o que é | por quê |
|---|---|---|
| `.agents/skills/obsidian-vault/SKILL.md` | **novo** — o processo: consultar antes de decidir, capturar depois, o frontmatter da nota, o que nunca entra | é o que um agent executa; `check-skill-coverage` exige indexação e dono |
| `docs/integrations/obsidian.md` | **novo** — a receita humana: instalar, linkar, abrir, e o que dá e o que não dá | `docs/TEMPLATE_USAGE.md` §"Índice de Integrações" é o índice das ferramentas |
| `docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md` | **novo** — a decisão e o preço dela | decisão com consequências = ADR (kit, pilar 3) |
| `AGENTS.md` | indexa a skill (§3.2) + rodapé | `check-skill-coverage` + `check-version-footers` |
| `README.md` | contagens (skills 35 e 36 → 37) + rodapé | contagem é claim |
| `.agents/README.md` | contagem de skills | idem |
| `docs/TEMPLATE_USAGE.md` | linha no índice de integrações + rodapé + histórico | índice |
| `docs/MONOREPO.md`, `docs/STACK.md`, `.agents/specs/conventions/estrutura-e-versionamento.md` | rodapé + linha de histórico | os 6 footers têm de concordar |
| `docs/agents/domain.md` | o ADR novo no índice de ADRs | `check-doc-kit` (item 8, família) |
| `CHANGELOG.md` | a entrada do que entrou | changelog do template |
| `.agents/agents/documentation-specialist.md` + `.agents/memory/documentation-specialist.md` | o dono da skill (cita de volta) | `check-skill-coverage` (recíproca) + `check-agent-memory-drift` |

### 2.4 O que a máquina entrega (camada 2)

- `<vault>/1 Projetos/<projeto>/` com `1 Notas`, `2 Decisoes`, `3 Perguntas` —
  e `<vault>/9 Modelos/` com o template de nota e o de decisão.
- Notas semente que **apontam** para o repo (o ADR, a skill), sem copiar fato
  nenhum.
- Binding: `$OBSIDIAN_VAULT` quando existir; senão o registro do próprio
  Obsidian (`~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` no
  flatpak, `~/.config/obsidian/obsidian.json` no nativo). O path **não é lido**
  de nenhum arquivo versionado — a resolução é em runtime, e a menção a path
  em doc versionado é registro de medição.

## 3. RISCOS E O PREÇO DECLARADO

| risco | preço | como o plano lida |
|---|---|---|
| **Nada no CI mede o vault** | o conteúdo dele pode envelhecer sem ninguém ver | o vault está fora do repo — nenhum gate poderia medir. O instrumento é o **frontmatter obrigatório** da nota (a skill exige) + a revisão humana. Declarado, não escondido |
| CLI do Obsidian exige GUI | automação só por arquivo | a skill trabalha em arquivo; o CLI é opcional |
| Vault sem sync | perda de material | decisão do usuário; a parte canônica é o repo, que tem git |
| Nota vira segunda fonte | dois donos para o mesmo fato | §2.1 + a skill proíbe copiar fato canônico |
| Segredo no vault | vazamento | a skill proíbe segredo; `~/.claude/settings.json` tem credenciais e **não** vai para o vault |

## 4. COMO SE PROVA

```bash
pnpm ci:preflight                      # 0 erro(s) — roda check-skill-coverage,
                                       # check-doc-kit (item 8), check-doc-refs,
                                       # check-doc-size e check-version-footers
pnpm tooling:test                      # verde
pnpm format:check                      # verde
ls .agents/skills/obsidian-vault/SKILL.md                       # existe
grep -n obsidian-vault AGENTS.md                                # indexada
grep -n "obsidian-vault" .agents/agents/documentation-specialist.md   # recíproca
grep -n "0013" docs/agents/domain.md                            # ADR no índice
ls "<vault>/1 Projetos/projeto-base"                          # conteúdo
```

## 5. O QUE ESTE PR **NÃO** ENTREGA

- **Dashboard em Bases (`.base`)** — o core plugin está ligado (medido), mas a
  view é cosmética e não testável headless.
- **Servidor MCP do Obsidian** — exige o app rodando e adiciona dependência.
- **Sync/backup do vault** — decisão do usuário.
- **O vault versionado no repo** — rejeitado na §2.2.
- **Um agent novo** — a skill tem dono (`documentation-specialist`); criar
  agent para isto seria catálogo à toa.

## 6. TAREFAS (ordem de execução)

| # | tarefa | artefato |
|---|--------|----------|
| T1 | snapshot + plano | `.agents/runs/state-snapshot-…`, este arquivo |
| T2 | revisar o plano e corrigir (§7) | subagent revisor + correções |
| T3 | skill | `.agents/skills/obsidian-vault/SKILL.md` |
| T4 | doc de integração + ADR | `docs/integrations/obsidian.md`, `docs/adr/0013-…md` |
| T5 | dono da skill | `.agents/agents/documentation-specialist.md` + memória |
| T6 | índices e rodapés | `AGENTS.md`, `README.md`, `.agents/README.md`, `docs/TEMPLATE_USAGE.md`, `docs/MONOREPO.md`, `docs/STACK.md`, `docs/agents/domain.md`, `estrutura-e-versionamento.md`, `CHANGELOG.md` |
| T7 | conteúdo do vault (máquina) | notas + templates |
| T8 | medir | preflight, tooling:test, format:check |
| T9 | commit, push, PR + review | branch `feat/obsidian-segundo-cerebro`; o PR recebe **1 comentário de revisão** com o marcador `<!-- pr-review -->` (regra `pr-review.md`, gate `pr-review-gate`) |

## 7. REVISÃO DO PLANO

A revisão foi feita por um agent **que não escreveu** o plano (regra do repo:
quem revisa não é quem implementa). Os achados abaixo entraram **antes** da
implementação, e a coluna "o que mudou" diz o que saiu da revisão.

### 7.1 Revisão do desenho da skill (`agent-architect`)

| # | achado | o que mudou |
|---|--------|-------------|
| R-01 | o `check-skill-coverage` mede **cinco** regras: indexada no `AGENTS.md`, com dono citado, recíproca (o dono precisa citar a skill de volta), descobrível (frontmatter **fechado**, `name` == diretório) e sem link fantasma | o frontmatter foi fechado e `name: obsidian-vault` casa com o diretório; o `AGENTS.md` §3.2 indexa; o `documentation-specialist` cita de volta (§Recíproca) |
| R-02 | o dono medido é o **primeiro** nome entre crases do bloco "Quem invoca" — escrever dois nomes faria o gate reconciliar só contra o primeiro | o bloco declara um único dono: `documentation-specialist` |
| R-03 | o formato de uma skill de processo do repo tem frontmatter (`name`/`version`/`updated`/`description`), título `# Skill: <nome>`, cabeçalho "Quem invoca"/"Quando invocar", e as seções Papel, Quando NÃO usar, Inputs, Comportamento, Saída, Anti-Padrões e Cross-references | a skill foi reescrita nesse formato — é parente de `documentation-audit`, não uma invenção |
| R-04 | faltava o ramo **vault inexistente** (o agent não pode falhar, e não pode criar a pasta do app no lugar do usuário) | o Passo 1 degrade: o agent segue sem o vault e declara `vault: ausente` na saída, com o comando que mediu |
| R-05 | faltava o **fallback exato** do path e o tratamento de **vários vaults** | §Passo 1: `$OBSIDIAN_VAULT` → registro do Obsidian; havendo mais de um, o de `open`, e pergunte se não houver `open` |
| R-06 | faltava o **teste de dono** (o fato já tem dono no repo?) e a regra de **atualizar** a nota existente em vez de criar a segunda | §Passo 3 (grep na doc canônica) e §Passo 4 (procurar antes de criar) |
| R-07 | a prosa nova no arquivo do agent conta como **delta de comportamento** → a memória dele tem de ser tocada no mesmo range | `.agents/memory/documentation-specialist.md` recebeu a decisão de 2026-12-02 |
| R-08 | a contagem de skills é claim em **vários** lugares (`README.md:16`, a árvore, o rodapé, `.agents/README.md`, `find-skills`) | todas re-medidas para **37** (duas delas diziam 35 — drift anterior) |

### 7.2 O que a revisão **não** mudou

A decisão central (vault fora do repo, contrato no repo) passou intacta: ela é
a que resolve o problema de **dois donos para o mesmo fato**, que é o risco
declarado em **Consequências** do ADR-0013. Nenhum achado apontou a volta dela.

### 7.3 A revisão do PR (5 specialists, 1 por parte do diff)

O diff foi classificado pela matriz de `review-routing.md` e revisado em
paralelo: `agent-architect` (skill + agent + memória), `doc-sync` (frescor da
doc), `documentation-specialist` (cobertura e índices), `doc-writer` (ADR e
doc de integração) e `security-auditor` (o diff casa o padrão `process.env.`,
que a matriz marca como blocking). Um `code-reviewer` revisou o **plano**.

O achado que todos os lados convergiram:

> **O path de máquina estava escrito em arquivo versionado** — e a claim do
> próprio PR ("nenhum path de máquina no repo") era **falsa** por causa
> disso. Um doc que mente é defeito (§1.2).

O que mudou, por achado:

| specialist | achado | conserto |
|---|---|---|
| security | path absoluto do home do usuário em 4 arquivos versionados | path redigido (`<vault>`) e a claim reescrita: **nada versionado depende do path** — a menção é registro de medição |
| security | o `node -e` escrevia `~/.claude/settings.json` (que tem credencial) sem backup nem atomicidade | guarda `.bak`, escreve `.tmp` + `rename`, valida `HOME` e que o path existe, e aborta |
| security | a proibição de segredo era só prosa | a skill ganhou um **grep** de padrão de segredo — roda no `.tmp`, **antes** do rename — e a proibição de ler o `settings.json` |
| doc-writer | faltava o passo de registrar o vault no app, o `mkdir -p`, a origem dos modelos, o arquivo do `templates.json`, o symlink da skill e o "env vale na próxima sessão" | todos os passos existem agora no doc de integração |
| doc-writer | o ADR não declarava o caminho de **promoção** nem o caso "vault ausente"; e o "§3" do preço apontava para a seção errada | §4 nova no ADR (promoção + vault ausente) e a referência corrigida |
| doc-sync | `CHANGELOG.md` dizia 1.41.0 no cabeçalho; `.agents/README.md` contava 37 arquivos de convenções (são 38) | ambos corrigidos e re-medidos |
| doc-sync | o plano afirmava "0 artefato de Obsidian no repo" | **2** arquivos mencionam (`graphify` e o seu `references/exports.md`) — o claim foi corrigido e o `graphify` virou **precedente** registrado no ADR (quem é o dono do arquivo que a ferramenta escreve) |
| doc-sync | a linha 1.42.0 do `MONOREPO.md` não mencionava a descida da 1.26.0 | menciona, como o bump anterior |
| documentation-specialist | `GLOSSARY.md` não tinha os termos "segundo cérebro" e "vault" | os dois entraram (o `domain.md` manda anotá-los) |
| documentation-specialist | o README não listava o Obsidian na tabela de compatibilidade | linha acrescentada, dizendo que ele **não** lê `AGENTS.md` |
| agent-architect | o `VAULT` era placeholder e não havia comando que extraísse o path | o comando existe — e usa `python3`, porque `jq` **não** existe nesta máquina (`which jq` → nada) |
| agent-architect | a checagem de segredo rodava sobre arquivo que ainda não existia | roda no `.tmp`, e só depois o `mv` |
| agent-architect | o "teste do dono" citava `issue` sem comando | `gh issue list --search` entrou no teste |
| agent-architect | `moc` não tinha pasta de destino; a skill proibia criar pasta, e o doc criava subpastas | `moc` → raiz do projeto; a skill distingue **subpasta sim, raiz não** |
| agent-architect | o agent não mandava **consultar o vault antes de decidir** | o Passo 4b passou a consultar primeiro, e o gatilho entrou em "Quando me invocar" |
| agent-architect | a memória afirmava claim sem comando | a memória cita `flatpak info` e o `cat` do registro |
| code-reviewer (plano) | o plano não provava o `preflight` nem o índice de ADR, e o T9 não citava o marcador `<!-- pr-review -->` | §4 e T9 corrigidos |
| code-reviewer (plano) | o baseline do `preflight` dizia 2 checks pulados; agora são 1 | o número varia com o ambiente — declarado como tal |
