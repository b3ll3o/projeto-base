---
name: obsidian-vault
version: 1.0
updated: 2026-12-02
description: "Uso do vault do Obsidian como segundo cérebro do projeto — o vault fica na máquina (fora do repo) e guarda rascunho, pergunta e ponteiro; o repo guarda o fato. Cobre a descoberta do path ($OBSIDIAN_VAULT ou o registro do Obsidian), o frontmatter obrigatório da nota, o que nunca entra no vault (segredo, cópia de fato canônico) e a promoção do rascunho para artefato canônico. Use quando uma decisão, uma pergunta ou um material externo deva ser registrado, ou antes de decidir algo que o projeto já tenha discutido."
---

# Skill: `obsidian-vault`

> **Quem invoca:** `documentation-specialist` (papel e anti-padrões ficam no
> agent; este arquivo é só o **processo**) e qualquer agent que vá **decidir**
> algo ou **registrar** um aprendizado.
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
[`dry.md`](../../specs/conventions/dry.md) exige uma representação só.

A decisão e o preço estão no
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

O vault **não** é o backlog, e a memória do agent **não** é o segundo cérebro.
Cada um tem o seu dono.

## Inputs necessários (do controller)

| input | sem ele |
|---|---|
| o **assunto** (palavra-chave com que a nota vai ser procurada) | sem assunto não há nota: o slug do arquivo não sai |
| o **artefato canônico** do repo (path de ADR, doc ou issue) — ou a certeza de que não existe | sem artefato, o campo `origem` fica vazio e a nota é rascunho sem dono |

## Comportamento

### Passo 1 — Descobrir o vault (path sem hardcode)

O path **nunca** está escrito num arquivo do repo — é binding de máquina.
Resolva em runtime, nesta ordem:

```bash
# 1) env var (o binding explícito da máquina)
echo "${OBSIDIAN_VAULT:-<não setada>}"

# 2) o registro do próprio Obsidian (flatpak e nativo)
cat ~/.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json 2>/dev/null \
  || cat ~/.config/obsidian/obsidian.json 2>/dev/null
```

O registro tem a forma `{"vaults":{"<id>":{"path":"<caminho>","open":true}}}`.
**Vários vaults:** use o marcado com `open`; havendo mais de um com `open` (não
acontece, mas o formato permite), pegue o de `ts` mais recente e **diga qual
escolheu**. Havendo mais de um sem `open`, pergunte — não chute.

**Se nenhum dos dois responder** (ou o path apontado não existir no disco):
o vault **não está configurado nesta máquina**. Isso **não** é erro:

1. **Não crie** a pasta do vault — o registro é do app, e o app o cria;
2. siga a task **sem** o vault, e
3. declare `vault: ausente` na saída (§Saída), com o comando que mediu.

### Passo 2 — Consultar antes de decidir

```bash
VAULT="${OBSIDIAN_VAULT:-<path do registro>}"
ls "$VAULT/1 Projetos/projeto-base/"          # o mapa do projeto
grep -ril "<assunto>" "$VAULT/1 Projetos/projeto-base/" | head -20
```

Leia o que aparecer. Se o assunto já tem resposta anotada, **não redesenhe**:
reutilize a nota e promova o que virar fato (Passo 4).

Ordem de leitura: `0 Home.md` (o mapa) → `2 Decisoes/` → `3 Perguntas/` →
`1 Notas/`.

### Passo 3 — Decidir: isto é vault ou é repo?

O teste do dono, antes de escrever qualquer coisa:

```bash
# o fato já tem dono no repo? (doc canônico, ADR, issue)
grep -ril "<assunto>" docs/ AGENTS.md README.md .agents/specs/ | head -5
```

- **achou** → o que entra no vault é o **ponteiro** (o `origem` aponta para
  aquilo), não o fato;
- **não achou** → o material é material de projeto: ele vai para o repo
  (ADR, doc, issue) e o vault guarda só o rascunho da decisão.

### Passo 4 — Escrever (ou atualizar) a nota

**Antes de criar**: procure por uma nota do mesmo assunto. Se existe,
**atualize** (`status`, `origem`, uma linha nova) — duas notas do mesmo
assunto são duas fontes.

O frontmatter é **obrigatório** e inteiro. É o instrumento que substitui o
gate que o vault não pode ter (§7):

```yaml
---
tipo: nota | decisao | pergunta
status: rascunho | viva | aberta | fechada
data: AAAA-MM-DD
origem: <path no repo, URL, ou "" se não houver>
tags: [projeto-base]
---
```

- `tipo` — `nota` (material/rascunho), `decisao` (decisão em rascunho),
  `pergunta` (pergunta aberta).
- `status` — `aberta`/`fechada` para pergunta; `rascunho`/`viva` para o resto.
- `origem` — o path **canônico** do artefato no repo. É o que impede a nota
  de virar uma segunda fonte.
- `data` — a data da nota, em ISO.

Pasta destino, por `tipo`, dentro de `1 Projetos/<projeto>/`: `nota` →
`1 Notas/`; `decisao` → `2 Decisoes/`; `pergunta` → `3 Perguntas/`.

Nome do arquivo: a data e a frase — `2026-12-01 o vault fica fora do repo.md`.
Título: a frase que **é** a nota ("o vault fica fora do repo"), não um rótulo
("nota 3").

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
  vault_path: <path> | null
  notas_lidas: [<slug das notas consultadas>]
  nota_escrita: <slug> | null
  nota_atualizada: <slug> | null
  artefato_canonico: <path no repo> | null
  pendente_no_repo: <o que precisa virar ADR/doc/issue> | null
```

`vault: ausente` é uma saída **válida** — declare-a com o comando que mediu,
não com um palpite.

## Anti-Padrões (NÃO fazer)

- ❌ **Copiar fato canônico para o vault.** Dois donos para o mesmo fato; a
  cópia perde. A nota aponta.
- ❌ **Guardar segredo.** Token, senha, chave de API e `.env` nunca entram:
  o vault é um markdown comum, sem permissão e sem criptografia, e ele vai
  para o sync/backup. Cole o **nome** do segredo e o path do dono.
- ❌ **Criar a pasta do vault no lugar do usuário.** O registro é do app.
- ❌ **Criar a segunda nota do mesmo assunto** em vez de atualizar a
  existente.
- ❌ **Usar o CLI do Obsidian.** MEDIDO 2026-12-01:
  `/app/obsidian-cli --help` → `The CLI is unable to find Obsidian. Please
  make sure Obsidian is running and try again.` — o binário existe, mas exige
  o app rodando. A automação é sobre **arquivos**.
- ❌ **Promover tudo.** O vault é rascunho; promote o que é fato do projeto.

## O que esta skill NÃO faz

- **Não mede nada.** O vault está fora do repo, então nenhum gate do CI pode
  medir o conteúdo dele — o preço está declarado no ADR-0013. O instrumento é
  o frontmatter e a revisão humana.
- **Não sincroniza.** O sync do Obsidian é do usuário; a parte canônica está no
  git do repo.

## Cross-references

- [ADR-0013](../../../docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md) — a decisão e o preço.
- [`docs/integrations/obsidian.md`](../../../docs/integrations/obsidian.md) — o setup e o binding.
- [`dry.md`](../../specs/conventions/dry.md) — um fato, um dono.
- [`retrospective-capture`](../../specs/conventions/retrospective-capture.md) — a memória do agent (dono diferente).

---

**Arquivo:** `.agents/skills/obsidian-vault/SKILL.md`
**Tipo:** Skill de processo — o vault do Obsidian como segundo cérebro
**Dono:** [`documentation-specialist`](../../agents/documentation-specialist.md)
