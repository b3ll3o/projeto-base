-- Migration: invitations.token_hash — PASSO 2 de 3, o BACKFILL (T3 do plano
-- de email transacional, 2026-12-03).
--
-- O QUE ELA FAZ
--
-- Preenche a coluna `token_hash` com o SHA-256 do `token` que já existe.
-- A coluna está NULLABLE desde a migration anterior (passo 1) e vira NOT
-- NULL na seguinte (passo 3).
--
-- ⚠️ O BACKFILL É IDEMPOTENTE, e isso é uma PROPRIEDADE a medir: o
-- `WHERE token_hash IS NULL` faz o UPDATE não tocar nas linhas já
-- preenchidas — rodar a migration 2× produz a MESMA contagem. A spec
-- (`invitation-token-hash.integration.spec.ts`) prova isso aplicando o
-- UPDATE duas vezes e comparando.
--
-- ⚠️ `digest()` é da extensão `pgcrypto`, que já está instalada (a
-- migration `20261020000004_membership_insert_via_definer` roda
-- `CREATE EXTENSION IF NOT EXISTS pgcrypto`). O `encode(..., 'hex')` é o
-- que transforma o bytea em texto — e é o mesmo formato que o código
-- calcula em Node (`createHash('sha256').update(token).digest('hex')`).
-- Um hex em maiúsculas quebraria a comparação; o Postgres devolve
-- minúsculas.
--
-- ⚠️ POR QUE O `token IS NOT NULL`: a coluna `token` é NOT NULL hoje, mas
-- o passo 3 do plano vai torná-la nullable (para o produtor que só grava
-- hash). O filtro deixa o backfill pronto para esse dia — e, hoje, não
-- muda nada.

UPDATE "invitations"
SET "token_hash" = encode(digest("token", 'sha256'), 'hex')
WHERE "token_hash" IS NULL
  AND "token" IS NOT NULL;
