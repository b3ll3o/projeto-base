/**
 * Entrada de `POST /auth/login`.
 *
 * pt-BR: interface pura, sem decorator de classe-validator. A validação
 * acontece no boundary HTTP (`LoginSchema`, Zod) e de novo aqui via VO
 * (`Email.create`). `senha` NÃO tem VO: o `PasswordHash` é VO do HASH,
 * e a senha em claro não tem onde ser guardada em segurança — ela é
 * consumida pelo `PASSWORD_HASHER_PORT.verify()` e some.
 */
export interface LoginInput {
  email: string;
  senha: string;
  /**
   * O USER-AGENT do cliente — e é ele que diz se o login é de um
   * dispositivo novo.
   *
   * ⚠️ (T9 — email transacional) É **falsificável**: o que o registro
   * mede é "o cliente mudou de user-agent", e não "a pessoa está em outro
   * aparelho". O que o recurso compra é a NOTA de um acesso incomum.
   *
   * ⚠️ É opcional de propósito: um login sem user-agent (um cliente que
   * não o envia) não é "dispositivo novo" — seria um email a cada login.
   */
  userAgent?: string;
}
