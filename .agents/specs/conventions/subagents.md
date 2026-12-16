---
name: subagents
version: 1.0
updated: 2026-12-01
maintainer: orchestrator
description: "Convenção de despacho de subagents — o LIMITE DE TEMPO de cada subagent e o TAMANHO DA TAREFA que ele recebe. Um subagent que passa do prazo não está trabalhando: está preso (cota, loop de retry ou escopo grande demais), e o controller perde o turno esperando."
---

# Convenção: `subagents` (tempo e escopo)

> Sub-spec referenciada por [AGENTS.md §6](../../../AGENTS.md). O **formato** do
> dispatch é da skill [`agents:coordinate`](../../skills/agents-coordinate/SKILL.md);
> esta convenção diz **quanto** o subagent recebe e **por quanto tempo** ele roda.

## §1. O problema que esta convenção resolve

MEDIDO em 2026-12-01, no PR #205: **3 subagents** despachados em paralelo
(`nextjs-specialist`, `documentation-specialist` e um reviewer de diff) rodaram
**1h16 sem devolver nada**, enquanto **2 outros** da mesma leva devolveram em
**~3min**.

O transcript dos 3 mostra a causa: **33, 25 e 57 erros de 429** (cota do
modelo), e a ÚLTIMA entrada de cada um é do tipo `api-request` — nenhum deles
chegou a produzir uma mensagem. Os 2 que voltaram tiveram **8** erros de 429
cada. O padrão: o 429 se acumula, o subagent fica preso no ciclo de retry, e
`ListAgents` continua mostrando **`running`** — porque o tool não distingue
"trabalhando" de "morto".

⚠️ **COMO A MEDIDA FOI TIRADA:** do TRANSCRIPT do subagent — o JSONL que o
harness escreve em `/tmp/claude-*/tasks/<id>.output` — contado com `python3`
sobre o JSONL (as entradas com 429 e a última entrada de cada arquivo). O
transcript é de UMA sessão e some com ela: por isso este doc guarda o NÚMERO
e o COMO, e não o arquivo. E o "1h16" é a diferença entre o despacho e a
última entrada; os "173, 182 e 450 comandos" são as entradas de tool call de
cada transcript (o MESMO `git diff`, reexecutado em sequência).

⚠️ **Consequência no controller:** esperar por um subagent morto é perder o
turno inteiro, e o trabalho que dependia dele não acontece. Por isso a
regra do §2 é sobre **quem espera**, e a do §3 é sobre **o que esperar**.

⚠️ **A REGRA FOI MEDIDA, e não é teoria.** Em 2026-12-01, a mesma
specialist (`documentation-specialist`) foi despachada duas vezes, no mesmo
repo e na mesma hora:

| Despacho | Escopo | Resultado |
|---|---|---|
| "revise a parte de docs do PR #205" | uma **ÁREA** | **1h16**, 450 comandos, **morta** (57 erros de 429) |
| "confirme se a `wrap-anywhere` é utilitária real do Tailwind 4.3.5" | **UMA pergunta**, 1 comando | **21s**, 4 tool calls, resposta completa |

A diferença não foi o modelo (ambos com `sonnet`): foi o **tamanho da
tarefa**. É o que o §3 mede.

## §2. O limite de tempo de cada subagent

> **NENHUM subagent passa de 10 minutos de relógio.** O relógio começa quando
> o subagent é despachado, e o controller **não espera** mais que isso.

| Papel | Prazo | O que cabe no prazo |
|---|---|---|
| Reviewer de uma parte do diff | **5 min** | Ler os arquivos do escopo e devolver os achados |
| Medidor de uma claim | **3 min** | Rodar UM comando e devolver o número |
| Implementador de uma tarefa | **10 min** | Escrever o diff e rodar o teste da tarefa |

⚠️ **Esta tabela é a referência do instrumento.** O
[`supervisao-subagents.ts`](../../../tooling/scripts/supervisao-subagents.ts)
(`pnpm supervisao:subagents`) mede o sinal `prazo-estourado` contra o prazo do
**PAPEL** do agent — e o papel vem do `agentType` do `agent-*.meta.json`, ao
lado do transcript.

⚠️ **O tempo medido é o do ÚLTIMO SEGMENTO de trabalho**, não o da vida do
arquivo: a pausa ociosa (429, reset de cota, controller voltando depois) **não**
conta, porque a §4 diz que o 429 **pausa** o agent — e a pausa não é culpa
dele. MEDIDO 2026-12-03 (a medição e o corpus estão no cabeçalho do próprio
instrumento): sem isso, a classe acusava **179 de 342** transcripts — o pior
com **37,7 HORAS**, que era o agent **PARADO**, não trabalhando.

