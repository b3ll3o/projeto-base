-- Migration: invitations.token_hash — PASSO 1 de 3 (T3 do plano de email
-- transacional, 2026-12-03).
--
-- A CONVENÇÃO `migracao-de-dados.md` tem 3 passos: add nullable → backfill →
-- drop. Esta é a migration do PASSO 1 (a coluna nasce NULLABLE); o
-- backfill é a `20261203000004` e o `SET NOT NULL` é a `20261203000005`.
--
-- POR QUE O HASH DO TOKEN DE CONVITE
--
-- O token do convite é o SEGREDO que prova que o convite foi emitido. Com
-- mailer no repo, ele sai pelo EMAIL e a resposta HTTP volta sem token (a
-- T11 troca o produtor). A linha guarda o HASH do token — e o aceite passa a
-- comparar por hash (`buscarConvitePorHash(sha256(token))`).
--
-- ⚠️ POR QUE SHA-256 E NÃO ARGON2: o token de convite tem entropia alta
-- (64 hex = 256 bits, gerado pelo servidor) — não há dicionário para
-- atacar. Argon2 é para senha, que a pessoa escolhe. E o hash dispensa
-- "pepper", que quebraria o backfill do passo 2 (o pepper morre com o
-- processo).
--
-- ⚠️ A COLUNA NASCE NULLABLE, e é de propósito: um `NOT NULL` aqui
-- quebraria o INSERT de um convite novo entre o passo 1 e o passo 3 (o
-- código ainda grava o token em claro). O índice único sobre uma coluna
-- nullable aceita vários NULLs no Postgres — que é o que a transição
-- precisa.
--
-- ⚠️ O `DROP` da coluna `token` NÃO é aqui: é de um PR posterior, quando o
-- código já lê por hash e já enfileira o email. Dropar aqui deixaria o
-- produtor sem como gravar o convite.

ALTER TABLE "invitations" ADD COLUMN "token_hash" TEXT;

CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations" ("token_hash");
