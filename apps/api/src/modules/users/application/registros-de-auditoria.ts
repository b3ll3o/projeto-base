// apps/api/src/modules/users/application/registros-de-auditoria.ts
//
// OS REGISTROS DE AUDITORIA dos eventos pendentes de um `User` — SEM gravá-los.
//
// ⚠️ (issue #184) Eles viajam DENTRO da escrita (`userRepo.save(…, auditoria)`)
// e são gravados na MESMA transação da mutação — ou os dois acontecem, ou
// nenhum. Este arquivo é o DONO do mapeamento evento → linha de histórico:
// o `UserUseCases` e o `UserProfileUseCases` (a troca de perfil, que é uma
// mudança de privilégio) precisam do MESMO registro, e duas cópias de uma
// decisão envelhecem em uma delas só (convenção `dry.md`).

import type { AuditOperation } from '../../../shared/audit/application/audit-service.port.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import type { LinhaDeHistoricoDaEscrita } from '../domain/ports/user-repository.port.js';
import type { User } from '../domain/user.aggregate.js';
import { toUserOutput } from './dto/user.output.js';

/** Os registros de auditoria dos eventos — um por evento do agregado. */
export function registrosDeAuditoria(
  user: User,
  events: readonly DomainEvent[],
): LinhaDeHistoricoDaEscrita[] {
  return events.map((ev) => {
    const op = mapEventNameToOperation(ev.eventName);
    const previousVersion = extractPreviousVersion(
      ev as unknown as { eventName: string; [k: string]: unknown },
    );
    return {
      // Sem `cast`: o `AuditOperation` do `shared/audit` é uma união de
      // literais (`'INSERT' | 'UPDATE' | 'DELETE' | 'RESTORE'`), e o port
      // do usuário declara o MESMO conjunto como união de literais. O
      // `cast` que existia aqui afirmava o contrário ("enum de string,
      // nominal no TypeScript") e estreitava o tipo em silêncio — uma
      // operação nova no `shared/audit` passaria sem erro e sumiria do
      // lado do usuário. MEDIDO: removendo os dois `cast`, o `tsc --noEmit`
      // da api sai limpo (exit 0, sem saída).
      operation: op,
      previousVersion,
      newVersion: user.version(),
      snapshot: toUserOutput(user) as unknown as Record<string, unknown>,
      reason: extractReason(ev as unknown as { eventName: string; [k: string]: unknown }),
    };
  });
}

/**
 * A AÇÃO do evento — `users.user.created.v2` → `created`.
 *
 * ⚠️ POR QUE NÃO `endsWith('.created.v1')`: o nome do evento carrega a
 * VERSÃO, e a versão SOBE quando o contrato muda (ED1). Casar pela versão
 * quebra em silêncio na próxima versão — e o `throw` de baixo, que é o que
 * denuncia um evento sem mapeamento, viraria o primeiro aviso de um defeito
 * que ninguém veria.
 *
 * ⚠️ A AÇÃO é o pedaço ESTÁVEL do nome: o formato canônico é
 * `<bc>.<agregado>.<ação>.vN` (a regra ED1), e a ação é o terceiro
 * segmento.
 */
function acaoDoEvento(eventName: string): string {
  const achado = /\.([a-z][a-z-]*)\.v\d+$/.exec(eventName);
  return achado?.[1] ?? '';
}

function mapEventNameToOperation(eventName: string): AuditOperation {
  switch (acaoDoEvento(eventName)) {
    case 'created':
      return 'INSERT';
    case 'updated':
      return 'UPDATE';
    case 'deleted':
      return 'DELETE';
    case 'restored':
      return 'RESTORE';
    default:
      throw new Error(`Operação desconhecida para eventName: ${eventName}`);
  }
}

function extractPreviousVersion(ev: { eventName: string; [k: string]: unknown }): number | null {
  if (acaoDoEvento(ev.eventName) === 'created') return null;
  if ('previousVersion' in ev && typeof ev.previousVersion === 'number') return ev.previousVersion;
  if ('restoredFromVersion' in ev && typeof ev.restoredFromVersion === 'number') {
    return ev.restoredFromVersion;
  }
  return null;
}

function extractReason(ev: { eventName: string; [k: string]: unknown }): string | null {
  // ⚠️ A EXCLUSÃO e a RESTAURAÇÃO: as duas carregam o motivo. Antes, só a
  // exclusão carregava — e o motivo que a API aceitava na restauração era
  // descartado (MEDIDO 2026-11-17 na revisão do PR #171).
  const acao = acaoDoEvento(ev.eventName);
  const temMotivo = acao === 'deleted' || acao === 'restored';
  if (temMotivo && 'reason' in ev) {
    return (ev as unknown as { reason: string | null }).reason;
  }
  return null;
}
