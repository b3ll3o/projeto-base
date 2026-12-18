// Spec da LIGAÇÃO entre `setupTestDatabase` e a guarda de host de produção
// (issue #234). Um spec só do módulo `host-de-producao` não prova que o helper
// a chama antes de subir o container — por isso a guarda é mockada aqui, e o
// container e o `execSync` também: sem os dois mocks, a mutação que apaga a
// chamada chegaria a `prisma migrate deploy` de verdade.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SENTINELA = new Error('sentinela da guarda');

const mocks = vi.hoisted(() => ({
  start: vi.fn(() => Promise.reject(new Error('start foi chamado'))),
  guarda: vi.fn(),
}));

vi.mock('@testcontainers/postgresql', () => ({
  PostgreSqlContainer: class {
    start = mocks.start;
  },
}));
// O resto do `node:child_process` é preservado pelo mesmo motivo do `node:fs`
// em `host-de-producao-default.spec.ts`.
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execSync: () => {
    throw new Error('execSync foi chamado');
  },
}));
vi.mock('../host-de-producao.js', () => ({ recusarHostDeProducao: mocks.guarda }));

import { setupTestDatabase } from '../testcontainers-helper.js';

describe('setupTestDatabase — guarda de host de produção', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('recusa antes de subir o container', async () => {
    mocks.guarda.mockImplementation(() => {
      throw SENTINELA;
    });

    await expect(setupTestDatabase()).rejects.toBe(SENTINELA);
    expect(mocks.guarda).toHaveBeenCalledWith();
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('segue para o container quando a guarda não recusa', async () => {
    mocks.guarda.mockImplementation(() => {});

    await expect(setupTestDatabase()).rejects.toThrow('start foi chamado');
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });
});
