// apps/api/src/modules/auth/domain/registro-de-dispositivo.ts
//
// O SERVIÇO DE DOMÍNIO que registra o dispositivo e decide se o login é de
// um dispositivo novo.
//
// ⚠️ POR QUE ELE VIVE NO DOMÍNIO (e a emissão do evento com ele): a regra
// ED3 diz que só o DOMÍNIO constrói evento — a camada de application
// recebe. A decisão "este dispositivo é novo?" é uma regra de negócio (e
// não uma io), e o evento sai junto dela.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

import { createHash } from 'node:crypto';
import { DISPOSITIVO_PORT, type DispositivoPort } from './ports/dispositivo.port.js';
import { LoginEmDispositivoNovoEvent } from './events/login-em-dispositivo-novo.event.js';

/**
 * O NOME DO DISPOSITIVO, como a pessoa reconheceria.
 *
 * ⚠️ É o user-agent **encurtado**, e não ele inteiro: o email mostra uma
 * linha, e o user-agent completo tem centenas de caracteres. O corte é no
 * primeiro `;` DEPOIS do `)` (os navegadores põem os parâmetros depois do
 * parêntese) — e o resultado ainda passa por um limite de tamanho.
 */
export function nomeDoDispositivo(userAgent: string): string {
  // ⚠️ O CORTE É DEPOIS DO PRIMEIRO `)` — e não no primeiro `;`: o
  // user-agent do Chrome tem `;` DENTRO dos parênteses
  // (`Mozilla/5.0 (X11; Linux x86_64) Chrome/…`), e cortar no `;` deixaria
  // "Mozilla/5.0 (X11" — que não identifica nada para quem lê.
  const fecha = userAgent.indexOf(')');
  const corte = fecha >= 0 ? userAgent.indexOf(';', fecha) : userAgent.indexOf(';');
  const base = (corte >= 0 ? userAgent.slice(0, corte) : userAgent).trim();
  return base.length > 80 ? `${base.slice(0, 77)}...` : base;
}

/**
 * O HASH do user-agent — o que o banco guarda.
 *
 * ⚠️ SHA-256, e não argon2: o user-agent não é senha (não há dicionário
 * para atacar), e a comparação precisa ser EXATA (o mesmo texto → o mesmo
 * hash), o que o argon2 não garante.
 */
export function hashDoDispositivo(userAgent: string): string {
  return createHash('sha256').update(userAgent).digest('hex');
}

export class RegistroDeDispositivo {
  constructor(private readonly dispositivos: DispositivoPort) {}

  /**
   * Registra o dispositivo do login e devolve o evento — ou `null`, quando o
   * dispositivo já era conhecido.
   */
  async registrarLogin(
    userId: string,
    email: string,
    nome: string,
    userAgent: string,
    agora: Date,
  ): Promise<LoginEmDispositivoNovoEvent | null> {
    const situacao = await this.dispositivos.registrar(userId, hashDoDispositivo(userAgent));
    if (situacao !== 'novo') return null;

    return new LoginEmDispositivoNovoEvent(
      userId,
      1,
      email,
      nome,
      nomeDoDispositivo(userAgent),
      agora,
    );
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { DISPOSITIVO_PORT };