⚠️ **O prazo é do controller, não do subagent.** Ele não cancela ninguém:
ele decide **não esperar**. Passado o prazo, o controller:

1. **Assume que o subagent morreu** (429 é o caso comum — ver §1).
2. **Refaz a tarefa no main thread**, se ela for pequena — a regra 1 da
   `evolucao-agents.md` §"Regras Inegociáveis" manda fazer direto a tarefa
   pequena que cabe no contexto atual, sem bypass (a decisão é do controller:
   "a tarefa é pequena e eu a refaço AGORA" — e ele registra isso no
   relatório).
3. **Repete com outro modelo** (`model: "sonnet"` no Agent tool), se ela for
   grande demais para o main thread. MEDIDO em 2026-11-09: 8 chunks no
   MiniMax → 3 mortes por 429; os mesmos chunks com `sonnet` → 0 falhas.
4. **NUNCA deixa o resultado ser o único caminho** do trabalho. Um subagent é
   o segundo par de olhos; a consolidação e a publicação acontecem no main
   thread.

> **Como o controller sabe que o prazo passou:** `ListAgents` mostra o tempo
> de início ("started N ago") — o último sinal de VIDA, e não o estado real:
> um agente morto continua marcado `running`. O estado real vem de DUAS
> fontes: a notificação do subagent (`status: failed`) e o transcript — a
> última entrada dele ser `api-request` (em vez de `assistant`) é o agente
> que não chegou a falar.

## §3. O tamanho da tarefa que o subagent recebe

> **Uma parte = UM arquivo, UM comando ou UM número.** Não "a área".

O tamanho da tarefa é o que decide se o subagent estoura a cota: cada reread
do diff, cada `git log`, cada arquivo de convenção lido é um chunk que pode
receber 429.

| Regra | Motivo (MEDIDO) |
|---|---|
| **≤ 3 arquivos** no escopo | Um reviewer que lê o diff inteiro relê o mesmo código em cada passagem; o 429 se acumula |
| **≤ 1 comando** por medidor | Cada retry de um comando longo é uma chance a mais de 429 |
| **A convenção, só o trecho** | Ler a convenção inteira custa um chunk; ler o § que importa custa uma linha |
| **O diff JÁ está no prompt** | O subagent não deve gastar um tool call para descobrir o que mudou |
| **A resposta é o que interessa** | "Achei 3 coisas" vale; "revisar a parte X do PR" não — e reprova a tarefa inteira |

⚠️ **A BRANCH NÃO SE MOVE DEBAIXO DO SUBAGENT.** MEDIDO em 2026-12-01: um
dos 3 agents mortos terminou com *"The branch gained two commits
mid-review. Re-reading the current doc diff."* — ele havia gasto meia hora
relendo o diff, e o diff era outro a cada leitura. **Commitar ANTES de
despachar** (é a mesma regra da memória `reviewer-que-mede-reverte-o-worktree`)
e, quando o subagent precisa do diff, **cole-o no prompt** — assim ele lê
uma vez, e o que ele lê é o que existe.

⚠️ **O prompt que reprova a tarefa é o que estoura a cota.** MEDIDO em
2026-11-19: um reviewer com prompt estreito ("faça só a medida Y") atravessa
a cota; o mesmo reviewer com "revise a parte X do PR" morre. **O prompt
estreito não é um atalho — é o que funciona.**

### 3.1 A task do plano é a MENOR unidade possível

> **A task do plano é a MENOR unidade possível — e o grafo é o mais paralelo possível.**

| Regra | Por quê |
|---|---|
| **1 task = 1 arquivo, 1 comando ou 1 número** | "Endpoint + teste + doc" **NÃO** é uma task: são 3, e 2 delas rodam em paralelo |
| **`depends_on` só quando a correção exige** | Task que declara dependência falsa serializa o plano inteiro |
| **O grafo é o mais paralelo possível** | Task menor = subagent mais rápido = mais paralelismo |
| **Task com PAREDE declarada é SEQUENCIAL** | `schema.prisma`, `pnpm-lock.yaml`, `package.json` raiz e a matriz de roteamento: uma task por vez, e ela declara o porquê |

