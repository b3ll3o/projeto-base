-- 20261214000003 — quem deixa de ser admin do sistema sai da empresa administradora
--
-- A migration `20261214000002` vincula o admin do sistema à empresa
-- administradora como `gerente`, e só fazia isso: a demissão (o
-- `users.profile_id` deixa de apontar para um perfil global com `is_admin`)
-- deixava o vínculo para trás. O ex-admin continuava `gerente` da empresa que
-- administra o sistema, e o login — que para quem não é admin global escolhe
-- a PRIMEIRA empresa da lista — o levaria para lá com `isAdmin` no escopo
-- dela. É privilégio residual.
--
-- A correção é o ramo da DEMISSÃO: quando o perfil global deixa de ser admin,
-- sai o vínculo de `gerente` que a promoção criou. A conta continua lá; sem
-- empresa, o login a leva a criar uma.
--
-- ⚠️ Só sai o vínculo com a forma que a promoção cria (`role = 'gerente'` e
-- o perfil `gerente` da administradora). Um vínculo com outro perfil — dado
-- que ninguém produz, mas que uma base antiga pode ter — não é tocado.
--
-- ⚠️ O trigger continua sem levantar exceção, pelo mesmo motivo da
-- `20261214000002`: `save` lista `profile_id` em toda escrita de usuário.
--
-- ⚠️ Esta migration é ADITIVA (substitui a função por `CREATE OR REPLACE`) em
-- vez de editar a `20261214000002`: quem já aplicou a anterior não precisa
-- reaplicar nada, e o checksum de uma migration já aplicada não muda.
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
  -- upsert de novo, e um `UPDATE` que repete o mesmo perfil re-promoveria
  -- quem foi rebaixado de propósito.
  IF TG_OP = 'UPDATE' AND NEW.profile_id IS NOT DISTINCT FROM OLD.profile_id THEN
    RETURN NULL;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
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

  IF NOT v_eh_admin THEN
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
