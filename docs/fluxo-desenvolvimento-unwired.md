# Unwired / aspiracional — o inventário do que não funciona

> **Apêndice de** [`fluxo-desenvolvimento.md`](./fluxo-desenvolvimento.md)
> §7.2 — a tabela de passos do fluxo, os 3 controles do pre-commit/pre-push, o
> fan-out por fase e o estado atual (AS-IS) estão **lá**. Os controles que
> **existem mas não bloqueiam**, e o que segue adiado, estão **aqui**: cada
> linha tem a **evidência** de que não funciona — o comando que mediu.
>
> ↩ Voltar ao [fluxo principal](./fluxo-desenvolvimento.md).

> **Re-medido em 2026-10-06 pós-#44 (`249ad9a`), pós-#50 (`af6af0a`), em 2026-10-29 e de novo em 2026-12-03.** Os 5 itens residuais da auditoria original caíram para **2** que permanecem unwired (sem mudança de fato). Os fechados estão em [`backlog-2026-10-02.md`](../.agents/runs/backlog-2026-10-02.md) §Remissões + §Achados durante a execução, e o que segue adiado está em `BL1`–`BL10` + `X1`–`X15`. Toda linha abaixo foi **re-medida** no merge — não copiada da auditoria (a re-medição de 2026-12-03 corrigiu a linha do `doc-sync` e as categorias do teto, que estavam velhas).

| Item | Evidência de que não funciona |
|------|------------------------------|
| **Nenhum check bloqueia merge** *(parcialmente corrigido)* | O ruleset `master` (id 23853096) tem `required_status_checks: [{context: "quality"}, {context: "review-comment"}]` e `main` só é atualizável por PR. O que sobra: `required_approving_review_count = 0` e `required_reviewers = []` (contribuidor único). A garantia real é a cadeia do workflow (`preflight` bloqueia `quality` via `needs:`) **e** o `review-comment`, que exige a revisão — não o check isolado. RE-MEDIDO 2026-12-03: `gh api repos/b3ll3o/projeto-base/rulesets/23853096` → os mesmos 2 status checks, `required_approving_review_count: 0`, `required_reviewers: []` e `conditions.ref_name.include: ["refs/heads/main"]`. |
| `lint-staged` não é linter | `node -e "console.log(Object.values(require('./package.json')['lint-staged']).join(' \| '))"` → `prettier --write \| prettier --write`. Nenhum eslint, tsc ou vitest. O ESLint entra pelo turbo. |
| `doc-sync` aborta — mas **só** por doc ausente | MEDIDO 2026-10-29: `grep -c 'process.exit' tooling/scripts/doc-sync.ts` → **3** (era **0** até 2026-10-06): 2 dos 3 são o comentário que explica o número, e **1** é o `exit(1)` do código. RE-MEDIDO 2026-12-03: a contagem segue **3** (`grep -n 'process.exit' tooling/scripts/doc-sync.ts` → linhas **398** e **401** no comentário, **407** no código — a linha **293** que o texto de October citava já não é a do `exit(1)`). O `exit(1)` só dispara com `alerts > 0`, e `alerts` só sobe no `checkMissingDoc` — doc de referência mapeado e ausente. Severidade `minor` não bloqueia, e `docs_health_score` sozinho não reprova. Doc **gerado** (`apps/api/openapi.json`, versionado desde o #125) fica de fora do `existsSync` via `GENERATED_DOC_FILES`, ou todo PR que toca controller reprovaria em checkout limpo. O job `docs-sync` do CI roda o mesmo script, então **ele também** falha nesse caso. |
| `specialist:lint` fora do preflight | `grep -c specialist .tooling/scripts/ci/preflight.ts` → **0**: não há nem invocação nem comentário que cite o nome. `review:lint` roda no preflight, `specialist:lint` não: duas matrizes de routing, dois scripts, um só no gate. |
| Limite de 300 linhas **imposto** (desde 2026-10-29) | O gate `check-doc-size` mede o teto sobre a documentação **viva**. As **2** categorias fora do escopo (`registro-datado` = `docs/superpowers/**` · `artefato-de-execucao` = `.agents/runs/**`) estão declaradas em `tamanho-e-revisao.md` §O que o teto cobre — a categoria `vendor` **saiu** em 2026-10-29 (RE-MEDIDO 2026-12-03: `grep -n "nome: '" .tooling/scripts/ci/check-doc-size.ts` → 2 categorias). **Cuidado com o path**: procurar por `MAX_LOC` em `tooling/scripts/ .tooling/scripts/` não acha o gate novo — ele mede o teto pelo **número de linhas do arquivo**, não por uma constante `MAX_LOC`. |

---

**Mantido por:** projeto-base contributors
