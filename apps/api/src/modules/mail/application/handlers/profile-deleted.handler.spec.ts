// apps/api/src/modules/mail/application/handlers/profile-deleted.handler.spec.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o handler do evento "perfil excluído".
//
// ⚠️ O QUE ESTE SPEC IMPEDE
//
// o destinatário do email de PERFIL é o GERENTE DA EMPRESA — e não o dono do
// perfil. Um handler que resolvesse o dono mandaria o email para a pessoa
// errada (ou para ninguém) sem erro nenhum.
//
// ⚠️ E O PERFIL GLOBAL NÃO NOTIFICA: `tenantId === null` é o bucket global —
// não há empresa, e portanto não há gerente. Notificar alguém sobre ele
// seria notificar a empresa errada.
import { describe, it, expect } from 'vitest';
import { ProfileDeletedEvent } from '../../../profiles/domain/events/profile-deleted.event.js';
import { handlerDePerfilExcluido } from './profile-deleted.handler.js';
import type { DestinatarioPort } from '../../domain/ports/destinatario.port.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const GERENTES = [
  { email: 'gerente@empresa.com', nome: 'Gerente da Empresa' },
  { email: 'gerente2@empresa.com', nome: null },
];

const porta = (gerentes: typeof GERENTES): DestinatarioPort => ({
  gerentesDaEmpresa: async () => gerentes,
});

describe('handlerDePerfilExcluido', () => {
  it('devolve UM email por gerente da empresa', async () => {
    const evento = new ProfileDeletedEvent(
      '0190a8b6-1234-7abc-9def-000000000002',
      2,
      'perfil obsoleto',
      QUANDO,
      'tenant-acme',
    );
    const emails = await handlerDePerfilExcluido(evento, porta(GERENTES));

    expect(emails).toHaveLength(2);
    expect(emails.map((e) => e.destinatario)).toEqual([
      { email: 'gerente@empresa.com', nome: 'Gerente da Empresa' },
      { email: 'gerente2@empresa.com', nome: null },
    ]);
    expect(emails.every((e) => e.template === 'perfil-excluido')).toBe(true);
  });

  it('a referência é o nome do evento que deu origem ao email', async () => {
    const evento = new ProfileDeletedEvent(
      '0190a8b6-1234-7abc-9def-000000000002',
      2,
      'perfil obsoleto',
      QUANDO,
      'tenant-acme',
    );
    const [email] = await handlerDePerfilExcluido(evento, porta(GERENTES));

    expect(email!.reference).toBe('profiles.profile.deleted.v2');
  });

  it('perfil GLOBAL não notifica — não há empresa, e portanto não há gerente', async () => {
    const evento = new ProfileDeletedEvent(
      '0190a8b6-1234-7abc-9def-000000000002',
      2,
      'perfil obsoleto',
      QUANDO,
      null,
    );
    expect(await handlerDePerfilExcluido(evento, porta(GERENTES))).toEqual([]);
  });

  it('ignora um evento que não é deste (a classe é o filtro)', async () => {
    const evento = {
      eventName: 'profiles.profile.deleted.v2.outro',
      occurredAt: QUANDO,
      aggregateId: '0190a8b6-1234-7abc-9def-000000000001',
    };

    expect(await handlerDePerfilExcluido(evento, porta(GERENTES))).toEqual([]);
  });
});
