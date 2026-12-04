// apps/api/src/modules/mail/infrastructure/design/layout.ts
//
// A CASCA ÚNICA de todos os emails.
//
// ⚠️ POR QUE TÁBELA E NÃO FLEX/GRID: o Outlook (Word) ignora
// `display:flex` e `display:grid` — o conteúdo se empilha torto. A
// casca usa `<table role="presentation">`, que é o que o Gmail, o Outlook
// e o Apple Mail renderizam igual.
//
// ⚠️ POR QUE TUDO INLINE: cliente de email não roda folha de estilo
// externa (o Gmail remove `<style>` em alguns clientes e o Outlook não
// roda CSS de mídia). O `style="..."` de cada elemento é a única via.
//
// ⚠️ POR QUE O CTA É UM `<a>` E NÃO UM `<button>`: o botão não é
// clicável de forma confiável (o Outlook exige `ms-click-*`), e o
// destino tem que ser legível para quem não renderiza o botão — por
// isso o fallback em texto puro aponta para o MESMO destino.
//
// ⚠️ POR QUE O WORDMARK É TEXTO: `apps/web/public` está VAZIO — não há
// logo. Um `<img>` apontando para arquivo que não existe é um email
// quebrado.
//
// ⚠️ POR QUE O PREHEADER EXISTE: a prévia da caixa de entrada mostra as
// primeiras linhas do corpo, e não o assunto. O preheader é o texto que
// o cliente mostra ali.
//
// ⚠️ O DESTINO APARECE COMO DESTINO (o `href` do `<a>` e o fallback em
// texto puro), NUNCA COMO PROSA: nenhum parágrafo do corpo repete a URL.
// É assim que o segredo da recuperação de senha viaja — dentro da URL do
// link, e não escrito no texto que a pessoa lê.

import { token } from './tokens.js';

/** As cores e medidas que a casca usa. */
const FUNDO = token('--color-background');
const SUPERFICIE = token('--color-surface');
const TINTA = token('--color-foreground');
const TINTA_FRACA = token('--color-muted-foreground');
const BORDA = token('--color-border');
const CONTROLE = token('--color-control');
const PRIMARIA = token('--color-primary');
const PRIMARIA_TINTA = token('--color-primary-foreground');
const ERRO = token('--color-destructive');
const SUCESSO = token('--color-success');
const RAIO = token('--radius-md');
const FONTE = token('--font-sans');

/** A largura do card — o limite que o Gmail corta em ~600px. */
export const LARGURA_DO_CARD = '600px';

/** O estado do email, comunicado por PALAVRA (a cor só acompanha). */
export type EstadoDoEmail = 'sucesso' | 'erro';

/** A ação principal do email. */
export interface CtaDoEmail {
  /** O rótulo do botão — a ação, escrita como verbo. */
  readonly rotulo: string;
  /** O destino — o MESMO no botão e no fallback em texto puro. */
  readonly destino: string;
}

/** As partes que a casca recebe. */
export interface PartesDoEmail {
  /** O texto da prévia da caixa de entrada. */
  readonly preheader: string;
  /** O `h1` — UM por email. */
  readonly titulo: string;
  /** Os parágrafos do corpo. */
  readonly corpo: readonly string[];
  /** A ação principal. */
  readonly cta: CtaDoEmail;
  /** O estado, quando houver — a PALAVRA carrega o estado. */
  readonly estado?: EstadoDoEmail;
  /** A palavra que diz o estado (sempre junto da cor). */
  readonly palavraDoEstado?: string;
  /** O link de descadastro do rodapé legal. */
  readonly descadastro: string;
  /** O nome do produto, no wordmark de texto. */
  readonly produto: string;
}

/**
 * Escapa o texto interpolado no HTML.
 *
 * ⚠️ O nome do destinatário e o da empresa são DADO DO USUÁRIO: sem
 * escape, um `<` no nome quebra o HTML do email inteiro (e um `href`
 * malformado vira phishing).
 */
