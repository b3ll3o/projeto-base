# Convenções do Template (AGENTS.md §6)

> **Índice das sub-specs de convenções.** Detalhes completos nos arquivos abaixo.

Cada convenção está em arquivo próprio para manter este diretório e o AGENTS.md ≤ 300 linhas.

**Este arquivo e o [`AGENTS.md` §6](../../../AGENTS.md) são o MESMO índice, e ambos
são mantidos.** Houve um tempo em que divergiram: `evals.md` e `engineering-loop.md`
(as 2 mais novas, v1.9.0) entravam pelo `AGENTS.md` e nunca espelharam aqui, e
`demand-archiving`, `review-routing`, `specialist-routing` e seus apêndices não
entravam em nenhum dos dois. Convenção ausente de índice é convenção que ninguém
lê — a task 2.2 do plano `guard-classes` fecha isso. **Regra: criar uma convenção
é criar a linha nos DOIS índices**, no mesmo PR.

**Há um terceiro conjunto, e ele é intencional.** O índice lista convenções
**canônicas**; arquivos cujo frontmatter se declara apêndice histórico
(`description` começando por "Apêndice histórico", com `Apenas leitura`) **não**
entram no índice — existem para preservar o histórico de gaps resolvidos sem
estourar o limite de 300 linhas do spec canônico, e são alcançáveis por link de
seu próprio pai. MEDIDO 2026-12-01: `ls .agents/specs/conventions/*.md` → **38**
arquivos, **31** no índice, e os **7** de fora são apêndices (este README + 6
apêndices): `review-routing-gaps-historical.md`, `review-routing-examples.md`,
`specialist-routing-gaps-v1.0.md`, `specialist-routing-examples.md`,
`specialist-routing-historico.md` e `git-workflow-apendice.md`. Os 4 primeiros
declaram "Apêndice histórico" no `description`; os 2 últimos não têm frontmatter e
são alcançáveis por link do próprio pai. Sem essa cláusula, um
`comm -23 <(ls disco) <(índices)` acusaria convenções órfãs que são, por
desenho, apêndices.

