-- Migration: invitations — o `token_hash` OBRIGATÓRIO (T11, 2026-12-03).
--
-- ⚠️ POR QUE ESTA MIGRATION EXISTE (e por que o passo 3 do backfill ficou
-- para cá):
--
-- o `SET NOT NULL` do `token_hash` só pode acontecer quando o CÓDIGO já
-- escreve o hash — e o código passou a escrever na T11 (o segredo do convite
-- sai pelo EMAIL, e a linha guarda só o hash).
--
-- Fez isso depois (e não antes):
--   1. com `NOT NULL` e o código gravando só o token em claro, TODO convite
--      novo quebrava com um erro de coluna;
--   2. e o `token` em claro vira NULLABLE na mesma migração — porque é
--      AGORA que ninguém o escreve. As linhas já emitidas (antes do email)
--      mantêm o token antigo, e o `DROP` fica para um PR posterior.
--
-- ⚠️ O `SET NOT NULL` EXIGE QUE NÃO HAJA NULL — e o backfill da migration
-- `20261203000004` preencheu todas as linhas. Se alguma linha tivesse
-- escapado, esta migration FALHA — e falhar alto é melhor do que deixar a
-- coluna meio preenchida: o aceite passaria a falhar em silêncio.
--
-- ⚠️ E OS LINKS ANTIGOS CONTINUAM VALENDO: o aceite passa a comparar por
-- HASH, e o hash delas foi preenchido pelo backfill. A pessoa que recebeu
-- o convite antes da mudança não perde o convite.

ALTER TABLE "invitations" ALTER COLUMN "token" DROP NOT NULL;
ALTER TABLE "invitations" ALTER COLUMN "token_hash" SET NOT NULL;
