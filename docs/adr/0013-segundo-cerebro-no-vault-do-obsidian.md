# ADR-0013: O segundo cérebro vive no vault do Obsidian, fora do repo

- **Status:** Aceito
- **Data:** 2026-12-02
- **Decisores:** Equipe de arquitetura + agents especialistas
- **Specs relacionadas:** [ADR-0009](./0009-pasta-unica-de-tooling-de-ia.md) · [ADR-0010](./0010-system-design-canonico.md)
- **ADR anterior:** [0012-orcamento-de-tempo-no-banco.md](./0012-orcamento-de-tempo-no-banco.md)

## Contexto

O padrão genérico de agents de IA deste repo tem **uma** pasta de tooling de
IA (`.agents/`, [ADR-0009](./0009-pasta-unica-de-tooling-de-ia.md)) e **um**
dono para cada fato (a convenção [`dry.md`](../../.agents/specs/conventions/dry.md)).
Faltava decidir onde mora o conhecimento que **não** é do projeto: rascunho,
pergunta aberta, material externo, contexto pessoal.

O Obsidian está instalado na máquina (MEDIDO 2026-12-01: flatpak
`md.obsidian.Obsidian`, **1.15.1**), e o registro do app apontava para um
vault que **não existia no disco**:

```text
$ cat ~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json
{"vaults":{"9a278e2fbe4d78a4":{"path":"<vault>","ts":1777947809149,"open":true}}}

$ ls "<vault>"
ls: cannot access '<vault>': No such file or directory
```

> O path da máquina foi redigido no registro acima (`<vault>`): a **medida** é
> que o app apontava para uma pasta que **não existia** — o path em si não é
> informação do projeto, e nenhum arquivo versionado deste repo depende dele.

Duas medições fecham o desenho:

- **O CLI do app exige o GUI.** MEDIDO 2026-12-01:
  `flatpak run --command=sh md.obsidian.Obsidian -c '/app/obsidian-cli --help'`
  → `The CLI is unable to find Obsidian. Please make sure Obsidian is running
  and try again.` A integração do agent, portanto, é sobre **arquivos** — e
  não sobre o CLI.
- **O repo não tinha CONTRATO de Obsidian.** MEDIDO 2026-12-01:
  `git grep -l -i obsidian c130cf41 -- .agents/ docs/ AGENTS.md README.md` →
  **2 arquivos** — a skill [`graphify`](../../.agents/skills/graphify/SKILL.md) e
  o seu `references/exports.md`. O `graphify` **já exporta para um vault**
  (`--obsidian`, um arquivo por nó). O que não existia era a regra de
  **propriedade**: ninguém dizia quem é o dono do que mora num vault, e uma
  ferramenta que escreve lá e um agent que anota lá disputavam o mesmo espaço
  sem combinado. Era lacuna nomeada (regra do `AGENTS.md` §1.2).

O risco que este ADR fecha não é técnico: é **de propriedade**. Um "segundo
cérebro" que guarda fato passa a ter **dois donos** para o mesmo fato — e a
convenção `dry.md` exige uma representação só.

## Decisão

### 1. O vault fica FORA do repo; o repo guarda o CONTRATO

O **conteúdo** (as notas) vive na máquina, em
`<vault>/1 Projetos/<projeto>/`. O **contrato** (como usar, o que nunca entra,
onde está o dono de cada coisa) vive no repo:

| artefato | o que é |
|---|---|
| [`.agents/skills/obsidian-vault/SKILL.md`](../../.agents/skills/obsidian-vault/SKILL.md) | o **processo** (consultar antes de decidir, capturar depois, frontmatter) |
| [`docs/integrations/obsidian.md`](../integrations/obsidian.md) | a **receita** (o que dá e o que não dá) |
| [`docs/integrations/obsidian-setup.md`](../integrations/obsidian-setup.md) | o **setup** na máquina (app, vault, path, binding, template) |
| este ADR | a **decisão** e o preço |

### 2. A REGRA DE DONO

> **O repo é o dono do fato. O vault é o dono do rascunho, da pergunta e do
> ponteiro.**

Uma nota **aponta** para o artefato canônico (ADR, doc, issue); ela **não** o
copia. Se a nota repetir o fato, o fato tem dois donos — e a que perde é a
cópia, porque não tem dono declarado.

### 3. O path é binding de máquina, e nada versionado depende dele

O path do vault é resolvido em runtime: `$OBSIDIAN_VAULT` primeiro, senão o
registro do próprio Obsidian. **Nenhum arquivo versionado depende de um path
de máquina** — nenhum doc, gate ou script deste repo lê o path do vault; a
menção a path em arquivo versionado é **registro de medição**, nunca
instrução. É o mesmo movimento do symlink do Claude Code
([ADR-0009](./0009-pasta-unica-de-tooling-de-ia.md)).

### 4. O caminho: rascunho → fato, e o vault ausente

Dois casos resolvidos aqui, porque os dois são decisão e não detalhe de
execução:

- **Promoção.** O rascunho vira fato pelo fluxo normal do repo — ADR em
  `docs/adr/`, doc canônico ou issue — e a nota passa a **apontar** para o
  artefato (campo `origem`). A nota guarda o rastro, não a lei. O processo é o
  Passo 5 da skill `obsidian-vault`.
- **Vault ausente.** Numa máquina sem vault configurado, isso é uma **saída
  válida**, não um erro: a task segue sem o vault e a skill declara
  `vault: ausente` na saída, com o comando que mediu. Nenhum agent cria a
  pasta do app no lugar do usuário.

