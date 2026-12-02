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

### 1. O app

O Obsidian é uma aplicação de desktop — não uma dependência do repo. Onde ele
estiver instalado, o resto do contrato é o mesmo.

```bash
flatpak info md.obsidian.Obsidian   # versão instalada
```

### 2. O vault

O vault é a pasta que o app registra. **Registrá-lo é ato do app**: abra o
Obsidian → *Open folder as vault* → escolha (ou crie) a pasta do vault. O app
escreve o registro; o registro fica em
`~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` (flatpak) ou
`~/.config/obsidian/obsidian.json` (instalação nativa), com esta forma:

```json
{ "vaults": { "<id>": { "path": "<vault>", "open": true } } }
```

Se a pasta registrada **não existir no disco**, o app abre e não acha o vault —
é um ponteiro quebrado. MEDIDO 2026-12-01 nesta máquina: o registro apontava
para uma pasta que **não existia**, e o Obsidian não tinha materializado nada.

A estrutura por projeto (as pastas são criadas na máquina; os **modelos** são
entrega da máquina, não do repo):

```bash
mkdir -p "<vault>/1 Projetos/<projeto>/"{1 Notas,2 Decisoes,3 Perguntas} "<vault>/9 Modelos"
```

```text
<vault>/
├── 1 Projetos/<projeto>/
│   ├── 0 Home.md          # o mapa do projeto (wikilinks)
│   ├── 1 Notas/           # material externo e rascunho
│   ├── 2 Decisoes/        # decisão em rascunho (o ADR é a lei)
│   └── 3 Perguntas/       # pergunta aberta
└── 9 Modelos/             # templates do Obsidian
```

### 3. O path, sem hardcode no repo

O path do vault é resolvido em runtime, nesta ordem:

1. `$OBSIDIAN_VAULT` — se estiver setado, é o path;
2. o registro do Obsidian (o vault marcado como `open`).

Para fixar o path na máquina do Claude Code:

```bash
# cria a pasta, guarda um backup, escreve em .tmp e renomeia (escrita atômica)
VAULT="<caminho-do-vault>"           # substitua pelo path real
[ -d "$VAULT" ] || { echo "vault não existe: $VAULT" >&2; exit 1; }
node -e '
const fs = require("fs"), os = require("os"), path = require("path");
const home = os.homedir();
if (!home) { console.error("HOME vazio — abortando"); process.exit(1); }
const dir = path.join(home, ".claude");
const file = path.join(dir, "settings.json");
fs.mkdirSync(dir, { recursive: true });
const cur = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
const vault = process.argv[1];
if (!vault || !fs.existsSync(vault)) { console.error("path do vault inválido: " + vault); process.exit(1); }
if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
const tmp = file + ".tmp";
fs.writeFileSync(tmp, JSON.stringify({ ...cur, env: { ...(cur.env || {}), OBSIDIAN_VAULT: vault } }, null, 2) + "\n");
fs.renameSync(tmp, file);
' "$VAULT"
```

Três cuidados desse comando, todos deliberados:

- **`~/.claude/settings.json` guarda credencial** (`ANTHROPIC_AUTH_TOKEN`,
  `GITHUB_PERSONAL_ACCESS_TOKEN`). O comando **preserva** as outras chaves, faz
  `.bak` antes de escrever e escreve em `.tmp` + `rename` — uma escrita
  truncada não apaga a credencial da sessão.
- **`HOME` vazio** aborta o comando (sem ele o alvo viraria um caminho
  relativo ao diretório atual).
- **O path é validado** antes de gravar: um placeholder colado sem substituir
  deixaria a skill resolvendo um vault inexistente.

⚠️ O `env` do `settings.json` vale a partir da **próxima sessão** do Claude
Code — reinicie a sessão depois de rodar o comando. E o arquivo **não** deve
ser lido inteiro por agent: só a chave `env.OBSIDIAN_VAULT` interessa (ver a
seção [Segredos](#segredos)).

### 4. O binding da skill (para o Claude Code descobrir)

A skill deste repo só é descoberta pelo Claude Code depois do symlink de
`.agents/skills/` → `~/.claude/skills/` (a receita completa está em
[`claude-code.md`](./claude-code.md)):

```bash
mkdir -p ~/.claude/skills
rm -rf ~/.claude/skills/obsidian-vault
ln -sfn "$PWD/.agents/skills/obsidian-vault" ~/.claude/skills/obsidian-vault
```

### 5. O template

O core plugin **Templates** (ligado por padrão) aponta para a pasta de
modelos, e o ajuste fica em `<vault>/.obsidian/templates.json`:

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
| **antes de decidir** | lê as notas do projeto (`1 Projetos/<projeto>/`) |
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
  credencial — cole o **nome** do segredo e o **path** do dono dele, nunca o
  valor;
- **nunca** cole token, senha de banco ou chave de API;
- o agent **não lê** o `settings.json` para descobrir o path: ele lê só a env
  var (ou o registro do Obsidian).

O `env` do `settings.json` é herdado por todo subprocesso do Claude Code —
por isso o `OBSIDIAN_VAULT` pode ir lá, e por isso **nada mais** deveria ir.

## Ver também

- [ADR-0013 — o segundo cérebro no vault do Obsidian](../adr/0013-segundo-cerebro-no-vault-do-obsidian.md)
- [`obsidian-vault`](../../.agents/skills/obsidian-vault/SKILL.md) — o processo
- [`claude-code.md`](./claude-code.md) — a receita do binding por symlink
- [Plano de 2026-12-01](../superpowers/plans/2026-12-01-obsidian-segundo-cerebro.md)
- [`dry.md`](../../.agents/specs/conventions/dry.md) — a regra de dono do fato
