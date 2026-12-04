// apps/api/src/modules/auth/domain/ports/limite-de-envio.port.ts
//
// O PORT do limite de envio por destinatário.
//
// ⚠️ POR QUE EXISTE: o `@Throttle` do controller protege o **IP** (e o par
// `(IP, e-mail)`), e ele não protege o **DESTINATÁRIO**. Um atacante que
// varia o IP dispara o pedido de reset para a MESMA pessoa — e o efeito é
// uma enxurrada de emails para a caixa dela.
//
// ⚠️ O REGISTRO É DURÁVEL E ATÔMICO: a linha da outbox é apagada depois do
// envio (é o que mata o segredo que ela carrega), então contar a outbox
// contava zero assim que o worker worked. E contar numa transação e gravar
// em outra deixa N pedidos paralelos passarem juntos — o ataque "varia o IP"
// é paralelo. O adapter registra o envio na MESMA transação em que decide.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

/** Token de injeção de dependência — sem token o Nest LANÇA. */
export const LIMITE_DE_ENVIO_PORT = Symbol('LimiteDeEnvioPort');

/** Quantos emails um destinatário recebe na janela. */
export const LIMITE_DE_EMAILS_POR_DESTINATARIO = 3;

/** A JANELA do limite por destinatário: 1 hora. */
export const JANELA_DE_ENVIO_POR_DESTINATARIO_MS = 60 * 60 * 1000;

export interface LimiteDeEnvioPort {
  /**
   * REGISTRA um envio para a chave — e diz se ele está dentro do limite.
   *
   * ⚠️ Não é uma pergunta pura: o envio autorizado é REGISTRADO, e a
   * decisão e o registro são atômicos. Chamar e ignorar o `false` é o mesmo
   * que não ter limite.
   *
   * @param chave o orçamento: `<fluxo>:<e-mail normalizado>` (`reset:…`,
   * `convite:…`). Os fluxos têm orçamentos SEPARADOS: um reset disparado por
   * um atacante não barra o convite legítimo de um gerente para o mesmo
   * e-mail.
   * @param limite quantos envios na janela.
   * @param janela a janela, em milissegundos.
   */
  registrarEnvio(chave: string, limite: number, janela: number): Promise<boolean>;

  /**
   * ESTORNA o último envio registrado para a chave — o que o chamador usa
   * quando o envio não chegou a acontecer (o convite já existia, o banco
   * falhou). Sem o estorno, 3 tentativas que não enviaram nada deixariam o
   * destinatário uma hora sem convite.
   *
   * ⚠️ O estorno que falha é do próprio chamador decidir (a falha original é
   * a que importa).
   */
  estornarEnvio(chave: string): Promise<void>;
}
