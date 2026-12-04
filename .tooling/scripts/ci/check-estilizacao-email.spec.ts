// .tooling/scripts/ci/check-estilizacao-email.spec.ts
//
// O DENTE do gate `check-estilizacao-email`.
//
// O que prova que este gate tem dentes é o **vermelho**: o `@theme` do
// app muda (a mutação) e o email continua com a cor antiga — e o gate
// tem de accuse, NOMEANDO o token e os dois valores.
//
// ⚠️ O par "repo real verde / token divergente vermelho" é o que separa
// um gate que MEDE de um gate que só afirma: um gate que só lê o repo
// real e diz "verde" passa mesmo sem comparar nada.

import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  CAMINHO_DO_CSS,
  CAMINHO_DOS_TOKENS,
  checkEstilizacaoEmail,
  extraiBlocoDoEmail,
} from './check-estilizacao-email.js';

const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const CSS_REAL = readFileSync(join(REPO_ROOT, CAMINHO_DO_CSS), 'utf-8');
const TOKENS_REAIS = readFileSync(join(REPO_ROOT, CAMINHO_DOS_TOKENS), 'utf-8');

/** Um repo de mentira, com o CSS e o tokens que a spec quiser. */
function repoFalso(
  css: string,
  tokens: string,
): { caminhoDoCss: string; caminhoDosTokens: string } {
  const raiz = mkdtempSync(join(tmpdir(), 'check-estilizacao-email-'));
  const caminhoDoCss = join(raiz, 'globals.css');
  const caminhoDosTokens = join(raiz, 'tokens.ts');
  mkdirSync(dirname(caminhoDosTokens), { recursive: true });
  writeFileSync(caminhoDoCss, css);
  writeFileSync(caminhoDosTokens, tokens);
  return { caminhoDoCss, caminhoDosTokens };
}