| Convenção | Arquivo | Descrição |
|-----------|---------|-----------|
| Idioma pt-BR | [`idioma.md`](./idioma.md) | Português Brasileiro como idioma padrão |
| Tamanho & Revisão | [`tamanho-e-revisao.md`](./tamanho-e-revisao.md) | Limite de 300 linhas (medido pelo gate `check-doc-size`) + checklist de revisão; as 3 categorias fora do escopo do teto estão declaradas em §O que o teto cobre. ⛔ **O conteúdo NÃO se reduz por causa do teto** — arquivo acima vira **arquivos irmãos** de nome semântico, com referência cruzada nos dois sentidos |
| TDD | [`tdd.md`](./tdd.md) | Desenvolvimento orientado a testes (Kent Beck) |
| Evolução de Agents | [`evolucao-agents.md`](./evolucao-agents.md) | Agents e skills evoluem junto com a aplicação |
| Git Workflow | [`git-workflow.md`](./git-workflow.md) | `main` protegida; merge apenas via PR; branch cujo PR saiu de `open` (merged **ou** closed) é apagada ([apêndice](./git-workflow-apendice.md)) |
| Estrutura & Versionamento | [`estrutura-e-versionamento.md`](./estrutura-e-versionamento.md) | Layout de diretórios e versionamento semântico |
| Cobertura de Testes | [`cobertura-testes.md`](./cobertura-testes.md) | Mínimo 80% agregado por projeto vitest; hard fail CI |
| E2E Playwright | [`e2e-playwright.md`](./e2e-playwright.md) | Todo fluxo de usuário com tela tem spec e2e Playwright que atravessa o backend; inventário de fluxos reconciliado por gate |
| Release Automático (Post-Merge) | [`post-merge-release.md`](./post-merge-release.md) | Auto-tagging `vX.Y.Z` via `.github/workflows/release-template.yml` após bump em main |
| CI Defense in Depth | [`ci-defense-in-depth.md`](./ci-defense-in-depth.md) | 3 camadas: pre-push local + preflight CI + quality CI gated |
| CI Defense in Depth — pendências | [`ci-defense-in-depth-pendencias.md`](./ci-defense-in-depth-pendencias.md) | Pendências **abertas** dos gates (companion; medido pelo gate `check-doc-size`) |
| CI Defense in Depth — pendências encerradas | [`ci-defense-in-depth-pendencias-fechadas.md`](./ci-defense-in-depth-pendencias-fechadas.md) | O registro datado do que **já foi resolvido**: uma pendência que fecha sai do ledger de abertas e vem para aqui |
| CI Defense in Depth — dentes | [`ci-defense-in-depth-dentes.md`](./ci-defense-in-depth-dentes.md) | Registro de dentes por gate + taxonomia dos níveis de prova (companion; extraído em 2026-10-16 pelo teto de 300 linhas) |
| Retrospective Capture | [`retrospective-capture.md`](./retrospective-capture.md) | Captura estruturada de aprendizados pós-atividade (T1/T2/T3 + threshold confidence ≥ 70). Camada **DURANTE** = [`learning-observation`](../../skills/learning-observation/SKILL.md); uma linha por memória no ledger [`memory-triage.md`](../../runs/memory-triage.md), lido pelo gate `check-memory-crystallization` nas duas direções |
| State-Aware Planning (v1.8.0+) | [`state-aware-planning.md`](./state-aware-planning.md) | Camada 0 do pre-planner — `state-snapshot-<ts>.md` antes de planejar; alimenta `specialist-router` camada 1 |
| Subagents (v1.41.0+) | [`subagents.md`](./subagents.md) | O **prazo** de cada subagent e o **tamanho** da tarefa que ele recebe (a task é a menor unidade e o grafo é o mais paralelo possível — §3.1); o 429 **pausa** o trabalho e o reset o retoma do ponto nomeado. A **supervisão** do trabalho (medir, corrigir, registrar para não voltar) é o protocolo [`supervisao.md`](../../skills/agents-coordinate/protocolos/supervisao.md) |
| Evals (v1.9.0+) | [`evals.md`](./evals.md) | 7 tipos de eval; `specs/<feature>/evals/*.evals.yaml`; gate rules por severidade |
| Engineering Loop (v1.9.0+) | [`engineering-loop.md`](./engineering-loop.md) | Ciclo UNDERSTAND → IMPLEMENT → TEST → REVIEW → OBSERVE → LEARN; fecha via workflow `feedback-to-spec` |
| Demand Archiving | [`demand-archiving.md`](./demand-archiving.md) | Quando e como arquivar uma demanda; frontmatter canônico validado por `archive:lint` |
| Review Routing | [`review-routing.md`](./review-routing.md) | Matriz que decide quem revisa o quê; apêndice de exemplos em [`review-routing-examples.md`](./review-routing-examples.md) |
| Revisão de PR | [`pr-review.md`](./pr-review.md) | Todo PR precisa de ≥ 1 comentário de revisão antes do merge; a revisão é orquestrada (um specialist por parte do diff) e o processo está ligado por 2 gates |
| Specialist Routing | [`specialist-routing.md`](./specialist-routing.md) | Roteamento por especialidade; apêndice de exemplos em [`specialist-routing-examples.md`](./specialist-routing-examples.md) |
| Guard Classes | [`guard-classes.md`](./guard-classes.md) | As 7 classes pelas quais um controle falha reportando verde; receita de detecção por classe **e a coluna "não pega"** |
| Migração de Dados | [`migracao-de-dados.md`](./migracao-de-dados.md) | Regra dos 3 passos (add nullable, backfill, drop) + quando **não** há backfill a fazer |
| DRY | [`dry.md`](./dry.md) | Don't Repeat Yourself — o conhecimento tem UMA representação; um termo de domínio tem UM dono (constante exportada) e quem usa importa. 2 gates: `check-repeticao` (termo) e `check-bloco-duplicado` (lógica) |
| Documentação | [`documentacao.md`](./documentacao.md) | A documentação é parte do código: doc ausente = lacuna (P1), doc que mente = defeito (P0). Matriz de cobertura (unidade de código → doc canônico), fato com UM dono, frescor verificável; medida pelo gate `check-doc-coverage` |
| Kit de documentação | [`kit-documentacao.md`](./kit-documentacao.md) | O kit completo de documentação moderna (5 pilares, 14 itens) é **obrigatório**: cada item tem doc canônico, specialist dono e auditor por pilar; a matriz (item → doc → âncoras → dono) é a fonte única; medida pelo gate `check-doc-kit` |
| Event-Driven | [`event-driven.md`](./event-driven.md) | A aplicação é **event-driven**: a mudança de estado publica um evento de domínio versionado e o efeito colateral é do **handler** que o consome. Medido pelo gate `check-event-driven`; papel no `event-driven-auditor`, processo na skill `event-driven-audit` |
| Estilização | [`estilizacao.md`](./estilizacao.md) | Padrão de estilo do frontend: tokens semânticos no `@theme` do Tailwind 4 (os VALORES vivem em `apps/web/app/globals.css`), primitivas em `apps/web/components/ui/`, o que é proibido numa tela, como um app derivado adota; cobrado pela regra ESLint `estilizacao/no-estilizacao-informal` |
| Estilização — acessibilidade | [`estilizacao-acessibilidade.md`](./estilizacao-acessibilidade.md) | O mínimo de acessibilidade do padrão (foco visível, erro por cor E texto, nome acessível, reflow) — a §5 da convenção `estilizacao.md`, extraída para caber no teto de 300 linhas |
| Estilização — contraste | [`estilizacao-contraste.md`](./estilizacao-contraste.md) | A medida de contraste do padrão (19 pares medidos, o comando que os reproduz) — a §2.2 da convenção `estilizacao.md`, extraída para caber no teto de 300 linhas |

## Regra Geral

Estas convenções são OBRIGATÓRIAS e referenciadas por [AGENTS.md §6](../../../AGENTS.md).
Em caso de divergência entre este índice e os arquivos detalhados, prevalecem os arquivos detalhados.
Em caso de divergência entre este índice e o `AGENTS.md` §6, **cada `.md` deste
diretório tem de aparecer nos dois** — nenhum dos dois é canônico, e a task 2.2 do
plano `guard-classes` é o que impediu a divergência de virar órfã silenciosa.
