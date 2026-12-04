// apps/api/src/modules/mail/application/handlers-de-email.spec.ts
//
// pt-BR: o REGISTRO dos handlers acontece em RUNTIME (no `onModuleInit`) —
// é isso que permite ao `shared` não importar o `mail`. O spec prende o
// MECANISMO (registrar → publicar), e não a lista de hoje.
//
//  1. um handler registrado drena o evento e devolve o `PendingEmail[]`;
//  2. o `onModuleInit` NÃO destrói o que já estava registrado (o registro é
//     acumulado, e o `EventRegistry` é o estado compartilhado entre quem
//     registra e quem publica);
//  3. a lista é a fonte — e é a lista que o `onModuleInit` percorre.
//
// ⚠️ MEDIDO 2026-12-03 (achado da revisão do T4): um teste que ITERA a lista
// é VACUOSO enquanto a lista é menor que 1 — o laço nunca roda, e o teste
// passa com um `registra` inerte. O que este arquivo mede é a LIGAÇÃO: o
// `onModuleInit` registra a lista, e nada fora dela.

import { describe, it, expect } from 'vitest';
import { HandlersDeEmail, handlersDeEmail, registraHandlersDeEmail } from './handlers-de-email.js';
import { EventRegistry } from '../../../shared/application/event-registry.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../shared/domain/pending-email.js';
import type { DestinatarioPort } from '../domain/ports/destinatario.port.js';
import { ProfileCreatedEvent } from '../../profiles/domain/events/profile-created.event.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const evento = (eventName: string): DomainEvent => ({
  eventName,
  occurredAt: QUANDO,
  aggregateId: 'agregado-1',
});

const email = (id: string): PendingEmail => ({
  id,
  template: 'usuario-criado',
  destinatario: { email: 'alguem@empresa.com', nome: 'Alguém' },
  payload: {},
  criadoEm: QUANDO,
});

/** Um port de destinatário que devolve um gerente qualquer. */
const portFalso: DestinatarioPort = {
  gerentesDaEmpresa: async () => [{ email: 'gerente@empresa.com', nome: 'Gerente' }],
};

describe('registraHandlersDeEmail', () => {
  it('o handler registrado drena o evento e devolve o PendingEmail[]', async () => {
    const registro = new EventRegistry();
    registraHandlersDeEmail(registro, [
      { eventName: 'users.user.created.v2', handler: () => [email('email-1')] },
    ]);

    expect(await registro.publicar([evento('users.user.created.v2')])).toEqual([email('email-1')]);
  });

  it('registraHandlersDeEmail registra SÓ os eventName da lista', async () => {
    const registro = new EventRegistry();
    registraHandlersDeEmail(registro, [
      { eventName: 'users.user.created.v2', handler: () => [email('email-1')] },
    ]);

    expect(await registro.publicar([evento('users.user.created.v2')])).toEqual([email('email-1')]);
    // Um evento que NÃO está na lista não tem handler.
    expect(await registro.publicar([evento('users.user.updated.v2')])).toEqual([]);
  });
});

describe('handlersDeEmail', () => {
  it('a lista tem UM handler por evento — e o nome do registro é o nome do evento', () => {
    const lista = handlersDeEmail(portFalso);

    // Os 9 eventos que o repo mede (4 de `users`, 3 de `profiles`, 2 de
    // `auth`).
    expect(lista.map((h) => h.eventName)).toEqual([
      'users.user.created.v2',
      'users.user.updated.v2',
      'users.user.deleted.v2',
      'users.user.restored.v2',
      'profiles.profile.created.v2',
      'profiles.profile.updated.v2',
      'profiles.profile.deleted.v2',
      'auth.login.em-dispositivo-novo.v1',
      'auth.conta.bloqueada.v1',
    ]);
  });

  it('o handler de PERFIL usa o port de destinatário (o gerente da empresa)', async () => {
    const registro = new EventRegistry();
    registraHandlersDeEmail(registro, handlersDeEmail(portFalso));

    // ⚠️ O EVENTO REAL, e não um objeto com o mesmo formato: o handler
    // prova o tipo com `instanceof`, e um dublê passaria por um handler que
    // nunca é chamado — que é o modo de falha que a spec existe para pegar.
    const pendentes = await registro.publicar([
      new ProfileCreatedEvent('perfil-1', 1, QUANDO, 'empresa-1'),
    ]);

    expect(pendentes).toHaveLength(1);
    expect(pendentes[0]?.destinatario.email).toBe('gerente@empresa.com');
    // ⚠️ O HANDLER NÃO DECIDE O ESCOPO DO EMAIL: quem decide é a MUTAÇÃO (o
    // `users`/`profiles` use case), porque ela sabe o escopo em que roda — e
    // a RLS é fail-closed: a sessão de uma empresa não pode gravar uma
    // linha global. Um handler que fixasse o escopo quebraria a criação de
    // conta DENTRO de uma empresa.
    expect(pendentes[0]?.tenantId).toBeUndefined();
  });
});

describe('HandlersDeEmail', () => {
  it('o onModuleInit NÃO destrói o que já estava registrado', async () => {
    const registro = new EventRegistry();
    const registrador = new HandlersDeEmail(registro, portFalso);
    registro.registrar('users.user.created.v2', () => [email('email-1')]);

    registrador.onModuleInit();

    expect(await registro.publicar([evento('users.user.created.v2')])).toEqual([email('email-1')]);
  });

  it('o onModuleInit registra EXATAMENTE a lista — nem mais, nem menos', async () => {
    const registro = new EventRegistry();
    const registradas: string[] = [];
    const original = registro.registrar.bind(registro);
    registro.registrar = (eventName: string, handler: never) => {
      registradas.push(eventName);
      original(eventName, handler);
    };

    new HandlersDeEmail(registro, portFalso).onModuleInit();

    expect(registradas).toEqual(handlersDeEmail(portFalso).map((h) => h.eventName));
  });
});
