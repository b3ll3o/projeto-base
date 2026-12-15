// apps/api/src/modules/tenancy/infrastructure/persistence/tenancy-migration.integration.spec.ts
//
// pt-BR (Fase 2 do plano 2026-10-16-multi-tenant): o schema de tenancy, testado
// contra um Postgres de verdade (Testcontainers), não contra a geração do Prisma.
//
// POR QUE ESSE ARQUIVO EXISTE — e por que não é um spec de repositório:
// os invariantes da D3 **não são garantidos pelo schema.prisma**. O Prisma não
// tem índice parcial, então a unicidade de `profiles.slug` por tenant é SQL puro
// dentro da migration. Um spec que só perguntasse "o Prisma gerou?" ficaria verde
// com a migration errada. Aqui a migration é aplicada e o banco responde.
//
// O que é verificado:
//   1. `tenants` + `tenant_memberships` + `invitations` existem e aceitam as
//      linhas que a Fase 4 vai ler.
//   2. D3: dois tenants PODEM ter slug "manager" ao mesmo tempo (é o que a
//      customização por empresa promete), e o slug GLOBAL continua único.
//   3. `tenant_memberships` rejeita a segunda membership do mesmo (user, tenant)
//      — o `@@unique([userId, tenantId])` virando constraint de verdade.
//   4. profiles de tenant NÃO vazam para o escopo global: um `slug` global e um
//      de tenant com o mesmo texto coexistem, porque as duas regras são
//      independentes (é a razão de existirem dois índices e não um).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash, createHmac } from 'node:crypto';

