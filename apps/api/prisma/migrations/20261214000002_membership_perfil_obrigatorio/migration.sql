-- 20261214000002 — nenhuma membership nasce sem perfil
--
-- Três coisas, nesta ordem:
--   1. `criar_membership` resolve `p_profile_id` NULL para o `funcionario` da
--      empresa do argumento;
--   2. a coluna `tenant_memberships.profile_id` vira `NOT NULL`;
--   3. o trigger que vincula o admin do sistema à empresa administradora.
--
-- ⚠️ A ASSINATURA HMAC COBRE O `p_profile_id` CRU. `v_corpo` é montado ANTES
-- de resolver o padrão: resolver antes faria todo convite (que chama a função
-- com `NULL`) morrer com `42501 assinatura invalida`, porque a aplicação
-- assina o corpo com o argumento que ela passou.
--
-- ⚠️ A assinatura, `LANGUAGE plpgsql`, `SECURITY DEFINER` e
-- `SET search_path` são repetidos LITERALMENTE: `CREATE OR REPLACE FUNCTION`
-- com a mesma assinatura preserva os `GRANT` de `20261020000004` e
-- `20261027000001`, e omitir qualquer um destes três derruba o `search_path`
-- fixado ou o privilégio.
CREATE OR REPLACE FUNCTION criar_membership(
  p_user_id     uuid,
  p_tenant_id   uuid,
  p_role        text DEFAULT 'member',
  p_profile_id  uuid DEFAULT NULL,
  p_assinatura  text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id    uuid;
  v_corpo text;
  v_esperado text;
  v_perfil uuid;
BEGIN
  v_corpo := corpo_de_membership(p_user_id, p_tenant_id, p_role, p_profile_id);

  SELECT encode(
           hmac(convert_to(v_corpo, 'UTF8'), segredo, 'sha256'),
           'hex'
         )
    INTO v_esperado
    FROM chaves_de_assinatura
   WHERE nome = 'membership';

  IF v_esperado IS NULL THEN
    RAISE EXCEPTION 'chave de assinatura ausente para membership' USING ERRCODE = '42501';
  END IF;

  IF coalesce(p_assinatura, '') IS DISTINCT FROM v_esperado THEN
    RAISE EXCEPTION 'assinatura invalida para tenant_memberships' USING ERRCODE = '42501';
  END IF;

  -- A regra mora aqui, e não na aplicação: nenhum caminho (convite, seed,
  -- rota de perfil) contorna o banco. O perfil é o `funcionario` DA EMPRESA
  -- DO ARGUMENTO — nunca um perfil global, e nunca o de outra empresa.
  v_perfil := p_profile_id;
  IF v_perfil IS NULL THEN
    SELECT id INTO v_perfil
      FROM profiles
     WHERE tenant_id = p_tenant_id AND slug = 'funcionario';

    IF v_perfil IS NULL THEN
      RAISE EXCEPTION 'empresa sem perfil funcionario: a membership nao pode nascer sem perfil'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO tenant_memberships (
    id, user_id, tenant_id, role, profile_id, created_at, updated_at
  )
  VALUES (
    gen_random_uuid(),
    p_user_id,
    p_tenant_id,
    COALESCE(p_role, 'member'),
    v_perfil,
    now(),
    now()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- O reparo do `profile_id` também mora AQUI, e não só no passo 5 da
-- `20261214000001`: entre as duas migrations o app continua no ar, e um
-- convite aceito nessa janela chama a `criar_membership` ANTIGA, que grava
-- `profile_id` NULL. Sem esta repetição, a guarda abaixo abortaria em toda
-- reaplicação — a `000001` já está marcada como aplicada e não roda de novo.
UPDATE tenant_memberships m
   SET profile_id = p.id, updated_at = now()
  FROM profiles p
 WHERE m.profile_id IS NULL
   AND p.tenant_id = m.tenant_id
   AND p.slug = 'funcionario';

-- A guarda vem ANTES do `ALTER`: um `SET NOT NULL` que aborta no meio do
-- deploy deixa a coluna num estado que ninguém leu. A mensagem nomeia a
-- causa — o backfill `20261214000001` não rodou, ou a empresa não tem
-- `funcionario`.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM tenant_memberships WHERE profile_id IS NULL) THEN
    RAISE EXCEPTION 'existe membership sem perfil: o backfill 20261214000001 nao rodou ou a empresa nao tem perfil funcionario';
  END IF;
END
$$;

ALTER TABLE "tenant_memberships" ALTER COLUMN "profile_id" SET NOT NULL;

-- O admin do sistema é gerente da empresa que administra o sistema.
--
-- ⚠️ O TRIGGER NUNCA LEVANTA EXCEÇÃO. `save` lista `profile_id` em TODA
-- escrita de usuário (renomear, trocar e-mail, soft-delete, restore): um
-- `RAISE` aqui viraria lockout de conta. Sem administradora ou sem `gerente`,
-- ele simplesmente não vincula — e a ausência é asserção de teste.
--
-- ⚠️ O PERFIL GRAVADO É O `gerente` DA ADMINISTRADORA, NUNCA `NEW.profile_id`.
-- Um dono de empresa consegue escrever `users.profile_id` = `gerente` dele
-- (as travas R1/R2 só barram perfil alheio); sem o predicado
-- `tenant_id IS NULL AND is_admin`, isso viraria escalada para dentro da
-- empresa do sistema.
CREATE OR REPLACE FUNCTION users_vincula_administrador_do_sistema()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_empresa uuid;
  v_gerente uuid;
BEGIN
  -- `save` lista `profile_id` em TODA escrita de usuário: sem esta guarda,
  -- renomear ou trocar o e-mail de um admin do sistema pagaria a consulta e o
  -- upsert de novo, e um `UPDATE` que repete o mesmo perfil re-promoveria
  -- quem foi rebaixado de propósito.
  IF TG_OP = 'UPDATE' AND NEW.profile_id IS NOT DISTINCT FROM OLD.profile_id THEN
    RETURN NULL;
  END IF;

  IF NEW.deleted_at IS NOT NULL OR NEW.profile_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM profiles p
     WHERE p.id = NEW.profile_id AND p.tenant_id IS NULL AND p.is_admin
  ) THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_empresa FROM tenants WHERE administradora_do_sistema;
  IF v_empresa IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_gerente FROM profiles WHERE tenant_id = v_empresa AND slug = 'gerente';
  IF v_gerente IS NULL THEN
    RETURN NULL;
  END IF;

  -- `tenant_memberships.id` e `updated_at` não têm default no banco.
  INSERT INTO tenant_memberships (
    id, user_id, tenant_id, role, profile_id, created_at, updated_at, version
  )
  VALUES (
    gen_random_uuid(), NEW.id, v_empresa, 'gerente', v_gerente, now(), now(), 1
  )
  ON CONFLICT (user_id, tenant_id) DO UPDATE
    SET profile_id = EXCLUDED.profile_id,
        role = 'gerente',
        updated_at = now()
    WHERE tenant_memberships.profile_id IS DISTINCT FROM EXCLUDED.profile_id
       OR tenant_memberships.role IS DISTINCT FROM EXCLUDED.role;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS users_vincula_administrador_do_sistema ON users;

CREATE TRIGGER users_vincula_administrador_do_sistema
  AFTER INSERT OR UPDATE OF profile_id ON users
  FOR EACH ROW
  EXECUTE FUNCTION users_vincula_administrador_do_sistema();
