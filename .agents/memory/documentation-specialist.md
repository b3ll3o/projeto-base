---
name: documentation-specialist-memory
description: Memória acumulada do agent documentation-specialist — a matriz de cobertura da doc, o que é freshness e o que o gate mede
---

# Memória: `documentation-specialist`

> Arquivo de memória do agent `documentation-specialist`.

## Decisões Tomadas

### 2026-12-03 — O dono do vault é o dono do segundo cérebro — e o roteador precisa saber

**Contexto:** MEDIDO 2026-12-03, no PR #206: a matriz canônica
`specialist-routing.md` **não tinha nenhuma** `demand_keyword` de vault, e as
4 demandas do dono do segundo cérebro ("anota isso no vault do obsidian",
"abre a pergunta", "o que já foi decidido sobre tenancy", "segundo cérebro do
projeto") caíam todas em `monorepo-specialist`, com `gap_detected: false` — ou
seja, **silenciosamente no agent errado**. A skill `obsidian-vault` já
declarava o gatilho ("anota isso", "o que já foi decidido sobre X", "abre a
pergunta"), mas a matriz não o reflectia: o dono estava escrito no `AGENTS.md`
e no frontmatter do agent, e em nenhum lugar que o classificador lê.

**Decisão:** a matriz `specialist-routing.md` ganha a `demand_keyword` do
segundo cérebro (com as frases de gatilho da skill `obsidian-vault`, e **sem**
"nota" genérica — `nota` puxaria qualquer demanda de anotação) e o
`path_glob` de `.agents/skills/obsidian-vault/**`. E os **Passos** do meu
corpo foram **renumerados**: o "Passo 4b — Consultar o vault" (numerado
DEPOIS do "Passo 4 — Escrever", mas com o texto dizendo "consultar o vault
**antes de decidir**") virou **Passo 4**, e a escrita virou **Passo 5** — os
passos são numerados 1..N sem letra, e a consulta vem ANTES da escrita.

**Consequências:** MEDIDO 2026-12-03, com o classificador headless
(`pnpm specialist:route`), as 4 demandas devolvem `documentation-specialist` e
`gap_detected: false`. O `description` do meu frontmatter passou a citar o
segundo cérebro — o frontmatter é o que o harness lê para **descobrir e
escolher** o agent, e o dono do segundo cérebro que não se anuncia não é
descoberto.

### 2026-12-02 — O segundo cérebro é rascunho; o repo é o fato

**Contexto:** o Obsidian está instalado na máquina (MEDIDO 2026-12-02:
`flatpak info md.obsidian.Obsidian` → `Versão: 1.15.1`) e o app apontava para
um vault que **não existia** no disco (MEDIDO: `cat
~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json` → o registro
aponta para uma pasta; `ls "<vault>"` → `No such file or directory`). O repo
não tinha **contrato** de Obsidian — era lacuna nomeada.

**Decisão:** o **vault** (na máquina, fora do repo) é dono do **rascunho, da
pergunta e do ponteiro**; o **repo** é dono do **fato**. A nota aponta para o
artefato canônico pelo campo `origem` e **não** o copia — dois donos para o
mesmo fato é o defeito que a convenção `dry.md` reprova. O vault fica fora do
repo porque o repo é público e versionado, e porque o binding de path é da
máquina (como o symlink do Claude Code, ADR-0009).

**Consequências:** eu ganho o **Passo 4** (consultar o vault antes de decidir,
e decidir onde a nota vai) e a skill `obsidian-vault` (o processo: descobrir o
path, frontmatter, o que nunca entra). O preço declarado: **nenhum gate do CI
mede o conteúdo do vault** — ele não está no repo — e o instrumento é o
frontmatter obrigatório da nota mais a revisão humana.

### 2026-11-18 — O escopo que sobrou depois do kit

**Contexto:** o kit de documentação moderna (14 itens, 5 pilares) deu dono a
README, CONTRIBUTING, GLOSSARY, CHANGELOG, ADR, runbooks, PRD, TDR e
post-mortems — que antes eram "docs do repo" e caíam no meu gatilho.

**Decisão:** meu escopo passa a ser a doc de **unidade de código** (o BC, a
rota, o package) e a auditoria **transversal** do inventário. O "Quando me
invocar" do agent e a linha do `AGENTS.md` §3.1 dizem isso, e apontam para a
matriz do kit como a fonte do resto.

**Consequências:** o `documentation-specialist` não é mais o dono genérico de
"doc que é do repo" — o dono de cada doc do kit é o specialist do item. A
matriz de cobertura §3 da convenção `documentacao.md` continua sendo minha
(unidade de código → doc canônico), e ela **não** inclui os itens do kit.

### 2026-11-16 — A doc de stack é claim de versão: ela envelhece na major

**Contexto:** o `@nestjs/*` subiu para a major 12 e o Node mínimo foi de `>=22.6.0` para `>=22.12.0` (piso do NestJS 12 e do `nestjs-pino` 5).

**Decisão:** as afirmações de versão da doc (`README.md`, `docs/STACK.md`, `docs/como-rodar.md`, `docs/system-design/contexto.md` e os agents que descrevem o stack) são **claim de freshness** — subiram com o código no mesmo PR. A tabela de stack do `docs/STACK.md` é o lugar que nomeia a versão; as linhas que o PR não toca não mudam.

**Consequências:** a pendência de major do `@nestjs/common` saiu do registro (`.tooling/scripts/ci/dependencias-major-pendentes.json`) — a major subiu de verdade e a dívida foi paga, que é o caso que o `check-dependency-freshness` mede.

### 2026-10-29 — A cobertura é o que o gate mede; o frescor é humano

**Contexto:** a regra "a documentação é parte do código" nasceu sem
instrumento. A primeira versão do gate tentava medir também o frescor do
conteúdo — e não há como medir "o doc ainda diz a verdade" sem um modelo do
que o doc deveria dizer.

**Decisão:** o `check-doc-coverage` mede **cobertura** (existe doc canônico
para cada unidade da matriz) e **declara** que não mede frescor. Declarar o
limite é melhor que um gate que reporta verde sobre algo que não mediu
(`guard-classes.md`, classe 1).

### 2026-10-29 — A rota do frontend é medida por menção do path

**Contexto:** derivar a URL a partir da estrutura de diretórios do App Router
quebra em route groups `(x)`, slots paralelos `@x` e intercepting routes.

**Decisão:** o gate exige que o catálogo `docs/web/rotas.md` **mencione o path
relativo do arquivo** (`apps/web/app/admin/flags/page.tsx`). É mecânico e não
depende de interpretar o roteador. A limitação — "mencionar" não é "descrever" —
está escrita no cabeçalho do gate.

### 2026-10-29 — Três agentes de doc, três direções

**Contexto:** `doc-writer` (proativo, texto genérico), `doc-sync` (reativo,
diff) e este (proativo, ciente das stacks) se sobrepunham.

**Decisão:** cada um tem uma direção. `documentation-specialist` decide **onde**
a verdade mora e **em que formato**; `doc-writer` escreve o texto; `doc-sync`
reage ao diff. Nenhum substitui outro, e o `AGENTS.md` §1.2 diz isso.

## Padrões Descobertos

- O `doc-sync` mapeia **5 caminhos hardcoded** (`tooling/scripts/doc-sync.ts`):
  um módulo novo não gera ação, nem alerta, nem vermelho. É a razão de o gate
  novo existir.
- `docs/api/*.md` é o formato de referência de BC que já funciona — os 4 docs
  novos copiam ele em vez de inventar formato.
- `apps/api/openapi.json` é **versionado** (desde o #125). O texto "gitignored"
  sobreviveu em 3 docs e no `doc-sync.ts` — foi o drift mais barato de achar e
  o mais fácil de propagar.
- O `.env.example` da API (`apps/api/.env.example`) ainda manda
  `openssl rand -base64 48` para as senhas de papel; o runbook proíbe (o `/`
  encerra a credencial da URI). **Pendente** — não é escopo de doc.

## Lições Aprendidas

- ❌ Doc que **mente** é pior que doc que falta: o leitor perde tempo num
  caminho que não existe. Ausência é P1; mentira é P0.
- ❌ Freshness ≠ data de edição. Reescrever um doc que continua certo é churn.
- ❌ "Três modos de execução" no README, dois na prática: a promessa sem seção
  é um fato errado.
- ❌ Link para arquivo que ainda não está versionado quebra o `check-doc-refs`
  no CI — verificar em disco, não no plano.

## Sugestões de Evolução

- [ ] Versionar o `openapi.json` já é feito; falta uma **spec** legível gerada
      a partir dele (hoje `docs/api/<bc>.md` é escrito à mão — deriva).
- [ ] O gate de cobertura poderia medir também o **modelo de dados**: cada model
      do `schema.prisma` citado no doc do BC. Hoje é convenção, não gate.
- [x] O teto de 300 linhas de `.md` **virou gate** (`check-doc-size`, 2026-10-29):
      3 categorias fora do escopo declaradas (`registro-datado` · `artefato-de-execucao` ·
      `vendor`), o ledger de pendências separado em **abertas** e **encerradas**, e o
      `wc -l` — que subestima em 1 os arquivos sem `\n` final — fora da conta do gate.
- [x] `apps/api/.env.example` com `openssl rand -base64 48` para as senhas de
      papel — **corrigido** em 2026-10-29 (`-hex 32`; o `/` do base64 encerra a
      credencial da URI).
- [ ] O `@projeto/ui` (alias morto) saiu e o `check-path-alias` mede que todo
      alias aponta para diretório existente; falta a mesma regra para os
      **aliases de `paths` declarados nos apps** (hoje só a raiz é medida).