⚠️ **Task mínima E parede declarada é task sequencial** — e ela declara o porquê.

## §4. O 429 pausa o trabalho — e o reset o retoma de onde parou

> **O 429 é uma PAUSA, não um fim.** O trabalho não se perde: ele fica
> pausado num ponto conhecido, e volta a rodar do MESMO ponto quando a cota
> resetar.

### 4.1 Como se sabe que foi 429

⚠️ **O 429 não chega como erro de ferramenta no main thread** — ele chega
dentro do transcript do subagent, e o subagent continua marcado `running`.
As duas fontes:

| Fonte | O que se vê |
|---|---|
| **Transcript do subagent** | Entradas com `429` ou `usage limit`; e a ÚLTIMA entrada ser `api-request` (em vez de `assistant`) = o agente não chegou a falar |
| **`ListAgents`** | Mostra `running` mesmo para o agente morto — **não é sinal de vida**; é o "último sinal de vida", e o que o controller mede é o TEMPO de início |
| **A notificação do subagent** | `status: failed` é o estado real — e o `ListAgents` sozinho não o dá |

### 4.2 O que fazer quando o 429 aparece

> **PAUSAR, não improvisar.** O trabalho fica no ponto em que parou.

1. **Registrar o ponto de pausa.** O que já estava FEITO (commit, diff
   aplicado, medida feita) **fica feito** — nada se desfaz. O que não
   chegou a acontecer fica **pendente, nomeado**.
2. **Não re-despachar em loop.** Re-despachar a mesma tarefa para o mesmo
   modelo durante o 429 só multiplica os retries e o consumo. É o que
   produziu os 33/25/57 erros do §1.
3. **Desviar o modelo** quando a tarefa for grande demais para o main
   thread: `model: "sonnet"` (MEDIDO 2026-11-09: 8 chunks no MiniMax → 3
   mortes por 429; os mesmos chunks com `sonnet` → 0 falhas).
4. **Refazer no main thread** quando a tarefa for pequena — direto, como no
   §2 (a regra 1 da `evolucao-agents.md` só obriga o despacho quando a
   delegação paga).

### 4.3 O que a PAUSA precisa registrar

⚠️ **Uma pausa sem estado é uma perda.** O que entra no registro:

| Campo | O que é |
|---|---|
| **O que estava pronto** | Commits já pushados, diffs já aplicados, medidas já feitas — com o comando que as provou |
| **O que faltava** | A tarefa nomeada, do jeito que caberia num prompt estreito |
| **A prova do 429** | A contagem de erros e a última entrada do transcript |
| **O comando que retoma** | O comando exato que o controller roda para recomeçar |

> **O trabalho pausado é retomável porque é granular.** Se a tarefa era
> "revisar a parte de UI do PR #205" (uma ÁREA), a pausa não sabe onde
> parou. Se era "conferir se as flags do card de perfil têm `aria-hidden`"
> (UMA ação), a pausa sabe: já foi medido, falta só reexecutar o resto.

### 4.4 Quando a cota resetar

O reset da cota **não é um evento que o controller recebe** — é uma condição
que o controller reencontra na próxima tentativa. O que a regra exige:

> **Retomar é REPETIR o comando pendente, do ponto nomeado.** Não é
> redesenhar o plano, e não é recomeçar do zero.

O que o controller faz ao reencontrar a cota resetada:

1. Lê o registro de pausa (§4.3).
2. Confirma que o que estava pronto continua pronto (o commit existe? o
   diff ainda está lá?).
3. **Roda o comando pendente** — a tarefa que faltava, e só ela.
4. **Retoma o despacho** dos subagents que faltavam, agora com `model:
   "sonnet"` e com a tarefa estreita.

⚠️ **A regra que evita a repetição:** o que já foi medido **não é
remeasurado**. O subagent retomado recebe a linha "o que JÁ está medido" do
§4 — e o controller não refaz o que já tem.

## §5. O despacho, na forma que funciona

⚠️ **O SCHEMA CANÔNICO de dispatch tem UM dono** —
[`agents-coordinate` §1](../../skills/agents-coordinate/protocolos/dispatch.md).
Este doc **não** repete o schema: ele só declara a **especialização** para o
escopo estreito (a task de UMA ação, o `prior_outputs` com o que já está
medido e o `on_failure` sem retry):

