// apps/api/src/modules/mail/application/handlers/profile-created.handler.spec.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o handler do evento "perfil criado".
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
import { ProfileCreatedEvent } from '../../../profiles/domain/events/profile-created.event.js';
import { handlerDePerfilCriado } from './profile-created.handler.js';
import type { DestinatarioPort } from '../../domain/ports/destinatario.port.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const GERENTES = [
  { email: 'gerente@empresa.com', nome: 'Gerente da Empresa' },
  { email: 'gerente2@empresa.com', nome: null },
];

const porta = (gerentes: typeof GERENTES): DestinatarioPort => ({
  gerentesDaEmpresa: async () => gerentes,
});

describe('handlerDePerfilCriado', () => {
  it('devolve UM email por gerente da empresa', async () => {
    const evento = new ProfileCreatedEvent(
      '0190a8b6-1234-7abc-9def-000000000002',
      1,
      QUANDO,
      'tenant-acme',
    );
    const emails = await handlerDePerfilCriado(evento, porta(GERENTES));

    expect(emails).toHaveLength(2);
    expect(emails.map((e) => e.destinatario)).toEqual([
      { email: 'gerente@empresa.com', nome: 'Gerente da Empresa' },
      { email: 'gerente2@empresa.com', nome: null },
    ]);
    expect(emails.every((e) => e.template === 'perfil-criado')).toBe(true);
  });

  it('a referência é o nome do evento que deu origem ao email', async () => {
    const evento = new ProfileCreatedEvent(
      '0190a8b6-1234-7abc-9def-000000000002',
      1,
      QUANDO,
      'tenant-acme',
    );
    const [email] = await handlerDePerfilCriado(evento, porta(GERENTES));

    expect(email!.reference).toBe('profiles.profile.created.v2');
  });

  it('perfil GLOBAL não notifica — não há empresa, e portanto não há gerente', async () => {
    const evento = new ProfileCreatedEvent('0190a8b6-1234-7abc-9def-000000000002', 1, QUANDO, null);
    expect(await handlerDePerfilCriado(evento, porta(GERENTES))).toEqual([]);
  });

  it('o handler pergunta ao port pela EMPRESA do perfil (e a leitura sai com escopo)', async () => {
    // ⚠️ MEDIDO 2026-12-03: a versão anterior deste teste exigia a
    // TRANSAÇÃO da mutação no handler. Ela não existe — o use case publica
    // o evento ANTES do `save()`, e é o `save()` que abre a transação. O
    // que o handler faz é pedir a empresa ao port, e é o ADAPTER que abre a
    // leitura no escopo da empresa.
    const perguntado: string[] = [];
    const port: DestinatarioPort = {
      gerentesDaEmpresa: async (tenantId) => {
        perguntado.push(tenantId);
        return [];
      },
    };

    const evento = new ProfileCreatedEvent(
      '0190a8b6-1234-7abc-9def-000000000002',
      1,
      QUANDO,
      'tenant-acme',
    );
    await handlerDePerfilCriado(evento, port);

    expect(perguntado).toEqual(['tenant-acme']);
  });

  it('ignora um evento que não é deste (a classe é o filtro)', async () => {
    const evento = {
      eventName: 'profiles.profile.created.v2.outro',
      occurredAt: QUANDO,
      aggregateId: '0190a8b6-1234-7abc-9def-000000000001',
    };

    expect(await handlerDePerfilCriado(evento, porta(GERENTES))).toEqual([]);
  });
});