describe('checkEstilizacaoEmail — o dente', () => {
  it('o REPO REAL está VERDE (o app e o email usam a mesma cor)', () => {
    const r = checkEstilizacaoEmail({
      caminhoDoCss: join(REPO_ROOT, CAMINHO_DO_CSS),
      caminhoDosTokens: join(REPO_ROOT, CAMINHO_DOS_TOKENS),
    });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('a MUTAÇÃO: o @theme do app muda e o gate acusa o token pelo nome', () => {
    // A COR DE PRIMÁRIA do app muda para outra. O email continua com a
    // antiga — que é EXATAMENTE o defeito que este gate existe para
    // impedir (um email com a cor errada em produção).
    const cssMutado = CSS_REAL.replace('hsl(221 83% 53%)', 'hsl(221 83% 60%)');
    expect(cssMutado).not.toBe(CSS_REAL);

    const r = checkEstilizacaoEmail(repoFalso(cssMutado, TOKENS_REAIS));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('--color-primary');
    expect(r.errors.join('\n')).toContain('DIVERGE');
    // Os DOIS valores: o do email e o do @theme.
    expect(r.errors.join('\n')).toContain('hsl(221 83% 53%)');
    expect(r.errors.join('\n')).toContain('hsl(221 83% 60%)');
  });

  it('a MUTAÇÃO de um token NÃO-COR (o raio) também é vermelha', () => {
    const cssMutado = CSS_REAL.replace('--radius-md: 0.375rem;', '--radius-md: 0.5rem;');
    expect(cssMutado).not.toBe(CSS_REAL);

    const r = checkEstilizacaoEmail(repoFalso(cssMutado, TOKENS_REAIS));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('--radius-md');
  });

  it('um token que o email usa e o app NÃO tem é vermelho (o token saiu do app)', () => {
    const cssMutado = CSS_REAL.replace(/--color-destructive:[^;]+;/, '');
    expect(cssMutado).not.toBe(CSS_REAL);

    const r = checkEstilizacaoEmail(repoFalso(cssMutado, TOKENS_REAIS));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('--color-destructive');
    expect(r.errors.join('\n')).toContain('NÃO EXISTE');
  });

  it('um bloco de tokens VAZIO é vermelho (o gate não mediu nada)', () => {
    const tokensVazios = TOKENS_REAIS.replace(
      /BLOCO_DE_TOKENS = `[\s\S]*?`;/,
      'BLOCO_DE_TOKENS = ``;',
    );

    const r = checkEstilizacaoEmail(repoFalso(CSS_REAL, tokensVazios));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('VAZIO');
  });

  it('um arquivo AUSENTE é ERRO — nunca verde por ausência', () => {
    const r = checkEstilizacaoEmail({
      caminhoDoCss: join(REPO_ROOT, 'apps', 'web', 'app', 'globals.css'),
      caminhoDosTokens: join(REPO_ROOT, 'apps', 'api', 'src', 'nao-existe.ts'),
    });

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('não foi possível ler');
  });

  it('um tokens.ts sem BLOCO_DE_TOKENS é ERRO — o gate não tem o que comparar', () => {
    const r = checkEstilizacaoEmail(repoFalso(CSS_REAL, 'export const nada = 1;\n'));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('BLOCO_DE_TOKENS');
  });

  // ⚠️ (revisão do PR #208) A FORMA ILEGÍVEL: o `lerTokens` só entende
  // `hsl(h s% l%)`, e uma cor em hex (ou com vírgula, ou com alfa) não
  // entrava no mapa — o gate ficava VERDE sem comparar nada.
  it.each([
    ['hex', '--color-primary: #2563eb;'],
    ['com vírgula', '--color-primary: hsl(221, 83%, 53%);'],
    ['com alfa', '--color-primary: hsl(221 83% 53% / 0.5);'],
  ])('a cor do email em %s é ERRO — o gate não pode ficar verde sem medir', (_forma, linha) => {
    const tokensMutados = TOKENS_REAIS.replace('--color-primary: hsl(221 83% 53%);', linha);
    expect(tokensMutados).not.toBe(TOKENS_REAIS);

    const r = checkEstilizacaoEmail(repoFalso(CSS_REAL, tokensMutados));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('--color-primary');
    expect(r.errors.join('\n')).toContain('hsl(h s% l%)');
  });

  it('com TODAS as cores em hex, o gate acusa cada token — e não só "VAZIO"', () => {
    const tokensMutados = TOKENS_REAIS.replace(
      /BLOCO_DE_TOKENS = `([\s\S]*?)`;/,
      (_m, bloco: string) =>
        'BLOCO_DE_TOKENS = `' + bloco.replace(/hsl\([^)]*\)/g, '#2563eb') + '`;',
    );
    expect(tokensMutados).not.toBe(TOKENS_REAIS);

    const r = checkEstilizacaoEmail(repoFalso(CSS_REAL, tokensMutados));

    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain('--color-primary');
    expect(r.errors.join('\n')).toContain('--color-background');
    expect(r.errors.join('\n')).toContain('hsl(h s% l%)');
  });

  it('um COMENTÁRIO no bloco que cita um token não é erro', () => {
    const tokensMutados = TOKENS_REAIS.replace(
      '--color-background: hsl(210 40% 98%);',
      '/* --color-background: #2563eb; era assim antes */\n--color-background: hsl(210 40% 98%);',
    );
    expect(tokensMutados).not.toBe(TOKENS_REAIS);

    const r = checkEstilizacaoEmail(repoFalso(CSS_REAL, tokensMutados));

    expect(r.errors).toEqual([]);
  });
});

describe('a extração do bloco', () => {
  it('lê o literal do `tokens.ts` real', () => {
    const bloco = extraiBlocoDoEmail(TOKENS_REAIS);
    expect(bloco).toContain('--color-primary: hsl(221 83% 53%)');
    expect(bloco).toContain('--radius-md: 0.375rem;');
  });

  it('erra quando o literal não existe', () => {
    expect(() => extraiBlocoDoEmail('const x = 1;')).toThrow(/BLOCO_DE_TOKENS/);
  });
});
