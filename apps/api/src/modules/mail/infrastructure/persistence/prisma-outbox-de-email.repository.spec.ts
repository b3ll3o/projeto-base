// apps/api/src/modules/mail/infrastructure/persistence/prisma-outbox-de-email.repository.spec.ts
//
// pt-BR (revisão do PR #208): o motivo da falha não pode carregar segredo.

import { describe, it, expect } from 'vitest';
import { motivoSemSegredo } from './prisma-outbox-de-email.repository.js';

describe('motivoSemSegredo', () => {
  it('a URL (o link do reset) e a sequência hex longa viram marcador', () => {
    const motivo = motivoSemSegredo(
      `SMTP falhou para https://app.exemplo/recuperar-senha/${'a'.repeat(64)} (id ${'b'.repeat(32)})`,
    );

    expect(motivo).toBe('SMTP falhou para [url] (id [hex])');
  });

  it('o texto de diagnóstico comum passa intacto', () => {
    expect(motivoSemSegredo('SMTP indisponível')).toBe('SMTP indisponível');
  });

  it('o motivo é truncado em 500 caracteres', () => {
    expect(motivoSemSegredo('x'.repeat(600))).toHaveLength(500);
  });
});
