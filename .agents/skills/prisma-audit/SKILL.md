---
name: prisma-audit
version: 1.0
updated: 2026-10-29
description: "Processo determinístico de auditoria Prisma — mapeia schema/migrations/queries, valida lens DDD/H1-H6, detecta N+1, audita audit fields. Carregado por `prisma-db-specialist` quando a task é de auditoria (não criação). Use para scan periódico via `finding-orchestrator` ou revisão sob demanda."
---

# Skill: prisma-audit

> **Quem invoca:** `prisma-db-specialist` (papel, princípios, anti-padrões ficam no agent; este arquivo é só o **processo**).
>
> **Quando invocar:** revisão periódica automatizada (cron `weekly-findings-scan`), pré-tag, on-demand do user ("audite o schema Prisma").

## Inputs (do controller)

```yaml
task:
  description: "<auditoria schema Prisma | detecção N+1 | validação lens DDD>"

context:
  scope: "schema|migrations|queries|full"  # full = tudo
  prisma_path: "apps/api/prisma/"
  modules_path: "apps/api/src/modules/"
  migration_target: "<prev-tag-or-sha>"   # opcional; sem = desde último commit
```

## Passo 1 — Mapear estado AS-IS

```bash
# 1.1 Schema [gate: run — lê o schema]
cat apps/api/prisma/schema.prisma

# 1.2 Migrations em ordem
ls -la apps/api/prisma/migrations/

# 1.3 Onde Prisma é importado
grep -rln "@prisma/client" apps/api/src/ | head -30

# 1.4 Índices declarados
grep -E "@@index|@@unique|@@id" apps/api/prisma/schema.prisma

# 1.5 Audit fields presentes
grep -E "(createdAt|updatedAt|deletedAt)" apps/api/prisma/schema.prisma
```

## Passo 2 — Validar lens DDD/H1-H6

```bash
# H1: domain/ NÃO importa @prisma/client (boundary violation) [gate: run — confere as lenses H1 (domain não importa Prisma) e H2]
grep -rn "@prisma/client" apps/api/src/modules/*/domain/ 2>/dev/null \
  && echo "✗ LENS H1 VIOLADA" || echo "✓ H1 clean"

# H2: repositories em infrastructure/persistence/
find apps/api/src/modules -name "*repository.ts" -o -name "*prisma-repository.ts" \
  | grep -v "infrastructure/persistence/" \
  && echo "✗ repositórios fora de infrastructure/" || echo "✓ H2 clean"

# H3-H6: ver convenção ddd-hexagonal-validation
```

## Passo 3 — Detectar N+1 e missing indexes

```bash
# 3.1 findMany dentro de loop sem include/select [gate: run — procura N+1 e listagem sem paginação]
grep -rn -B 2 "findMany\|findFirst" apps/api/src/modules/ \
  | grep -B 2 "for.*of\|forEach\|for (" \
  | head -30

# 3.2 relações sem índices
grep -B 1 "@@index\|@@unique\|@@id" apps/api/prisma/schema.prisma | head -40

# 3.3 findMany sem take (risco de listagem sem paginação)
grep -rn "findMany(" apps/api/src/modules/ | grep -v "take:" | head -20
```

## Passo 4 — Validar migration safety

**Offline por padrão.** Uma auditoria é read-only: nada aqui escreve no banco.
O diff contra o banco vivo (`migrate diff --to-schema-datasource`) e o
`migrate status` exigem `DATABASE_URL` alcançável, e o primeiro emite DDL
mutável dentro de um passo de leitura — os dois ficam como **opcionais**.

```bash
cd apps/api
MIGS=prisma/migrations

# 4.1 Toda migration tem migration.sql não-vazio (migration vazia = deploy que não faz nada) [gate: run — confere as migrations: vazia, colisão de timestamp, provider]
find "$MIGS" -mindepth 1 -maxdepth 1 -type d -name '20*' \
  | while read -r d; do [ -s "$d/migration.sql" ] || echo "VAZIA: $d"; done

# 4.2 Timestamp único — colisão torna a ordem de aplicação ambígua
find "$MIGS" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' \
  | cut -d_ -f1 | sort | uniq -d | sed 's/^/COLIDE: /'

# 4.3 Provider do lock bate com o do datasource no schema
grep '^provider' "$MIGS/migration_lock.toml"
grep -A 2 'datasource db' prisma/schema.prisma | grep provider
```

> `cd apps/api` é obrigatório: `pnpm exec prisma` resolve o `schema.prisma` a
> partir do cwd, e da raiz ele não acha. Ver
> [`.agents/memory/state-aware-planning.md`](../../memory/state-aware-planning.md).

