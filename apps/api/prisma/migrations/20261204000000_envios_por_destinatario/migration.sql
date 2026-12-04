-- Migration: o REGISTRO DURÁVEL dos envios por destinatário (revisão do PR #208).
--
-- POR QUE ESTA TABELA EXISTE
--
-- O limite de envio por destinatário contava as linhas da `email_outbox` — e
-- a linha é APAGADA depois do envio (é o que mata o segredo que ela carrega),
-- então o limite contava ZERO assim que o worker worked: 3 pedidos, 3 linhas,
-- podadas em ~5 s, e o 4º pedido passava.
--
-- O registro do envio precisa ser DURÁVEL (não pode depender de uma poda) e
-- ATÔMICO com a decisão (contar e gravar em transações separadas deixa N
-- pedidos paralelos passarem juntos — o ataque "varia o IP" é paralelo).
-- Esta tabela é esse registro: uma linha por envio autorizado, apagada
-- quando sai da janela.
--
-- ⚠️ A CHAVE é `<fluxo>:<e-mail>` (`reset:`, `convite:`): os orçamentos são
-- SEPARADOS por fluxo, para um pedido de reset disparado por um atacante não
-- barrar o convite legítimo de um gerente para o mesmo e-mail.

CREATE TABLE "envios_por_destinatario" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    -- A chave do orçamento: `<fluxo>:<e-mail normalizado>`.
    "chave" TEXT NOT NULL,
    -- Quando o envio foi autorizado.
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "envios_por_destinatario_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "envios_por_destinatario_chave_criado_em_idx" ON "envios_por_destinatario" ("chave", "criado_em");
-- A poda é por janela (todas as chaves), e não por chave: a linha de um
-- e-mail que ninguém pediu de novo sairia para sempre.
CREATE INDEX "envios_por_destinatario_criado_em_idx" ON "envios_por_destinatario" ("criado_em");

-- A credencial é a de SISTEMA (o limite é global, e o runtime não alcança
-- esta tabela) — o mesmo desenho de `password_reset_tokens`.
REVOKE ALL ON envios_por_destinatario FROM PUBLIC;
REVOKE ALL ON envios_por_destinatario FROM app_runtime;
GRANT SELECT, INSERT, DELETE ON envios_por_destinatario TO app_system;

-- O reclaim da outbox (`dispatched_at IS NULL OR dispatched_at < $1`) deixou
-- de usar o índice `(dispatched_at, created_at)`: o `OR` vira Seq Scan
-- (medido: 0,58 ms → 21,39 ms numa tabela de 200k linhas). O índice PARCIAL
-- só tem as linhas que ainda podem ser reclamadas, e o Prisma não expressa
-- índice parcial — por isso ele vive só aqui (ver o comentário do model
-- `EmailOutbox`).
CREATE INDEX "email_outbox_pendentes_idx" ON "email_outbox" ("dispatched_at", "created_at")
    WHERE "sent_at" IS NULL AND "failed_at" IS NULL;
