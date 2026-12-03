# O frontmatter da nota

> **Por que este arquivo existe.** O frontmatter da nota é o **instrumento**
> que substitui o gate que o vault não pode ter (o vault está fora do repo —
> ver o [ADR-0013](../../../../docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md)
> §7). Ele mora aqui, e o Passo 4 da skill
> [`obsidian-vault`](../SKILL.md) o linka.

## A instância

O frontmatter é **obrigatório** e **inteiro** — os 5 campos, sempre:

```yaml
---
tipo: nota
status: rascunho
data: 2026-12-02
origem: docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md
tags: [projeto-base]
---
```

Sem artefato canônico, o `origem` vai como string vazia — o **campo continua
presente**:

```yaml
origem: ""
```

## Os campos

| Campo | Valores | O que é |
|---|---|---|
| `tipo` | `nota` · `decisao` · `pergunta` · `moc` | o **tipo** do material |
| `status` | `rascunho` · `viva` · `aberta` · `fechada` | o **estado** |
| `data` | ISO (`AAAA-MM-DD`) | a data da nota |
| `origem` | path canônico no repo, URL, ou `""` | o **artefato** que a nota aponta |
| `tags` | lista | as tags do Obsidian |

- `nota` — material externo e rascunho. `decisao` — decisão em rascunho (o ADR
  é a lei). `pergunta` — pergunta aberta. `moc` — o mapa do projeto
  (`0 Home.md`), que é índice e não tem artefato de origem.
- `status` — `aberta`/`fechada` para pergunta; `rascunho`/`viva` para o resto.
- `origem` — o path **canônico** do artefato no repo. É o que impede a nota de
  virar uma segunda fonte.

**Regra única do `origem`:** os 5 campos estão **sempre** presentes. O
`origem` leva o path canônico do artefato **ou** a string vazia `""` quando
não há artefato canônico — **nunca** o campo ausente, **nunca** omitido por
tipo (o `moc` também leva `origem: ""`). Sem essa regra única, nenhum
validador determinístico decide se a nota está completa.

MEDIDO 2026-12-03: das 6 notas em `1 Projetos/projeto-base`, **2 não têm** o
campo `origem` — `0 Home.md` (o `moc`) e `o que o segundo cérebro ainda não
responde.md` (a `pergunta`). Elas nasceram sob a regra antiga, em que
`origem` era opcional no `moc`; a regra nova exige `origem: ""` nelas. Comando
de conferência:

```bash
find "$OBSIDIAN_VAULT/1 Projetos/projeto-base" -name '*.md' -print0 \
  | while IFS= read -r -d '' f; do
      awk 'NR>1 && /^---$/{exit} NR>1{print}' "$f" | grep -q '^origem:' \
        || echo "sem origem: ${f##*/}"
    done
```

## A pasta destino

Por `tipo`, dentro de `1 Projetos/<projeto>/`:

| `tipo` | Pasta |
|---|---|
| `nota` | `1 Notas/` |
| `decisao` | `2 Decisoes/` |
| `pergunta` | `3 Perguntas/` |
| `moc` | a **raiz** de `1 Projetos/<projeto>/` (o mapa, `0 Home.md`) |

**A subpasta de destino pode ser criada** se faltar (ela é do projeto, não do
app). **A raiz do vault não** — quem cria a raiz é o Obsidian.

## O nome do arquivo

A **frase** da nota, e a data como prefixo em `decisao` (onde a data é o que
ordena) — `2026-12-01 o vault fica fora do repo.md`. As notas de `nota` e
`pergunta` usam só a frase: `o que o segundo cérebro ainda não responde.md`.

O **título** é a frase que **é** a nota ("o vault fica fora do repo"), não um
rótulo ("nota 3").
