# Integração: Obsidian

> Parte de [`TEMPLATE_USAGE.md`](../TEMPLATE_USAGE.md). Configuração específica do Obsidian
> como **segundo cérebro** do projeto.

## O que o Obsidian é aqui

O Obsidian é a camada de **rascunho, pergunta e ponteiro**. Ele **não** é a
fonte da verdade do projeto: a verdade morre no repo (ADR, doc canônico,
issue) e a nota aponta para ela.

A regra inteira está numa linha:

> **O repo é o dono do fato. O vault é o dono do rascunho, da pergunta e do
> ponteiro.**

Sem essa regra, "segundo cérebro" vira "segunda fonte da verdade" — e a
convenção [`dry.md`](../../.agents/specs/conventions/dry.md) diz que o
conhecimento tem **uma** representação só. A decisão e o preço dela estão no
[ADR-0013](../adr/0013-segundo-cerebro-no-vault-do-obsidian.md).

## Onde o vault fica (e por que não fica no repo)

O vault fica **na máquina, fora do repo** — uma pasta por projeto
(`<vault>/1 Projetos/<projeto>/`).

Três motivos:

1. **O repo é público e versionado.** Nota de rascunho não é material de
   código; versioná-la publica o rascunho.
2. **Um vault, todos os projetos.** A estrutura é PARA por projeto
   (`1 Projetos/<projeto>/`), e o material que não é de um projeto fica fora
   dele.
3. **O binding é da máquina**, como o do Claude Code (symlink em `~/.claude/`
   apontando para `.agents/` — [ADR-0009](../adr/0009-pasta-unica-de-tooling-de-ia.md)).
   O repo guarda o **contrato**; a máquina guarda o **conteúdo**.

⚠️ **O path do vault não é lido de nenhum arquivo versionado.** A resolução é
em runtime (env var ou registro do Obsidian) — nenhum doc, gate ou script deste
repo depende dele. As menções a path neste arquivo são **registro de medição**,
não instrução.

Consequência aceita: **nenhum gate do CI mede o conteúdo do vault** — ele não
está no repo. O instrumento é o frontmatter obrigatório da nota (exigido pela
skill) e a revisão humana.

## Setup

A receita completa — instalar o app, criar o vault, fixar o path sem hardcode
no repo, ligar o symlink da skill e o template do Obsidian — está no
apêndice [`obsidian-setup.md`](./obsidian-setup.md). Ela é **binding de
máquina**: nenhum path dela é lido de um arquivo versionado.

## Como o agent usa

O processo está na skill [`obsidian-vault`](../../.agents/skills/obsidian-vault/SKILL.md)
— consultar antes de decidir, capturar depois, com frontmatter obrigatório. O
dono da skill é o
[`documentation-specialist`](../../.agents/agents/documentation-specialist.md).

O resumo do contrato:

| momento | o que o agent faz |
|---|---|
| **antes de decidir** | lê as notas do projeto (`1 Projetos/<projeto>/`) |
| **depois de decidir** | escreve a nota com frontmatter, apontando para o artefato canônico |
| **quando vira fato** | o fato entra no repo pelo fluxo normal (ADR, doc, issue) — a nota guarda o rastro, não a lei |

## O que dá e o que não dá

| dá | não dá |
|---|---|
| notas em markdown com frontmatter e `[[wikilinks]]` | o **CLI do app exige o GUI rodando** — MEDIDO 2026-12-01: `flatpak run --command=sh md.obsidian.Obsidian -c '/app/obsidian-cli --help'` → `The CLI is unable to find Obsidian. Please make sure Obsidian is running and try again.` A automação do agent é sobre **arquivos** |
| **Bases** (core plugin, `bases: true` no `core-plugins.json`) — view de tabela sobre as notas | **sem gate**: nada no CI mede o conteúdo do vault |
| template por pasta (`9 Modelos/`) | **sem sync repo↔vault**: o core plugin `sync` do Obsidian está ligado no vault medido, mas ele sincroniza o **vault** entre máquinas — a parte canônica está no **git**, e são dois mecanismos diferentes |
| um vault para todos os projetos | **segredo**: token, senha e chave **nunca** entram no vault |

## Segredos

O vault é um arquivo markdown comum: ele não tem permissão, não tem
criptografia, e ele sai da máquina com o sync ou com o backup. Antes de
escrever qualquer nota:

- **nunca** copie `~/.claude/settings.json`, `.env` ou qualquer arquivo de
  credencial — cole o **nome** do segredo e o **path** do dono dele, nunca o
  valor;
- **nunca** cole token, senha de banco ou chave de API;
- o agent **não lê** o `settings.json` para descobrir o path: ele lê só a env
  var (ou o registro do Obsidian).

O `env` do `settings.json` é herdado por todo subprocesso do Claude Code —
por isso o `OBSIDIAN_VAULT` pode ir lá, e por isso **nada mais** deveria ir.

## Ver também

- [`obsidian-setup.md`](./obsidian-setup.md) — a receita de setup na máquina
- [ADR-0013 — o segundo cérebro no vault do Obsidian](../adr/0013-segundo-cerebro-no-vault-do-obsidian.md)
- [`obsidian-vault`](../../.agents/skills/obsidian-vault/SKILL.md) — o processo
- [`claude-code.md`](./claude-code.md) — a receita do binding por symlink
- [Plano de 2026-12-01](../superpowers/plans/2026-12-01-obsidian-segundo-cerebro.md)
- [`dry.md`](../../.agents/specs/conventions/dry.md) — a regra de dono do fato

---

**Mantido por:** projeto-base contributors
