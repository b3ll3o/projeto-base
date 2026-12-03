---
name: obsidian-vault
version: 1.0
updated: 2026-12-02
description: "Uso do vault do Obsidian como segundo cérebro do projeto — o vault fica na máquina (fora do repo) e guarda rascunho, pergunta e ponteiro; o repo guarda o fato. Cobre a descoberta do path ($OBSIDIAN_VAULT ou o registro do Obsidian), o frontmatter obrigatório da nota, o que nunca entra no vault (segredo, cópia de fato canônico) e a promoção do rascunho para artefato canônico. Use quando uma decisão, uma pergunta ou um material externo deva ser registrado, ou antes de decidir algo que o projeto já tenha discutido."
---

# Skill: `obsidian-vault`

> **Quem invoca:** `documentation-specialist` (papel e anti-padrões ficam no
> agent; este arquivo é só o **processo**). Outro agent que precise do vault
> **despacha** o `documentation-specialist` via a skill
> [`agents:coordinate`](../../skills/agents-coordinate/SKILL.md) — o Passo 4
> dele é interno à procedure dele, e ninguém executa o passo de outro agent.
>
> **Quando invocar:** (a) **antes** de planejar ou decidir, para ler o que o
> projeto já discutiu; (b) **depois** de uma decisão, para registrar o
> rascunho, a pergunta ou o material externo; (c) quando o pedido for "anota
> isso", "o que já foi decidido sobre X", "abre a pergunta".

## Papel

O vault é a camada de **rascunho, pergunta e ponteiro**. A regra inteira cabe
numa linha:

> **O repo é o dono do fato. O vault é o dono do rascunho, da pergunta e do
> ponteiro.**

Uma nota **aponta** para o artefato canônico; ela **não** o copia. Se ela
copiar, o mesmo fato passa a ter dois donos — e a convenção
[`dry.md`](../../specs/conventions/dry.md) exige uma representação só. A
decisão e o preço estão no
[ADR-0013](../../../docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md); a
receita de setup, em
[`docs/integrations/obsidian.md`](../../../docs/integrations/obsidian.md).

## Quando NÃO usar

- **O material é um fato do projeto** (arquitetura, contrato, comando, número):
  ele vai para o repo — ADR, doc canônico ou issue.
- **O material é um aprendizado do harness** (falha de agent, gate, processo):
  ele vai para a memória do agent (`.agents/memory/`).
- **O material é uma tarefa a fazer**: ela vai para o `task-manager` ou para
  uma issue, não para o vault.
- **O material é um arquivo gerado por ferramenta** (o export `--obsidian` do
  `graphify`): ele já está no vault e a ferramenta é a **dona** dos arquivos
  que ela escreve — o agent não os reescreve.

O vault **não** é o backlog, e a memória do agent **não** é o segundo cérebro.
Cada um tem o seu dono.

## Inputs necessários (do controller)

| input | sem ele |
|---|---|
| o **assunto** (palavra-chave com que a nota vai ser procurada) | sem assunto não há nota: o slug do arquivo não sai |
| o **artefato canônico** do repo (path de ADR, doc ou issue) — ou a certeza de que não existe | sem artefato, o `origem` vai como `""` (string vazia) e a nota é rascunho sem dono |

## Comportamento

### Passo 1 — Descobrir o vault (path sem hardcode)

O path **nunca** está escrito num arquivo do repo — é binding de máquina.
Resolva em runtime, nesta ordem: a **env var** primeiro, o **registro** como
fallback. O script abaixo já resolve os dois — ler só o registro ignora a env
var, e a env var é o binding explícito da máquina.

