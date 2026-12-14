-- 20261214000000 — a coluna que marca a empresa que administra o sistema
--
-- A demanda: "todos os usuários do sistema devem fazer parte de alguma
-- empresa, incluindo os admins do sistema, que devem fazer parte da empresa
-- que administra o sistema". Não existe empresa do sistema hoje (o seed não
-- cria tenant), então a empresa é criada pela migration de dados seguinte
-- (`20261214000001`) — aqui só nasce a marca.
--
-- A coluna é IMUNE À APLICAÇÃO. Um `tenant.update` que ligasse
-- `administradora_do_sistema` criaria uma segunda "empresa do sistema" e o
-- admin do sistema passaria a ser gerente de uma empresa escolhida por quem
-- escreve. Por isso o `REVOKE UPDATE` de TABELA vem antes do `GRANT` por
-- COLUNA: um `REVOKE` de coluna não subtrai um `GRANT` de tabela (precedente
-- em `20261020000005:88-91`).

ALTER TABLE "tenants" ADD COLUMN "administradora_do_sistema" BOOLEAN NOT NULL DEFAULT false;

-- Só UMA empresa pode ser administradora. Índice único PARCIAL: no Postgres
-- `false = false` é verdadeiro, então um índice único cheio barraria a
-- segunda empresa comum do sistema inteiro.
CREATE UNIQUE INDEX "tenants_administradora_do_sistema_unica"
  ON "tenants" ("administradora_do_sistema")
  WHERE "administradora_do_sistema";

REVOKE UPDATE ON "tenants" FROM app_runtime, app_system;
GRANT UPDATE ("name", "updated_at", "version") ON "tenants" TO app_runtime, app_system;
