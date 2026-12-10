// apps/api/src/modules/profiles/domain/ports/profile-repository.port.ts
//
// pt-BR (#93.1 — RBAC, 2026-10-16): contrato de domínio para o
// repositório de Profile. Não conhece Prisma — a implementação fica
// em infrastructure/persistence/.
//
// Profile não tem soft-delete (config de admin, não dado de negócio).
// O repositório implementa hard delete. As Authorizations ficam
// DENTRO do agregado e são salvas em transação junto com o profile.

import type { Profile } from '../profile.aggregate.js';
import type { ProfileId } from '../value-objects/profile-id.vo.js';
import type { ProfileSlug } from '../value-objects/profile-slug.vo.js';

export const PROFILE_REPOSITORY_PORT = Symbol('ProfileRepositoryPort');

import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/**
 * Um perfil da LISTA, com o nome da empresa dona.
 *
 * O nome não vive no agregado (o `Profile` conhece o `tenantId`, não o
 * rótulo): a lista do admin de SISTEMA traz o mesmo perfil de várias
 * empresas, e sem o nome dois cards "Gerente" ficam indistinguíveis.
 *
 * O nome é o `tenants.name`, do BC de tenancy, lido na MESMA sessão da
 * lista — quem implementa o port precisa saber de empresa.
 */
export interface PerfilListado {
  profile: Profile;
  /** `null` = perfil de SISTEMA (sem empresa) ou empresa não legível. */
  tenantName: string | null;
}

export interface ProfileRepositoryPort {
  /**
   * pt-BR (Fase 9 — RLS): `tenantId` é o ESCOPO DA SESSÃO, o mesmo `null` de
   * `list` — `null` = bucket de SISTEMA (escopo `'*'`, sem filtro), preenchido
   * = aquela empresa. Ele NÃO vai para o `where`: o `id` do perfil é único no
   * schema, e quem decide se a linha é legível é a policy (`profiles_leitura`,
   * que aceita a linha da empresa E a global). Filtrar aqui por `tenantId`
   * quebraria o caminho legítimo do perfil GLOBAL lido de dentro de uma
   * empresa — que é exatamente o perfil que o `PermissionsGuard` resolve pelo
   * `users.profile_id`.
   *
   * Por que o escopo é PARÂMETRO e não contexto implícito: quem esquece de
   * abrir o escopo num parâmetro é um erro de COMPILAÇÃO, e quem esquece num
   * contexto ambiente é um 404 em produção que ninguém sabe explicar.
   */
  findById(id: ProfileId, tenantId: string | null): Promise<Profile | null>;
  /**
   * `tenantId` é o escopo DENTRO do qual o slug tem de ser único, e é a
   * mesma noção dos dois índices parciais do banco: `null` = os perfis
   * globais, preenchido = os daquela empresa. Sem este escopo a checagem de
   * slug duplicado de `criar` não veria a empresa, e o `P2002` do índice
   * parcial viraria 500 no lugar do 409.
   */
  findBySlug(slug: ProfileSlug, tenantId: string | null): Promise<Profile | null>;
  /**
   * ⚠️ `tenantId` aqui tem o sentido OPOSTO de `findBySlug`: `null` significa
   * **sem filtro** (a lista inteira), não "só os globais". A diferença é
   * proposital — `null` no `findBySlug` é o escopo do índice parcial, e o
   * ator sem empresa é o admin global (conta do seed), que precisa ver tudo.
   * Passar `string` devolve só os perfis DAQUELA empresa.
   *
   * Cada item traz o `tenantName` lido junto (ver `PerfilListado`): é o
   * rótulo que agrupa a lista, e `null` quando a empresa não é legível na
   * sessão.
   */
  list(tenantId: string | null): Promise<PerfilListado[]>;
  save(profile: Profile, emails?: readonly PendingEmail[]): Promise<Profile>;
  /**
   * Mesmo `tenantId` de `findById`: o escopo da sessão que apaga.
   *
   * ⚠️ Os `emails` vão na MESMA transação do `delete` (ED8), como no `save`:
   * sem eles, o `ProfileDeletedEvent` publicado não virava linha na outbox.
   */
  delete(id: ProfileId, tenantId: string | null, emails?: readonly PendingEmail[]): Promise<void>;
}
