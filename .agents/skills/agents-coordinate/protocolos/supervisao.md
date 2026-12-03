# §4. Supervisão do trabalho dos subagents

> Parte da skill [`agents:coordinate`](../SKILL.md). Define como o
> **controller** supervisiona o trabalho que despachou: o que se mede, o que se
> corrige, e o que impede o erro de voltar.

## A regra

> **De tempos em tempos o trabalho dos subagents é SUPERVISIONADO; todo erro
> medido é CORRIGIDO na hora; e a correção é REGISTRADA para o erro não
> voltar.**

Três partes, e as três são obrigatórias: medir sem corrigir é relatório;
corrigir sem registrar é correção que volta.

⚠️ **A supervisão não substitui o `code-reviewer`.** Ela mede **sINAIS** do
despacho (o agente falou? dentro do prazo? tropeçou? ecoou segredo?); o
reviewer mede a **qualidade** do que o agente entregou. São perguntas
diferentes, e uma não cobre a outra.

## O instrumento

```bash
pnpm supervisao:subagents
```

O script [`tooling/scripts/supervisao-subagents.ts`](../../../../tooling/scripts/supervisao-subagents.ts)
lê o **transcript** do subagent (o JSONL que o harness grava) e mede **4
sinais**:

| Sinal | O que é | Por que é erro |
|---|---|---|
| `agente-sem-falar` | a última entrada é `api-request` e nenhuma mensagem de texto foi produzida | o agente **não devolveu** — e o `ListAgents` continua mostrando `running` |
| `prazo-estourado` | o **último segmento de trabalho** do agent durou mais que o prazo do **PAPEL** dele (reviewer 5 / medidor 3 / implementador 10 min, convenção `subagents.md` §2) | o agent **trabalhou** além do prazo — a pausa ociosa (429, reset) não conta |
| `erro-de-tool` | tool calls que voltaram com `is_error` | o agente tropeçou e **não avisou** |
| `eco-de-credencial` | o relatório copiou o `settings.json` (ou o nome de uma chave de credencial) | o harness classifica isso como **instruction-shaped** e **neutraliza a saída** — o achado chega, o texto não |

⚠️ **O transcript fica FORA do repo.** Ele vive no diretório de projeto do
Claude Code, e nenhum job do GitHub o lê. **Não existe gate do CI para
isto** — e não pode haver: o conteúdo está na máquina, não no repositório. O
que o repo versiona é a **obrigação de rodar o instrumento e tratar o que
ele achou**.

⚠️ **O instrumento mede SINAIS, não culpa.** Um agent que roda 11 min e fala
no fim pode estar fazendo bom trabalho. O relatório accuse a **suspeita**;
quem decide é o controller.

## O que fazer com cada achado

> **Corrigir agora, no main thread — nunca "corrigir depois".**

| Achado | O que o controller faz |
|---|---|
| `agente-sem-falar` | **Não espera.** Assume que o agente morreu (convenção `subagents.md` §2) e refaz a task no main thread — ou re-despacha com `model: "sonnet"` |
| `prazo-estourado` | O mesmo: a task é pequena por construção (convenção `subagents.md` §3.1) — então ela **cabe** no main thread. ⚠️ O sinal mede **trabalho**, não vida do arquivo: um agent **parado** (429, reset) não é timeout |
| `erro-de-tool` | Lê o erro, decide se é do agente ou do ambiente, e **não re-despacha em loop** (convenção `subagents.md` §4.2) |
| `eco-de-credencial` | **Corta o trecho colado** do relatório antes de usá-lo — o segredo vai para o transcript de todo modo |

⚠️ **O `eco-de-credencial` tem uma segunda vítima.** O texto copiado não fica
só no transcript: ele vai para o **relatório do PR** e para a **issue** — e
esses **sim** são versionados. Um token colado num comentário de PR é um token
publicado.

## O registro — o que impede o erro de voltar

> **Corrigir o sintoma não impede a recorrência. Registrar impede.**

O destino de um achado de supervisão é o **mesmo** de qualquer aprendizado do
repo (a skill [`learning-observation`](../../learning-observation/SKILL.md) →
a convenção
[`retrospective-capture.md`](../../../specs/conventions/retrospective-capture.md)):

1. O achado vira **memória** com o **comando** que o mediu — o
   `pnpm supervisao:subagents` e a saída dele;
2. A memória ganha **uma linha** no ledger
   [`.agents/runs/memory-triage.md`](../../../runs/memory-triage.md);
3. O gate
   [`check-memory-crystallization`](../../../../.tooling/scripts/ci/check-memory-crystallization.ts)
   lê o ledger nas **duas** direções: memória sem linha é erro, e linha
   apontando para memória que não existe é erro.

⚠️ **A linha do ledger é o que fecha o laço.** Uma memória com `pendente` é
dívida declarada — a regra existe, ninguém a escreveu. Supervisão que não
vira linha no ledger é a mesma coisa que não corrigir o erro.

## Quando rodar

| Momento | O que se mede |
|---|---|
| **Depois de uma leva de subagents** | os 4 sinais — o agent falou? within prazo? tropeçou? ecoou segredo? |
| **Antes de fechar o PR** | o mesmo, sobre a leva que revisou o diff |
| **Depois de um 429** (convenção `subagents.md` §4) | o ponto de pausa (§4.3) e o comando que retoma |

---

**Ver também:** [Índice da skill `agents:coordinate`](../SKILL.md) ·
[`subagents.md`](../../../specs/conventions/subagents.md) (o prazo e o
tamanho da task)
