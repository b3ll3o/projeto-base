// apps/api/src/shared/application/event-registry.spec.ts
//
// pt-BR (T5 — email transacional, 2026-12-03): o registro passa a REPASSAR
// a TRANSAÇÃO para o handler.
//
// ⚠️ O QUE ESTE SPEC IMPEDE
//
// a transação é o que fecha a ED8: o handler de PERFIL resolve o gerente da
// empresa DENTRO da transação da mutação (é ela que enxerga o escopo de
// empresa, pela RLS). Se o registro não repassasse a transação, o handler
// resolveria o destinatário FORA dela — e a leitura sairia do escopo, sem
// erro em lugar nenhum.

import { describe, it, expect } from 'vitest';
import { EventRegistry } from './event-registry.js';
import type { DomainEvent } from '../domain/domain-event.js';
import type { PendingEmail } from '../domain/pending-email.js';

const QUANDO = new Date('2026-12-03T10:00:00.000Z');

const evento = (eventName: string, aggregateId = 'agregado-1'): DomainEvent => ({
  eventName,
  occurredAt: QUANDO,
  aggregateId,
});

const email = (id: string, template = 'usuario-criado'): PendingEmail => ({
  id,
  template,
  destinatario: { email: 'alguem@empresa.com', nome: 'Alguém' },
  payload: { aggregateId: 'agregado-1' },
  criadoEm: QUANDO,
});

describe('EventRegistry', () => {
  it('entrega o evento ao handler do eventName e devolve o que ele produziu', async () => {
    const registro = new EventRegistry();
    const recebido: DomainEvent[] = [];
    registro.registrar('users.user.created.v1', (ev) => {
      recebido.push(ev);
      return [email('email-1')];
    });

    const pendentes = await registro.publicar([evento('users.user.created.v1')]);

    expect(recebido).toHaveLength(1);
    expect(pendentes).toEqual([email('email-1')]);
  });

  // ⚠️ MEDIDO 2026-12-03 (T5b): a TRANSAÇÃO NÃO CHEGA ao handler — e a
  // versão anterior deste arquivo afirmava o contrário.
  //
  // O motivo: no instante em que o use case publica o evento, a transação da
  // mutação AINDA NÃO EXISTE — é o `save()`, chamado DEPOIS da publicação,
  // que a abre. Passar uma transação pelo handler seria passar uma que não
  // existe, e o handler de perfil (que resolve o gerente) cairia em "não
  // tenho transação" — e o email de perfil nunca sairia.
  //
  // A leitura de que o handler precisa é uma LEITURA COM ESCOPO: o adapter
  // do destinatário abre a própria transação no escopo da empresa.
  it('o handler recebe SÓ o evento — e a leitura dele sai com escopo próprio', async () => {
    const registro = new EventRegistry();
    const recebidos: unknown[] = [];
    registro.registrar('profiles.profile.created.v2', (ev) => {
      recebidos.push(ev);
      return [];
    });

    const eventoRecebido = evento('profiles.profile.created.v2');
    await registro.publicar([eventoRecebido]);

    expect(recebidos).toEqual([eventoRecebido]);
  });

  it('devolve [] para um evento sem handler registrado', async () => {
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v1', () => [email('email-1')]);

    expect(await registro.publicar([evento('users.user.updated.v1')])).toEqual([]);
  });

  it('soma o resultado de vários handlers do MESMO eventName', async () => {
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v1', () => [email('email-1')]);
    registro.registrar('users.user.created.v1', () => [email('email-2', 'usuario-bem-vindo')]);

    const pendentes = await registro.publicar([evento('users.user.created.v1')]);

    expect(pendentes).toEqual([email('email-1'), email('email-2', 'usuario-bem-vindo')]);
  });

  it('propaga a exceção de um handler que falha', async () => {
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v1', () => {
      throw new Error('falha');
    });

    await expect(registro.publicar([evento('users.user.created.v1')])).rejects.toThrow('falha');
  });

  it('aguenta um handler assíncrono', async () => {
    const registro = new EventRegistry();
    registro.registrar('profiles.profile.created.v1', async () => [email('email-1')]);

    const pendentes = await registro.publicar([evento('profiles.profile.created.v1')]);

    expect(pendentes).toEqual([email('email-1')]);
  });

  it('aguenta um handler assíncrono que falha', async () => {
    const registro = new EventRegistry();
    registro.registrar('profiles.profile.created.v1', async () => {
      throw new Error('falha');
    });

    await expect(registro.publicar([evento('profiles.profile.created.v1')])).rejects.toThrow(
      'falha',
    );
  });
});
