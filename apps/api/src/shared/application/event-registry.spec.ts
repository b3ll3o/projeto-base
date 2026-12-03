// apps/api/src/shared/application/event-registry.spec.ts
//
// pt-BR: o REGISTRO é o mecanismo que liga um `eventName` ao handler que
// produz o email. O spec fixa as TRÊS decisões que o código carrega:
//
//  1. evento SEM handler → devolve `[]` e NÃO quebra (a publicação é um fato
//     do domínio; quem não quer email não tem handler);
//  2. MAIS DE UM handler para o mesmo `eventName` → os resultados são
//     concatenados;
//  3. handler que LANÇA → a exceção PROPAGE (o email é parte do efeito
//     colateral da mutação — falhou, a mutação falha; ver ED8).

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
    expect(recebido[0]?.aggregateId).toBe('agregado-1');
    expect(pendentes).toEqual([email('email-1')]);
  });

  it('evento SEM handler não quebra a publicação — devolve lista vazia', async () => {
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v1', () => [email('email-1')]);

    const pendentes = await registro.publicar([evento('users.profile.updated.v1')]);

    expect(pendentes).toEqual([]);
  });

  it('mais de um handler para o MESMO eventName concatena os resultados', async () => {
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v1', () => [email('email-1')]);
    registro.registrar('users.user.created.v1', () => [email('email-2', 'usuario-bem-vindo')]);

    const pendentes = await registro.publicar([evento('users.user.created.v1')]);

    expect(pendentes.map((p) => p.id)).toEqual(['email-1', 'email-2']);
  });

  it('handler que LANÇA propaga a exceção — o email é parte do efeito colateral (ED8)', async () => {
    const registro = new EventRegistry();
    registro.registrar('users.user.created.v1', () => {
      throw new Error('falha ao montar o email');
    });

    await expect(registro.publicar([evento('users.user.created.v1')])).rejects.toThrow(
      'falha ao montar o email',
    );
  });

  it('publicar com lista vazia devolve lista vazia', async () => {
    const registro = new EventRegistry();
    expect(await registro.publicar([])).toEqual([]);
  });

  // ⚠️ (decisão de produto, 2026-12-03): o handler do evento de PERFIL
  // precisa de uma LEITURA para achar o destinatário — o `gerente` da
  // empresa. O evento carrega o `tenantId`; quem resolve a pessoa é a
  // membership. Um handler ASSÍNCRONO é o que torna isso possível sem
  // meter o e-mail de outra pessoa no evento (que é o que ED7 existe para
  // evitar).
  it('handler ASSÍNCRONO: o publicador espera e devolve o que ele produziu', async () => {
    const registro = new EventRegistry();
    registro.registrar('profiles.profile.created.v1', async () => {
      await Promise.resolve();
      return [email('email-do-gerente')];
    });

    const pendentes = await registro.publicar([evento('profiles.profile.created.v1')]);

    expect(pendentes.map((p) => p.id)).toEqual(['email-do-gerente']);
  });

  it('handler assíncrono que REJEITA propaga a exceção (a mutação falha junto)', async () => {
    const registro = new EventRegistry();
    registro.registrar('profiles.profile.created.v1', async () => {
      await Promise.resolve();
      throw new Error('leitura da membership falhou');
    });

    await expect(registro.publicar([evento('profiles.profile.created.v1')])).rejects.toThrow(
      'leitura da membership falhou',
    );
  });
});
