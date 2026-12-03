# Setup do Obsidian — a receita na máquina

> **Apêndice de** [`obsidian.md`](./obsidian.md) (§Setup). A **decisão** e o
> **preço** estão no
> [ADR-0013](../../adr/0013-segundo-cerebro-no-vault-do-obsidian.md); o
> **processo** do agent está na skill
> [`obsidian-vault`](../../.agents/skills/obsidian-vault/SKILL.md).
>
> ⚠️ **Tudo aqui é binding de MÁQUINA.** Nenhum path deste arquivo é lido de
> um arquivo versionado — os paths são substituídos antes de rodar, e o repo
> guarda só o **contrato**.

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
{ "vaults": { "<id>": { "path": "<vault>", "ts": 1777947809149, "open": true } } }
```

O `ts` é o epoch de abertura — e é ele que desempata quando há mais de um
vault no registro (a skill usa o `open` + o `ts` mais recente).

Se a pasta registrada **não existir no disco**, o app abre e não acha o vault —
é um ponteiro quebrado. MEDIDO 2026-12-01 nesta máquina: o registro apontava
para uma pasta que **não existia**, e o Obsidian não tinha materializado nada.

A estrutura por projeto (as pastas são criadas na máquina; os **modelos** são
entrega da máquina, não do repo):

```bash
# A raiz do vault NÃO é criada aqui: quem cria é o app (passo 1).
# O guard abaixo aborta se a pasta registrada não existir — sem ele o
# `mkdir -p` produziria um vault que o Obsidian não conhece.
VAULT="<caminho-do-vault>"
[ -d "$VAULT" ] || { echo "vault não existe: registre-o no Obsidian primeiro" >&2; exit 1; }
PROJETO="<projeto>"                 # o nome do repositório
mkdir -p "$VAULT/1 Projetos/$PROJETO/1 Notas" \
         "$VAULT/1 Projetos/$PROJETO/2 Decisoes" \
         "$VAULT/1 Projetos/$PROJETO/3 Perguntas" \
         "$VAULT/9 Modelos"
```

> ⚠️ **Brace expansion com espaço não funciona.** A forma
> `"{1 Notas,2 Decisoes,3 Perguntas}"` **não** expande: o shell trata o
> `{...}` como texto literal porque o espaço dentro do item quebra o
> item. MEDIDO 2026-12-02: o comando criado as pastas
> `{1 Notas,2 Decisoes,3 Perguntas}` (uma só, com o nome inteiro) e
> `1 Notas,2`, `Decisoes,3`, `Perguntas}` — três pastas órfãs. Cada
> `mkdir` recebe **um** caminho.

```text
<vault>/
├── 1 Projetos/<projeto>/
│   ├── 0 Home.md          # o mapa do projeto (wikilinks)
│   ├── 1 Notas/           # material externo e rascunho
│   ├── 2 Decisoes/        # decisão em rascunho (o ADR é a lei)
│   └── 3 Perguntas/       # pergunta aberta
└── 9 Modelos/             # templates do Obsidian
```

⚠️ **O `mkdir` cria as pastas, não o conteúdo.** `0 Home.md` (o mapa que a
skill lê primeiro) e os dois templates (`Nota.md`, `Decisao.md`) são
**conteúdo**, e o conteúdo é do agent — não do repo. A skill `obsidian-vault`
 Passo 4 é quem escreve a nota, e o frontmatter do template está lá:

```yaml
---
tipo: nota
status: rascunho
data: 2026-12-03
origem: docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md
tags: [projeto-base]
---
```

Os **enums** de `tipo` (`nota` · `decisao` · `pergunta` · `moc`) e de `status`
(`rascunho` · `viva` · `aberta` · `fechada`), a pasta destino de cada `tipo` e
o nome do arquivo estão em
[`references/frontmatter-da-nota.md`](../../.agents/skills/obsidian-vault/references/frontmatter-da-nota.md)
— a referência canônica. Os 5 campos estão **sempre** presentes; o `origem`
leva o path canônico **ou** `""` quando não há artefato.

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
// HOME vazio ou RELATIVO aborta: o alvo viraria um caminho relativo ao cwd,
// e um HOME ausente cai no passwd — que é outro path, não o do usuário.
if (!home || !path.isAbsolute(home)) { console.error("HOME inválido — abortando"); process.exit(1); }
const dir = path.join(home, ".claude");
const file = path.join(dir, "settings.json");
const vault = process.argv[1];
// O path é validado ANTES de criar qualquer pasta: um path inválido não
// deixa `~/.claude` recém-criado para trás.
if (!vault || !path.isAbsolute(vault) || !fs.existsSync(vault)) {
  console.error("path do vault inválido: " + vault); process.exit(1);
}
fs.mkdirSync(dir, { recursive: true });
// O parse nunca ecoa o arquivo: um settings.json corrompido aborta SEM
// imprimir a linha que contém o token.
let cur = {};
if (fs.existsSync(file)) {
  try { cur = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { console.error("settings.json ilegível (JSON inválido) — abortando"); process.exit(1); }
}
// O backup é COM TIMESTAMP e rotacionado: um .bak fixo seria sobrescrito na
// 2ª rodada, sumindo com o estado original — que é o que tem a credencial.
// A rotação guarda os 2 MAIS RECENTES: o `.sort().reverse()` deixa a lista em
// ordem DECRESCENTE (o mais novo primeiro), e o slice tem que apagar do
// FINAL — apagar do começo apagaria os novos e preservaria o mais antigo
// para sempre (MEDIDO 2026-12-03).
const stamp = Date.now();
const baks = fs.readdirSync(dir)
  .filter((f) => /^settings\.json\.\d+\.bak$/.test(f))
  .sort()
  .reverse();
if (fs.existsSync(file)) {
  const bak = file + "." + stamp + ".bak";
  fs.copyFileSync(file, bak);
  fs.chmodSync(bak, 0o600);
  for (const old of baks.slice(2)) {
    fs.unlinkSync(path.join(dir, old));
  }
}
const tmp = file + ".tmp";
// O modo é 0600 SEMPRE: o arquivo original pode estar 0644 (o umask do
// processo), e uma cópia de credencial legível por terceiros é uma cópia
// vazada. O `chmod` do .tmp antes do `rename` garante o modo no destino.
const mode = 0o600;
fs.writeFileSync(tmp, JSON.stringify({ ...cur, env: { ...(cur.env || {}), OBSIDIAN_VAULT: vault } }, null, 2) + "\n", { mode });
fs.chmodSync(tmp, mode);
fs.renameSync(tmp, file);
' "$VAULT"
```