export function escapa(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * O HTML do email.
 *
 * ⚠️ O `h1` é ÚNICO por email (regra de acessibilidade: um email tem
 * um assunto visível, e ele é o `h1`).
 */
export function renderizaHtml(partes: PartesDoEmail): string {
  const badge = partes.estado
    ? `<p style="margin:0 0 16px 0;font-family:${FONTE};font-size:13px;font-weight:600;color:${
        partes.estado === 'sucesso' ? SUCESSO : ERRO
      };">${escapa(partes.palavraDoEstado ?? '')}</p>`
    : '';

  const paragrafos = partes.corpo
    .map(
      (paragrafo) =>
        `<p style="margin:0 0 16px 0;font-family:${FONTE};font-size:16px;line-height:24px;color:${TINTA};">${escapa(
          paragrafo,
        )}</p>`,
    )
    .join('\n        ');

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapa(partes.titulo)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:${FUNDO};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapa(partes.preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${FUNDO};">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="${LARGURA_DO_CARD}" cellpadding="0" cellspacing="0" border="0" style="width:${LARGURA_DO_CARD};max-width:${LARGURA_DO_CARD};background-color:${SUPERFICIE};border:1px solid ${BORDA};border-radius:${RAIO};font-family:${FONTE};">
            <tr>
              <td style="padding:32px 32px 8px 32px;">
                <p style="margin:0;font-family:${FONTE};font-size:16px;font-weight:700;color:${TINTA};">${escapa(
                  partes.produto,
                )}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 0 32px;">
                ${badge}
                <h1 style="margin:0 0 16px 0;font-family:${FONTE};font-size:24px;line-height:32px;font-weight:700;color:${TINTA};">${escapa(
                  partes.titulo,
                )}</h1>
                ${paragrafos}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:8px 32px 0 32px;">
                <a href="${escapa(partes.cta.destino)}" style="display:inline-block;padding:12px 24px;background-color:${PRIMARIA};color:${PRIMARIA_TINTA};border-radius:${RAIO};font-family:${FONTE};font-size:16px;font-weight:600;text-decoration:none;">${escapa(
                  partes.cta.rotulo,
                )}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 32px 32px;">
                <p style="margin:0;font-family:${FONTE};font-size:13px;line-height:20px;color:${TINTA_FRACA};">Se o botão não funcionar, copie e cole este endereço no navegador:<br><span style="color:${TINTA_FRACA};text-decoration:underline;text-decoration-color:${CONTROLE};word-break:break-all;">${escapa(
                  partes.cta.destino,
                )}</span></p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 24px 32px;border-top:1px solid ${BORDA};">
                <p style="margin:0;font-family:${FONTE};font-size:12px;line-height:18px;color:${TINTA_FRACA};">Você está recebendo este email porque houve uma mudança na sua conta. Para não receber mais emails sobre isso, <a href="${escapa(
                  partes.descadastro,
                )}" style="color:${TINTA_FRACA};text-decoration:underline;text-decoration-color:${CONTROLE};">cancele a assinatura</a>.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
}

/**
 * A parte `text/plain` do MESMO email.
 *
 * ⚠️ O cliente de email mostra UM ou OUTRO — e o `text/plain` é o que
 * o leitor de tela e o cliente sem HTML leem. Por isso ele tem o mesmo
 * conteúdo, na mesma ordem, e o mesmo destino da ação.
 */
export function renderizaTexto(partes: PartesDoEmail): string {
  const linhas = [
    partes.titulo,
    '',
    ...partes.corpo,
    '',
    `${partes.cta.rotulo}: ${partes.cta.destino}`,
    '',
    'Você está recebendo este email porque houve uma mudança na sua conta.',
    `Para não receber mais emails sobre isso, cancele a assinatura: ${partes.descadastro}`,
  ];
  return `${linhas.join('\n')}\n`;
}
