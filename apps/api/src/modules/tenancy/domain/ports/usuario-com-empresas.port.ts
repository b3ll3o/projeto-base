// apps/api/src/modules/tenancy/domain/ports/usuario-com-empresas.port.ts
//
// pt-BR (2026-12-03): a porta do DETALHE de UMA pessoa — a pessoa e as empresas
// que o ATOR pode ver.
//
// ⚠️ POR QUE ESTA PORTA EXISTE, e não um método na porta do inventário ou na
// porta do vínculo:
//
//   - `admin-tenancy-repository.port.ts` é o INVENTÁRIO do bucket de SISTEMA:
//     as DUAS listas, atravessando empresas, na MESMA transação. Quem chega
//     nela é o administrador do SISTEMA (D2). O detalhe de UMA pessoa, lido no
//     escopo de UMA empresa, não é esse read model.
//
//   - `tenant-membership-repository.port.ts` é a IDENTIDADE do usuário NA
//     empresa — o vínculo (`findRole`, `findProfileId`,
//     `listarEmpresasDoUsuario`). O `listarEmpresasDoUsuario` é a leitura mais
//     próxima: ela devolve as empresas de UM usuário. Mas ela roda em
//     `comEscopoDeSistema` — o bucket de SISTEMA, que ATRAVESSA empresas
//     (`prisma-tenant-membership.repository.ts:216`). Chamá-la com o id de
//     outra pessoa devolveria as empresas dela em TODAS as empresas: o
//     vazamento cross-tenant que esta porta existe para fechar.
//
// A diferença entre as duas leituras é o ESCOPO, e é o escopo que decide o
// filtro — não o `where`.
//
// ⚠️ O ESCOPO É O DO ATOR, e nunca o do CHAMADOR: `escopoDoTenant === null` é
// o bucket de SISTEMA (o administrador do sistema vê tudo), e um uuid de
// empresa abre o escopo DAQUELA empresa (a RLS filtra as memberships). Quem
// pode pedir o quê é o portão da camada de aplicação
// (`TenancyUseCases.detalharUsuario`) — e não esta porta.

import type { UsuarioComEmpresas } from './admin-tenancy-repository.port.js';

/** Token de injeção — a interface é apagada em runtime, sem token o Nest LANÇA. */
export const USUARIO_COM_EMPRESAS_PORT = Symbol('UsuarioComEmpresasRepositoryPort');

export interface UsuarioComEmpresasRepositoryPort {
  /**
   * A pessoa e as empresas dela, NO ESCOPO QUE O ATOR PODE VER.
   *
   * @param userId o id da pessoa (UUID v7).
   * @param escopoDoTenant `null` = bucket de SISTEMA (todas as empresas da
   *   pessoa); um uuid = o escopo de UMA empresa (só as memberships dela).
   *
   * `null` no retorno é RESPOSTA, não defeito: a pessoa não existe no escopo
   * pedido (não existe, foi apagada, ou não é membro da empresa do escopo).
   * E o escopo é o que faz a diferença: a MESMA pessoa devolve empresas
   * diferentes para quem olha de dentro e de fora.
   */
  detalhar(userId: string, escopoDoTenant: string | null): Promise<UsuarioComEmpresas | null>;
}