```bash
REG=$(cat ~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json 2>/dev/null \
      || cat ~/.config/obsidian/obsidian.json 2>/dev/null)
# `2>/dev/null` no python: sem registro, o JSONDecodeError é um traceback
# que polui a tela — e o caso "vault ausente" é uma SAÍDA VÁLIDA.
FALLBACK=$(printf '%s' "$REG" | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
v = [x for x in d.get('vaults', {}).values() if x.get('open')]
print(sorted(v, key=lambda x: x.get('ts', 0))[-1]['path'] if v else '')
" 2>/dev/null)
# env var primeiro, registro como fallback — UMA atribuição só.
VAULT="${OBSIDIAN_VAULT:-$FALLBACK}"
[ -n "$VAULT" ] && [ -d "$VAULT" ] && echo "vault: $VAULT" || echo "vault: ausente"
```

O registro tem a forma
`{"vaults":{"<id>":{"path":"<caminho>","open":true,"ts":<epoch>}}}`.

> O comando usa `python3` e **não** `jq`: MEDIDO 2026-12-02 nesta máquina,
> `which jq` → nada. O script acima é o que extrai o path — rodar o `cat` do
> registro e copiar o path à mão é o erro que a skill quer evitar.

> ⚠️ **O que o comando imprime é uma LINHA DECORADA** (`vault: <path>`), e
> ela **não** serve para o Passo 2: o Passo 2 usa a **variável** `$VAULT`.

**Vários vaults:** use o marcado com `open`; havendo mais de um com `open` (não
acontece, mas o formato permite), pegue o de `ts` mais recente e **diga qual
escolheu**. Havendo mais de um sem `open`, pergunte — não chute.

**Se nenhum dos dois responder** (ou o path apontado não existir no disco):
o vault **não está configurado nesta máquina**. Isso **não** é erro:

1. **Não crie** a pasta do vault — o registro é do app, e o app o cria;
2. siga a task **sem** o vault, e
3. declare `vault: ausente` na saída (§Saída), com o comando que mediu.

### Passo 2 — Consultar antes de decidir

⚠️ **O Passo 2 roda no MESMO shell do Passo 1.** O `$VAULT` que o Passo 1
resolveu (env var ou registro) é a **variável** que este passo consome — não
a linha decorada `vault: <path>` que o Passo 1 imprime. Rodar o Passo 2 num
shell novo deixa `$VAULT` vazio: o `[ -d "$PASTA" ]` abaixo aborta com
"projeto ausente" — erro **falso**, o vault existe.

```bash
# <assunto> é a PALAVRA-CHAVE do pedido — substitua antes de rodar
ASSUNTO="<assunto>"
# <projeto> é o NOME DO REPOSITÓRIO (o repo é "projeto-base")
PROJETO="<projeto>"
[ -n "$VAULT" ] || { echo "VAULT vazio — rode o Passo 1 no MESMO shell" >&2; exit 1; }
[ -n "$ASSUNTO" ] || { echo "assunto vazio — o grep casaria com TUDO" >&2; exit 1; }
PASTA="$VAULT/1 Projetos/$PROJETO"
[ -d "$PASTA" ] || { echo "projeto ausente no vault: $PASTA" >&2; exit 1; }
ls "$PASTA"                        # o mapa do projeto
grep -ril "$ASSUNTO" "$PASTA" | head -20
```

`<assunto>` e `<projeto>` são **substituições obrigatórias**: rodados como
estão, o `grep` casa com o literal e devolve nada — e um agent que lê "nada
encontrado" como "não existe nada anotado" fecha a busca errado.

⚠️ **Dois guards, porque são dois erros diferentes.** `ASSUNTO` vazio faz o
`grep` casar com **todo** arquivo da pasta do projeto no vault — MEDIDO
2026-12-03: `grep -ril "" "$OBSIDIAN_VAULT/1 Projetos/projeto-base" | wc -l`
→ **6** — e o Passo 3 conclui "achou → é ponteiro" sem base. E uma
**pasta** que não existe devolve **vazio** com exit **0** — indistinguível
de "não há nada anotado". Os guards acima abortam antes.

Leia o que aparecer. Se o assunto já tem resposta anotada, **não redesenhe**:
reutilize a nota e promova o que virar fato (Passo 4).

Ordem de leitura: `0 Home.md` (o mapa) → `2 Decisoes/` → `3 Perguntas/` →
`1 Notas/`.

