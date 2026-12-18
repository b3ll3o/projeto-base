// Cobre os DEFAULTS de `recusarHostDeProducao()` — o caminho que o helper usa
// (`recusarHostDeProducao()` sem argumentos). Os specs que injetam `marcador`
// não exercitam o default, e um default errado deixaria a guarda inerte na VPS
// com a suíte verde.
import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MARCADOR_DE_PRODUCAO, recusarHostDeProducao } from '../host-de-producao.js';

// O resto do `node:fs` é preservado: um segundo import de `node:fs` no grafo
// quebraria este spec por erro de mock, e o sintoma acusaria a guarda.
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  existsSync: vi.fn(() => false),
}));

describe('recusarHostDeProducao — defaults', () => {
  afterEach(() => {
    vi.mocked(existsSync).mockReturnValue(false);
    vi.unstubAllEnvs();
  });

  it('sem argumentos, consulta o marcador de produção', () => {
    expect(() => recusarHostDeProducao()).not.toThrow();
    expect(existsSync).toHaveBeenCalledWith(MARCADOR_DE_PRODUCAO);
  });

  it('sem argumentos, o escape do processo vale', () => {
    vi.mocked(existsSync).mockReturnValue(true);

    vi.stubEnv('TESTCONTAINERS_NA_VPS', '1');
    expect(() => recusarHostDeProducao()).not.toThrow();

    vi.unstubAllEnvs();
    expect(() => recusarHostDeProducao()).toThrow(/TESTCONTAINERS_NA_VPS/);
  });
});
