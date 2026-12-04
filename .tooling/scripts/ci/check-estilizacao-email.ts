#!/usr/bin/env tsx
/**
 * A IDENTIDADE VISUAL do email é a do app — e este gate é o que impede
 * que as duas se separem.
 *
 * ## O furo que este gate fecha
 *
 * O email é HTML, e **email não roda Tailwind**: o cliente de email não
 * lê folha de estilo externa nem entende o `@theme` do
 * `apps/web/app/globals.css`. O corpo do email precisa carregar o MESMO
 * valor, **inline** — e o valor inline é uma transcrição manual.
 *
 * A transcrição manual é a forma mais barata de divergir: alguém muda o
 * azul do app, o email continua com o azul de ontem, e a cor errada só
 * aparece em produção — no email que o cliente lê.
 *
 * Por isso o valor do email tem DONO declarado:
 * `apps/api/src/modules/mail/infrastructure/design/tokens.ts` é a cópia,
 * e este gate compara a cópia com o `@theme` do app.
 *
 * ## A leitura é do DONO (`lerTokens`)
 *
 * ⚠️ Este gate NÃO reimplementa o parser de token: ele chama
 * `lerTokens()` de `tooling/scripts/contraste-token.ts`, o mesmo leitor
 * que produz a tabela de contraste da convenção
 * `estilizacao-contraste.md`. Dois leitores de token divergem — e o
 * divergente é o que ninguém nota.
 *
 * ⚠️ O gate NÃO importa o app (o tooling não importa `apps/` por
 * desenho — ver `ambiente-local.ts`): ele lê os DOIS arquivos como
 * TEXTO. Por isso o bloco de tokens do email é um literal em sintaxe CSS
 * (`BLOCO_DE_TOKENS`), e não um objeto TypeScript — o literal é o que o
 * `lerTokens()` entende.
 *
 * ## O que este gate mede
 *
 * Para CADA token que o email declara:
 *
 * 1. ele existe no `@theme` do app (um token que sumiu do app é um
 *    token que o email usa e o app não tem mais);
 * 2. o VALOR é o mesmo (a cor divergente — o defeito inteiro).
 *
 * ⚠️ O gate NÃO exige que o email use TODO token do app: o email usa um
 * subconjunto (não há hover, não há foco, não há tint de 10% — são
 * desvios DECLARADOS em `tokens.ts`). A lista de tokens que o email usa
 * é do `tokens.ts`; a lista de valores é do `@theme`.
 *
 * ## O que este gate NÃO mede
 *
 * - **O contraste do par**: quem mede é o `pnpm estilo:contraste`, e a
 *   tabela é da convenção `estilizacao-contraste.md`. ⚠️ O email usa DOIS
 *   pares que a tabela de 19 não tem (`destructive/surface` e
 *   `success/surface`) — porque o email não pode usar o tint de 10% do
 *   `Alerta` do app. Os dois estão MEDIDOS e registrados no
 *   `tokens.ts` do email, com o comando que reproduz.
 * - **Se o email abre bonito num cliente**: ninguém mediu isso — o
 *   email não foi aberto em nenhum cliente real. Ver o relatório da T6.
 * - **Se o `templates.ts` usa o token que ele diz usar**: isso é a spec
 *   de `apps/api/src/modules/mail/infrastructure/design/templates.spec.ts`.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lerTokens } from '../../../tooling/scripts/contraste-token.js';
import type { CheckResult } from './check-types';
import { linhasDoRelato } from './check-types';

/** O `@theme` do app — a FONTE do valor. */
export const CAMINHO_DO_CSS = join('apps', 'web', 'app', 'globals.css');

/** A CÓPIA do `@theme` que o email usa. */
export const CAMINHO_DOS_TOKENS = join(
  'apps',
  'api',
  'src',
  'modules',
  'mail',
  'infrastructure',
  'design',
  'tokens.ts',
);

/**
 * O bloco de tokens do email, extraído do arquivo.
 *
 * ⚠️ O BLOCO é o literal `BLOCO_DE_TOKENS` — o mesmo que o app importa.
 * Extraí-lo do texto (e não importar o módulo) é o que mantém o tooling
 * longe do `apps/`.
 */
export function extraiBlocoDoEmail(texto: string): string {
  const achado = /BLOCO_DE_TOKENS\s*=\s*`([\s\S]*?)`;/.exec(texto);
  if (achado === null) {
    throw new Error('BLOCO_DE_TOKENS não encontrado em tokens.ts');
  }
  return achado[1] ?? '';
}

/**
 * O valor de um token que NÃO é cor (`--radius-md`, `--font-sans`).
 *
 * ⚠️ `lerTokens()` lê SÓ `--color-*` em `hsl()` — é o formato que o
 * padrão exige para COR. O raio e a fonte não são cor, e o gate os
 * compara por DECLARAÇÃO (o texto que o `@theme` traz), não por um
 * parser hsl paralelo: um parser hsl paralelo divergiria do dono.
 */
export function valorDeclarado(css: string, nome: string): string | null {
  const achado = new RegExp(`${nome}\\s*:\\s*([^;]+);`).exec(css);
  return achado?.[1]?.trim() ?? null;
}

/** O que o gate compara. */
export interface EntradaDoGate {
  /** O caminho do `@theme` do app. */
  caminhoDoCss: string;
  /** O caminho da cópia do email. */
  caminhoDosTokens: string;
}

