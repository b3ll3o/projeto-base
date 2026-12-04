// apps/api/src/modules/auth/infrastructure/http/throttle-do-envio.spec.ts
//
// pt-BR (revisão do PR #208): o `skipIf` do balde de envio.
//
// ⚠️ O QUE ESTE SPEC IMPEDE: a query string pular o balde. O `url` do
// Fastify carrega a query, e `POST /api/v1/auth/forgot-password?x=1` não
// termina no caminho — o pedido de envio não era contado.

import { describe, it, expect } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { foraDaRotaDeEnvio, trackerDoEnvio } from './throttle-do-envio.js';

function contexto(method: string, url: string): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ method, url }) }),
  } as unknown as ExecutionContext;
}

describe('foraDaRotaDeEnvio', () => {
  it('o pedido de recuperação de senha ENTRA no balde', () => {
    expect(foraDaRotaDeEnvio(contexto('POST', '/api/v1/auth/forgot-password'))).toBe(false);
  });

  it('com QUERY STRING, o pedido continua entrando no balde', () => {
    expect(foraDaRotaDeEnvio(contexto('POST', '/api/v1/auth/forgot-password?x=1'))).toBe(false);
  });

  it('as outras rotas ficam FORA do balde', () => {
    expect(foraDaRotaDeEnvio(contexto('POST', '/api/v1/auth/login'))).toBe(true);
    expect(foraDaRotaDeEnvio(contexto('GET', '/api/v1/auth/forgot-password'))).toBe(true);
  });
});

describe('trackerDoEnvio', () => {
  it('a chave é o par (IP, e-mail normalizado)', () => {
    expect(trackerDoEnvio({ ip: '10.0.0.1', body: { email: '  Joao@Example.com ' } })).toBe(
      '10.0.0.1:joao@example.com',
    );
  });
});
