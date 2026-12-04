// apps/api/src/modules/mail/domain/texto-de-email.ts
//
// O SANITIZADOR de texto que vai para o email.
//
// ⚠️ POR QUE ELE EXISTE: o email é o único lugar onde o dado do USUÁRIO vira
// TEXTO que um programa interpreta.
//
// O caso sério é o ASSUNTO: um `\r\n` no assunto é um HEADER INJECTION — o
// SMTP vê duas linhas, e a segunda pode ser um `Bcc` que ninguém pediu. O
// assunto de um email que a pessoa pediu não precisa de CR/LF: ele é uma
// linha, por definição.
//
// ⚠️ O QUE ESTE HELPER NÃO FAZ: não escapa HTML. O HTML é montado pelo
// TEMPLATE (que é do repo), e o dado do usuário entra no HTML por um
// ESCAPE DE ENTIDADE — que é o trabalho do renderizador do template. Aquí o
// helper remove o que é CARACTERE DE CONTROLE, e nada mais.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

/**
 * Remove os CARACTERES DE CONTROLE do valor que vai para um texto de email.
 *
 * ⚠️ CR e LF são removidos INTEIROS (não "substituídos por espaço"): um
 * `\r\n` no meio de um texto viraria uma quebra de linha no assunto — e a
 * quebra de linha no assunto é justamente o header injection.
 *
 * @param valor o texto a sanejar.
 * @returns o texto sem CR, LF, TAB e os demais caracteres de controle
 * (mantém o espaço, que é o que separa as palavras).
 */
export function textoDeEmail(valor: string): string {
  // eslint-disable-next-line no-control-regex -- o ponto é REMOVER os controles
  return valor.replace(/[\u0000-\u001F\u007F]/g, '');
}

/**
 * O mesmo saneamento, para um valor que pode ser `null` ou `undefined`.
 *
 * @returns `null` quando o valor não existe — e não a string vazia, que
 * seria um "email sem nome" e um "email sem motivo" indistinguíveis de um
 * erro.
 */
export function textoDeEmailOpcional(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  return textoDeEmail(valor);
}