Cinco cuidados desse comando, todos deliberados:

- **`~/.claude/settings.json` guarda credencial** (`ANTHROPIC_AUTH_TOKEN`,
  `GITHUB_PERSONAL_ACCESS_TOKEN`). O comando **preserva** as outras chaves, faz
  backup antes de escrever e escreve em `.tmp` + `rename` — uma escrita
  truncada não apaga a credencial da sessão.
- **O parse não ecoa o arquivo.** Um `settings.json` corrompido aborta com
  mensagem própria; o `SyntaxError` do Node imprimiria a linha do arquivo no
  stderr — e essa linha é a que tem o token.
- **O backup é rotacionado** (`settings.json.<epoch>.bak`, os 2 mais
  recentes): um `.bak` fixo seria sobrescrito na segunda execução, e o estado
  original — o que tem a credencial — sumiria do disco.
- **O modo do arquivo é `0600` sempre**: o `.tmp` nasce com o umask do
  processo, e o `rename` trocaria um `600` por um `664`. O arquivo original
  pode estar `0644` — e uma cópia de credencial legível por terceiros é uma
  cópia vazada; o `chmod` do `.tmp` antes do `rename` garante o modo no
  destino (MEDIDO 2026-12-03: o `settings.json` desta máquina está `0644`).
- **`HOME` vazio ou relativo** aborta o comando (sem ele o alvo viraria um
  caminho relativo ao diretório atual); **`HOME` ausente** cai no passwd, que
  é outro path, não o do usuário.

⚠️ O `env` do `settings.json` vale a partir da **próxima sessão** do Claude
Code — reinicie a sessão depois de rodar o comando. E o arquivo **não** deve
ser lido inteiro por agent: só a chave `env.OBSIDIAN_VAULT` interessa (ver a
seção [Segredos](#segredos)).

### 4. O binding da skill (para o Claude Code descobrir)

A skill deste repo só é descoberta pelo Claude Code depois do symlink de
`.agents/skills/` → `~/.claude/skills/`. A receita **canônica** — symlink de
**todas** as skills, de todos os agents e dos hooks — está em
[`claude-code.md`](./claude-code.md) e é o único lugar que deve ser editado;
este doc mostra só o caso desta skill:

```bash
# rode na RAIZ do repo — o symlink aponta para o caminho relativo ao cwd
mkdir -p ~/.claude/skills
rm -rf ~/.claude/skills/obsidian-vault
ln -sfn "$PWD/.agents/skills/obsidian-vault" ~/.claude/skills/obsidian-vault
```

> ⚠️ O `rm -rf` antes do `ln -sfn` não é decoração: `ln -sfn` sobre um
> diretório **real** cria o link dentro dele. E `$PWD` exige que o comando
> rode **na raiz do repo** — o symlink guarda o caminho absoluto de onde foi
> criado.

**Conferência** (o symlink não é o mesmo que a skill existir):

```bash
ls -l ~/.claude/skills/obsidian-vault    # → link para .agents/skills/obsidian-vault
```

### 5. O template

O core plugin **Templates** (ligado por padrão) aponta para a pasta de
modelos, e o ajuste fica em `<vault>/.obsidian/templates.json`:

```json
{ "folder": "9 Modelos" }
```

---

**Ver também:** [`obsidian.md`](./obsidian.md) — o índice da integração ·
[ADR-0013](../../adr/0013-segundo-cerebro-no-vault-do-obsidian.md) — a decisão e o preço.

---

**Mantido por:** projeto-base contributors