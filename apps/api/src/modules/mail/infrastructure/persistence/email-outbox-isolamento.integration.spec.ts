// apps/api/src/modules/mail/infrastructure/persistence/email-outbox-isolamento.integration.spec.ts
//
// pt-BR (T12 — email transacional): o ISOLAMENTO do conteúdo do email.
//
// ⚠️ POR QUE ISTO PRECISA DE SPEC: a RLS protege a LINHA (quem lê a fila
// da outra empresa), e o gate de escopo protege a ROTA. Nenhum dos dois
// diz o que está DENTRO do email — e o email é o que sai do sistema.
//
// A regra que este arquivo mede, em uma frase: **o corpo de um email de uma
// empresa não cita o nome de outra empresa**.
//
// ⚠️ E O CASO GLOBAL É O MAIS DELICADO: o email de recuperação de senha é
// GLOBAL (não pertence a nenhuma empresa), e ele é o que sai para fora da
// empresa que pediu. Se ele carregasse o nome da empresa, a pessoa receberia
// um email que confirma a qual empresa ela pertence — e a resposta da API
// ("sempre 202, com o corpo idêntico") não protege nada se o email
// entrega o que a resposta esconde.
//
// ⚠️ (revisão do PR #208) O ISOLAMENTO DA LINHA não é medido aqui: ele é
// medido por `shared/infrastructure/prisma/email-outbox-rls.integration.spec.ts`,
// com a sessão de RUNTIME e o escopo aberto. Havia um teste aqui que lia a
// linha pelo DONO (`ctx.prisma`, que ignora a RLS) — ele passava mesmo com a
// policy de leitura derrubada, e foi removido: um teste que promete
// isolamento e mede presença de linha é pior que nenhum.

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  setupTestDatabase,
  cleanDatabase,
  type TestContext,
} from '../../../../../test/testcontainers-helper.js';
import { PrismaTenantOnboardingRepository } from '../../../tenancy/infrastructure/persistence/prisma-tenant-onboarding.repository.js';
import { AssinaturaDeMembership } from '../../../../shared/infrastructure/prisma/assinatura-de-membership.js';
import { renderizaEmail } from '../design/templates.js';
import { UserId } from '../../../users/domain/value-objects/user-id.vo.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

const ACME = 'Empresa Alfa';
const GLOBEX = 'Empresa Beta';
const URL_BASE = 'https://app.exemplo';

describe('o conteúdo do email não cruza empresa', () => {
  let ctx: TestContext;
  let repo: PrismaTenantOnboardingRepository;

  beforeAll(async () => {
    ctx = await setupTestDatabase();
    repo = new PrismaTenantOnboardingRepository(ctx.prisma, new AssinaturaDeMembership());
  });

  afterAll(async () => {
    await ctx.stop();
  });

  beforeEach(async () => {
    await cleanDatabase(ctx.prisma);
  });

  async function criarEmpresa(nome: string, slug: string): Promise<string> {
    const t = await ctx.prisma.tenant.create({ data: { name: nome, slug } });
    // Um usuário na empresa — o convidador tem que existir para o convite
    // fazer sentido (e o e2e do isolamento é sobre duas empresas com gente).
    await ctx.prisma.user.create({
      data: {
        // ⚠️ O id da conta é um UUID v7 — e a CHECK do banco recusa o v4
        // (`users_id_uuid_v7`).
        id: UserId.create().value,
        email: `dono@${slug}.com`,
        name: `Dono ${nome}`,
        passwordHash:
          '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0c2FsdHNhbHQ$ZGlnZXN0ZGlnZXN0ZGlnZXN0ZGlnZXN0ZGlnZXN0',
      },
    });
    const perfil = await ctx.prisma.profile.create({
      data: { slug: 'gerente', name: 'Gerente', tenantId: t.id, isAdmin: true, isSystem: true },
    });
    await ctx.prisma.tenantMembership.create({
      data: {
        userId: (await ctx.prisma.user.findFirstOrThrow({ where: { email: `dono@${slug}.com` } }))
          .id,
        tenantId: t.id,
        role: 'gerente',
        profileId: perfil.id,
      },
    });
    return t.id;
  }

  it('o email do CONVITE da ACME não cita a GLOBEX', async () => {
    const acmeId = await criarEmpresa(ACME, 'acme');
    await criarEmpresa(GLOBEX, 'globex');

    const token = 'a'.repeat(64);
    const pendente: PendingEmail = {
      id: crypto.randomUUID(),
      template: 'convite',
      destinatario: { email: 'convidado@acme.com', nome: null },
      // ⚠️ O PAYLOAD é o que o convite carrega — e ele tem o link da
      // empresa que CONVIDA, e nada mais.
      payload: { link: `/convite/${token}` },
      tenantId: acmeId,
      reference: 'tenancy.convite-emitido',
      criadoEm: new Date(),
    };

    await repo.emitirConvite(
      {
        tenantId: acmeId,
        email: 'convidado@acme.com',
        role: 'member',
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
      [pendente],
    );

    // A LINHA gravada é da ACME — e a linha da GLOBEX não existe (ninguém
    // convidou ninguém lá).
    const linhas = await ctx.prisma.emailOutbox.findMany();
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.tenantId).toBe(acmeId);

    // E O CORPO do email não cita a outra empresa.
    const renderizado = renderizaEmail('convite', {
      urlBase: URL_BASE,
      linkSecreto: `${URL_BASE}/convite/${token}`,
    });
    expect(renderizado.html).toContain(token);
    expect(renderizado.html).not.toContain(GLOBEX);
    expect(renderizado.html.toLowerCase()).not.toContain('globex');
  });

  it('o email GLOBAL de recuperação não cita o nome de NENHUMA empresa', async () => {
    // Duas empresas existem — e o email de reset é global: ele não pertence
    // a nenhuma, e por isso não pode citar nenhuma.
    await criarEmpresa(ACME, 'acme');
    await criarEmpresa(GLOBEX, 'globex');

    const token = 'b'.repeat(64);
    const pendente: PendingEmail = {
      id: crypto.randomUUID(),
      template: 'recuperacao-de-senha',
      destinatario: { email: 'alguem@exemplo.com', nome: 'Alguém' },
      payload: { link: `/recuperar-senha/${token}` },
      tenantId: null,
      reference: 'auth.reset-de-senha',
      criadoEm: new Date(),
    };

    await ctx.prisma.emailOutbox.create({
      data: {
        id: pendente.id,
        template: pendente.template,
        recipientEmail: pendente.destinatario.email,
        recipientName: pendente.destinatario.nome,
        reference: pendente.reference ?? null,
        payload: pendente.payload as Prisma.InputJsonValue,
        tenantId: null,
        createdAt: pendente.criadoEm,
      },
    });

    const renderizado = renderizaEmail('recuperacao-de-senha', {
      urlBase: URL_BASE,
      nome: pendente.destinatario.nome,
      linkSecreto: `${URL_BASE}/recuperar-senha/${token}`,
    });

    expect(renderizado.html).toContain(token);
    expect(renderizado.html).not.toContain(ACME);
    expect(renderizado.html).not.toContain(GLOBEX);
    expect(renderizado.html.toLowerCase()).not.toContain('acme');
    expect(renderizado.html.toLowerCase()).not.toContain('globex');
  });
});
