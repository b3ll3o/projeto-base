-- Migration: user_devices — os DISPOSITIVOS CONHECIDOS (T3 do plano de email
-- transacional, 2026-12-03).
--
-- O QUE ELA FECHA
--
-- O gatilho "login em dispositivo novo" não tinha BASE: não existia
-- user-agent nem fingerprint persistido, e o email seria um palpite. A
-- tabela é a base do "é o mesmo dispositivo?".
--
-- ⚠️ O QUE NÃO FICA AQUI: o USER-AGENT em claro. Ele é fingerprint de
-- navegador — dado pessoal, e dado que muda sozinho (versão do navegador,
-- sistema operacional, um plugin). O que fica é o SHA-256 dele, que serve
-- para PERGUNTAR "é o mesmo dispositivo? e não como ele é".
--
-- ⚠️ A TABELA NÃO TEM `tenant_id` E NÃO TEM RLS: o escopo do dispositivo é
-- a CONTA, não a empresa (o login é pré-tenant — a busca da conta é no
-- bucket de sistema). O alcance real é o `REVOKE` abaixo.
--
-- ⚠️ O `REVOKE` NÃO É GUARDADO (a mesma razão das outras tabelas de
-- autenticação): um `REVOKE` de papel inexistente falha, e falhar alto
-- trava a cadeia de migrations.

CREATE TABLE "user_devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    -- O SHA-256 do user-agent, em hex. O UNIQUE por usuário impede que o
    -- mesmo dispositivo seja contado duas vezes.
    "device_hash" TEXT NOT NULL,
    -- A ÚLTIMA vez que este dispositivo autenticou. É o que responde
    -- "quando essa pessoa usou o celular".
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "user_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_devices_user_id_device_hash_key" ON "user_devices" ("user_id", "device_hash");
CREATE INDEX "user_devices_user_id_idx" ON "user_devices" ("user_id");

-- O login acontece ANTES de existir empresa: o dispositivo é registrado no
-- bucket de SISTEMA, como o `login_tentativas` (que é a mesma fronteira).
REVOKE ALL ON user_devices FROM PUBLIC;
REVOKE ALL ON user_devices FROM app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_devices TO app_system;