/** O HASH do token — é o que a linha do convite carrega (T11). */
const hash = (token: string): string => createHash('sha256').update(token).digest('hex');
import { Prisma } from '@prisma/client';
import { execSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import { PrismaTenantMembershipRepository } from './prisma-tenant-membership.repository.js';
import { HASH_REAL } from '../../../../../test/fakes/fake-password-hasher.js';
import { UserId } from '../../../users/domain/value-objects/user-id.vo.js';
import { corpoDaAssinatura } from '../../../../shared/infrastructure/prisma/assinatura-de-membership.js';

// pt-BR: o caminho do arquivo de migration, resolvido a partir do próprio spec
// (não de `process.cwd()`) — o mesmo motivo de `apps/api/src/main.ts.spec.ts`:
// `pnpm test:integration` (via turbo/CI) roda com CWD=apps/api/, enquanto
// `pnpm vitest run` direto roda com CWD=monorepo root.
const specDir = dirname(fileURLToPath(import.meta.url));

describe('Migration de tenancy (Fase 2)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
  });

  afterAll(async () => {
    await ctx.stop();
  });

  /** Cria um tenant. `slug` é global por definição (D3). */
  async function criarTenant(slug: string): Promise<string> {
    const t = await ctx.prisma.tenant.create({
      data: { name: `Empresa ${slug}`, slug },
    });
    return t.id;
  }

  /**
   * Cria um user direto no Prisma.
   *
   * pt-BR: `User.id` é `@id @db.Uuid` SEM `@default(uuid())` — o id é gerado
   * pelo agregado (`User.criar`), não pelo banco. Quem escreve direto precisa
   * do `id` na mão, senão o typecheck acusa `UserCreateInput`.
   */
  async function criarUser(email: string, nome = 'Alguém') {
    return ctx.prisma.user.create({
      data: { id: UserId.create().value, email, name: nome, passwordHash: HASH_REAL },
    });
  }

  describe('tabelas novas', () => {
    it('cria tenant e devolve id', async () => {
      await cleanDatabase(ctx.prisma);
      const id = await criarTenant('acme');
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('vincula um user a uma membership (1 conta, N empresas — D4)', async () => {
      await cleanDatabase(ctx.prisma);
      const user = await criarUser('multi@acme.dev');
      const t1 = await criarTenant('acme');
      const t2 = await criarTenant('globex');
      const p1 = await ctx.prisma.profile.create({
        data: { slug: 'funcionario', name: 'Funcionário', tenantId: t1 },
      });
      const p2 = await ctx.prisma.profile.create({
        data: { slug: 'funcionario', name: 'Funcionário', tenantId: t2 },
      });

      await ctx.prisma.tenantMembership.create({
        data: { userId: user.id, tenantId: t1, role: 'gerente', profileId: p1.id },
      });
      await ctx.prisma.tenantMembership.create({
        data: { userId: user.id, tenantId: t2, role: 'member', profileId: p2.id },
      });

      const membresias = await ctx.prisma.tenantMembership.findMany({
        where: { userId: user.id },
      });
      expect(membresias).toHaveLength(2);
      expect(new Set(membresias.map((m) => m.tenantId))).toEqual(new Set([t1, t2]));
    });

    it('recusa a segunda membership do mesmo (user, tenant)', async () => {
      await cleanDatabase(ctx.prisma);
      const user = await criarUser('dup@acme.dev');
      const t = await criarTenant('acme');
      const perfil = await ctx.prisma.profile.create({
        data: { slug: 'funcionario', name: 'Funcionário', tenantId: t },
      });

      await ctx.prisma.tenantMembership.create({
        data: { userId: user.id, tenantId: t, role: 'gerente', profileId: perfil.id },
      });
      // A constraint é o que a Fase 4 vai consultar para responder "já sou membro?"
      // sem distinguir "não existe" de "já existe" por consulta.
      //
      // `code: 'P2002'` e não `toThrow()` nu: QUALQUER erro satisfaz `toThrow()`,
      // inclusive `P2021` (tabela não existe) — se a migration fosse aplicada pela
      // metade, este teste, sendo o ÚNICO guard do `@@unique([userId, tenantId])`,
      // ficaria verde sem a constraint nunca ter sido exercida.
      await expect(
        ctx.prisma.tenantMembership.create({
          data: { userId: user.id, tenantId: t, role: 'member', profileId: perfil.id },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('cria invitation (D5 — entrada por convite)', async () => {
      await cleanDatabase(ctx.prisma);
      const t = await criarTenant('acme');
      const inv = await ctx.prisma.invitation.create({
        data: {
          tenantId: t,
          email: 'convidado@acme.dev',
          role: 'member',
          // pt-BR (Fase 5): `token` é `@unique` — e, desde a T11 (email
          // transacional), a coluna é NULLABLE: quem escreve é o HASH, e o
          // token em claro saiu do caminho do código.
          token: 'token-de-teste-da-fase-2',
          // ⚠️ (T11) O hash é o que a linha carrega — e é OBRIGATÓRIO.
          tokenHash: hash('token-de-teste-da-fase-2'),
        },
      });
      expect(inv.email).toBe('convidado@acme.dev');

      const lida = await ctx.prisma.invitation.findFirst({
        where: { tenantId: t, email: 'convidado@acme.dev' },
      });
      expect(lida).not.toBeNull();
      // Sem `acceptedAt`, o convite está pendente — é o estado em que a Fase 3
      // encontra antes de consumi-lo.
      expect(lida?.acceptedAt).toBeNull();
    });
  });

  describe('D3 — perfis globais + customizados por tenant', () => {
    it('permite o mesmo slug em dois tenants diferentes', async () => {
      await cleanDatabase(ctx.prisma);
      const t1 = await criarTenant('acme');
      const t2 = await criarTenant('globex');

      await ctx.prisma.profile.create({
        data: { slug: 'manager', name: 'Gestor Acme', tenantId: t1 },
      });
      await ctx.prisma.profile.create({
        data: { slug: 'manager', name: 'Gestor Globex', tenantId: t2 },
      });

      const managers = await ctx.prisma.profile.findMany({ where: { slug: 'manager' } });
      expect(managers).toHaveLength(2);
    });

    it('mantém o slug GLOBAL único entre si (profiles_slug_global_uniq)', async () => {
      await cleanDatabase(ctx.prisma);
      await ctx.prisma.profile.create({ data: { slug: 'admin', name: 'Admin' } });
      // `tenant_id IS NULL` nos dois: o índice parcial global tem de barrar.
      await expect(
        ctx.prisma.profile.create({ data: { slug: 'admin', name: 'Admin 2' } }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('mantém o slug único DENTRO do mesmo tenant', async () => {
      await cleanDatabase(ctx.prisma);
      const t = await criarTenant('acme');
      await ctx.prisma.profile.create({ data: { slug: 'manager', name: 'A', tenantId: t } });
      await expect(
        ctx.prisma.profile.create({ data: { slug: 'manager', name: 'B', tenantId: t } }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('deixa um slug global e um de tenant com o mesmo texto coexistir', async () => {
      await cleanDatabase(ctx.prisma);
      const t = await criarTenant('acme');
      await ctx.prisma.profile.create({ data: { slug: 'viewer', name: 'Global' } });
      await ctx.prisma.profile.create({ data: { slug: 'viewer', name: 'Da Acme', tenantId: t } });

      const viewers = await ctx.prisma.profile.findMany({ where: { slug: 'viewer' } });
      expect(viewers).toHaveLength(2);
      expect(viewers.filter((p) => p.tenantId === null)).toHaveLength(1);
      expect(viewers.filter((p) => p.tenantId === t)).toHaveLength(1);
    });

    it('preserva os perfis globais do RBAC do #97 (isSystem sem tenant)', async () => {
      await cleanDatabase(ctx.prisma);
      // `admin`/`viewer` do seed são globais por construção — se a Fase 2
      // inventasse um tenant default, estes deixariam de ser globais e a
      // proteção dos perfis de sistema (lock-out) mudaria de semântica.
      const admin = await ctx.prisma.profile.create({
        data: { slug: 'admin', name: 'Administrador', isAdmin: true, isSystem: true },
      });
      expect(admin.tenantId).toBeNull();
      expect(admin.isSystem).toBe(true);
    });
  });

  describe('RLS ainda NÃO é ativado nesta fase', () => {
    it('sem RLS, uma query sem SET LOCAL ainda enxerga tudo', async () => {
      await cleanDatabase(ctx.prisma);
      const t1 = await criarTenant('acme');
      await ctx.prisma.profile.create({ data: { slug: 'manager', name: 'M', tenantId: t1 } });

      // Guarda contra a classe "RLS ligado sem produtor": se este teste
      // começar a devolver 0 linhas, a Fase 2 ligou RLS cedo demais e a Fase 3
      // precisa do produtor antes de destravar.
      const todos = await ctx.prisma.profile.findMany({ where: { slug: 'manager' } });
      expect(todos).toHaveLength(1);
    });
  });

  describe('constraints que o SQL precisa garantir (o Prisma não)', () => {
    it('o índice parcial global rejeita duplicata que um @@unique aceitaria', async () => {
      await cleanDatabase(ctx.prisma);
      // `@@unique([tenantId, slug])` sozinho NÃO barraria isto: no Postgres
      // NULL != NULL, então dois perfis de sistema com o mesmo slug passariam.
      // A rejeição abaixo é o que prova que o índice parcial é que barra.
      await ctx.prisma.profile.create({ data: { slug: 'admin', name: 'A' } });
      const erro = await ctx.prisma.profile
        .create({ data: { slug: 'admin', name: 'B' } })
        .then(() => null)
        .catch((e: unknown) => e);

      expect(erro).not.toBeNull();
      expect(erro).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      const code = (erro as Prisma.PrismaClientKnownRequestError).code;
      // P2002 = unique constraint. Se vier outra coisa (P3018 = constraint do
      // schema não aplicada), o teste passou pelo motivo errado.
      expect(code).toBe('P2002');
    });
  });
});

/**
 * pt-BR (Fase 4, 2026-10-16): `tenant_memberships.profile_id` — a coluna que
 * torna a D4 ("um perfil por empresa") representável no banco.
 *
 * POR QUE ESTE BLOCO EXISTE E NÃO ESTÁ NO SPEC UNITÁRIO: o filtro de DONO do
 * perfil mora num `where` do Prisma, e um `findFirst` de mentira não avalia
 * `where`. O spec unitário confirma a INTENÇÃO; só o Postgres real confirma o
 * EFEITO. A prova que vale é a da classe 4: plantar uma membership cujo
 * `profile_id` aponta para o perfil da EMPRESA VIZINHA e pedir o perfil efetivo
 * na Acme. Se o filtro `profile: { OR: [...] }` sumisse, isto devolveria o perfil
 * alheio — e o sintoma (uma permissão a mais) é indistinguível de um perfil
 * corretamente configurado.
 */
describe('Perfil por empresa na membership (Fase 4 — D4)', () => {
  let ctx: TestContext;
  let repo: PrismaTenantMembershipRepository;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    repo = new PrismaTenantMembershipRepository(ctx.prisma as never);
  });

  afterAll(async () => {
    await ctx.stop();
  });

  async function criarUser(email: string, deletado = false) {
    return ctx.prisma.user.create({
      data: {
        id: UserId.create().value,
        email,
        name: 'Alguém',
        passwordHash: HASH_REAL,
        ...(deletado ? { deletedAt: new Date() } : {}),
      },
    });
  }

  async function criarPerfil(slug: string, tenantId: string | null) {
    return ctx.prisma.profile.create({
      data: { slug, name: slug, ...(tenantId ? { tenantId } : {}) },
    });
  }

  it('a coluna profile_id aceita valor e devolve o perfil da membership', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('fase4@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const perfil = await criarPerfil('gestor-acme', acme.id);

    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'gerente', profileId: perfil.id },
    });

    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBe(perfil.id);
  });

  it('FK RESTRICT barra apagar um perfil que uma empresa ainda usa', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('fk@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const perfil = await criarPerfil('gestor-acme', acme.id);
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'gerente', profileId: perfil.id },
    });

    // ⚠️ `P2003`, e não `toThrow()` nu: qualquer erro satisfaz `toThrow()`.
    // Se a coluna tivesse saído com `ON DELETE CASCADE` (o default do
    // `migrate dev`), este teste passaria com a empresa perdendo o perfil de
    // todos os seus membros em silêncio — a forma de falha que a trava
    // `deletar` do use case existe para impedir.
    await expect(ctx.prisma.profile.delete({ where: { id: perfil.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBe(perfil.id);
  });

  it('membership apontando para o perfil de OUTRA empresa resolve null', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('vazamento@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const globex = await ctx.prisma.tenant.create({ data: { name: 'Globex', slug: 'globex' } });
    const daGlobex = await criarPerfil('leitor-globex', globex.id);

    // membership LEGAL (o usuário é membro da Acme), com `profile_id` apontando
    // para o perfil que é da Globex. O banco não barra: nenhuma constraint
    // cross-tenant existe, e é por isso que a checagem é da aplicação.
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'member', profileId: daGlobex.id },
    });
    // O mesmo usuário, o MESMO perfil, mas numa membership onde ele é dono.
    // Sem esta segunda linha o `null` abaixo seria vacuously correto — a
    // ausência de membership e o isolamento ficariam indistinguíveis, e um
    // repositório que devolvesse sempre `null` passaria.
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: globex.id, role: 'gerente', profileId: daGlobex.id },
    });

    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBeNull();
    // O filtro não é "a empresa não existe": na GLOBEX o mesmo perfil resolve,
    // porque lá ele é dono. Uma checagem que recusasse os dois seria um
    // falso-positivo difícil de distinguir deste bug.
    await expect(repo.findProfileId(user.id, globex.id)).resolves.toBe(daGlobex.id);
  });

  it('perfil GLOBAL na membership da empresa resolve (D3 serve a qualquer)', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('global@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const global = await criarPerfil('admin', null);

    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'gerente', profileId: global.id },
    });

    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBe(global.id);
  });

  it('no bucket GLOBAL, um `users.profile_id` apontado para perfil DE EMPRESA resolve null', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('global-vazado@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const daAcme = await criarPerfil('gestor-acme', acme.id);

    // ⚠️ A linha que `PUT /admin/users/:id/profile` produz hoje: ela escreve
    // `users.profile_id` sem olhar o dono do perfil. Sem o filtro
    // `profile: { is: { tenantId: null } }`, este perfil resolveria em TODA
    // requisição sem header — as permissões da Acme valendo fora dela, que é o
    // oposto do que a coluna promete. Com o filtro, resolve `null` (zero
    // permissões), que é o fail-closed correto.
    await ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: daAcme.id } });

    // A premissa, medida: a linha existe e TEM o id do perfil da Acme. Sem
    // isto, um `update` que não escrevesse (ou um filtro novo que esvaziasse a
    // coluna) deixaria o `null` abaixo verde por ausência de dado — e o teste
    // passaria sem nunca ter exercitado o filtro.
    const gravado = await ctx.prisma.user.findFirst({
      where: { id: user.id },
      select: { profileId: true },
    });
    expect(gravado?.profileId).toBe(daAcme.id);

    await expect(repo.findProfileId(user.id, null)).resolves.toBeNull();
    // Controle positivo: o MESMO usuário, na empresa dona, resolve. Sem isto o
    // `null` acima seria indistinguível de "a coluna não foi lida".
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'gerente', profileId: daAcme.id },
    });
    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBe(daAcme.id);
  });

  // ⚠️ (2026-12-14) Esta medição mudou de nome porque a premissa morreu:
  // `tenant_memberships.profile_id` é `NOT NULL` (migration
  // `20261214000002`), então "membership sem perfil" não existe mais. O que
  // ela passa a medir é o fail-closed da AUSÊNCIA: quem não é membro da
  // empresa resolve `null`, e o controle positivo (a mesma pessoa membro de
  // OUTRA empresa, com perfil) é o que separa "não é membro" de "a leitura
  // não acontece".
  it('quem não é membro da empresa resolve null, não o perfil de sistema', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('convite@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const globex = await ctx.prisma.tenant.create({ data: { name: 'Globex', slug: 'globex' } });
    const daGlobex = await criarPerfil('funcionario', globex.id);

    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: globex.id, role: 'member', profileId: daGlobex.id },
    });

    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBeNull();
    await expect(repo.findProfileId(user.id, globex.id)).resolves.toBe(daGlobex.id);
  });

  it('conta soft-deleted resolve null nos DOIS buckets (fail-closed imediato)', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('apagado@acme.dev', true);
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const daAcme = await criarPerfil('gestor-acme', acme.id);
    const global = await criarPerfil('viewer', null);
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'gerente', profileId: daAcme.id },
    });
    // ⚠️ `viewer` é GLOBAL de propósito. Se este teste apontasse
    // `users.profile_id` para o perfil da Acme, o `null` do bucket global
    // viria do filtro de DONO e não do `deletedAt` — o teste passaria pelo
    // motivo errado, que é a forma mais barata de um guard virá decorativo.
    // O filtro de DONO do bucket global tem spec próprio, acima.
    await ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: global.id } });

    await expect(repo.findProfileId(user.id, acme.id)).resolves.toBeNull();
    await expect(repo.findProfileId(user.id, null)).resolves.toBeNull();
  });

  it('countByProfile conta a membership de qualquer empresa (a trava é global)', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await criarUser('conta@acme.dev');
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const globex = await ctx.prisma.tenant.create({ data: { name: 'Globex', slug: 'globex' } });
    const daAcme = await criarPerfil('gestor-acme', acme.id);
    const daGlobex = await criarPerfil('gestor-globex', globex.id);

    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'gerente', profileId: daAcme.id },
    });
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: globex.id, role: 'member', profileId: daAcme.id },
    });

    // 2: a mesma conta veste `daAcme` nas DUAS empresas. Se `countByProfile`
    // filtrasse por `tenantId`, a empresa B "não usaria" o perfil e a trava de
    // `deletar` o apagaria debaixo dos pés da empresa A.
    await expect(repo.countByProfile(daAcme.id)).resolves.toBe(2);
    await expect(repo.countByProfile(daGlobex.id)).resolves.toBe(0);
  });
});

