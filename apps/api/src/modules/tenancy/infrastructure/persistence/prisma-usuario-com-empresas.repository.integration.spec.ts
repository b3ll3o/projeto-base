// apps/api/src/modules/tenancy/infrastructure/persistence/prisma-usuario-com-empresas.repository.integration.spec.ts
//
// pt-BR (2026-12-03): o DETALHE de UMA pessoa contra Postgres de verdade.
//
// POR QUE O UNITÁRIO NÃO CHEGA
// O unitário confere o `where` entregue ao Prisma — mas o MOCK NÃO AVALIA
// `where`: ele devolve o que o teste mandou. Tudo que o ESCOPO promete só
// vira fato aqui:
//
//   1. ⚠️ O ESCOPO DA EMPRESA FILTRA: a pessoa que está em DUAS empresas
//      devolve UMA empresa para quem olha de dentro da ACME, e as DUAS para
//      quem olha do bucket de SISTEMA. Sem a RLS, o filtro seria o `where` —
//      e o `where` NÃO tem filtro de empresa;
//   2. a pessoa que NÃO é membro do escopo devolve `null` (e não a pessoa
//      sem as empresas dela): a policy `users_leitura` é `usuario_no_escopo`;
//   3. a conta APAGADA não é pessoa;
//   4. o perfil de OUTRA empresa resolve `null` (o dono do critério é
//      `domain/perfil-efetivo.ts`).
//
// ⚠️ A SESSÃO QUE MEDE É O PAPEL `app_runtime`, sem superuser e sem
// BYPASSRLS. O dono ignora RLS por construção, e um spec que roda no dono
// mede a query SEM a policy — a tela do dono "funcionando" contra um banco
// onde o isolamento não existe.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import { uriComoPapelDeRuntime } from '../../../../shared/infrastructure/prisma/papel-de-runtime.js';
import { PrismaUsuarioComEmpresasRepository } from './prisma-usuario-com-empresas.repository.js';
import { HASH_REAL } from '../../../../../test/fakes/fake-password-hasher.js';
import { UserId } from '../../../users/domain/value-objects/user-id.vo.js';

const AGORA = new Date('2026-12-03T12:00:00.000Z');