/**
 * Compara a cópia do email com o `@theme` do app.
 *
 * ⚠️ Arquivo ausente é ERRO (não `skipped`): um gate que não leu nada
 * devolve "verde" e vende silêncio como cobertura.
 */
export function checkEstilizacaoEmail(entrada: EntradaDoGate): CheckResult {
  const errors: string[] = [];

  let cssDoApp: string;
  let textoDoEmail: string;
  try {
    cssDoApp = readFileSync(entrada.caminhoDoCss, 'utf8');
  } catch (erro) {
    return {
      ok: false,
      errors: [
        `não foi possível ler o @theme do app (${entrada.caminhoDoCss}): ${
          erro instanceof Error ? erro.message : String(erro)
        }`,
      ],
    };
  }
  try {
    textoDoEmail = readFileSync(entrada.caminhoDosTokens, 'utf8');
  } catch (erro) {
    return {
      ok: false,
      errors: [
        `não foi possível ler os tokens do email (${entrada.caminhoDosTokens}): ${
          erro instanceof Error ? erro.message : String(erro)
        }`,
      ],
    };
  }

  let blocoDoEmail: string;
  try {
    blocoDoEmail = extraiBlocoDoEmail(textoDoEmail);
  } catch (erro) {
    return {
      ok: false,
      errors: [
        `tokens.ts do email sem BLOCO_DE_TOKENS: ${
          erro instanceof Error ? erro.message : String(erro)
        } — o gate não tem o que comparar`,
      ],
    };
  }

  const tokensDoEmail = lerTokens(blocoDoEmail);
  const tokensDoApp = lerTokens(cssDoApp);

  // ⚠️ (revisão do PR #208) O `--color-*` que o `lerTokens` NÃO LEU é ERRO:
  // o leitor só entende `hsl(h s% l%)`, e uma cor em hex, com vírgula ou
  // com alfa simplesmente NÃO ENTRAVA no mapa — o gate ficava verde sem
  // medir, e o email saía com a cor que ninguém comparou.
  //
  // ⚠️ O laço vem ANTES do anti-vacuuidade: um bloco com TODAS as cores em
  // hex acusaria "VAZIO", e o diagnóstico certo é o nome de cada token. Os
  // comentários `/* */` saem antes, para um comentário que cite um token
  // não virar erro falso. Uma cor fora de `--color-*` (`--brand: #2563eb`)
  // não é do contrato deste gate: o padrão é token semântico `--color-*`.
  const semComentarios = blocoDoEmail.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const achado of semComentarios.matchAll(/(--color-[A-Za-z0-9-]+)\s*:/g)) {
    const nome = achado[1] ?? '';
    if (!tokensDoEmail.has(nome)) {
      errors.push(
        `o token ${nome} do email não está em hsl(h s% l%) — o gate não consegue ` +
          `compará-lo com o @theme do app, e o email sairia com uma cor não conferida`,
      );
    }
  }

  // Anti-vacuuidade: um email sem token declarado é um gate que não
  // mediu nada — e sair verde seria vender silêncio como cobertura.
  if (tokensDoEmail.size === 0) {
    return {
      ok: false,
      errors: [
        ...errors,
        'o bloco de tokens do email está VAZIO — o gate não tem o que comparar com o @theme do app',
      ],
    };
  }

  for (const [nome, token] of tokensDoEmail) {
    const doApp = tokensDoApp.get(nome);
    if (doApp === undefined) {
      errors.push(
        `o email usa o token ${nome}, que NÃO EXISTE no @theme de ${entrada.caminhoDoCss} — ` +
          `ou o token saiu do app, ou o email copiou um nome errado`,
      );
      continue;
    }
    if (doApp.h !== token.h || doApp.s !== token.s || doApp.l !== token.l) {
      errors.push(
        `o token ${nome} DIVERGE: o email usa hsl(${token.h} ${token.s}% ${token.l}%) e o ` +
          `@theme do app tem hsl(${doApp.h} ${doApp.s}% ${doApp.l}%) — o email sairia com a cor errada`,
      );
    }
  }

  // Os tokens que NÃO são cor (raio, fonte): comparados pela
  // DECLARAÇÃO, porque o `lerTokens()` — o dono da leitura — é de cor.
  const naoCores = ['--radius-md', '--font-sans'];
  for (const nome of naoCores) {
    const doEmail = valorDeclarado(blocoDoEmail, nome);
    if (doEmail === null) continue;
    const doApp = valorDeclarado(cssDoApp, nome);
    if (doApp === null) {
      errors.push(
        `o email usa o token ${nome}, que NÃO EXISTE no @theme de ${entrada.caminhoDoCss}`,
      );
      continue;
    }
    if (doApp !== doEmail) {
      errors.push(
        `o token ${nome} DIVERGE: o email usa "${doEmail}" e o @theme do app tem "${doApp}"`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

// Executado como CLI.
if (process.argv[1]?.endsWith('check-estilizacao-email.ts')) {
  const r = checkEstilizacaoEmail({
    caminhoDoCss: CAMINHO_DO_CSS,
    caminhoDosTokens: CAMINHO_DOS_TOKENS,
  });
  for (const linha of linhasDoRelato(r)) process.stderr.write(`${linha}\n`);
  if (r.ok) {
    process.stderr.write('os tokens do email batem com o @theme do app (medido, sem acusação)\n');
  }
  process.exit(r.ok ? 0 : 1);
}