### Passo 3 — Decidir: isto é vault ou é repo?

O teste do dono, antes de escrever qualquer coisa:

```bash
# rode na RAIZ do repo — os paths abaixo são relativos a ela
cd "$(git rev-parse --show-toplevel)"
grep -ril "$ASSUNTO" docs/ AGENTS.md README.md .agents/specs/ | head -5
gh issue list --search "$ASSUNTO" --state all --limit 5
```

- **achou** → o que entra no vault é o **ponteiro** (o `origem` aponta para
  aquilo), não o fato;
- **não achou** → o material é material de projeto: ele vai para o repo
  (ADR, doc, issue) e o vault guarda só o rascunho da decisão.

### Passo 4 — Escrever (ou atualizar) a nota

**Antes de criar**: procure por uma nota do mesmo assunto. Se existe,
**atualize** (`status`, `origem`, uma linha nova) — duas notas do mesmo
assunto são duas fontes.

O frontmatter é **obrigatório** — é o instrumento que substitui o gate que o
vault não pode ter (§7). Os 5 campos, os enums de `tipo` e `status`, a pasta
destino por `tipo`, o nome do arquivo e uma **instância concreta** estão em
[`references/frontmatter-da-nota.md`](./references/frontmatter-da-nota.md).

**Regra única do `origem`:** os 5 campos estão **sempre** presentes; o
`origem` leva o path canônico do artefato **ou** `""` quando não há artefato
canônico — nunca ausente, nunca "opcional".

**Escreva em `.tmp`, cheque, e só então renomeie** — a checagem de segredo
precisa de um arquivo que **existe**:

```bash
# O .tmp fica FORA do vault: o vault é sincronizado e backupeado, e um
# arquivo com segredo dentro dele fica exposto na pasta syncada.
NOTA_FINAL="<caminho da nota>.md"
NOTA=$(mktemp)
# ... escreva a nota em "$NOTA" ...

# O padrão mora em references/padrao-de-secret.md (dono único do regex) —
# extraia-o de lá, e ABORTE se a extração vier vazia: `grep -qE ""` casa
# QUALQUER linha e reprovaria toda nota. Rode na RAIZ do repo (o REF é
# relativo a ela).
REF=".agents/skills/obsidian-vault/references/padrao-de-secret.md"
PADRAO=$(sed -n "s/^PADRAO='\(.*\)'$/\1/p" "$REF")
[ -n "$PADRAO" ] || { echo "PADRAO vazio — não mova" >&2; rm -f "$NOTA"; exit 1; }

# `grep -q` NÃO imprime a linha: com `grep -n` o segredo aparece no stdout
# do agent — e o guard é justamente contra o segredo na tela.
# `grep` devolve 0 (achou), 1 (não achou) e 2 (ERRO: regex inválida, arquivo
# ilegível) — os três precisam de ramos distintos, senão o erro vira
# "não achou" e o `mv` roda sem checagem.
grep -qE "$PADRAO" "$NOTA"; rc=$?
case "$rc" in
  0) echo "SEGREDO na nota — não mova" >&2; rm -f "$NOTA"; exit 1 ;;
  1) : ;;                    # limpo: pode mover
  *) echo "ERRO na checagem (grep exit $rc) — não mova" >&2; rm -f "$NOTA"; exit 1 ;;
esac
mv "$NOTA" "$NOTA_FINAL"
```

O `PADRAO` (o padrão de secret) está em
[`references/padrao-de-secret.md`](./references/padrao-de-secret.md) — o
regex que pega os formatos de token conhecidos **sem** o falso-positivo de
`task-`, e a semântica dos **três** códigos de saída do `grep` (0 achou / 1
não achou / 2 erro) — o `case` acima é o que impede o erro de virar "não
achou" e o `mv` de rodar sem checagem.

A checagem é um **piso**, não um detector completo — a regra é "nunca o
valor", e ela pega o óbvio. E **não leia** `~/.claude/settings.json` (nem
`.env`) para achar um path: só a env var `OBSIDIAN_VAULT` interessa.