### 5. O que NUNCA entra no vault

- segredo, token, senha, chave de API;
- cópia de um fato que já tem dono no repo;
- dado pessoal de terceiro;
- documento gerado (o repo é o dono do artefato);
- conteúdo que uma **ferramenta** já tem por dono — o export do `graphify` é
  dono dos arquivos que ele escreve, e o agent não os reescreve.

### 6. O que já escrevia num vault: o `graphify`

O `graphify` exporta um arquivo por nó para um vault (`--obsidian
--obsidian-dir <dir>`). O contrato novo **não muda esse comportamento** — ele
declara quem é o dono de cada coisa:

| material | dono |
|---|---|
| nota escrita por um agent (decisão, pergunta, referência) | o **vault**, com o frontmatter da skill |
| arquivo gerado pelo `graphify` | o **`graphify`** — entra no vault como está, e o agent não o reescreve |
| fato do projeto | o **repo** |

### 7. Nenhum gate novo

O vault não está no repo, então **nenhum gate do CI poderia medir o
conteúdo dele**. Em vez de fabricar um gate cego (uma classe que o
[`guard-classes.md`](../../.agents/specs/conventions/guard-classes.md) reprova
por construção), o instrumento é o **frontmatter obrigatório da nota** — que a
skill exige — mais a revisão humana. O preço está declarado em **Consequências**.

## Consequências

### O que mudou

- O repo ganhou uma skill (`obsidian-vault`), um doc de integração e este
  ADR — e **nenhum** arquivo que dependa de um path de máquina, nenhum gate
  novo, nenhuma dependência.
- A máquina ganhou o vault com a estrutura por projeto
  (`<vault>/1 Projetos/<projeto>/`, com `1 Notas`, `2 Decisoes` e
  `3 Perguntas`) e os modelos na raiz do vault (`<vault>/9 Modelos/`).
- O `AGENTS.md` §3.2 indexa a skill; os 6 rodapés de versão subiram para
  `1.42.0`.

### O preço, declarado

- **Nada no CI mede o conteúdo do vault.** Uma nota pode envelhecer sem
  ninguém ver. O frontmatter obrigatório e a revisão humana são o que
  sobrou — e é menos do que um gate mediria.
- **Sem sync por padrão.** A parte canônica está no git; a pessoal depende do
  usuário (o Obsidian Sync ou um backup próprio).
- **O material do vault morre com a máquina.** Quem sai do projeto leva o
  rascunho; o que sobrevive é o **fato**, porque ele foi promovido para o
  repo. É o motivo de a promoção não ser opcional.
- **O CLI do app não serve para automação headless.** Qualquer integração que
  dependa dele vai funcionar só com o app aberto — a integração do agent é
  sobre arquivos, por isso.
- **O vault é um arquivo markdown comum.** Ele não tem permissão nem
  criptografia: segredo dentro dele vaza. Daí a proibição do §5.

### O que NÃO mudou

- A pasta única de tooling de IA (`.agents/`): o vault **não** entra no repo,
  então `check-pasta-unica` continua medindo a mesma coisa.
- A propriedade dos fatos: nada saiu do repo. O repo continua sendo o dono do
  código, da arquitetura e do processo.
- Nenhuma dependência, nenhum binário novo, nenhuma mudança em `apps/`,
  `packages/` ou `infra/`.

## Alternativas rejeitadas

- **Vault versionado dentro do repo.** Publica rascunho num repo **público**,
  duplica o dono de todo fato e cria três gates novos (`check-doc-refs`,
  `check-doc-size`, `prettier` sobre `vault/.obsidian/*.json`) sem ganho
  nenhum. Rejeitado na §2.2 do
  [plano de 2026-12-01](../superpowers/plans/2026-12-01-obsidian-segundo-cerebro.md).
- **Vault dentro do repo, ignorado pelo git.** O repo passaria a descrever
  uma pasta que **não existe num clone limpo** — e sem histórico nem backup.
  O binding de path é da máquina; o material também.
- **Servidor MCP do Obsidian.** Exige o app rodando e adiciona dependência —
  para um ganho que a leitura de arquivo já dá.
- **Plugin Dataview.** É da comunidade: dependência externa e risco de supply
  chain num repo que trata de segurança. O core plugin **Bases** (medido
  ligado: `bases: true`) cobre o caso de uso que importa.
- **Uma convenção nova no repo.** Uma convenção é uma **regra do repo**, e
  regra sem instrumento é defeito (§1.2 do `AGENTS.md`). O que este PR entrega
  é uma **skill** (processo) e uma **receita** (setup) — não uma regra nova
  que o CI teria de medir.

## Ver Também

- [`docs/integrations/obsidian.md`](../integrations/obsidian.md) — a receita.
- [`docs/integrations/obsidian-setup.md`](../integrations/obsidian-setup.md) — a receita de setup na máquina.
- [`.agents/skills/obsidian-vault/SKILL.md`](../../.agents/skills/obsidian-vault/SKILL.md) — o processo.
- [`docs/superpowers/plans/2026-12-01-obsidian-segundo-cerebro.md`](../superpowers/plans/2026-12-01-obsidian-segundo-cerebro.md) — o plano.
- [`dry.md`](../../.agents/specs/conventions/dry.md) — um fato, um dono.
- [ADR-0009](./0009-pasta-unica-de-tooling-de-ia.md) — o binding é da máquina.