**Opcionais (só com `DATABASE_URL` alcançável — nunca obrigatórios):**

```bash
# [gate: skip — precisa do banco para o `prisma migrate status`]
cd apps/api
pnpm exec prisma migrate status                                    # exige DB
pnpm exec prisma migrate diff \
  --from-schema-datamodel prisma/schema.prisma \
  --to-schema-datasource prisma/schema.prisma --script            # exige DB; emite DDL
```

> O `--from-migrations` (comparar diretório de migrations ↔ schema) **não é
> offline**: em prisma 6.19.3 ele aborta com
> `You must pass the --shadow-database-url if you want to diff a migrations directory.`
> Medido em 2026-10-13. Não existe equivalente sem banco para essa comparação —
> por isso 4.1–4.3 checam integridade do diretório, não equivalência com o schema.

## Passo 5 — Auditar audit fields por model

```bash
# Para cada model, checar createdAt/updatedAt/deletedAt [gate: run — confere os audit fields de cada model]
#
# ⚠️ A ISENÇÃO é a MESMA lista do `stack-code-reviewer`
# (`tooling/scripts/stack-code-reviewer.ts` → `MODELS_SEM_CICLO_DE_VIDA`): um
# model SEM ciclo de vida (o que muda na linha não é uma transição) não tem
# `createdAt`/`updatedAt`/`version` — e um campo de auditoria nele seria um
# campo que MENTE. A lista está escrita nos DOIS lugares de propósito: este
# passo é um script de shell (não importa TypeScript), e o do reviewer é o
# instrumento que reprova no pre-commit.
MODELOS_SEM_CICLO_DE_VIDA='ChaveDeAssinatura RefreshToken IdempotencyKey TentativaDeLogin EnvioPorDestinatario'
grep -E "^model " apps/api/prisma/schema.prisma | while read m; do
  model=$(echo "$m" | awk '{print $2}')
  case " $MODELOS_SEM_CICLO_DE_VIDA " in
    *" $model "*) echo "=== $model === (sem ciclo de vida — isento)"; continue ;;
  esac
  echo "=== $model ==="
  grep -A 30 "^model $model " apps/api/prisma/schema.prisma \
    | grep -E "(createdAt|updatedAt|deletedAt)" \
    || echo "  ✗ missing audit fields"
done
```

## Passo 6 — Persistir findings (formato canônico)

```yaml
# findings.yaml (em .agents/runs/findings-<ts>/ ou local)
- id: prisma-N1-001
  title: "Query N+1 em UserRepository.findAllWithRoles"
  severity: P1
  location: "apps/api/src/modules/users/infrastructure/persistence/user.prisma-repository.ts:42"
  cause: "findMany() sem include/select; cada iteração busca roles em query separada."
  impact: "Latência p95 12ms → 380ms com N=50; satura connection pool."
  evidence: "EXPLAIN mostra 51 queries; log mostra N+1 repetido."
  fix: "prisma.user.findMany({ include: { roles: true } }) ou dataloader."
  breaking_change: false
  lens_violated: []   # ex: ["H1"] se for boundary DDD
```

## Passo 7 — Devolver ao `finding-orchestrator`

Ele classifica severity final, deduplica contra issues abertas via `gh issue list --search`, e decide P0/P1 viram issue (P2 só relatório).

## Erros comuns

| Erro | Causa | Fix |
|---|---|---|
| Drift entre `schema.prisma` e `migrations/` | Migration não commitada, ou migration vazia | **Reportar como finding**, com `evidence` = output de 4.1–4.3. Não aplicar correction: auditoria não escreve migration. O conserto é do implementador (`pnpm exec prisma migrate dev` a partir de `apps/api`, ou `migrate deploy` no CI). |
| `grep @prisma/client` retorna vazio em modules | Modules não usam Prisma direto (correto — repository pattern) | Esperado; não reportar como finding |
| `find` retorna vazio em `*repository.ts` | Repositories nomeados fora do padrão (ex: `users.repo.ts`) | Não é finding; ajustar grep se quiser cobrir mais patterns |
| Auditoria roda em main com migrations não-deployadas | Working tree dirty | `git status` antes; abortar se houver migrations uncommitted |

## Saída

- `findings.yaml` com lista canônica (id, title, severity, location, cause, impact, evidence, fix)
- Sucesso = `findings_count` numérico; nenhuma exception; nenhum comando retornou código não-zero sem tratamento

## Referências

- Agent: `.agents/agents/prisma-db-specialist.md` (papel, coordenação, anti-padrões)
- Convenção: `.agents/specs/conventions/evolucao-agents.md`
- ADR-0001: DDD/Hexagonal + auditoria
- Prisma docs: <https://www.prisma.io/docs>
