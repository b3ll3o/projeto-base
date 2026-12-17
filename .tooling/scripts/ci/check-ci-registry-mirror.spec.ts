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

  it('verde com os valores entre aspas e com comentário YAML no fim da linha', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/',
        'TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: "mirror.gcr.io/library/" # pull-through',
      ).replace(
        'RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0',
        "RYUK_CONTAINER_IMAGE: 'mirror.gcr.io/testcontainers/ryuk:0.11.0'",
      ),
    );
    expect(checkCiRegistryMirror({ repoRoot: raiz })).toEqual({ ok: true, errors: [] });
  });

  it('acusa o driver-opts com a chave presente e a imagem fora do mirror', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace('image=mirror.gcr.io/moby/buildkit', 'image=moby/buildkit'),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/driver-opts/);
  });

  it('acusa as linhas do mirror comentadas', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        '          driver-opts: image=mirror.gcr.io/moby/buildkit:buildx-stable-1',
        '          # driver-opts: image=mirror.gcr.io/moby/buildkit:buildx-stable-1',
      ).replace(
        '              mirrors = ["mirror.gcr.io"]',
        '              # mirrors = ["mirror.gcr.io"]',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(2);
    expect(r.errors.join('\n')).toMatch(/driver-opts/);
    expect(r.errors.join('\n')).toMatch(/buildkitd-config-inline/);
  });

  it('acusa o buildkitd sem a linha mirrors', () => {
    plantarWorkflow('ci.yml', VERDE.replace('              mirrors = ["mirror.gcr.io"]\n', ''));
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/buildkitd-config-inline/);
  });

  it('o mirror tem de ser o primeiro da lista do buildkitd', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'mirrors = ["mirror.gcr.io"]',
        'mirrors = ["mirror.gcr.io", "registry-1.docker.io"]',
      ),
    );
    expect(checkCiRegistryMirror({ repoRoot: raiz })).toEqual({ ok: true, errors: [] });

    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'mirrors = ["mirror.gcr.io"]',
        'mirrors = ["registry-1.docker.io", "mirror.gcr.io"]',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/buildkitd-config-inline/);
  });

  it('acusa o ryuk com registry na frente e o ryuk sem tag', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0',
        'RYUK_CONTAINER_IMAGE: docker.io/mirror.gcr.io/testcontainers/ryuk:0.11.0',
      ),
    );
    expect(checkCiRegistryMirror({ repoRoot: raiz }).errors).toHaveLength(1);

    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0',
        'RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/RYUK_CONTAINER_IMAGE/);
  });

  it('acusa as variáveis num env de passo que não é o que roda o teste', () => {
    const semEnvDoJob = VERDE.replace(
      '      TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/\n      RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0\n',
      '',
    );
    plantarWorkflow(
      'ci.yml',
      semEnvDoJob.replace(
        '      - run: pnpm turbo run test:integration test:e2e --filter=@projeto/api\n',
        '      - run: pnpm install\n' +
          '        env:\n' +
          '          TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/\n' +
          '          RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0\n' +
          '      - run: pnpm turbo run test:integration test:e2e --filter=@projeto/api\n',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(2);
    expect(r.errors.join('\n')).toMatch(/TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX/);
    expect(r.errors.join('\n')).toMatch(/RYUK_CONTAINER_IMAGE/);
  });

  it('acusa o passo de teste que sobrescreve o prefixo no próprio env', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        '      - run: pnpm turbo run test:integration test:e2e --filter=@projeto/api\n',
        '      - run: pnpm turbo run test:integration test:e2e --filter=@projeto/api\n' +
          '        env:\n' +
          '          TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: docker.io/library/\n',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX 'docker\.io\/library\/'/);
  });

  it('acusa o buildkitd que espelha outro registry e deixa o docker.io sem mirror', () => {
    plantarWorkflow('ci.yml', VERDE.replace('[registry."docker.io"]', '[registry."ghcr.io"]'));
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/buildkitd-config-inline/);
  });

  it('verde com as variáveis no env do workflow', () => {
    const semEnvDoJob = VERDE.replace(
      '      TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/\n      RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0\n',
      '',
    );
    plantarWorkflow(
      'ci.yml',
      semEnvDoJob.replace(
        'name: ci\n',
        'name: ci\n' +
          'env:\n' +
          '  TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/\n' +
          '  RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0\n',
      ),
    );
    expect(checkCiRegistryMirror({ repoRoot: raiz })).toEqual({ ok: true, errors: [] });
  });

  it('não cobra as variáveis de um job que só menciona test:integration em comentário', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        '      - run: pnpm turbo run test:integration test:e2e --filter=@projeto/api\n',
        '      # antes rodava pnpm turbo run test:integration aqui\n      - run: pnpm lint\n',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/nenhum job com test:integration/);
  });

  it('cobra as variáveis de um job que roda ci:local — ele também sobe Testcontainers', () => {
    plantarWorkflow(
      'ci.yml',
      VERDE.replace(
        'pnpm turbo run test:integration test:e2e --filter=@projeto/api',
        'pnpm ci:local',
      ).replace(
        '      TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/\n      RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:0.11.0\n',
        '',
      ),
    );
    const r = checkCiRegistryMirror({ repoRoot: raiz });
    expect(r.errors).toHaveLength(2);
    expect(r.errors.join('\n')).toMatch(/TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX/);
  });
});
