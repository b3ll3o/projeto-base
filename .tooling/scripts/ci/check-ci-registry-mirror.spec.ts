import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkCiRegistryMirror } from './check-ci-registry-mirror';

const RAIZ_REAL = new URL('../../..', import.meta.url).pathname;

let raiz: string;

function plantarWorkflow(nome: string, conteudo: string): void {
  mkdirSync(join(raiz, '.github/workflows'), { recursive: true });
  writeFileSync(join(raiz, '.github/workflows', nome), conteudo);
}

const VERDE = `name: ci
jobs:
  quality:
    runs-on: ubuntu-24.04
    env:
      TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/
      RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0
    steps:
      - run: pnpm turbo run test:integration test:e2e --filter=@projeto/api
  docker-build-prod:
    runs-on: ubuntu-24.04
    steps:
      - uses: docker/setup-buildx-action@f87e5991
        with:
          driver-opts: image=mirror.gcr.io/moby/buildkit:buildx-stable-1
          buildkitd-config-inline: |
            [registry."docker.io"]
              mirrors = ["mirror.gcr.io"]
      - run: docker buildx build -f apps/api/Dockerfile --target prod --load .
`;

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'ci-registry-mirror-'));
});

afterEach(() => {
  rmSync(raiz, { recursive: true, force: true });
});

describe('checkCiRegistryMirror', () => {
  it('verde quando o buildx e os testes com Testcontainers passam pelo mirror', () => {
    plantarWorkflow('ci.yml', VERDE);
    expect(checkCiRegistryMirror({ repoRoot: raiz })).toEqual({ ok: true, errors: [] });
  });

  it('acusa o setup-buildx-action sem driver-opts, com arquivo:linha', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        '          driver-opts: image=mirror.gcr.io/moby/buildkit:buildx-stable-1\n',
        '',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/ci\.yml:13: .*driver-opts/);
  });

  it('acusa o setup-buildx-action sem o mirror no buildkitd', () => {
    plantarWorkflow('ci.yml', VERDE.replace('mirror.gcr.io"]', 'outro.example"]'));
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/ci\.yml:13: .*buildkitd-config-inline/);
  });

  it('acusa o job de teste sem as variáveis do Testcontainers', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        '      TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/\n      RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0\n',
        '',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(2);
    expect(r.errors.join('\n')).toMatch(/TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX/);
    expect(r.errors.join('\n')).toMatch(/RYUK_CONTAINER_IMAGE/);
  });

  it('acusa o prefixo sem library/ — a imagem oficial não existe nesse caminho do mirror', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/',
        'TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/library/);
    expect(r.errors.join('\n')).not.toMatch(/RYUK_CONTAINER_IMAGE/);
  });

  it('acusa o ryuk fora do mirror', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0',
        'RYUK_CONTAINER_IMAGE: testcontainers/ryuk:0.11.0',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/RYUK_CONTAINER_IMAGE/);
  });

  it('acusa o gate inerte: workflow sem buildx e sem teste com Testcontainers', () => {
    plantarWorkflow('ci.yml', 'name: ci\njobs:\n  lint:\n    steps:\n      - run: pnpm lint\n');
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(2);
    expect(r.errors.join('\n')).toMatch(/nenhum passo docker\/setup-buildx-action/);
    expect(r.errors.join('\n')).toMatch(/nenhum job com test:integration/);
  });

  it('acusa a pasta de workflows ausente', () => {
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/\.github\/workflows/);
  });

  it('o repo real está verde', () => {
    expect(checkCiRegistryMirror({ repoRoot: RAIZ_REAL })).toEqual({ ok: true, errors: [] });
  });

  it('o ci.yml real sem as linhas do mirror é acusado', () => {
    const real = readFileSync(join(RAIZ_REAL, '.github/workflows/ci.yml'), 'utf-8');
    const semMirror = real
      .split('\n')
      .filter((linha) => !linha.includes('mirror.gcr.io'))
      .join('\n');
    plantarWorkflow('ci.yml', semMirror);
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/driver-opts/);
    expect(r.errors.join('\n')).toMatch(/TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX/);
    expect(r.errors.join('\n')).toMatch(/RYUK_CONTAINER_IMAGE/);
  });
});
