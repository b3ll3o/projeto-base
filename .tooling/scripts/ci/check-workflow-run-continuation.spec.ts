import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkWorkflowRunContinuation,
  detectaContinuacaoComComentario,
  listarWorkflows,
} from './check-workflow-run-continuation';

const RAIZ_REAL = new URL('../../..', import.meta.url).pathname;

let raiz: string;

function plantarWorkflow(nome: string, conteudo: string): void {
  mkdirSync(join(raiz, '.github/workflows'), { recursive: true });
  writeFileSync(join(raiz, '.github/workflows', nome), conteudo);
}

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
});

afterEach(() => {
  rmSync(raiz, { recursive: true, force: true });
});

describe('detectaContinuacaoComComentario', () => {
  it('acusa o comentário no meio de uma continuação por barra invertida', () => {
    const yaml = [
      'jobs:',
      '  deploy:',
      '    steps:',
      '      - run: |',
      '          ssh -i chave \\',
      '            -o ConnectTimeout=10 \\',
      '            # MEDIDO: 3 tentativas',
      '            -o ConnectionAttempts=3 \\',
      '            -- "$USER@$HOST"',
    ].join('\n');
    expect(detectaContinuacaoComComentario(yaml)).toEqual([
      { linha: 7, texto: '# MEDIDO: 3 tentativas' },
    ]);
  });

  it('NÃO acusa o comentário que vem antes do comando', () => {
    const yaml = ['      - run: |', '          # MEDIDO: 3 tentativas', '          ssh host'].join(
      '\n',
    );
    expect(detectaContinuacaoComComentario(yaml)).toEqual([]);
  });

  it('NÃO acusa o comentário depois de uma linha que NÃO termina em barra', () => {
    const yaml = ['      - run: |', '          ssh host', '          # comentário'].join('\n');
    expect(detectaContinuacaoComComentario(yaml)).toEqual([]);
  });

  it('NÃO acusa o comentário YAML fora do bloco run', () => {
    const yaml = [
      '      # comentário do YAML',
      '      - run: |',
      '          ssh host \\',
      '            -o BatchMode=yes',
    ].join('\n');
    expect(detectaContinuacaoComComentario(yaml)).toEqual([]);
  });

  it('NÃO acusa um # dentro de aspas na continuação', () => {
    const yaml = ['      - run: |', '          ssh host \\', '            -o Tag="# nao"'].join(
      '\n',
    );
    expect(detectaContinuacaoComComentario(yaml)).toEqual([]);
  });

  it('o bloco termina na primeira linha com indentação menor ou igual à da chave run', () => {
    const yaml = [
      '      - run: |',
      '          ssh host \\',
      '      # comentário do próximo step, fora do bloco',
      '            -o BatchMode=yes',
    ].join('\n');
    expect(detectaContinuacaoComComentario(yaml)).toEqual([]);
  });

  it('mede bloco dobrado (run: >) e bloco com indicador de chomp (run: |-)', () => {
    const dobrado = ['      - run: >', '          ssh host \\', '            # aqui'].join('\n');
    const chomp = ['      - run: |-', '          ssh host \\', '            # aqui'].join('\n');
    expect(detectaContinuacaoComComentario(dobrado)).toEqual([{ linha: 3, texto: '# aqui' }]);
    expect(detectaContinuacaoComComentario(chomp)).toEqual([{ linha: 3, texto: '# aqui' }]);
  });

  it('acusa cada comentário da continuação, na ordem das linhas', () => {
    const yaml = [
      '      - run: |',
      '          ssh host \\',
      '            # um',
      '            -o A=1 \\',
      '            # dois',
      '            -o B=2',
    ].join('\n');
    expect(detectaContinuacaoComComentario(yaml).map((a) => a.linha)).toEqual([3, 5]);
  });

  it('NÃO acusa run de linha única', () => {
    expect(detectaContinuacaoComComentario('      - run: ssh host \\\n        # x\n')).toEqual([]);
  });
});

describe('listarWorkflows', () => {
  it('lista só .yml/.yaml, ordenado', () => {
    raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
    plantarWorkflow('b.yml', 'name: b\n');
    plantarWorkflow('a.yaml', 'name: a\n');
    plantarWorkflow('leia-me.md', '# não é workflow\n');
    expect(listarWorkflows(raiz)).toEqual(['.github/workflows/a.yaml', '.github/workflows/b.yml']);
  });

  it('devolve null quando a pasta não existe', () => {
    raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
    expect(listarWorkflows(raiz)).toBeNull();
  });
});

describe('checkWorkflowRunContinuation', () => {
  it('acusa o workflow plantado, nomeando arquivo e linha', () => {
    raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
    plantarWorkflow(
      'deploy.yml',
      [
        'name: deploy',
        'jobs:',
        '  a:',
        '    steps:',
        '      - run: |',
        '          ssh h \\',
        '            # x',
        '            -o A=1',
      ].join('\n'),
    );
    const r = checkWorkflowRunContinuation({ repoRoot: raiz });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toContain("'.github/workflows/deploy.yml:7'");
  });

  it('fica verde quando o comentário está antes do comando', () => {
    raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
    plantarWorkflow(
      'deploy.yml',
      ['      - run: |', '          # x', '          ssh h \\', '            -o A=1'].join('\n'),
    );
    expect(checkWorkflowRunContinuation({ repoRoot: raiz })).toEqual({ ok: true, errors: [] });
  });

  it('sem pasta de workflows é skipped com motivo — não verde mudo', () => {
    raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
    const r = checkWorkflowRunContinuation({ repoRoot: raiz });
    expect(r.ok).toBe(true);
    expect(r.skipped).toBe(true);
    expect(r.reason).toContain('.github/workflows');
  });

  it('pasta de workflows vazia é skipped com motivo', () => {
    raiz = mkdtempSync(join(tmpdir(), 'run-continuation-'));
    mkdirSync(join(raiz, '.github/workflows'), { recursive: true });
    const r = checkWorkflowRunContinuation({ repoRoot: raiz });
    expect(r.skipped).toBe(true);
  });

  it('o repo real está verde', () => {
    const r = checkWorkflowRunContinuation({ repoRoot: RAIZ_REAL });
    expect(r.errors).toEqual([]);
    expect(r.skipped).toBeUndefined();
  });
});