/**
 * pt-BR (onboarding de empresa, 2026-10-22): o PAPEL da membership mudou de
 * nome, e o dado gravado ANTES do rename ficou com o nome VELHO.
 *
 * POR QUE ESTE BLOCO EXISTE
 * `tenancy.use-cases.ts` exige `role = 'gerente'` para convidar alguém, e o
 * `provisionarEmpresaPropria` que existia em `main` gravava `role = 'owner'`.
 * Sem backfill, o dono de uma empresa criada ANTES do rename recebe 403 ao
 * convidar — o mesmo dono que antes podia, e que a empresa sem dono não pode
 * substituir. Um rename de VALOR que quebra dado gravado é backfill (a linha
 * "RENAME COLUMN que quebra dado já gravado" da convenção `migracao-de-dados.md`
 * §1), e o backfill é uma migration.
 *
 * O QUE ESTE TESTE PROVA (e o que ele NÃO prova)
 * A migration é um ARQUIVO, e o que se prova é que o arquivo, aplicado no
 * banco, converte a linha legada. Por isso o teste LÊ o `.sql` do disco e o
 * executa contra o Postgres: uma cópia do `UPDATE` dentro do spec mediria a
 * cópia, e não o artefato — a classe "spec que re-deriva o esperado da
 * implementação".
 *
 * ⚠️ `setupTestDatabase` já aplicou TODAS as migrations — inclusive esta —
 * num banco que NÃO tinha linha legada. Por isso o `UPDATE` não teria nada
 * para converter, e a linha legada é plantada DEPOIS, à mão, para que o
 * arquivo tenha o que transformar. É a diferença entre "a migration roda sem
 * erro" (medido pela suíte inteira, que sobe o banco com ela) e "a migration
 * FAZ O QUE PROMETE" (medido aqui).
 */
