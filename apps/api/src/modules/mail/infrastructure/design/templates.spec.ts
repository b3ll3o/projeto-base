// apps/api/src/modules/mail/infrastructure/design/templates.spec.ts
//
// A SPEC dos 11 templates.
//
// O QUE ELA IMPEDE
//
// 1. Um template sem `h1`, sem CTA ou sem `text/plain` — o cliente de
//    email mostra UM ou OUTRO, e um email sem o outro é email pela
//    metade.
// 2. O CTA do `<a>` e o fallback em texto apontando para LUGARES
//    DIFERENTES: quem não renderiza o botão precisa do mesmo destino.
// 3. O estado comunicado SÓ pela cor: a cor acompanha a PALAVRA.
// 4. Um segredo (token/senha) no texto lido — o segredo viaja na URL
//    do link, e só.
// 5. Uma cor que não sai do `tokens.ts`: o valor inline é o do token,
//    literal.

import { describe, expect, it } from 'vitest';
import {
  NOMES_DOS_TEMPLATES,
  TEMPLATES,
  renderizaEmail,
  type ContextoEmail,
  type NomeTemplate,
} from './templates.js';
import { BLOCO_DE_TOKENS, token } from './tokens.js';
import type { EstadoDoEmail } from './layout.js';

const CONTEXTO: ContextoEmail = {
  urlBase: 'https://app.exemplo',
  nome: 'Ana',
  empresa: 'ACME',
  linkSecreto: 'https://app.exemplo/recuperar?token=segredo123',
};

const renderiza = (nome: NomeTemplate) => renderizaEmail(nome, CONTEXTO);

describe('os 11 templates', () => {
  it('são exatamente 11, com os nomes que o handler entrega', () => {
    expect(NOMES_DOS_TEMPLATES).toHaveLength(11);
    expect([...NOMES_DOS_TEMPLATES]).toEqual([
      'usuario-criado',
      'usuario-atualizado',
      'usuario-excluido',
      'usuario-restaurado',
      'perfil-criado',
      'perfil-atualizado',
      'perfil-excluido',
      'login-em-dispositivo-novo',
      'conta-bloqueada',
      'recuperacao-de-senha',
      'convite',
    ]);
  });

  it('cada um tem assunto, preheader, h1, corpo e CTA', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const template = TEMPLATES[nome];
      expect(template.assunto.length, nome).toBeGreaterThan(0);
      expect(template.preheader.length, nome).toBeGreaterThan(0);
      expect(template.titulo.length, nome).toBeGreaterThan(0);
      expect(template.corpo.length, nome).toBeGreaterThan(0);
      expect(template.cta.rotulo.length, nome).toBeGreaterThan(0);
    }
  });

  it('cada um renderiza as DUAS partes que o cliente escolhe', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const email = renderiza(nome);
      expect(email.assunto.length, nome).toBeGreaterThan(0);
      expect(email.html, nome).toContain('<html lang="pt-BR">');
      expect(email.texto.length, nome).toBeGreaterThan(0);
      expect(email.texto, nome).not.toContain('<');
    }
  });

  it('cada um tem UM h1 só', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const { html } = renderiza(nome);
      expect(html.match(/<h1/g), nome).toHaveLength(1);
    }
  });

  it('cada um tem charset, viewport e o preheader da prévia', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const { html } = renderiza(nome);
      expect(html, nome).toContain('<meta charset="utf-8">');
      expect(html, nome).toContain('name="viewport"');
      expect(html, nome).toContain('display:none');
    }
  });

  it('cada um tem o card de 600px em tabela (o Outlook não roda flex)', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const { html } = renderiza(nome);
      expect(html, nome).toContain('width="600px"');
      expect(html, nome).toContain('role="presentation"');
      expect(html, nome).not.toContain('display:flex');
      expect(html, nome).not.toContain('display:grid');
    }
  });

  it('cada um tem o wordmark em TEXTO — não há logo no repo', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const { html } = renderiza(nome);
      expect(html, nome).toContain('Projeto Base');
      expect(html, nome).not.toContain('<img');
    }
  });

  it('cada um tem o rodapé legal com o link de descadastro', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const { html, texto } = renderiza(nome);
      expect(html, nome).toContain('https://app.exemplo/descadastro');
      expect(html, nome).toContain('cancele a assinatura');
      expect(texto, nome).toContain('https://app.exemplo/descadastro');
    }
  });
});

