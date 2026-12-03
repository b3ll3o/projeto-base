---
name: agents-coordinate-memory
description: Memória acumulada da skill agents-coordinate — decisões sobre o protocolo de handoff e composição
---

# Memória: `agents:coordinate`

> Arquivo de memória da skill `agents:coordinate`. Atualizado após cada evolução relevante do protocolo.

## Decisões Tomadas

### 2026-12-03 — O índice do protocolo renumerou; o corpo tinha ficado para trás

**Contexto:** MEDIDO 2026-12-03, no PR #206: a §4 Supervisão entrou no
índice, e o corpo do `SKILL.md` continuou com os cabeçalhos antigos — §5
Quando NÃO, §6 Validação, §8 Versionamento. O resultado eram **dois §4** no
protocolo (a Supervisão e os Outputs, que ainda se intitulavam §4) e uma
citação que mudava de significado sem aviso (`evolucao-agents.md` apontava
para "agents:coordinate (§4)" quando §4 era o schema de output).

**Decisão:** o corpo do `SKILL.md` passa a bater com o índice — §2
Mecanismos, §6 Quando NÃO, §7 Validação, §9 Versionamento — e o título de
`protocolos/outputs.md` passa de §4 para §5. Nenhum campo do schema
`dispatch` mudou: os campos estáveis seguem estáveis, e a tabela de versão do
protocolo registra a renumeração como `1.1.0`.

**Consequências:** a task do plano é a **menor** possível, com o grafo o mais
**paralelo** possível — a regra tem UM dono, a §3.1 da convenção
[`subagents.md`](../../specs/conventions/subagents.md) (o `spec.md` §8 é quem
a aplica, não quem a declara).

### 2026-12-02 — A supervisão do trabalho é parte do protocolo

**Contexto:** MEDIDO em 2026-12-02, no PR #206: 4 subagents despachados em
paralelo devolveram 2 achados limpos, **2 não falaram** (última entrada do
transcript = `api-request`), 8 tool calls voltaram com erro, e **2 relatórios
foram neutralizados pelo harness** — a causa: o reviewer **colou o
`~/.claude/settings.json`** (com `ANTHROPIC_AUTH_TOKEN` dentro) no texto. Nenhum
disso era visível para o controller: o `ListAgents` mostra `running` para o
agente morto, e a saída neutralizada chega truncada.

**Decisão:** o despacho **não** é o fim do trabalho. O protocolo ganha a §4
([`protocolos/supervisao.md`](./protocolos/supervisao.md)): medir os 4 sinais
depois da leva, **corrigir** o que deu errado na hora (no main thread), e
**registrar** a correção para o erro não voltar — o destino de um achado de
supervisão é a memória + o ledger de cristalização, o mesmo de qualquer
aprendizado.

**Consequências:** o instrumento é o
[`supervisao-subagents.ts`](../../../tooling/scripts/supervisao-subagents.ts)
(`pnpm supervisao:subagents`), que lê o transcript — **fora do repo**, então
**nenhum gate do CI o mede**; o repo versiona a **obrigação** de rodar e
tratar. E a task do plano é a **menor** possível, com o grafo o mais
**paralelo** possível (convenção `subagents.md` §3.1): task pequena é a que
cabe num despacho e a que pode correr em paralelo.

### 2026-09-21 — Protocolo v1.0.0 estável

**Contexto:** Lançamento inicial do template projeto-base.

**Decisão:** Estabilizar os campos `dispatch.from`, `dispatch.to`, `task.description`, `expected_output` e `success_criteria` como contrato imutável. Mudanças incompatíveis exigirão major bump.

**Consequências:** Agents podem confiar no schema para parsing. Novas ferramentas de IA integram mais rápido.

### 2026-09-21 — Três modos de composição

**Contexto:** Necessidade de suportar diferentes tipos de coordenação.

**Decisão:** Suportar `sequential`, `parallel` e `hierarchical` como composição canônica. Cada agent DEVE declarar o modo em seu dispatch.

## Padrões Descobertos

- Handoff estruturado (`task/context/expected_output/success_criteria`) elimina ambiguidade entre agents
- `on_failure` deve ser sempre declarado — fallback explícito > retry implícito
- `prior_outputs` permite encadear agents sem perder contexto entre estágios
- `merge_strategy` é essencial em composições paralelas (collect_all, vote, first_success)

## Lições Aprendidas

- ❌ Despachar sem `expected_output` leva a resultados não-parseáveis
- ❌ Pular `success_criteria` permite que agents aprovem trabalho medíocre
- ❌ Misturar composições (sequential + parallel no mesmo pipeline) sem documentar gera bugs sutis

## Sugestões de Evolução

- [ ] Adicionar `cost_estimate` ao schema (tokens esperados por estágio)
- [ ] Suportar `streaming_output` para agents de longa duração
- [ ] Padronizar formato de `prior_outputs` (paths + schemas)
