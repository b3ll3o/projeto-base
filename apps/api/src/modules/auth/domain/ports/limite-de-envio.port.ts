// apps/api/src/modules/auth/domain/ports/limite-de-envio.port.ts
//
// O PORT do limite de envio por destinatário.
//
// ⚠️ POR QUE EXISTE: o `@Throttle` do controller protege o **IP** (e o par
// `(IP, e-mail)`), e ele não protege o **DESTINATÁRIO**. Um atacante que
// varia o IP dispara o pedido de reset para a MESMA pessoa — e o efeito é
// uma enxurrada de emails para a caixa dela.
//
// ⚠️ O CONTADOR É A PRÓPRIA OUTBOX: não há tabela de contador nova, e o
// índice `(recipient_email, created_at)` da `email_outbox` já responde a
// pergunta ("quantos emails essa pessoa recebeu na última hora?").
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

/** Token de injeção de dependência — sem token o Nest LANÇA. */
export const LIMITE_DE_ENVIO_PORT = Symbol('LimiteDeEnvioPort');

export interface LimiteDeEnvioPort {
  /**
   * Pode enviar para este destinatário, agora?
   *
   * @param destinatario o e-mail normalizado (trim + toLowerCase).
   * @param limite quantos emails na janela.
   * @param janela a janela, em milissegundos.
   */
  podeEnviar(destinatario: string, limite: number, janela: number): Promise<boolean>;
}
