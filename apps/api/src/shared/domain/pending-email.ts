// apps/api/src/shared/domain/pending-email.ts
//
// POR QUE ESTE TIPO MORA EM `shared/domain` (e não em `modules/mail`):
//
// o `PendingEmail` é o VALOR que atravessa a fronteira entre dois bounded
// contexts: o `users/application` publica um evento, e o handler do BC de
// email devolve o email que esse evento virou. Se o tipo morasse em
// `modules/mail`, o `users/application` teria que IMPORTAR o módulo de mail
// para tipar o que devolve — e aí `users` conheceria `mail`.
//
// Aqui, a dependência é por VALOR (`shared/domain`), não por módulo
// importado: o `users/application` fala com o BC de email sem conhecê-lo.
//
// ⚠️ ESTE TIPO NÃO É UM EVENTO.
//
// o `DomainEvent` (shared/domain/domain-event.ts) SAI do processo — vai para
// log, fila, arquivo — e por isso não carrega segredo (ED7 mede os NOMES
// dos campos declarados pelo evento). O `PendingEmail` NÃO sai: ele vira uma
// LINHA DA OUTBOX, gravada na MESMA transação da mutação (ED8), e é lido de
// lá pelo worker.
//
// A consequência prática: o `payload` do `PendingEmail` PODE levar o token
// cru do reset de senha (ele morre na poda da outbox), enquanto um evento
// com um campo `token` seria reprovado pelo gate `check-event-driven` (ED7).
// São dois contratos diferentes, e o tipo do email é o segundo.

/** O destinatário de um email — o nome é opcional (quem não tem nome vai `null`). */
export interface DestinatarioDeEmail {
  readonly email: string;
  readonly nome: string | null;
}

/**
 * O email que o handler devolve — e que a mutação grava na outbox.
 *
 * ⚠️ `id` é o `jobId` da fila E o id da linha da outbox: são o mesmo
 * identificador, e é por ele que o envio é idempotente (reentregar o mesmo
 * job não manda o mesmo email duas vezes).
 */
export interface PendingEmail {
  /** O nome canônico do template — ex.: `usuario-criado`. */
  readonly template: string;
  /** O id da linha da outbox (e o `jobId` da fila). */
  readonly id: string;
  /** Quem recebe. */
  readonly destinatario: DestinatarioDeEmail;
  /** O que o template vai renderizar. */
  readonly payload: Record<string, unknown>;
  /**
   * A EMPRESA do email — `null` para email GLOBAL (recuperação de senha,
   * login em dispositivo novo, conta bloqueada) e preenchido para email DE
   * EMPRESA (o convite).
   *
   * ⚠️ É a coluna `tenant_id` da `email_outbox`, e ela decide de quem é o
   * email. `null` = global; e a linha global é INVISÍVEL para a sessão de
   * uma empresa (a RLS é fail-closed). MEDIDO 2026-12-03, achado da revisão
   * do T4: sem este campo, o convite cairia em `NULL` — e sumiria da fila da
   * empresa que o produziu.
   */
  readonly tenantId?: string | null;
  /**
   * DE ONDE veio o pedido — o nome do evento (`users.user.created.v2`), ou
   * `null` quando o email não vem de um evento (o reset de senha).
   *
   * ⚠️ Não substitui a coluna `reference`: a coluna é o dado; o `payload` é
   * o conteúdo do template. Confundir os dois é guardar o mesmo fato em
   * dois lugares.
   */
  readonly reference?: string | null;
  /** Quando o email foi criado. */
  readonly criadoEm: Date;
}
