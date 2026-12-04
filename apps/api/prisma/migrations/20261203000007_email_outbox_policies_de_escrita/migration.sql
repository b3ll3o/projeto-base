-- Migration: email_outbox — as POLICIES DE ESCRITA (T8, 2026-12-03).
--
-- ⚠️ POR QUE ESTA MIGRATION EXISTE (MEDIDO 2026-12-03, no teste de ponta a
-- ponta contra o Redis e o Mailpit de verdade):
--
-- o dispatcher reclaimed a linha com
--
--   SELECT ... FROM email_outbox
--   WHERE "dispatched_at" IS NULL AND ...
--   FOR UPDATE SKIP LOCKED
--
-- e DEVOLVEU ZERO LINHAS — enquanto a MESMA query sem o `FOR UPDATE`
-- devolvia 1. MEDIDO:
--
--   sem FOR UPDATE SKIP LOCKED: 1
--   com FOR UPDATE SKIP LOCKED: 0
--
-- A CAUSA é o comportamento do Postgres com RLS: um `SELECT ... FOR UPDATE`
-- aplica as policies de SELECT **E DE UPDATE** — e uma tabela sem policy de
-- UPDATE devolve ZERO linhas para o travamento (fail-closed). A tabela
-- tinha só as policies de LEITURA e de INSERÇÃO.
--
-- O MESMO defeito atingia o worker, e em SILÊNCIO: `marcarEnviado` e
-- `marcarFalho` são `updateMany` (a policy de UPDATE se aplica) e `apagar`
-- é `deleteMany` (a policy de DELETE) — sem policy, eles afetam ZERO linhas
-- e NÃO DAREM ERRO. O worker marcaria o email como enviado sem ter
-- enviado, e a linha nunca seria podada.
--
-- ⚠️ A REGRA QUE FICA: uma tabela com RLS e escrita precisa da policy de
-- cada verbo que a aplicação usa — e "não há policy" não é "sem filtro",
-- é "nenhuma linha afetada".

-- A ATUALIZAÇÃO (o worker marca enviado/falho).
--
-- O predicado é o da leitura: a sessão de uma empresa só alcança a fila
-- DAQUELA empresa — e o `false` do segundo argumento mantém a linha global
-- (o payload do reset de senha) invisível para ela. Quem escreve é o
-- WORKER, com a credencial de sistema (escopo `'*'`), que o predicado aceita.
CREATE POLICY email_outbox_atualizacao ON email_outbox FOR UPDATE
    USING (no_escopo_atual(tenant_id, false))
    WITH CHECK (no_escopo_atual(tenant_id, false));

-- A REMOÇÃO (a poda: a linha morre depois do envio, e o segredo que ela
-- carregava morre com ela).
CREATE POLICY email_outbox_remocao ON email_outbox FOR DELETE
    USING (no_escopo_atual(tenant_id, false));