describe('o CTA', () => {
  it('é um <a> (não um <button>) e o fallback aponta para o MESMO destino', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const { html, texto } = renderiza(nome);
      expect(html, nome).not.toContain('<button');

      const href = /<a href="([^"]+)" style="display:inline-block/.exec(html);
      expect(href, nome).not.toBeNull();
      const destino = href?.[1] ?? '';

      // O fallback em texto puro — o que o cliente mostra a quem não
      // renderiza o botão — tem o MESMO destino.
      expect(html, nome).toContain(destino);
      expect(texto, nome).toContain(destino);
    }
  });

  it('a recuperação de senha usa o link que carrega o segredo', () => {
    const { html } = renderiza('recuperacao-de-senha');
    expect(html).toContain('https://app.exemplo/recuperar?token=segredo123');
  });

  it('o convite usa o link que carrega o segredo', () => {
    const { html } = renderiza('convite');
    expect(html).toContain('https://app.exemplo/recuperar?token=segredo123');
  });

  it('o link secreto RELATIVO vira absoluto com a urlBase', () => {
    // O reset e o convite gravam `/recuperar-senha/<token>` e
    // `/convite/<token>` na outbox; um href relativo não abre nada no
    // cliente de email.
    for (const nome of ['recuperacao-de-senha', 'convite'] as const) {
      const { html, texto } = renderizaEmail(nome, {
        ...CONTEXTO,
        linkSecreto: '/recuperar-senha/segredo123',
      });
      expect(html, nome).toContain('https://app.exemplo/recuperar-senha/segredo123');
      expect(html, nome).not.toContain('href="/recuperar-senha');
      expect(texto, nome).toContain('https://app.exemplo/recuperar-senha/segredo123');
    }
  });

  it('o link de descadastro é sobrescrevível (a rota padrão ainda não existe)', () => {
    const { html, texto } = renderizaEmail('usuario-criado', {
      urlBase: 'https://app.exemplo',
      caminhoDoDescadastro: '/me/preferencias',
    });
    expect(html).toContain('https://app.exemplo/me/preferencias');
    expect(texto).toContain('https://app.exemplo/me/preferencias');
  });

  it('sem link secreto, o CTA cai na página do app', () => {
    const { html } = renderizaEmail('usuario-criado', {
      urlBase: 'https://app.exemplo',
      nome: 'Ana',
    });
    expect(html).toContain('https://app.exemplo/login');
  });
});

describe('o estado', () => {
  it('é comunicado por PALAVRA — a cor só acompanha', () => {
    const casos: readonly [NomeTemplate, EstadoDoEmail][] = [
      ['usuario-criado', 'sucesso'],
      ['usuario-restaurado', 'sucesso'],
      ['usuario-excluido', 'erro'],
      ['conta-bloqueada', 'erro'],
      ['login-em-dispositivo-novo', 'erro'],
    ];

    for (const [nome, estado] of casos) {
      const template = TEMPLATES[nome];
      expect(template.estado, nome).toBe(estado);
      expect(template.palavraDoEstado?.length ?? 0, nome).toBeGreaterThan(0);

      const { html } = renderiza(nome);
      expect(html, nome).toContain(template.palavraDoEstado ?? '');
    }
  });

  it('a cor do estado é a do token, e o estado vem como TEXTO', () => {
    const sucesso = renderiza('usuario-criado').html;
    expect(sucesso).toContain(token('--color-success'));
    expect(sucesso).toContain('Sucesso');

    const erro = renderiza('conta-bloqueada').html;
    expect(erro).toContain(token('--color-destructive'));
    expect(erro).toContain('Erro');
  });

  it('um template sem estado não carrega cor de estado', () => {
    const { html } = renderiza('usuario-atualizado');
    expect(html).not.toContain(token('--color-success'));
    expect(html).not.toContain(token('--color-destructive'));
  });
});

describe('o segredo', () => {
  it('NENHUM template escreve token ou senha no texto lido', () => {
    for (const nome of NOMES_DOS_TEMPLATES) {
      const template = TEMPLATES[nome];
      const textoLido = [template.assunto, template.preheader, template.titulo, ...template.corpo]
        .join(' ')
        .toLowerCase();
      expect(textoLido, nome).not.toContain('token=');
      expect(textoLido, nome).not.toContain('segredo');
      expect(textoLido, nome).not.toContain('senha:');
    }
  });

  it('o corpo do email não repete a URL do link secreto', () => {
    const { html } = renderiza('recuperacao-de-senha');
    const paragrafos = html.match(/<p style="margin:0 0 16px 0;[^"]*">([^<]*)<\/p>/g) ?? [];
    for (const paragrafo of paragrafos) {
      expect(paragrafo).not.toContain('token=segredo123');
    }
  });
});

describe('os valores inline', () => {
  it('saem do tokens.ts — nenhum valor solto no HTML', () => {
    const { html } = renderiza('usuario-criado');
    // Toda cor que aparece no HTML tem que estar no bloco de tokens.
    const coresDoHtml = html.match(/hsl\([^)]*\)/g) ?? [];
    for (const cor of coresDoHtml) {
      expect(BLOCO_DE_TOKENS, cor).toContain(cor);
    }
  });

  it('o HTML não usa `var(--...)` — cliente de email não resolve custom property', () => {
    const { html } = renderiza('usuario-criado');
    expect(html).not.toContain('var(--');
  });

  it('o texto do destinatário é escapado no HTML', () => {
    const { html } = renderizaEmail('usuario-criado', {
      urlBase: 'https://app.exemplo',
      nome: '<script>alert(1)</script>',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('o texto sem nome', () => {
  it('não vira `undefined` no corpo do email', () => {
    const { html, texto } = renderizaEmail('usuario-criado', { urlBase: 'https://app.exemplo' });
    expect(html).not.toContain('undefined');
    expect(texto).not.toContain('undefined');
    expect(html).not.toContain('null');
  });
});

describe('template desconhecido', () => {
  it('é ERRO — um email sem corpo é pior que um email atrasado', () => {
    expect(() => renderizaEmail('nao-existe' as NomeTemplate, CONTEXTO)).toThrow(
      /template de email desconhecido/,
    );
  });
});
