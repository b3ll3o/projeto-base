// apps/api/src/modules/mail/infrastructure/design/tokens.ts
//
// A FONTE ÚNICA do valor visual do email.
//
// O DONO dos valores é o bloco `@theme` de `apps/web/app/globals.css`;
// este arquivo é a CÓPIA — e a cópia é vigiada pelo gate
// `.tooling/scripts/ci/check-estilizacao-email.ts`, que compara cada
// valor aqui com o valor do `@theme` e fica VERMELHO quando um dos dois
// diverge. Sem esse gate, a transcrição manual envelhece em silêncio e o
// email sai com a cor errada em produção.
//
// ⚠️ POR QUE O BLOCO ESTÁ EM SINTAXE CSS E NÃO COMO OBJETO:
// o gate (que vive em `.tooling/` e NÃO importa o app — por desenho) lê
// este ARQUIVO como texto e passa o texto por `lerTokens()`, o MESMO
// leitor que lê o `@theme` do app. Um parser próprio de token aqui
// duplicaria o leitor do `contraste-token.ts`, e dois leitores divergem.
//
// ⚠️ POR QUE O VALOR É LITERAL E NÃO `var(--color-primary)`:
// cliente de email não roda folha de estilo externa nem entende `@theme`;
// o `style="..."` inline é o único lugar onde a cor chega. Daí o valor
// completo (`hsl(...)`) e não a tripla crua.
//
// ⚠️ DESVIOS DECLARADOS (e só estes):
// - SEM TINT DE 10%: nada de `hsl(... / 10%)` — alfa degrada no Outlook
//   e no Gmail. O estado (sucesso/erro) entra por TEXTO, e a cor
//   acompanha a palavra.
// - SEM `--color-muted`: é o fundo de apoio do hover, e email não tem hover.
// - SEM `--color-primary-hover`: email não tem hover.
// - SEM `--color-ring`: é o anel de FOCO, e email não tem foco interativo.
//
// Um token sem uso é um token que envelhece: por isso a lista é curta e
// cada entrada carrega o nome do token de ORIGEM ao lado do valor.

/**
 * Os tokens do email, em sintaxe CSS — a mesma do `@theme` do app.
 *
 * ⚠️ É a FONTE do valor: o gate compara este bloco com o `@theme` de
 * `apps/web/app/globals.css` e acusa a divergência pelo nome.
 */
export const BLOCO_DE_TOKENS = `
--color-background: hsl(210 40% 98%);
--color-surface: hsl(0 0% 100%);
--color-foreground: hsl(222 47% 11%);
--color-muted-foreground: hsl(215 19% 37%);
--color-border: hsl(214 32% 91%);
--color-control: hsl(215 16% 46%);
--color-primary: hsl(221 83% 53%);
--color-primary-foreground: hsl(0 0% 100%);
--color-destructive: hsl(0 72% 41%);
--color-success: hsl(160 84% 22%);
--radius-md: 0.375rem;
--font-sans: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
`;

/**
 * OS PARES DE CONTRASTE que o email usa — medidos, com o comando.
 *
 * ⚠️ O email NÃO usa os pares da tabela de `estilizacao-contraste.md`
 * como estão: eles medem a tinta de estado sobre o FUNDO COM TINT DE 10%
 * (o `Alerta` do app), e o email não pode usar tint — alfa degrada no
 * Outlook e no Gmail. O par do email é a tinta de estado sobre a
 * SUPERFÍCIE do card.
 *
 * ⚠️ Os dois pares de estado (`destructive/surface` e
 * `success/surface`) são PARES NOVOS em relação à tabela de 19: medidos
 * aqui, com o MESMO instrumento do repo (o `razao()` de
 * `tooling/scripts/contraste-token.ts`).
 *
 * MEDIDO 2026-12-03 — comando que reproduz:
 *
 *   npx tsx -e "import {lerTokens,rgbDoToken,razao} from './tooling/scripts/contraste-token.ts';
 *   import {readFileSync} from 'node:fs';
 *   const t=lerTokens(readFileSync('apps/web/app/globals.css','utf8'));
 *   for (const n of ['--color-destructive','--color-success'])
 *     console.log(n, razao(rgbDoToken(t.get(n)!), rgbDoToken(t.get('--color-surface')!)));"
 *
 * | Par | Razão | Onde |
 * |---|---|---|
 * | `foreground/surface` | 17,87 | o `h1` e o corpo no card |
 * | `muted-foreground/surface` | 6,91 | o rodapé e a legenda do fallback |
 * | `primary-foreground/primary` | 5,17 | o texto do botão da ação |
 * | `control/surface` | 4,89 | o sublinhado do link (elemento não-texto) |
 * | `destructive/surface` | 6,70 | **NOVO** — a palavra do estado de erro |
 * | `success/surface` | 6,90 | **NOVO** — a palavra do estado de sucesso |
 * | `border/surface` | 1,24 | a borda do card e o divisória (decorativo) |
 * | `surface/background` | 1,05 | o card sobre o fundo da página (degrau de tom) |
 *
 * ⚠️ Os dois pares NOVOS (6,70 e 6,90) passam do piso de texto (4,5:1),
 * e o número de `success/surface` confere com o que a própria convenção
 * já publica em prosa (`estilizacao-contraste.md`: "contra a superfície
 * dariam 6,70 e 6,88"). ⚠️ A LINHA desses dois pares na tabela canônica
 * de `estilizacao-contraste.md` (e no `Pares` de
 * `tooling/scripts/contraste-token.ts`) é de outro arquivo e NÃO está no
 * escopo desta task — fica para o controller.
 */

/** Um token que o email pode usar. */
export type TokenDoEmail =
  | '--color-background'
  | '--color-surface'
  | '--color-foreground'
  | '--color-muted-foreground'
  | '--color-border'
  | '--color-control'
  | '--color-primary'
  | '--color-primary-foreground'
  | '--color-destructive'
  | '--color-success'
  | '--radius-md'
  | '--font-sans';

/**
 * O valor de cada token, lido do bloco acima.
 *
 * ⚠️ A LEITURA do bloco é local e trivial (é o PRÓPRIO arquivo do email,
 * não o `@theme` do app): o dono da leitura do `@theme` é o
 * `contraste-token.ts`, e o gate passa AMBOS pelo mesmo `lerTokens()`.
 */
const VALORES = new Map<string, string>(
  BLOCO_DE_TOKENS.split('\n')
    .map((linha) => linha.trim())
    .filter((linha) => linha.length > 0)
    .map((linha) => {
      const separador = linha.indexOf(':');
      return [linha.slice(0, separador).trim(), linha.slice(separador + 1).trim()] as const;
    }),
);

/**
 * O valor LITERAL de um token — é o que vai no `style="..."` inline.
 *
 * ⚠️ Um token fora da lista é um ERRO de programação (não um valor
 * vazio): um email com `background-color: undefined` é pior que um
 * email que não manda.
 */
export function token(nome: TokenDoEmail): string {
  const valor = VALORES.get(nome);
  if (valor === undefined) {
    throw new Error(`token de email desconhecido: ${nome}`);
  }
  return valor;
}
