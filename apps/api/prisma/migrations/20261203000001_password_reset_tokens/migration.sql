-- Migration: password_reset_tokens — o TOKEN de recuperação de senha
-- (T3 do plano de email transacional, 2026-12-03).
--
-- O QUE ELA FECHA
--
-- Não existe fluxo de recuperação de senha no repo: quem esquecia a senha
-- ficava sem caminho (G-005 do snapshot do plano). A tabela é o registro do
-- token pedido — e o token CRU NÃO FICA AQUI.
--
-- ⚠️ POR QUE SHA-256 E NÃO ARGON2:
--
-- o argon2 é para SENHA — a senha é escolhida pela pessoa, e por isso é de
-- baixa entropia (o dicionário é o ataque). O token de recuperação é
-- gerado pelo SERVIDOR com 256 bits de entropia (`crypto.randomBytes`):
-- não há dicionário para atacar, e um SHA-256 basta.
--
-- E por que o hash dispensa "pepper" (o segredo que o servidor mistura): um
-- pepper quebraria o BACKFILL — a coluna é preenchida por UPDATE, e o
-- pepper morre com o processo. (O repo usa pepper em `idempotency`, onde
-- o valor é derivado do REQUERENTE.)
--
-- ⚠️ A TABELA NÃO TEM `tenant_id` E NÃO TEM RLS: o escopo do token é a
-- CONTA, não a empresa. Não há policy que case as duas — e uma policy que
-- não filtra nada é pior do que nenhuma. O alcance real da tabela é o
-- `REVOKE` abaixo.
--
-- ⚠️ O `REVOKE` NÃO É GUARDADO (a mesma razão de `20261125000000_
-- tentativas_de_login`): um `REVOKE` de papel inexistente falha, e falhar
-- alto trava a cadeia de migrations.
--
-- ⚠️ O CONSUMO É ÚNICO E ATÔMICO — e a atomicidade é do CÓDIGO, não da
-- tabela: o reset marca o token com um UPDATE que só bate em linha sem
-- `used_at` (`WHERE used_at IS NULL`) e confere que afetou 1 linha. Dois
-- resets simultâneos com o mesmo token: um ganha, o outro pega 0 linhas.
-- Por isso não há CHECK de unicidade parcial aqui: dois tokens do MESMO
-- usuário ao mesmo tempo são legítimos — e o primeiro só é invalidado
-- quando o segundo é CONSUMIDO (o consumo marca todos os tokens pendentes
-- da conta como usados).

CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    -- O SHA-256 do token cru, em hex. UNIQUE: o token é o que prova o pedido.
    "token_hash" TEXT NOT NULL,
    -- A VALIDADE (15 minutos, no código). O token expirado é lixo que a
    -- poda leva — e a poda é o que impede a tabela de crescer para sempre.
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    -- O CONSUMO. NULL = o token ainda vale.
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id"),
    -- A FK é `CASCADE`: apagar a conta (hard delete) apaga os tokens dela —
    -- um token de reset de uma conta que não existe é lixo que o atacante
    -- pode tentar usar.
    CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens" ("token_hash");
CREATE INDEX "password_reset_tokens_user_id_expires_at_idx" ON "password_reset_tokens" ("user_id", "expires_at");

-- O pedido de reset acontece ANTES de existir empresa (o login também
-- acontece: não há header de tenant, e a busca da conta é no bucket de
-- SISTEMA). O token segue o mesmo caminho — credencial de SISTEMA, e o
-- runtime da aplicação não alcança esta tabela.
REVOKE ALL ON password_reset_tokens FROM PUBLIC;
REVOKE ALL ON password_reset_tokens FROM app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON password_reset_tokens TO app_system;
