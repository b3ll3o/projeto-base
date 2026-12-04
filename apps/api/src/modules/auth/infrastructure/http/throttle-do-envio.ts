// apps/api/src/modules/auth/infrastructure/http/throttle-do-envio.ts
//
// A política de limite do ENVIO DE EMAIL — o terceiro throttler nomeado.
//
// ⚠️ POR QUE O ENVIO PRECISA DE UM THROTTLER PRÓPRIO:
//
// o limite global (100/min por IP) protege o servidor, e o do login
// (5/min por `(IP, e-mail)`) protege a SENHA. Nenhum dos dois protege o
// ENVIO: um pedido de recuperação de senha é barato (um e-mail), e um
// atacante que varia o IP dispara um pedido para a MESMA pessoa — e o
// efeito é uma enxurrada de email na caixa dela.
//
// ⚠️ A CHAVE É `(IP, destinatário)` — e não o IP sozinho: o IP sozinho já
// é o teto global, e o que precisa de teto aqui é o PAR (quem pediu, para
// quem).
//
// ⚠️ O `skipIf` é o que impede que o bucket de envio conte as OUTRAS rotas:
// sem ele, o teto de envio viraria um limite global (o mesmo defeito que o
// `issue #182` mediu no bucket de login).

import type { ExecutionContext } from '@nestjs/common';

/** A JANELA do limite de envio: 1 hora. */
export const JANELA_ENVIO_MS = 60 * 60 * 1000;

/** Quantos pedidos de envio por `(IP, destinatário)` na janela. */
export const LIMITE_ENVIO_POR_HORA = 5;

const METODO_DE_ENVIO = 'POST';
const CAMINHO_DE_ENVIO = '/api/v1/auth/forgot-password';

/**
 * A CHAVE do balde de envio — o par `(IP, destinatário)`.
 *
 * ⚠️ O e-mail é NORMALIZADO (trim + toLowerCase), como em toda a
 * autenticação: `Joao@Example.com` e `joao@example.com` são a mesma
 * pessoa, e com a chave crua elas teriam baldes separados — e o limite
 * seria meio limite.
 */
export function trackerDoEnvio(req: {
  ip?: string;
  socket?: { remoteAddress?: string };
  body?: { email?: unknown };
}): string {
  const ip = (req.ip ?? req.socket?.remoteAddress ?? 'desconhecido') as string;
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  return `${ip}:${email}`;
}

/**
 * O `skipIf` do throttler `'envio'`.
 *
 * Devolve `true` (= "esta rota NÃO é a de envio" = o bucket de envio não
 * conta esta requisição) para tudo que não for o pedido de recuperação.
 */
export function foraDaRotaDeEnvio(context: ExecutionContext): boolean {
  const requisicao = context.switchToHttp().getRequest<{ method?: string; url?: string }>();
  const metodo = requisicao.method ?? '';
  const url = requisicao.url ?? '';
  if (metodo !== METODO_DE_ENVIO) return true;
  // ⚠️ (revisão do PR #208) A QUERY STRING NÃO PODE PULAR O BALDE: o `url`
  // do Fastify a carrega, e `?x=1` no fim faria o `endsWith` falhar — o
  // pedido de envio não seria contado.
  return !(url.split('?')[0] ?? '').endsWith(CAMINHO_DE_ENVIO);
}
