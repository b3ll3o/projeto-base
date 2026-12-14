-- 20261214000001 — a empresa que administra o sistema, e o perfil de quem
-- ainda não tinha um
--
-- Um único bloco `DO $$ … $$;`: o spec de migration aplica o arquivo inteiro
-- por `$executeRawUnsafe`, e vários statements na mesma chamada não é
-- comportamento confirmado.
--
-- A ordem importa: a empresa nasce antes do trio, o trio antes das
-- autorizações, e o vínculo de quem estava solto (4) e o reparo das
-- memberships sem perfil (5) antes de promover o admin global (6).
DO $$
DECLARE
  v_empresa  uuid;
  v_tenants  uuid[];
BEGIN
  -- 1. A administradora.
  SELECT id INTO v_empresa FROM tenants WHERE administradora_do_sistema;

  IF v_empresa IS NULL THEN
    -- `slug` é GLOBAL entre empresas: um `sistema` que não é administradora
    -- não pode ser reaproveitado, e criar outro com o mesmo slug violaria o
    -- índice. Falhar aqui é melhor do que migrar metade.
    IF EXISTS (SELECT 1 FROM tenants WHERE slug = 'sistema') THEN
      RAISE EXCEPTION 'existe uma empresa com slug sistema que nao e administradora: a empresa administradora nao pode ser criada';
    END IF;

    -- `tenants.id` e `tenants.updated_at` não têm default no banco (o
    -- `@default(uuid())` do schema é gerado no cliente).
    INSERT INTO tenants (id, name, slug, administradora_do_sistema, created_at, updated_at, version)
    VALUES (gen_random_uuid(), 'Administração do Sistema', 'sistema', true, now(), now(), 1)
    RETURNING id INTO v_empresa;
  END IF;

  -- 2. O trio em todo tenant que ainda não tem `funcionario` — inclusive a
  -- administradora recém-criada e a empresa legada do
  -- `20261022000001_papel_gerente_legado`, que ficou só com o perfil `admin`.
  SELECT array_agg(t.id) INTO v_tenants
    FROM tenants t
   WHERE NOT EXISTS (
           SELECT 1 FROM profiles p
            WHERE p.tenant_id = t.id AND p.slug = 'funcionario'
         );

  IF v_tenants IS NOT NULL THEN
    INSERT INTO profiles (id, slug, name, tenant_id, is_admin, is_system, created_at, updated_at, version)
    SELECT gen_random_uuid(), trio.slug, trio.nome, t.id, trio.admin, true, now(), now(), 1
      FROM tenants t
      CROSS JOIN (VALUES
                    ('gerente',     'Gerente',     true),
                    ('coordenador', 'Coordenador', false),
                    ('funcionario', 'Funcionário', false)
                  ) AS trio(slug, nome, admin)
     WHERE t.id = ANY(v_tenants)
    ON CONFLICT DO NOTHING;

    -- 3. As autorizações do trio, só das empresas que acabaram de ganhar o
    -- trio: um `gerente` que já existia é do dono da empresa, e o catálogo
    -- não pode reescrever o que ele já configurou.
    INSERT INTO authorizations (id, profile_id, permission_key, created_at, updated_at, version)
    SELECT gen_random_uuid(), p.id, c.chave, now(), now(), 0
      FROM profiles p
      CROSS JOIN (VALUES
                    ('gerente',     'users.read'),
                    ('gerente',     'users.write'),
                    ('gerente',     'users.delete'),
                    ('gerente',     'admin.manage-profiles'),
                    ('gerente',     'admin.manage-authorizations'),
                    ('gerente',     'admin.manage-users'),
                    ('gerente',     'admin.manage-feature-flags'),
                    ('gerente',     'audits.read'),
                    ('coordenador', 'users.read'),
                    ('coordenador', 'users.write'),
                    ('coordenador', 'audits.read'),
                    ('funcionario', 'users.read')
                  ) AS c(slug, chave)
     WHERE p.tenant_id = ANY(v_tenants) AND p.slug = c.slug
    ON CONFLICT DO NOTHING;
  END IF;

  -- Sem o `funcionario` e o `gerente` da administradora, os passos 4 e 6
  -- vinculariam ZERO linhas em silêncio (o `CROSS JOIN LATERAL` sobre nada
  -- não é erro), e a migration seguinte só acusa `profile_id IS NULL` — não
  -- usuário solto. Falhar aqui é melhor do que migrar metade.
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE tenant_id = v_empresa AND slug = 'funcionario')
     OR NOT EXISTS (SELECT 1 FROM profiles WHERE tenant_id = v_empresa AND slug = 'gerente') THEN
    RAISE EXCEPTION 'administradora sem o trio de perfis: o backfill nao pode vincular ninguem';
  END IF;

  -- 4. Quem não tem membership nenhuma e não está apagado entra na
  -- administradora como `member`/`funcionario`.
  INSERT INTO tenant_memberships (id, user_id, tenant_id, role, profile_id, created_at, updated_at, version)
  SELECT gen_random_uuid(), u.id, v_empresa, 'member', f.id, now(), now(), 1
    FROM users u
    CROSS JOIN LATERAL (
      SELECT id FROM profiles WHERE tenant_id = v_empresa AND slug = 'funcionario'
    ) f
   WHERE u.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM tenant_memberships m WHERE m.user_id = u.id)
  ON CONFLICT DO NOTHING;

  -- 5. A membership que nasceu sem perfil ganha o `funcionario` da PRÓPRIA
  -- empresa (o convite aceito entrava com `profile_id` NULL).
  UPDATE tenant_memberships m
     SET profile_id = p.id, updated_at = now()
    FROM profiles p
   WHERE m.profile_id IS NULL
     AND p.tenant_id = m.tenant_id
     AND p.slug = 'funcionario';

  -- 6. O admin do sistema (perfil GLOBAL com `is_admin`) vira `gerente` da
  -- administradora — mesmo quem já era membro de outra empresa.
  INSERT INTO tenant_memberships (id, user_id, tenant_id, role, profile_id, created_at, updated_at, version)
  SELECT gen_random_uuid(), u.id, v_empresa, 'gerente', g.id, now(), now(), 1
    FROM users u
    JOIN profiles pu ON pu.id = u.profile_id AND pu.tenant_id IS NULL AND pu.is_admin
    CROSS JOIN LATERAL (
      SELECT id FROM profiles WHERE tenant_id = v_empresa AND slug = 'gerente'
    ) g
   WHERE u.deleted_at IS NULL
  ON CONFLICT (user_id, tenant_id) DO UPDATE
    SET profile_id = EXCLUDED.profile_id,
        role = 'gerente',
        updated_at = now()
    WHERE tenant_memberships.profile_id IS DISTINCT FROM EXCLUDED.profile_id
       OR tenant_memberships.role IS DISTINCT FROM EXCLUDED.role;
END
$$;
