// apps/api/src/modules/mail/domain/ports/destinatario.port.ts
//
// O PORT de resolução do destinatário.
//
// ── POR QUE O HANDLER NÃO LÊ O E-MAIL DO EVENTO ────────────────────────────
//
// o evento de "usuário criado" carrega o `aggregateId` (o id da pessoa) — e
// só. O e-mail e o nome NÃO são dados do evento: eles são o ESTADO da
// pessoa, e o estado muda (o e-mail pode ser atualizado depois de criado).
//
// ⚠️ E, no momento da criação, o registro pode ainda NÃO estar visível para
// a porta: a mutação que cria a pessoa é a mesma transação que grava a
// linha da outbox (ED8), e a leitura da pessoa de dentro dela não enxerga
// a escrita que ela própria fez.
//
// ⚠️ POR QUE ISSO NÃO QUEBRA O EMAIL DE "CONTA CRIADA": o evento v2
// (`users.user.created.v2`) carrega o e-mail e o nome no instante da
// emissão — o agregado os tem. A porta existe para o OUTRO caso, o do
// PERFIL, em que o destinatário é um PAPEL (o `gerente` da empresa) e não
// uma pessoa.
//
// ── POR QUE A LEITURA ABRE A PRÓPRIA TRANSAÇÃO ──────────────────────────────
//
// a leitura do gerente tem que sair do escopo da EMPRESA — e é a RLS que
// decide o alcance. O adapter abre a transação com o escopo da empresa
// (`comEscopo`), e é por isso que o port recebe o `tenantId` e NÃO uma
// transação: no instante em que o handler roda, a transação da mutação
// ainda NÃO EXISTE (o use case publica o evento ANTES de chamar o
// `save()`, e é o `save()` que abre a transação).
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

import type { DestinatarioDeEmail } from '../../../../shared/domain/pending-email.js';

/** Token de injeção de dependência para `DestinatarioPort`. */
export const DESTINATARIO_PORT = Symbol('DestinatarioPort');

/**
 * O port de resolução do destinatário.
 */
export interface DestinatarioPort {
  /**
   * OS GERENTES DE UMA EMPRESA — as pessoas que recebem o email de perfil.
   *
   * ⚠️ POR QUE `tenantId` E NÃO `profileId`: o destinatário do email de
   * perfil é o dono da empresa, e o dono é um PAPEL (`'gerente'` na
   * `tenant_memberships`), não o perfil. O perfil é o conjunto de
   * permissões — e uma permissão não recebe email.
   *
   * @returns uma lista VAZIA quando a empresa não tem gerente (não é erro:
   * um email para ninguém é o mesmo que nenhum email).
   */
  gerentesDaEmpresa(tenantId: string): Promise<DestinatarioDeEmail[]>;
}
