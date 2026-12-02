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
  (`0 Home.md`), que é índice e **não** tem artefato de origem: nele, `origem`
  é **opcional**.
- `status` — `aberta`/`fechada` para pergunta; `rascunho`/`viva` para o resto.
- `origem` — o path **canônico** do artefato no repo. É o que impede a nota de
  virar uma segunda fonte. Vazio (`""`) quando não há artefato.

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
