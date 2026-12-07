// apps/api/src/modules/auth/infrastructure/http/throttle-do-login.spec.ts
//
// pt-BR: o `skipIf` do balde de login.
//
// ⚠️ O QUE ESTE SPEC IMPEDE: a query string pular o balde — o mesmo defeito
// que a revisão do PR #208 fechou no `foraDaRotaDeEnvio`. O `url` do Fastify
// carrega a query, e `POST /api/v1/auth/login?x=1` não termina no caminho.

import { describe, it, expect } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { foraDaRotaDeLogin, trackerDoLogin } from './throttle-do-login.js';

function contexto(method: string, url: string): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ method, url }) }),
  } as unknown as ExecutionContext;
}

describe('foraDaRotaDeLogin', () => {
  it('o login ENTRA no balde', () => {
    expect(foraDaRotaDeLogin(contexto('POST', '/api/v1/auth/login'))).toBe(false);
  });

  it('com QUERY STRING, o login continua entrando no balde', () => {
    expect(foraDaRotaDeLogin(contexto('POST', '/api/v1/auth/login?x=1'))).toBe(false);
  });

  it('as outras rotas ficam FORA do balde', () => {
    expect(foraDaRotaDeLogin(contexto('POST', '/api/v1/auth/refresh'))).toBe(true);
    expect(foraDaRotaDeLogin(contexto('GET', '/api/v1/auth/login'))).toBe(true);
  });
});

describe('trackerDoLogin', () => {
  it('a chave é o par (IP, e-mail normalizado)', () => {
    expect(trackerDoLogin({ ip: '10.0.0.1', body: { email: '  Joao@Example.com ' } })).toBe(
      '10.0.0.1:joao@example.com',
    );
  });
});