```yaml
# DELTA sobre o schema canônico — os campos são os de dispatch.md §1
task:
  description: "UMA ação. Um arquivo, um comando, um número."

context:
  files: [<os 3 arquivos, e só eles>]     # ← o escopo ESTREITO
  prior_outputs:
    - "o que JÁ está medido (não refaça)"  # ← ← ← a linha que atravessa a cota
  constraints:
    - "Repo: <path>. Branch: <branch>. Base: <base>."
    - "Não modificar nada fora do escopo."

on_failure:
  fallback_agent: null          # a tarefa é PEQUENA: o main thread refaz (§2)
  retry_policy: "none"          # o 429 PAUSA (§4) — não é retry em loop
  max_retries: 0
```

E o despacho vai ao Agent tool com `subagent_type: <to>`, `model: "sonnet"`
(desvia da cota do MiniMax — MEDIDO 2026-11-09) e o `dispatch` acima como
`prompt`, com `tempo` (prazo do papel, §2) no fim — schema em [`dispatch.md`](../../skills/agents-coordinate/protocolos/dispatch.md).

⚠️ **A linha "o que JÁ está medido" é a que salva.** O subagent não
recomeça a tarefa: ele entrega só a parte que falta. Isso corta o custo de
cota pela metade — e é o que a memória
`reviewer-morreu-por-cota-retomar` (no diretório de memória da máquina)
registrou.

## §6. O que o controller faz quando o prazo passa

| Situação | Ação |
|---|---|
| O subagent devolveu no prazo | Consolida no main thread |
| O prazo passou, a tarefa é pequena | Refaz no main thread, com bypass explícito do usuário |
| O prazo passou, a tarefa é grande | Repete com `model: "sonnet"` |
| O prazo passou, a tarefa é grande E já falhou 2× | Faz no main thread (com bypass explícito) e **declara no relatório o que não foi verificado** |
| O 429 apareceu | **PAUSA** o subagent (§4), registra o ponto e não re-despacha em loop |

⚠️ **A consolidação e o comentário do PR NUNCA dependem do subagent
sobreviver.** Se a revisão é parcial, o relatório diz qual parte ficou de
fora — um relatório que declara a lacuna vale mais que um relatório que
inventa a cobertura.

⚠️ **O PRAZO TEM INSTRUMENTO — e ele mora fora do repo.** O que mede o prazo
passado é o [`supervisao-subagents.ts`](../../../tooling/scripts/supervisao-subagents.ts)
(`pnpm supervisao:subagents`), que lê o **transcript** do subagent e mede o
sinal `prazo-estourado` contra o prazo do **PAPEL** (§2). O transcript vive na
máquina, então **nenhum gate do CI o mede** — e não pode haver: o conteúdo
está fora do repositório. O que o repo versiona é a **obrigação de rodar o
instrumento e tratar do que ele achou** (protocolo
[`supervisao.md` §4](../../skills/agents-coordinate/protocolos/supervisao.md)),
e ela é verificável: o PR não fecha sem o comentário de revisão, e o relatório
declara a parte que ficou de fora.

## §7. Checklist antes de despachar

- [ ] A tarefa é **uma** ação, e o limite é o do PAPEL: reviewer de uma parte
      → **≤ 3 arquivos**; medidor → **≤ 1 comando**; implementador → sem teto
      de comando (o que ele não pode é perder o foco: **≤ 3 arquivos** de
      contexto e o diff já no prompt)
- [ ] O prompt diz **o que JÁ está medido** (para o subagent não refazer)
- [ ] O `model` está explícito (`sonnet`) quando a tarefa é grande
- [ ] O main thread tem um caminho para a tarefa **sem** o subagent
- [ ] O prazo está definido (§2) e o controller sabe quando passa
- [ ] Se o 429 aparecer: o ponto de pausa vai ser registrado (§4.3), com o
      comando que retoma

## Ver Também

- [`agents-coordinate`](../../skills/agents-coordinate/SKILL.md) — o formato
  canônico do dispatch (task/context/expected_output/success_criteria)
- [`ci-defense-in-depth.md`](./ci-defense-in-depth.md) — a mesma lógica de
  camada: o que não pode depender de uma peça só
- [`learning-observation`](../../skills/learning-observation/SKILL.md) — a
  camada DURANTE que captura o achado de supervisão
- [`tooling/scripts/supervisao-subagents.ts`](../../../tooling/scripts/supervisao-subagents.ts)
  — o instrumento da supervisão (protocolo
  [`supervisao.md` §4](../../skills/agents-coordinate/protocolos/supervisao.md))