describe('O rename do papel e o backfill (2026-10-22)', () => {
  let ctx: TestContext;
  let memberships: PrismaTenantMembershipRepository;

  const CAMINHO_DA_MIGRATION = resolve(
    specDir,
    '../../../../../prisma/migrations/20261022000001_papel_gerente_legado/migration.sql',
  );

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    memberships = new PrismaTenantMembershipRepository(ctx.prisma as never);
  });

  afterAll(async () => {
    await ctx.stop();
  });

  it('a membership com o papel VELHO ("owner") volta a ser "gerente"', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await ctx.prisma.user.create({
      data: {
        id: UserId.create().value,
        email: 'legado@acme.dev',
        name: 'Dona',
        passwordHash: HASH_REAL,
      },
    });
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const perfil = await ctx.prisma.profile.create({
      data: { slug: 'funcionario', name: 'Funcionário', tenantId: acme.id },
    });

    // A linha LEGADA, como o `provisionarEmpresaPropria` de `main` gravava.
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'owner', profileId: perfil.id },
    });

    // A PREMISSA, medida: a linha existe e tem o papel VELHO. Sem esta
    // conferência, a asserção final seria verde por AUSÊNCIA DE DADO — o
    // mesmo vácuo que um spec sem fixture mede em silêncio.
    await expect(memberships.findRole(user.id, acme.id)).resolves.toBe('owner');

    // O artefato, lido do disco e aplicado no banco de verdade.
    const sql = await readFile(CAMINHO_DA_MIGRATION, 'utf8');
    const afetadas = await ctx.prisma.$executeRawUnsafe(sql);

    // O `UPDATE` afetou EXATAMENTE a linha legada — e não zero (a migration
    // vazia, que passaria no "sem erro"), e não duas (a que apaga papel de
    // alguém que não deveria).
    expect(afetadas).toBe(1);
    await expect(memberships.findRole(user.id, acme.id)).resolves.toBe('gerente');
  });

  it('a membership que NÃO é legada não é tocada', async () => {
    await cleanDatabase(ctx.prisma);
    const user = await ctx.prisma.user.create({
      data: {
        id: UserId.create().value,
        email: 'convidade@acme.dev',
        name: 'Convidado',
        passwordHash: HASH_REAL,
      },
    });
    const acme = await ctx.prisma.tenant.create({ data: { name: 'Acme', slug: 'acme' } });
    const perfil = await ctx.prisma.profile.create({
      data: { slug: 'funcionario', name: 'Funcionário', tenantId: acme.id },
    });
    await ctx.prisma.tenantMembership.create({
      data: { userId: user.id, tenantId: acme.id, role: 'member', profileId: perfil.id },
    });

    const sql = await readFile(CAMINHO_DA_MIGRATION, 'utf8');
    const afetadas = await ctx.prisma.$executeRawUnsafe(sql);

    // O backfill é idempotente E não é indiscriminado: o convidado, que
    // entrou por convite, continua `member`.
    expect(afetadas).toBe(0);
    await expect(memberships.findRole(user.id, acme.id)).resolves.toBe('member');
  });
});

/**
 * pt-BR (2026-12-14, plano `usuario-sempre-em-empresa`): a empresa que
 * administra o sistema e a regra "nenhuma membership nasce sem perfil".
 *
 * As duas regras são invariantes de DADO, e por isso moram no banco: a
 * aplicação tem caminho demais para contornar (convite, seed, rota de perfil
 * sem header). O que se mede aqui é o EFEITO no Postgres de verdade — a
 * função `criar_membership`, a coluna `NOT NULL`, o trigger de `users` e o
 * arquivo de backfill lido do disco.
 */
