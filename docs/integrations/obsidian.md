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

O vault fica **na máquina, fora do repo** — no padrão
`~/Documentos/Obsidian Vault`, com uma pasta por projeto
(`1 Projetos/projeto-base/`).

Três motivos, medidos:

1. **O repo é público e versionado.** Nota de rascunho não é material de
   código; versioná-la publica o rascunho.
2. **Um vault, todos os projetos.** A estrutura é PARA por projeto
   (`1 Projetos/<projeto>/`), e o material que não é de um projeto fica fora
   dele.
3. **O binding é da máquina**, como o do Claude Code (symlink em `~/.claude/`
   apontando para `.agents/` — [ADR-0009](../adr/0009-pasta-unica-de-tooling-de-ia.md)).
   O repo guarda o **contrato**; a máquina guarda o **conteúdo**.

Consequência aceita: **nenhum gate do CI mede o conteúdo do vault** — ele não
está no repo. O instrumento é o frontmatter obrigatório da nota (exigido pela
skill) e a revisão humana.

## Setup

### 1. O app

O Obsidian é uma aplicação de desktop — não uma dependência do repo. Onde ele
estiver instalado, o resto do contrato é o mesmo.

```bash
flatpak info md.obsidian.Obsidian   # versão instalada
```

### 2. O vault

O vault é a pasta que o app registra. O registro do Obsidian fica em
`~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` (flatpak) ou
`~/.config/obsidian/obsidian.json` (instalação nativa):

```json
{ "vaults": { "<id>": { "path": "/home/leo/Documentos/Obsidian Vault", "open": true } } }
```

Se a pasta registrada **não existir no disco**, o app abre e não acha o vault —
é um ponteiro quebrado. MEDIDO 2026-12-01: o registro apontava para
`/home/leo/Documentos/Obsidian Vault` e a pasta não existia.

A estrutura por projeto:

```text
<vault>/
├── 1 Projetos/projeto-base/
│   ├── 0 Home.md          # o mapa do projeto (wikilinks)
│   ├── 1 Notas/           # material externo e rascunho
│   ├── 2 Decisoes/        # decisão em rascunho (o ADR é a lei)
│   └── 3 Perguntas/       # pergunta aberta
└── 9 Modelos/             # templates do Obsidian
```

### 3. O path, sem hardcode no repo

O path do vault **não** está escrito em nenhum arquivo do repo — ele é
descoberto em runtime, nesta ordem:

1. `$OBSIDIAN_VAULT` — se estiver setado, é o path;
2. o registro do Obsidian (o vault marcado como `open`).

Para fixar o path na máquina do Claude Code:

```bash
node -e '
const fs = require("fs");
const p = process.env.HOME + "/.claude/settings.json";
const cur = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : {};
fs.writeFileSync(p, JSON.stringify({ ...cur, env: { ...(cur.env || {}), OBSIDIAN_VAULT: "<caminho-do-vault>" } }, null, 2) + "\n");
'
```

### 4. O template

O core plugin de templates aponta para a pasta `9 Modelos/`:

```json
{ "folder": "9 Modelos" }
```

## Como o agent usa

O processo está na skill [`obsidian-vault`](../../.agents/skills/obsidian-vault/SKILL.md)
— consultar antes de decidir, capturar depois, com frontmatter obrigatório. O
dono da skill é o
[`documentation-specialist`](../../.agents/agents/documentation-specialist.md).

O resumo do contrato:

| momento | o que o agent faz |
|---|---|
| **antes de decidir** | lê as notas do projeto (`1 Projetos/projeto-base/`) |
| **depois de decidir** | escreve a nota com frontmatter, apontando para o artefato canônico |
| **quando vira fato** | o fato entra no repo pelo fluxo normal (ADR, doc, issue) — a nota guarda o rastro, não a lei |

## O que dá e o que não dá

| dá | não dá |
|---|---|
| notas em markdown com frontmatter e `[[wikilinks]]` | o **CLI do app exige o GUI rodando** — MEDIDO 2026-12-01: `/app/obsidian-cli --help` → `The CLI is unable to find Obsidian. Please make sure Obsidian is running and try again.` A automação do agent é sobre **arquivos** |
| **Bases** (core plugin, `bases: true` no `core-plugins.json`) — view de tabela sobre as notas | **sem gate**: nada no CI mede o conteúdo do vault |
| template por pasta (`9 Modelos/`) | **sem sync por padrão**: a parte canônica está no git; a pessoal depende do usuário |
| um vault para todos os projetos | **segredo**: token, senha e chave **nunca** entram no vault |

## Segredos

O vault é um arquivo markdown comum: ele não tem permissão, não tem
criptografia, e ele sai da máquina com o sync ou com o backup. Antes de
escrever qualquer nota:

- **nunca** copie `~/.claude/settings.json`, `.env` ou qualquer arquivo de
  credencial;
- **nunca** cole token, senha de banco ou chave de API;
- cole o **nome** do segredo e o **path** do dono dele, nunca o valor.

## Ver também

- [ADR-0013 — o segundo cérebro no vault do Obsidian](../adr/0013-segundo-cerebro-no-vault-do-obsidian.md)
- [`obsidian-vault`](../../.agents/skills/obsidian-vault/SKILL.md) — o processo
- [Plano de 2026-12-01](../superpowers/plans/2026-12-01-obsidian-segundo-cerebro.md)
- [`dry.md`](../../.agents/specs/conventions/dry.md) — a regra de dono do fato
