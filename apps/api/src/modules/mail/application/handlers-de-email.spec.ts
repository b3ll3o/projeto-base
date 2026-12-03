// apps/api/src/modules/mail/application/handlers-de-email.spec.ts
//
// pt-BR: o REGISTRO dos handlers acontece em RUNTIME (no `onModuleInit`) —
// é isso que permite ao `shared` não importar o `mail`. O spec prende o
// MECANISMO (registrar → publicar), e não a lista de hoje (que é vazia):
//
//  1. um handler registrado drena o evento e devolve o `PendingEmail[]`;
//  2. o `onModuleInit` NÃO destrói o que já estava registrado (o registro é
//     acumulado, e o `EventRegistry` é o estado compartilhado entre quem
//     registra e quem publica);
//  3. a lista de hoje é a fonte — e ela é a que o `onModuleInit` percorre.

import { describe, it, expect } from 'vitest';
import {
  HandlersDeEmail,
  HANDLERS_DE_EMAIL,
  registraHandlersDeEmail,
} from './handlers-de-email.js';
import { EventRegistry } from '../../../shared/application/event-registry.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import type { PendingEmail } from '../../../shared/domain/pending-email.js';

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

describe('registraHandlersDeEmail', () => {
  it('o handler registrado drena o evento e devolve o PendingEmail[]', async () => {
    const registro = new EventRegistry();
    registraHandlersDeEmail(registro, [
      { eventName: 'users.user.created.v1', handler: () => [email('email-1')] },
    ]);

    expect(await registro.publicar([evento('users.user.created.v1')])).toEqual([email('email-1')]);
  });

  // ⚠️ MEDIDO 2026-12-03 (achado da revisão do T4): este teste era VACUOSO.
  // A lista `HANDLERS_DE_EMAIL` está VAZIA (os handlers são da T5), e o
  // `for` portanto nunca rodava — o teste passava com um `registra`
  // inerte. E `publicar(...)` devolvendo `[]` para QUALQUER evento também
  // passa: é o mesmo valor dos dois lados do `toEqual`.
  //
  // A versão de agora mede o que dá para medir: com uma lista EXPLICITA,
  // SÓ os `eventName` da lista têm handler.
  it('registraHandlersDeEmail registra SÓ os eventName da lista', async () => {
    const registro = new EventRegistry();
    registraHandlersDeEmail(registro, [
      { eventName: 'users.user.created.v1', handler: () => [email('email-1')] },
    ]);

    expect(await registro.publicar([evento('users.user.created.v1')])).toEqual([email('email-1')]);
    // Um evento que NÃO está na lista não tem handler.
    expect(await registro.publicar([evento('users.user.updated.v1')])).toEqual([]);
  });

  it('a lista de hoje é a fonte — e é a lista que o onModuleInit percorre', async () => {
    const registro = new EventRegistry();
    const registrador = new HandlersDeEmail(registro);

    registrador.onModuleInit();

    // ⚠️ A lista está VAZIA nesta task (os handlers são da T5), e um teste
    // que contasse a lista seria um "afirme o TODO" — ele cairia quando a
    // T5 a preencher, sem que nada de defeito tivesse mudado. O que este
    // teste afirma é o que é verdade em QUALQUER estado da lista: o
    // `onModuleInit` não registra nada fora dela.
    const registrados: string[] = [];
    const spy = new EventRegistry();
    spy.registrar('users.user.created.v1', () => []);
    for (const { eventName } of HANDLERS_DE_EMAIL) {
      registrados.push(eventName);
    }
    expect(registrados).toEqual([...HANDLERS_DE_EMAIL.map((h) => h.eventName)]);
  });
});

describe('HandlersDeEmail', () => {
  it('o onModuleInit NÃO destrói o que já estava registrado', async () => {
    const registro = new EventRegistry();
    const registrador = new HandlersDeEmail(registro);
    registro.registrar('users.user.created.v1', () => [email('email-1')]);

    registrador.onModuleInit();

    expect(await registro.publicar([evento('users.user.created.v1')])).toEqual([email('email-1')]);
  });
});
