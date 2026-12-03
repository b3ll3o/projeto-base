-- Migration: email_outbox — a OUTBOX de email (T3 do plano de email
-- transacional, 2026-12-03).
--
-- O QUE ELA FECHA
--
-- O email é um EFEITO COLATERAL de uma mutação de negócio (a conta foi
-- criada; o perfil mudou; a conta foi bloqueada). A regra ED8 do repo diz
-- que a mutação e o registro do efeito colateral são a MESMA transação —
-- foi o que o PR #194 consertou para a trilha de auditoria, e não é para se
-- regredir agora.
--
-- A outbox é o jeito de HONRAR essa regra sem enviar email de dentro da
-- transação:
--
--   1. o use case publica o evento de domínio;
--   2. o handler devolve o `PendingEmail`;
--   3. o `save()` grava a MUTAÇÃO e a LINHA DA OUTBOX na mesma transação;
--   4. depois do commit, um dispatcher reclama a linha e a fila envia.
--
-- A alternativa (enviar o email dentro da transação) tem dois defeitos que
-- esta tabela não tem:
--
--   - o SMTP é LENTO e externo: a transação ficaria aberta esperando a
--     rede, segurando lock de escrita da conta;
--   - um crash entre o envio e o commit manda o email de uma mutação que
--     NUNCA EXISTIU — e a pessoa recebe um aviso de algo que não aconteceu.
--
-- ⚠️ O `payload` GUARDA O TOKEN CRU do reset de senha, em claro, até a poda.
-- É o preço do envio confiável: o segredo não pode ir no evento (ED7 mede o
-- NOME do campo declarado) nem na fila (o job leva só o id da linha). A
-- retenção — a poda do que já foi enviado — é a tarefa que fecha esse furo,
-- e ela está registrada como pendência com dono.
--
-- ⚠️ O `tenant_id` É NULLABLE, e o NULL SIGNIFICA ALGO: email GLOBAL
-- (recuperação de senha, login em dispositivo novo, conta bloqueada) ou
-- email DE EMPRESA (o convite). A distinção é o que a RLS abaixo mede.
--
-- A RLS É FAIL-CLOSED, e é deliberada: a policy de leitura usa
-- `no_escopo_atual(tenant_id, false)` — o segundo argumento é `false`, então
-- a LINHA GLOBAL (tenant_id NULL) é INVISÍVEL para a sessão de uma empresa.
-- Uma sessão de empresa que alcança a linha global leria o payload de um
-- reset de senha. O dispatcher usa a CREDENCIAL DE SISTEMA (escopo `'*'`),
-- que o predicado aceita — e é a única que lê tudo.
--
-- ⚠️ O `REVOKE` NÃO É GUARDADO, e é DELIBERADO (a mesma razão da migration
-- `20261125000000_tentativas_de_login`): um `REVOKE` de papel inexistente
-- falha, e falhar alto trava a cadeia de migrations — é melhor do que
-- abrir a tabela em silêncio.

-- ---------------------------------------------------------------------------
-- 1. A tabela
-- ---------------------------------------------------------------------------
--
-- Os instantes de tempo são INSTANTES ABSOLUTOS — `timestamptz`, e não
-- `timestamp` (ADR-0007): o dispatcher compara com `now()`, e um relógio de
-- parede sem fuso deslocaria a comparação em horas.
--
-- ⚠️ `updated_at` NÃO tem DEFAULT: no schema, `@updatedAt` é client-side
-- (o Prisma escreve o valor). Um DEFAULT aqui seria DRIFT — o `migrate
-- diff` proporia dropar o default.
CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "template" TEXT NOT NULL,
    "recipient_email" TEXT NOT NULL,
    "recipient_name" TEXT,
    "reference" TEXT,
    "payload" JSONB NOT NULL,
    "tenant_id" UUID,
    "dispatched_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "failed_at" TIMESTAMPTZ(6),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id"),
    -- A LINHA NÃO PODE TER SIDO ENVIADA E FALHADA. Sem esta CHECK, um
    -- reenvio depois de uma falha deixaria a linha com os dois instantes
    -- preenchidos, e o dispatcher não saberia qual deles vale.
    CONSTRAINT "email_outbox_estado_consistente" CHECK (
        NOT ("sent_at" IS NOT NULL AND "failed_at" IS NOT NULL)
    )
);

-- O dispatcher varre por aqui: as linhas que NINGUÉM reclamou.
CREATE INDEX "email_outbox_dispatched_at_created_at_idx" ON "email_outbox" ("dispatched_at", "created_at");
-- O fallback da contagem de envio (o rate limit por destinatário).
CREATE INDEX "email_outbox_recipient_email_created_at_idx" ON "email_outbox" ("recipient_email", "created_at");
-- A RLS filtra por `tenant_id`.
CREATE INDEX "email_outbox_tenant_id_idx" ON "email_outbox" ("tenant_id");

-- ---------------------------------------------------------------------------
-- 2. O isolamento (RLS) — a segunda linha
-- ---------------------------------------------------------------------------
--
-- A RLS é a SEGUNDA linha: a primeira é o `where` do repositório. Ela vale
-- mesmo quando o código de aplicação erra — que é o motivo de existir.
--
-- ⚠️ Sem `FORCE ROW LEVEL SECURITY` (deliberado, como nas outras tabelas):
-- o dono do schema ignora RLS por padrão, e é o dono que roda as migrations
-- e o seed. Quem é protegido é o papel COMUM — `app_runtime`.
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;

-- A LEITURA: a sessão de uma empresa só enxerga as linhas DAQUELA empresa.
-- A linha global (tenant_id NULL) NÃO entra — o `false` do segundo
-- argumento é o fail-closed.
CREATE POLICY email_outbox_leitura ON email_outbox FOR SELECT
    USING (no_escopo_atual(tenant_id, false));

-- A INSERÇÃO: o mesmo predicado. Quem escreve a linha é o PRODUTOR da
-- mutação, e ele sabe de quem é o email.
CREATE POLICY email_outbox_insercao ON email_outbox FOR INSERT
    WITH CHECK (no_escopo_atual(tenant_id, false));

-- A ATUALIZAÇÃO (o worker marca enviado/falho) e a REMOÇÃO (a poda) rodam
-- com a CREDENCIAL DE SISTEMA, cujo escopo é `'*'` — o predicado aceita.
-- Não há policy de UPDATE/DELETE para o runtime: o runtime não tem o verbo.

-- ---------------------------------------------------------------------------
-- 3. Quem chega nesta tabela
-- ---------------------------------------------------------------------------
--
-- O runtime da aplicação (o papel que a API usa no dia a dia) só INSERE: a
-- linha é o efeito colateral da mutação, e quem escreve é o `save()` que
-- já está dentro da transação da mutação. Ele não precisa ler, não precisa
-- atualizar e não precisa apagar.
--
-- Quem LÊ, DESPACHA e MARCA é o WORKER, com a credencial de sistema — o
-- mesmo caminho do `login_tentativas` (que também é de autenticação, e também
-- é só do `app_system`).
REVOKE ALL ON email_outbox FROM PUBLIC;
REVOKE ALL ON email_outbox FROM app_runtime;
GRANT INSERT ON email_outbox TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON email_outbox TO app_system;