describe('A empresa administradora e o perfil obrigatório (2026-12-14)', () => {
  let ctx: TestContext;

  const CAMINHO_DO_BACKFILL = resolve(
    specDir,
    '../../../../../prisma/migrations/20261214000001_empresa_administradora_do_sistema_backfill/migration.sql',
  );

  beforeAll(async () => {
    ctx = await setupTestDatabase();
  });

  afterAll(async () => {
    await ctx.stop();
  });

  async function criarUser(
    email: string,
    dados: { profileId?: string; deletedAt?: Date } = {},
  ): Promise<{ id: string }> {
    return ctx.prisma.user.create({
      data: { id: UserId.create().value, email, name: 'Alguém', passwordHash: HASH_REAL, ...dados },
    });
  }

  /** Empresa com o trio de perfis, como o produto cria. */
  async function criarEmpresa(slug: string): Promise<string> {
    const t = await ctx.prisma.tenant.create({ data: { name: `Empresa ${slug}`, slug } });
    for (const [slugDoPerfil, nome, isAdmin] of [
      ['gerente', 'Gerente', true],
      ['coordenador', 'Coordenador', false],
      ['funcionario', 'Funcionário', false],
    ] as const) {
      await ctx.prisma.profile.create({
        data: { slug: slugDoPerfil, name: nome, tenantId: t.id, isAdmin, isSystem: true },
      });
    }
    return t.id;
  }

  /**
   * A administradora. Ela nasce na migration de dados e sobrevive ao
   * `cleanDatabase`; o ramo de criação só roda depois do caso que a apaga.
   */
  async function garantirAdministradora(): Promise<string> {
    const existente = await ctx.prisma.tenant.findFirst({
      where: { administradoraDoSistema: true },
    });
    if (existente) return existente.id;

    const t = await ctx.prisma.tenant.create({
      data: { name: 'Administração do Sistema', slug: 'sistema', administradoraDoSistema: true },
    });
    await garantirTrioDa(t.id);
    return t.id;
  }

  /**
   * O trio da administradora, como a migration de dados o cria.
   *
   * `garantir` e não `criar`: os casos que apagam um perfil de propósito (8b,
   * 10c) restauram por aqui, porque a administradora SOBREVIVE ao
   * `cleanDatabase` — o que um caso apaga, o seguinte encontraria faltando.
   */
  async function garantirTrioDa(empresaId: string): Promise<void> {
    const perfis = [
      {
        slug: 'gerente',
        isAdmin: true,
        chaves: [
          'users.read',
          'users.write',
          'users.delete',
          'admin.manage-profiles',
          'admin.manage-authorizations',
          'admin.manage-users',
          'admin.manage-feature-flags',
          'audits.read',
        ],
      },
      { slug: 'coordenador', isAdmin: false, chaves: ['users.read', 'users.write', 'audits.read'] },
      { slug: 'funcionario', isAdmin: false, chaves: ['users.read'] },
    ];
    for (const p of perfis) {
      const existente = await ctx.prisma.profile.findFirst({
        where: { tenantId: empresaId, slug: p.slug },
      });
      if (existente !== null) continue;
      const criado = await ctx.prisma.profile.create({
        data: {
          slug: p.slug,
          name: p.slug,
          tenantId: empresaId,
          isAdmin: p.isAdmin,
          isSystem: true,
        },
      });
      await ctx.prisma.authorization.createMany({
        data: p.chaves.map((permissionKey) => ({ profileId: criado.id, permissionKey })),
      });
    }
  }

  async function perfilDa(empresaId: string, slug: string): Promise<string> {
    const p = await ctx.prisma.profile.findFirstOrThrow({ where: { tenantId: empresaId, slug } });
    return p.id;
  }

  /** A assinatura que a aplicação produz — o MESMO corpo do SQL. */
  async function assinar(
    userId: string,
    tenantId: string,
    role: string,
    profileId: string | null,
  ): Promise<string> {
    const [linha] = await ctx.prisma.$queryRaw<Array<{ segredo: Buffer }>>`
      SELECT segredo FROM chaves_de_assinatura WHERE nome = 'membership'
    `;
    return createHmac('sha256', linha!.segredo)
      .update(corpoDaAssinatura(userId, tenantId, role, profileId), 'utf8')
      .digest('hex');
  }

  async function criarMembership(
    userId: string,
    tenantId: string,
    role: string,
    profileId: string | null,
  ): Promise<void> {
    const assinatura = await assinar(userId, tenantId, role, profileId);
    await ctx.prisma.$queryRaw`
      SELECT criar_membership(${userId}::uuid, ${tenantId}::uuid, ${role}::text, ${profileId}::uuid, ${assinatura}::text)
    `;
  }

  async function detalheDoErro(fn: () => Promise<unknown>): Promise<string> {
    try {
      await fn();
      return 'SUBIU';
    } catch (e: unknown) {
      return `${(e as { code?: string }).code ?? ''} ${(e as Error).message}`;
    }
  }

  it('1. criar_membership com profile_id NULL grava o funcionario DAQUELA empresa', async () => {
    await cleanDatabase(ctx.prisma);
    const acme = await criarEmpresa('acme');
    const globex = await criarEmpresa('globex');
    const user = await criarUser('sem-perfil@acme.dev');

    await criarMembership(user.id, acme, 'member', null);

    const m = await ctx.prisma.tenantMembership.findFirstOrThrow({
      where: { userId: user.id, tenantId: acme },
    });
    expect(m.profileId).toBe(await perfilDa(acme, 'funcionario'));
    expect(m.profileId).not.toBe(await perfilDa(globex, 'funcionario'));
  });

  it('2. INSERT cru sem profile_id é recusado (23502)', async () => {
    await cleanDatabase(ctx.prisma);
    const acme = await criarEmpresa('acme');
    const user = await criarUser('cru@acme.dev');

    const detalhe = await detalheDoErro(() =>
      ctx.prisma.$executeRawUnsafe(
        `INSERT INTO tenant_memberships (id, user_id, tenant_id, role, created_at, updated_at, version)
         VALUES (gen_random_uuid(), '${user.id}'::uuid, '${acme}'::uuid, 'member', now(), now(), 1)`,
      ),
    );
    expect(detalhe).toMatch(/23502/);
  });

  it('3. UPDATE que apaga o profile_id é recusado (23502)', async () => {
    await cleanDatabase(ctx.prisma);
    const acme = await criarEmpresa('acme');
    const user = await criarUser('nulo@acme.dev');
    await criarMembership(user.id, acme, 'member', await perfilDa(acme, 'funcionario'));

    const detalhe = await detalheDoErro(() =>
      ctx.prisma.$executeRawUnsafe(
        `UPDATE tenant_memberships SET profile_id = NULL WHERE user_id = '${user.id}'::uuid`,
      ),
    );
    expect(detalhe).toMatch(/23502/);
  });

  it('4. empresa sem perfil funcionario: criar_membership com NULL falha com mensagem nomeada', async () => {
    await cleanDatabase(ctx.prisma);
    const semTrio = await ctx.prisma.tenant.create({
      data: { name: 'Sem trio', slug: 'sem-trio' },
    });
    const user = await criarUser('sem-trio@acme.dev');

    const detalhe = await detalheDoErro(() => criarMembership(user.id, semTrio.id, 'member', null));
    expect(detalhe).toMatch(/empresa sem perfil funcionario/);
    expect(detalhe).toMatch(/23514/);
  });

  it('4b. criar_membership com perfil de OUTRA empresa é recusado; o global é aceito', async () => {
    await cleanDatabase(ctx.prisma);
    const acme = await criarEmpresa('acme');
    const globex = await criarEmpresa('globex');
    const user = await criarUser('alheio@acme.dev');
    const global = await ctx.prisma.profile.create({ data: { slug: 'viewer', name: 'Leitor' } });

    // A função é `SECURITY DEFINER` e o ÚNICO caminho de INSERT em
    // `tenant_memberships`: sem esta conferência, um argumento errado grava o
    // perfil da vizinha, e a RLS não tem como barrar quem a função já é.
    const gerenteDaGlobex = await perfilDa(globex, 'gerente');
    const detalhe = await detalheDoErro(() =>
      criarMembership(user.id, acme, 'member', gerenteDaGlobex),
    );
    expect(detalhe).toMatch(/perfil de outra empresa/);
    expect(detalhe).toMatch(/23514/);
    await expect(ctx.prisma.tenantMembership.count({ where: { userId: user.id } })).resolves.toBe(
      0,
    );

    // O perfil GLOBAL é aceito: é o mesmo conjunto que a leitura
    // (`findProfileId`) e a escrita (`atribuirPerfil`) aceitam.
    await criarMembership(user.id, acme, 'member', global.id);
    const repo = new PrismaTenantMembershipRepository(ctx.prisma as never);
    await expect(repo.findProfileId(user.id, acme)).resolves.toBe(global.id);
  });

  it('5. promover a admin global vincula gerente na administradora, sem duplicar', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const acme = await criarEmpresa('acme');
    const adminGlobal = await ctx.prisma.profile.create({
      data: { slug: 'admin', name: 'Administrador', isAdmin: true },
    });
    const gerenteDaAdministradora = await perfilDa(administradora, 'gerente');

    const solto = await criarUser('solto@acme.dev');
    const jaMembro = await criarUser('ja-membro@acme.dev');
    await criarMembership(jaMembro.id, acme, 'member', await perfilDa(acme, 'coordenador'));
    const jaGerente = await criarUser('ja-gerente@acme.dev');
    await criarMembership(jaGerente.id, administradora, 'gerente', gerenteDaAdministradora);
    const antes = await ctx.prisma.tenantMembership.findFirstOrThrow({
      where: { userId: jaGerente.id, tenantId: administradora },
    });

    for (const u of [solto, jaMembro, jaGerente]) {
      await ctx.prisma.user.update({ where: { id: u.id }, data: { profileId: adminGlobal.id } });
    }
    // Repetir não duplica.
    await ctx.prisma.user.update({
      where: { id: solto.id },
      data: { profileId: adminGlobal.id },
    });

    for (const u of [solto, jaMembro, jaGerente]) {
      const m = await ctx.prisma.tenantMembership.findMany({
        where: { userId: u.id, tenantId: administradora },
      });
      expect(m).toHaveLength(1);
      expect(m[0]!.role).toBe('gerente');
      expect(m[0]!.profileId).toBe(gerenteDaAdministradora);
    }
    // Quem já era gerente não muda — nem o `updated_at`.
    const depois = await ctx.prisma.tenantMembership.findFirstOrThrow({
      where: { userId: jaGerente.id, tenantId: administradora },
    });
    expect(depois.updatedAt.getTime()).toBe(antes.updatedAt.getTime());
    expect(depois.id).toBe(antes.id);
  });

  it('6. perfil global sem is_admin e perfil de EMPRESA com is_admin não vinculam', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const acme = await criarEmpresa('acme');
    const viewerGlobal = await ctx.prisma.profile.create({
      data: { slug: 'viewer', name: 'Leitor' },
    });
    const gerenteDaAcme = await perfilDa(acme, 'gerente');

    const a = await criarUser('viewer@acme.dev');
    const b = await criarUser('gerente-da-acme@acme.dev');
    await ctx.prisma.user.update({ where: { id: a.id }, data: { profileId: viewerGlobal.id } });
    await ctx.prisma.user.update({ where: { id: b.id }, data: { profileId: gerenteDaAcme } });

    await expect(
      ctx.prisma.tenantMembership.count({ where: { tenantId: administradora } }),
    ).resolves.toBe(0);
  });

  it('7. conta soft-deleted não é vinculada; save que só troca o nome não falha', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const adminGlobal = await ctx.prisma.profile.create({
      data: { slug: 'admin', name: 'Administrador', isAdmin: true },
    });

    const apagado = await criarUser('apagado@acme.dev', { deletedAt: new Date() });
    await ctx.prisma.user.update({
      where: { id: apagado.id },
      data: { profileId: adminGlobal.id },
    });
    await expect(
      ctx.prisma.tenantMembership.count({ where: { userId: apagado.id } }),
    ).resolves.toBe(0);

    // O `save` lista `profile_id` em TODA escrita de usuário: o trigger dispara
    // e não pode levantar exceção.
    const vivo = await criarUser('vivo@acme.dev', { profileId: adminGlobal.id });
    await expect(
      ctx.prisma.user.update({
        where: { id: vivo.id },
        data: { name: 'Renomeado', profileId: adminGlobal.id },
      }),
    ).resolves.toMatchObject({ name: 'Renomeado' });
    await expect(
      ctx.prisma.tenantMembership.count({ where: { userId: vivo.id, tenantId: administradora } }),
    ).resolves.toBe(1);
  });

  it('7b. save de quem não tem perfil global não vincula e não falha', async () => {
    await cleanDatabase(ctx.prisma);
    await garantirAdministradora();
    const user = await criarUser('sem-perfil-global@acme.dev');

    await expect(
      ctx.prisma.user.update({
        where: { id: user.id },
        data: { name: 'Renomeado', profileId: null },
      }),
    ).resolves.toMatchObject({ name: 'Renomeado' });
    await expect(ctx.prisma.tenantMembership.count({ where: { userId: user.id } })).resolves.toBe(
      0,
    );
  });

  it('8. sem empresa administradora, promover a admin global não vincula e não falha', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    await ctx.prisma.tenant.delete({ where: { id: administradora } });
    try {
      const adminGlobal = await ctx.prisma.profile.create({
        data: { slug: 'admin', name: 'Administrador', isAdmin: true },
      });
      const user = await criarUser('sem-administradora@acme.dev');

      await expect(
        ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: adminGlobal.id } }),
      ).resolves.toMatchObject({ id: user.id });
      await expect(ctx.prisma.tenantMembership.count()).resolves.toBe(0);
    } finally {
      // Os casos seguintes contam com ela: o `cleanDatabase` preserva a
      // administradora, e este caso é o único que a apaga.
      await garantirAdministradora();
    }
  });

  it('8b. administradora sem perfil gerente: promover não vincula e não falha', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    await ctx.prisma.profile.delete({ where: { id: await perfilDa(administradora, 'gerente') } });
    try {
      const adminGlobal = await ctx.prisma.profile.create({
        data: { slug: 'admin', name: 'Administrador', isAdmin: true },
      });
      const user = await criarUser('sem-gerente@acme.dev');

      await expect(
        ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: adminGlobal.id } }),
      ).resolves.toMatchObject({ id: user.id });
      await expect(ctx.prisma.tenantMembership.count()).resolves.toBe(0);
    } finally {
      await garantirTrioDa(administradora);
    }
  });

  it('8c. rebaixar um admin global remove o vínculo de gerente na administradora', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const adminGlobal = await ctx.prisma.profile.create({
      data: { slug: 'admin', name: 'Administrador', isAdmin: true },
    });
    const viewerGlobal = await ctx.prisma.profile.create({
      data: { slug: 'viewer', name: 'Visualizador' },
    });
    const acme = await criarEmpresa('acme');

    // Rebaixado para um perfil global sem `is_admin`, e depois para nenhum.
    for (const [email, novoPerfil] of [
      ['rebaixado@acme.dev', viewerGlobal.id],
      ['sem-perfil@acme.dev', null],
    ] as const) {
      const user = await criarUser(email, { profileId: adminGlobal.id });
      await expect(
        ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: administradora } }),
      ).resolves.toBe(1);
      // Um vínculo com a MESMA forma (`gerente` com o perfil `gerente`) numa
      // empresa COMUM: sem ele, o `DELETE` sem `t.administradora_do_sistema`
      // passaria — o caso só mede a saída do vínculo que a promoção cria.
      await criarMembership(user.id, acme, 'gerente', await perfilDa(acme, 'gerente'));

      await ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: novoPerfil } });

      // Sai o vínculo na ADMINISTRADORA, e só ele: sem empresa, a pessoa
      // volta a ser uma conta comum (o login a leva a criar empresa) — e a
      // CONTA continua lá.
      await expect(
        ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: administradora } }),
      ).resolves.toBe(0);
      await expect(
        ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: acme } }),
      ).resolves.toBe(1);
      await expect(ctx.prisma.user.findUnique({ where: { id: user.id } })).resolves.toMatchObject({
        profileId: novoPerfil,
      });
    }
  });

  it('8d. quem não era admin global não perde vínculo ao trocar de perfil global', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const viewerGlobal = await ctx.prisma.profile.create({
      data: { slug: 'viewer', name: 'Visualizador' },
    });
    const user = await criarUser('funcionario-da-administradora@acme.dev');
    await criarMembership(
      user.id,
      administradora,
      'member',
      await perfilDa(administradora, 'funcionario'),
    );

    await ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: viewerGlobal.id } });

    await expect(
      ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: administradora } }),
    ).resolves.toBe(1);
  });

  it('8e. trocar de um perfil global admin para outro perfil global admin mantém o vínculo', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const [adminA, adminB] = await Promise.all([
      ctx.prisma.profile.create({ data: { slug: 'admin-a', name: 'Admin A', isAdmin: true } }),
      ctx.prisma.profile.create({ data: { slug: 'admin-b', name: 'Admin B', isAdmin: true } }),
    ]);
    const user = await criarUser('troca-de-admin@acme.dev', { profileId: adminA.id });

    await ctx.prisma.user.update({ where: { id: user.id }, data: { profileId: adminB.id } });

    await expect(
      ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: administradora } }),
    ).resolves.toBe(1);
  });

  it('8f. a demissão com a conta soft-deleted também remove o vínculo', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const adminGlobal = await ctx.prisma.profile.create({
      data: { slug: 'admin', name: 'Administrador', isAdmin: true },
    });
    const viewerGlobal = await ctx.prisma.profile.create({
      data: { slug: 'viewer', name: 'Visualizador' },
    });
    const user = await criarUser('apagado-no-meio@acme.dev', { profileId: adminGlobal.id });
    await expect(
      ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: administradora } }),
    ).resolves.toBe(1);

    // Soft-delete e troca de perfil na MESMA escrita — é o que o `save` faz.
    await ctx.prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: new Date(), profileId: viewerGlobal.id },
    });
    // Restore: o `save` lista `profile_id` de novo, e o perfil não mudou.
    await ctx.prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: null, profileId: viewerGlobal.id },
    });

    // Sem o ramo da demissão antes da guarda de `deleted_at`, o ex-admin
    // voltaria `gerente` da empresa do sistema com `is_admin` global falso.
    await expect(
      ctx.prisma.tenantMembership.count({ where: { userId: user.id, tenantId: administradora } }),
    ).resolves.toBe(0);
  });

  it('9. a administradora é única: o segundo INSERT true viola o índice', async () => {
    await cleanDatabase(ctx.prisma);
    await garantirAdministradora();

    await expect(
      ctx.prisma.tenant.create({
        data: { name: 'Outra administradora', slug: 'outra', administradoraDoSistema: true },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('10. o backfill (arquivo da migration) corrige o dado e é idempotente', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const acme = await criarEmpresa('acme');
    const legada = await ctx.prisma.tenant.create({ data: { name: 'Legada', slug: 'legada' } });
    await ctx.prisma.profile.create({
      data: { slug: 'admin', name: 'Admin legado', tenantId: legada.id, isAdmin: true },
    });
    const adminGlobal = await ctx.prisma.profile.create({
      data: { slug: 'admin-global', name: 'Administrador', isAdmin: true },
    });

    // O estado ANTIGO: o trigger e o `NOT NULL` são do DEPOIS, então são
    // desligados para plantar o que a migration 3 já não deixa existir.
    await ctx.prisma.$executeRawUnsafe(
      'ALTER TABLE users DISABLE TRIGGER users_vincula_administrador_do_sistema',
    );
    await ctx.prisma.$executeRawUnsafe(
      'ALTER TABLE "tenant_memberships" ALTER COLUMN "profile_id" DROP NOT NULL',
    );
    try {
      const solto = await criarUser('backfill-solto@acme.dev');
      const adminDeOutra = await criarUser('backfill-admin@acme.dev', {
        profileId: adminGlobal.id,
      });
      await criarMembership(adminDeOutra.id, acme, 'member', await perfilDa(acme, 'coordenador'));
      const semPerfil = await criarUser('backfill-sem-perfil@acme.dev');
      await ctx.prisma.$executeRawUnsafe(
        `INSERT INTO tenant_memberships (id, user_id, tenant_id, role, created_at, updated_at, version)
         VALUES (gen_random_uuid(), '${semPerfil.id}'::uuid, '${acme}'::uuid, 'member', now(), now(), 1)`,
      );
      const apagado = await criarUser('backfill-apagado@acme.dev', { deletedAt: new Date() });

      const sql = await readFile(CAMINHO_DO_BACKFILL, 'utf8');
      await ctx.prisma.$executeRawUnsafe(sql);

      const doSolto = await ctx.prisma.tenantMembership.findFirstOrThrow({
        where: { userId: solto.id, tenantId: administradora },
      });
      expect(doSolto.role).toBe('member');
      expect(doSolto.profileId).toBe(await perfilDa(administradora, 'funcionario'));

      const doAdmin = await ctx.prisma.tenantMembership.findFirstOrThrow({
        where: { userId: adminDeOutra.id, tenantId: administradora },
      });
      expect(doAdmin.role).toBe('gerente');
      expect(doAdmin.profileId).toBe(await perfilDa(administradora, 'gerente'));

      const semPerfilDepois = await ctx.prisma.tenantMembership.findFirstOrThrow({
        where: { userId: semPerfil.id, tenantId: acme },
      });
      expect(semPerfilDepois.profileId).toBe(await perfilDa(acme, 'funcionario'));

      // A empresa legada ganhou o trio, com as autorizações do catálogo.
      const perfisDaLegada = await ctx.prisma.profile.findMany({ where: { tenantId: legada.id } });
      expect(perfisDaLegada.map((p) => p.slug).sort()).toEqual([
        'admin',
        'coordenador',
        'funcionario',
        'gerente',
      ]);
      // O `is_admin` do trio é o que dá bypass ao `gerente`: sem esta
      // asserção, o backfill criando o `gerente` SEM a flag passaria.
      expect(perfisDaLegada.find((p) => p.slug === 'gerente')?.isAdmin).toBe(true);
      await expect(
        ctx.prisma.authorization.count({
          where: { profile: { tenantId: legada.id, slug: 'gerente' } },
        }),
      ).resolves.toBe(8);

      await expect(
        ctx.prisma.tenantMembership.count({ where: { userId: apagado.id } }),
      ).resolves.toBe(0);

      // O `updated_at` entra na comparação: sem ele, um `ON CONFLICT DO
      // UPDATE` SEM o `WHERE ... IS DISTINCT FROM` reescreveria toda
      // membership de admin global e as contagens seguiriam iguais.
      const antes = {
        memberships: await ctx.prisma.tenantMembership.findMany({
          select: { id: true, updatedAt: true },
          orderBy: { id: 'asc' },
        }),
        perfis: await ctx.prisma.profile.count(),
        autorizacoes: await ctx.prisma.authorization.count(),
      };
      await ctx.prisma.$executeRawUnsafe(sql);
      expect({
        memberships: await ctx.prisma.tenantMembership.findMany({
          select: { id: true, updatedAt: true },
          orderBy: { id: 'asc' },
        }),
        perfis: await ctx.prisma.profile.count(),
        autorizacoes: await ctx.prisma.authorization.count(),
      }).toEqual(antes);
    } finally {
      await ctx.prisma.$executeRawUnsafe(
        'ALTER TABLE "tenant_memberships" ALTER COLUMN "profile_id" SET NOT NULL',
      );
      await ctx.prisma.$executeRawUnsafe(
        'ALTER TABLE users ENABLE TRIGGER users_vincula_administrador_do_sistema',
      );
    }
  });

  it('10b. o backfill recusa um slug sistema que não é administradora', async () => {
    await cleanDatabase(ctx.prisma);
    // Sem administradora (o `cleanDatabase` preserva a que existe, então é
    // preciso apagá-la) e com o `slug` ocupado por uma empresa comum: o
    // backfill não tem como criar a sua, e falhar é melhor do que migrar
    // metade.
    const administradora = await garantirAdministradora();
    await ctx.prisma.tenant.delete({ where: { id: administradora } });
    const falsa = await ctx.prisma.tenant.create({ data: { name: 'Falsa', slug: 'sistema' } });
    try {
      const sql = await readFile(CAMINHO_DO_BACKFILL, 'utf8');
      await expect(ctx.prisma.$executeRawUnsafe(sql)).rejects.toThrow(/slug sistema/);
    } finally {
      await ctx.prisma.tenant.delete({ where: { id: falsa.id } });
      await garantirAdministradora();
    }
  });

  it('10c. o backfill falha quando a administradora ficou sem o trio', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    await ctx.prisma.profile.delete({ where: { id: await perfilDa(administradora, 'gerente') } });
    try {
      // Sem a guarda, os passos 4 e 6 vinculariam zero linhas em silêncio.
      const sql = await readFile(CAMINHO_DO_BACKFILL, 'utf8');
      await expect(ctx.prisma.$executeRawUnsafe(sql)).rejects.toThrow(/administradora sem o trio/);
    } finally {
      await garantirTrioDa(administradora);
    }
  });

  it('11. cleanDatabase preserva a administradora e o trio, e apaga todo o resto', async () => {
    await cleanDatabase(ctx.prisma);
    const administradora = await garantirAdministradora();
    const acme = await criarEmpresa('acme');
    const user = await criarUser('limpeza@acme.dev');
    await criarMembership(user.id, acme, 'member', await perfilDa(acme, 'funcionario'));

    await cleanDatabase(ctx.prisma);

    const preservada = await ctx.prisma.tenant.findFirstOrThrow({
      where: { administradoraDoSistema: true },
    });
    expect(preservada.id).toBe(administradora);
    await expect(ctx.prisma.profile.count({ where: { tenantId: administradora } })).resolves.toBe(
      3,
    );
    // As 12 autorizações do trio (8 + 3 + 1) também sobrevivem: um
    // `authorization.deleteMany({})` no `cleanDatabase` passaria sem esta.
    await expect(
      ctx.prisma.authorization.count({
        where: { profile: { tenant: { administradoraDoSistema: true } } },
      }),
    ).resolves.toBe(12);
    await expect(
      ctx.prisma.tenant.count({ where: { administradoraDoSistema: false } }),
    ).resolves.toBe(0);
    await expect(
      ctx.prisma.profile.count({ where: { NOT: { tenant: { administradoraDoSistema: true } } } }),
    ).resolves.toBe(0);
    await expect(ctx.prisma.tenantMembership.count()).resolves.toBe(0);
    await expect(ctx.prisma.user.count()).resolves.toBe(0);
  });

  it('12. a migration 000002 conserta a membership que nasceu sem perfil na janela do deploy', async () => {
    await cleanDatabase(ctx.prisma);
    const acme = await criarEmpresa('acme');
    const globex = await criarEmpresa('globex');
    const outra = await criarEmpresa('outra');
    const user = await criarUser('janela@acme.dev');

    // A JANELA: a `000001` já commitou — o reparo dela não roda de novo — e o
    // app no ar aceita um convite pela `criar_membership` ANTIGA, que grava
    // `profile_id` NULL. A `000002` tem de consertar essa linha, e não
    // abortar para sempre na guarda.
    await ctx.prisma.$executeRawUnsafe(
      'ALTER TABLE "tenant_memberships" ALTER COLUMN "profile_id" DROP NOT NULL',
    );
    await ctx.prisma.$executeRawUnsafe(
      `INSERT INTO tenant_memberships (id, user_id, tenant_id, role, created_at, updated_at, version)
       VALUES (gen_random_uuid(), '${user.id}'::uuid, '${acme}'::uuid, 'member', now(), now(), 1)`,
    );
    // O `migrate deploy` de verdade é quem aplica o arquivo — o
    // `$executeRawUnsafe` não aceita vários statements. As migrations voltam a
    // ser pendentes apagando a linha que as marca como aplicadas: a `000002`
    // recria o trigger com a função DELA, e só reaplicando a `000003` e a
    // `000004` o banco termina com as funções vigentes — o mesmo estado de um
    // banco novo, e não um estado intermediário que o resto da suíte herdaria.
    await ctx.prisma.$executeRawUnsafe(
      `DELETE FROM _prisma_migrations
        WHERE migration_name IN (
          '20261214000002_membership_perfil_obrigatorio',
          '20261214000003_demissao_desvincula_administrador',
          '20261214000004_perfil_explicito_e_demissao_de_apagado'
        )`,
    );
    execSync('pnpm exec prisma migrate deploy', {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: ctx.uriDoBanco, DIRECT_DATABASE_URL: ctx.uriDoBanco },
      stdio: 'inherit',
    });

    const m = await ctx.prisma.tenantMembership.findFirstOrThrow({
      where: { userId: user.id, tenantId: acme },
    });
    expect(m.profileId).toBe(await perfilDa(acme, 'funcionario'));
    // E a coluna voltou a ser obrigatória: a migration inteira rodou.
    expect(
      await detalheDoErro(() =>
        ctx.prisma.$executeRawUnsafe(
          `INSERT INTO tenant_memberships (id, user_id, tenant_id, role, created_at, updated_at, version)
         VALUES (gen_random_uuid(), '${user.id}'::uuid, '${acme}'::uuid, 'member', now(), now(), 1)`,
        ),
      ),
    ).toMatch(/23502/);
    // A `criar_membership` vigente é a da `000004`: sem esta asserção, o caso
    // passaria com a pasta dela fora do disco — o `DELETE` continuaria válido,
    // e o deploy aplicaria só a `000002` e a `000003`. O perfil é o de uma
    // TERCEIRA empresa: o da `globex` passaria na conferência, que aceita o
    // perfil da empresa do argumento.
    const gerenteDaOutra = await perfilDa(outra, 'gerente');
    expect(
      await detalheDoErro(() => criarMembership(user.id, globex, 'member', gerenteDaOutra)),
    ).toMatch(/perfil de outra empresa/);
  });
});