### Passo 5 — Promover o que virar fato

1. O artefato canônico entra no repo pelo fluxo normal (ADR em `docs/adr/`,
   doc canônico ou issue).
2. A nota aponta para ele pelo `origem`.
3. A pergunta respondida vira `status: fechada` com uma linha dizendo onde a
   resposta mora.

A nota guarda o **rastro**, não a lei.

## Saída

```yaml
result:
  vault: presente | ausente
  notas_lidas: [<slug das notas consultadas>]
  nota_escrita: <slug> | null
  nota_atualizada: <slug> | null
  artefato_canonico: <path no repo> | null
  pendente_no_repo: <o que precisa virar ADR/doc/issue> | null
```

`vault: ausente` é uma saída **válida** — declare-a com o comando que mediu,
não com um palpite.

⚠️ **O path do vault não faz parte do contrato de saída.** Ele é path de
MÁQUINA: em uma saída que vai para arquivo versionado (PR, issue, relatório),
declare só `vault: presente` — o repo proíbe path de máquina em arquivo
versionado. O path fica no output de terminal, onde é útil.

## Anti-Padrões (NÃO fazer)

- ❌ **Copiar fato canônico para o vault.** Dois donos para o mesmo fato; a
  cópia perde. A nota aponta.
- ❌ **Guardar segredo.** Token, senha, chave de API e `.env` nunca entram:
  o vault é um markdown comum, sem permissão e sem criptografia, e ele vai
  para o sync/backup. Cole o **nome** do segredo e o path do dono, e rode a
  checagem do Passo 4 antes de gravar.
- ❌ **Criar a raiz do vault no lugar do usuário.** O registro é do app — e
  criar a raiz na mão produz um vault que o app não conhece. A subpasta de
  destino, essa sim, pode ser criada.
- ❌ **Criar a segunda nota do mesmo assunto** em vez de atualizar a
  existente.
- ❌ **Usar o CLI do Obsidian.** MEDIDO 2026-12-01:
  `flatpak run --command=sh md.obsidian.Obsidian -c '/app/obsidian-cli --help'`
  → `The CLI is unable to find Obsidian. Please make sure Obsidian is
  running and try again.` — o binário existe, mas exige o app rodando, e
  `/app/obsidian-cli` **não existe no host** (é o path do sandbox flatpak;
  rodado direto dá `exit 127`). A automação é sobre **arquivos**.
- ❌ **Promover tudo.** O vault é rascunho; promote o que é fato do projeto.

## O que esta skill NÃO faz

- **Não mede nada.** O vault está fora do repo, então nenhum gate do CI pode
  medir o conteúdo dele — o preço está declarado no ADR-0013. O instrumento é
  o frontmatter e a revisão humana.
- **Não sincroniza.** O sync do Obsidian é do usuário; a parte canônica está no
  git do repo.

## Cross-references

- [ADR-0013](../../../docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md) — a decisão e o preço.
- [`docs/integrations/obsidian.md`](../../../docs/integrations/obsidian.md) — o índice da integração.
- [`docs/integrations/obsidian-setup.md`](../../../docs/integrations/obsidian-setup.md) — o setup e o binding na máquina.
- [`references/padrao-de-secret.md`](./references/padrao-de-secret.md) — o regex da checagem de segredo.
- [`references/frontmatter-da-nota.md`](./references/frontmatter-da-nota.md) — os 5 campos, os enums e a pasta destino.
- [`dry.md`](../../specs/conventions/dry.md) — um fato, um dono.
- [`retrospective-capture`](../../specs/conventions/retrospective-capture.md) — a memória do agent (dono diferente).

---

**Arquivo:** `.agents/skills/obsidian-vault/SKILL.md`
**Tipo:** Skill de processo — o vault do Obsidian como segundo cérebro
**Dono:** [`documentation-specialist`](../../agents/documentation-specialist.md)