describe('PrismaUsuarioComEmpresasRepository — o detalhe de UMA pessoa, no escopo do ator (Postgres)', () => {
  let ctx: TestContext;
  let runtime: InstanceType<typeof import('@prisma/client').PrismaClient>;
  let repo: PrismaUsuarioComEmpresasRepository;

  let acmeId: string;
  let globexId: string;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    const { PrismaClient } = await import('@prisma/client');
    runtime = new PrismaClient({
      datasourceUrl: uriComoPapelDeRuntime(ctx.uriDoBanco, ctx.senhaDoPapel),
    });
    repo = new PrismaUsuarioComEmpresasRepository(runtime);
  });

  afterAll(async () => {
    await runtime.$disconnect();
    await ctx.stop();
  });

  async function criarConta(nome: string, email: string, apagadaEm?: Date): Promise<string> {
    const id = UserId.create().value;
    await ctx.prisma.user.create({
      data: {
        id,
        name: nome,
        email,
        passwordHash: HASH_REAL,
        createdAt: AGORA,
        version: 1,
        deletedAt: apagadaEm ?? null,
      },
    });
    return id;
  }

  async function criarEmpresa(nome: string, slug: string): Promise<string> {
    const t = await ctx.prisma.tenant.create({ data: { name: nome, slug } });
    return t.id;
  }

  async function criarPerfil(tenantId: string | null, slug: string): Promise<string> {
    const p = await ctx.prisma.profile.create({ data: { slug, name: slug, tenantId } });
    return p.id;
  }

  async function vincular(
    userId: string,
    tenantId: string,
    role: string,
    profileId: string | null,
  ): Promise<void> {
    await ctx.prisma.tenantMembership.create({ data: { userId, tenantId, role, profileId } });
  }

  /**
   * O cenário de REFERÊNCIA: a Ana está em DUAS empresas (é o caso que
   * distingue o escopo), a Bia só na ACME, e a conta apagada continua
   * membro da ACME.
   */
  let anaId: string;
  let biaId: string;
  let apagadaId: string;

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
    acmeId = await criarEmpresa('ACME', 'acme');
    globexId = await criarEmpresa('GLOBEX', 'globex');

    anaId = await criarConta('Ana', 'ana@acme.dev');
    biaId = await criarConta('Bia', 'bia@acme.dev');
    apagadaId = await criarConta('Saindo', 'saindo@acme.dev', AGORA);

    const perfilAcme = await criarPerfil(acmeId, 'gerente-acme');
    const perfilGlobex = await criarPerfil(globexId, 'gerente-globex');
    const perfilGlobal = await criarPerfil(null, 'admin-global');

    // A ANA EM DUAS EMPRESAS — e é o caso que o escopo decide.
    await vincular(anaId, acmeId, 'gerente', perfilAcme);
    await vincular(anaId, globexId, 'member', perfilGlobal);
    await vincular(biaId, acmeId, 'member', perfilGlobex);
    await vincular(apagadaId, acmeId, 'member', perfilAcme);
  });

  // ─────────────────────── o ESCOPO (o que a tela promete) ───────────────────────

  it('no bucket de SISTEMA, a pessoa vem com TODAS as empresas dela', async () => {
    const pessoa = await repo.detalhar(anaId, null);

    expect(pessoa).not.toBeNull();
    expect(pessoa?.nome).toBe('Ana');
    expect(pessoa?.email).toBe('ana@acme.dev');
    // ⚠️ AS DUAS: o administrador do SISTEMA vê a pessoa inteira.
    expect(pessoa?.empresas.map((e) => e.slug).sort()).toEqual(['acme', 'globex']);
    // E o VÍNCULO: o papel e o perfil efetivo NAQUELA empresa. O perfil
    // global vale em qualquer empresa (D3).
    expect(pessoa?.empresas.find((e) => e.slug === 'acme')).toMatchObject({
      role: 'gerente',
      perfil: 'gerente-acme',
    });
    expect(pessoa?.empresas.find((e) => e.slug === 'globex')).toMatchObject({
      role: 'member',
      perfil: 'admin-global',
    });
  });

  it('no escopo da EMPRESA, a pessoa vem com SÓ as empresas daquele escopo', async () => {
    const pessoa = await repo.detalhar(anaId, acmeId);

    // ⚠️ UMA SÓ: a GLOBEX é de outra empresa, e o dono da ACME não tem por
    // que saber que a Ana está na GLOBEX. Sem a RLS (e com o `where` sozinho),
    // as DUAS apareceriam — e a tela mentiria sobre o isolamento.
    expect(pessoa?.empresas.map((e) => e.slug)).toEqual(['acme']);
  });

  it('no escopo da EMPRESA, a pessoa que NÃO é membro devolve `null`', async () => {
    // A Bia só está na ACME: do bucket da GLOBEX ela não existe.
    expect(await repo.detalhar(biaId, globexId)).toBeNull();
  });

  it('a conta APAGADA não é pessoa — em nenhum escopo', async () => {
    expect(await repo.detalhar(apagadaId, null)).toBeNull();
    expect(await repo.detalhar(apagadaId, acmeId)).toBeNull();
  });

  it('o perfil de OUTRA empresa resolve `null` — o vínculo mostra "sem perfil"', async () => {
    // A Bia veste o perfil da GLOBEX dentro da ACME: o estado que o port
    // admite ter existido, e que resolve `null` (o perfil alheio não vale
    // nesta empresa).
    const pessoa = await repo.detalhar(biaId, acmeId);

    expect(pessoa?.empresas).toHaveLength(1);
    expect(pessoa?.empresas[0]?.perfil).toBeNull();
  });

  it('um id que não existe devolve `null` — e não uma pessoa vazia', async () => {
    expect(await repo.detalhar(UserId.create().value, null)).toBeNull();
  });

  // ─────────────────── o filtro que NÃO depende da RLS ───────────────────

  /**
   * ⚠️ O ESCOPO ESTÁ NO `where` — e esta é a prova de que ele está.
   *
   * O repositório medido até aqui usa o PAPEL DE RUNTIME, e a RLS filtra. Mas
   * a e2e e a integração sobem a aplicação com a URI do DONO (superuser), que
   * ignora a RLS por completo — e foi assim que a e2e do F20 MEDIU o
   * vazamento: o dono via as DUAS empresas da pessoa, com o escopo da
   * empresa no header.
   *
   * Este caso roda o MESMO repositório pelo DONO: se o filtro estivesse só na
   * RLS, as DUAS empresas apareceriam. Com o filtro no `where`, aparece só a
   * do escopo — e a pessoa de outra empresa nem existe.
   */
  it('com uma conexão que IGNORA a RLS, o escopo continua valendo', async () => {
    const repoDoDono = new PrismaUsuarioComEmpresasRepository(ctx.prisma);

    // A pessoa de dentro: só a empresa do escopo.
    const pessoa = await repoDoDono.detalhar(anaId, acmeId);
    expect(pessoa?.empresas.map((e) => e.slug)).toEqual(['acme']);

    // E a pessoa que NÃO é membro do escopo: `null` — nem o nome, nem o
    // e-mail. Um `403` ou um vazio confirmariam que ela existe em outra
    // empresa.
    expect(await repoDoDono.detalhar(biaId, globexId)).toBeNull();
  });
});
