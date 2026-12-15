-- 20261214000004 — o perfil EXPLÍCITO é da empresa, e a demissão vale para
-- quem já estava apagado
--
-- Duas correções nas funções que a `20261214000002` e a `20261214000003`
-- criaram. Elas NÃO podiam ser feitas editando aqueles arquivos: MEDIDO em
-- 2026-12-15, o banco local já tinha as duas aplicadas, e `prisma migrate
-- deploy` com o arquivo editado responde `No pending migrations to apply` e
-- sai com 0 — quem já aplicou não recebe a função nova, em silêncio. Por isso
-- esta migration é ADITIVA, pelo mesmo motivo da `20261214000003`.
--
-- ⚠️ A assinatura, `LANGUAGE plpgsql`, `SECURITY DEFINER` e
-- `SET search_path` são repetidos LITERALMENTE: `CREATE OR REPLACE FUNCTION`
-- com a mesma assinatura preserva os `GRANT` de `20261020000004` e
-- `20261027000001`, e omitir qualquer um destes três derruba o `search_path`
-- fixado ou o privilégio.
--
-- ⚠️ A ASSINATURA HMAC continua cobrindo o `p_profile_id` CRU: `v_corpo` é
-- montado ANTES de resolver o padrão.

-- 1. `criar_membership`: o perfil EXPLÍCITO tem de ser da empresa do argumento
-- ou GLOBAL — o mesmo conjunto que a leitura (`findProfileId`) e a escrita
-- (`atribuirPerfil`) aceitam. Sem esta conferência, um argumento errado grava
-- o perfil da vizinha: a função é `SECURITY DEFINER`, e a RLS não barra quem
-- a função já é. Um id que não existe cai aqui também (antes a FK `23503` do
-- `INSERT` o pegava), e por isso a mensagem nomeia as duas causas. Nenhum
-- chamador da aplicação passa perfil alheio (medido: convite passa NULL, e o
-- onboarding passa o `gerente` da empresa que acabou de criar) — isto é
-- defense in depth para o próximo chamador.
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

  -- O perfil PADRÃO (argumento NULL) é o `funcionario` DA EMPRESA DO ARGUMENTO
  -- — nunca um perfil global, e nunca o de outra empresa.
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

  IF NOT EXISTS (
    SELECT 1 FROM profiles
     WHERE id = v_perfil AND (tenant_id = p_tenant_id OR tenant_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'perfil de outra empresa ou inexistente: a membership nao pode vestir perfil alheio'
      USING ERRCODE = '23514';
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

-- 2. O trigger: a demissão vem ANTES da guarda de `deleted_at`. Soft-delete e
-- troca de perfil na MESMA escrita (`save` lista `profile_id`) saíam pela
-- guarda, e o vínculo nunca era removido; o restore, que repete o perfil, sai
-- pela guarda de cima — e o ex-admin ficava na empresa do sistema. A conta
-- apagada continua não sendo promovida; só a demissão é decidida antes.
--
-- ⚠️ O trigger continua sem levantar exceção, pelo mesmo motivo da
-- `20261214000002`: `save` lista `profile_id` em toda escrita de usuário.
CREATE OR REPLACE FUNCTION users_vincula_administrador_do_sistema()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_empresa  uuid;
  v_gerente  uuid;
  v_era_admin boolean;
  v_eh_admin  boolean;
BEGIN
  -- `save` lista `profile_id` em TODA escrita de usuário: sem esta guarda,
  -- renomear ou trocar o e-mail de um admin do sistema pagaria a consulta e o
  -- upsert de novo. Ela é só economia — quem decide é o `WHERE` do
  -- `ON CONFLICT DO UPDATE` lá embaixo.
  IF TG_OP = 'UPDATE' AND NEW.profile_id IS NOT DISTINCT FROM OLD.profile_id THEN
    RETURN NULL;
  END IF;

  -- O predicado é o MESMO nos dois lados, e exige perfil GLOBAL com
  -- `is_admin`: um dono de empresa consegue escrever `users.profile_id` = o
  -- `gerente` dele, e sem `tenant_id IS NULL` isso viraria escalada para
  -- dentro da empresa do sistema — ou, no ramo da demissão, a remoção do
  -- vínculo de outra pessoa.
  v_era_admin := TG_OP = 'UPDATE' AND OLD.profile_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM profiles p
     WHERE p.id = OLD.profile_id AND p.tenant_id IS NULL AND p.is_admin
  );
  v_eh_admin := NEW.profile_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM profiles p
     WHERE p.id = NEW.profile_id AND p.tenant_id IS NULL AND p.is_admin
  );

  IF v_era_admin AND NOT v_eh_admin THEN
    DELETE FROM tenant_memberships m
     USING tenants t, profiles p
     WHERE m.user_id = NEW.id
       AND t.administradora_do_sistema
       AND m.tenant_id = t.id
       AND m.role = 'gerente'
       AND p.id = m.profile_id
       AND p.tenant_id = t.id
       AND p.slug = 'gerente';
    RETURN NULL;
  END IF;

  -- A conta apagada não é promovida; a demissão, acima, já foi decidida.
  IF NEW.deleted_at IS NOT NULL OR NOT v_eh_admin THEN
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
