// apps/api/src/modules/mail/domain/texto-de-email.spec.ts
//
// pt-BR (T7 — email transacional): o saneador do texto que vai para o email.
//
// ⚠️ O CASO SÉRIO É O ASSUNTO: um `\r\n` no assunto é um HEADER INJECTION —
// o SMTP leria a segunda linha como outro header (um `Bcc` que ninguém
// pediu). E o texto que vai para o email é, em geral, dado de USUÁRIO.

import { describe, it, expect } from 'vitest';
import { textoDeEmail, textoDeEmailOpcional } from './texto-de-email.js';

describe('textoDeEmail', () => {
  it('remove o CR e o LF — o assunto é uma linha, e só uma', () => {
    expect(textoDeEmail('Sua conta foi criada\r\nBcc: vitima@example.com')).toBe(
      'Sua conta foi criadaBcc: vitima@example.com',
    );
  });

  it('remove o CR e o LF que vêm no MEIO do texto', () => {
    expect(textoDeEmail('linha 1\r\nlinha 2')).toBe('linha 1linha 2');
  });

  it('remove os outros caracteres de controle e mantém o texto', () => {
    expect(textoDeEmail('João\tda\x00Silva')).toBe('JoãodaSilva');
  });

  it('mantém o texto normal intacto — inclusive acento e cedilha', () => {
    expect(textoDeEmail('Sua conta foi criada — João da Silva, ç á')).toBe(
      'Sua conta foi criada — João da Silva, ç á',
    );
  });

  it('não mexe no que não é controle', () => {
    const original = 'Recuperação de senha — código 12345';
    expect(textoDeEmail(original)).toBe(original);
  });
});

describe('textoDeEmailOpcional', () => {
  it('devolve null quando o valor não existe (e não a string vazia)', () => {
    expect(textoDeEmailOpcional(null)).toBeNull();
    expect(textoDeEmailOpcional(undefined)).toBeNull();
  });

  it('saneia o valor quando ele existe', () => {
    expect(textoDeEmailOpcional('João\r\nda Silva')).toBe('Joãoda Silva');
  });
});
