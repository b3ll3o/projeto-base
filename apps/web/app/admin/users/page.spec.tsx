// apps/web/app/admin/users/page.spec.tsx
//
// O FURO que este spec fecha: a tela "Atribuir perfis" passou de tabela para
// o padrão de CARDS do sistema, e a opção "— sem perfil —" deixou de existir
// dentro da empresa (todo membro tem perfil; a API responde 400 a `null`).
//
// ⚠️ O QUE ESTE SPEC SEGURA:
//
//   1. A LISTA É DE CARDS — um `<li>` por pessoa, com o nome, o e-mail, o
//      perfil atual e o formulário (select + "Salvar") DENTRO do card.
//   2. NO ESCOPO EMPRESA NÃO HÁ "sem perfil" — e quem veste um perfil que
//      não está na lista (um perfil global) vê uma opção "— perfil global —"
//      com `value=""`, que é o que mantém "Salvar sem tocar" um no-op.
//   3. NO ESCOPO SISTEMA a opção vazia continua existindo.
//   4. O HIDDEN E O SELECT CONCORDAM em todo card — é o que garante o no-op.
//
// A página é RSC e está fora do denominador de cobertura
// (`vitest.config.ts`: `app/**/*.tsx`). Nenhum spec do repo dispara Server
// Action de página renderizada, então o no-op é fixado pelo invariante que o
// produz (`hidden.value === select.value`), e não pelo disparo do `action`.

// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import type { MeProfileDto, ProfileSummary, UserOutputDto } from '@projeto/shared-types';
import type { PaginaDeUsuarios } from '../../../lib/usuarios';
import type * as React from 'react';

type Guarda = { bloqueio: true; tela: React.JSX.Element } | { bloqueio: false; me: MeProfileDto };

const exigirAdmin = vi.fn<() => Promise<Guarda>>();
const listarPerfis = vi.fn<() => Promise<ProfileSummary[]>>();
const listarUsuarios = vi.fn<() => Promise<PaginaDeUsuarios>>();
const atribuirPerfil = vi.fn<(userId: string, profileId: string | null) => Promise<void>>();

// ⚠️ Mocks PARCIAIS: `telaDaFalhaDeLeitura` e `decidirAtribuicaoPerfil` são os
// VERDADEIROS — um dublê escreveria o texto e a decisão que a produção escreve.
vi.mock('../guard-admin', async (importOriginal) => {
  const real = await importOriginal<typeof import('../guard-admin')>();
  return { ...real, exigirAdmin: () => exigirAdmin() };
});
vi.mock('../../../lib/usuarios', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../lib/usuarios')>();
  return { ...real, listarUsuarios: () => listarUsuarios() };
});
vi.mock('../../../lib/perfil', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../lib/perfil')>();
  return {
    ...real,
    listarPerfis: () => listarPerfis(),
    atribuirPerfil: (userId: string, profileId: string | null) => atribuirPerfil(userId, profileId),
  };
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { default: Page } = await import('./page');

const ME: MeProfileDto = {
  profileId: 'p-admin',
  profileSlug: 'gerente',
  profileName: 'Gerente',
  isAdmin: true,
  permissions: [],
};

function perfil(id: string, slug: string, tenantId: string | null = 't-acme'): ProfileSummary {
  return {
    id,
    slug,
    name: slug,
    isAdmin: false,
    isSystem: true,
    description: null,
    permissionCount: 1,
    tenantId,
    tenantName: tenantId === null ? null : 'ACME',
  };
}

function pessoa(id: string, nome: string, email: string, perfilId: string | null): UserOutputDto {
  return {
    id,
    nome,
    email,
    profileId: null,
    perfilEfetivoNoEscopo: perfilId,
    version: 1,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    deletedAt: null,
    isDeleted: false,
  };
}

function pagina(usuarios: UserOutputDto[], escopo: 'empresa' | 'sistema'): PaginaDeUsuarios {
  return { usuarios, truncada: false, escopo };
}

/** O card de uma pessoa, pelo e-mail. */
function cardDe(email: string): HTMLElement {
  const item = screen.getAllByRole('listitem').find((li) => within(li).queryByText(email));
  if (item === undefined) throw new Error(`card de ${email} não encontrado`);
  return item;
}

describe('admin/users — cards e o perfil obrigatório na empresa', () => {
  beforeEach(() => {
    exigirAdmin.mockReset().mockResolvedValue({ bloqueio: false, me: ME });
    listarPerfis.mockReset();
    listarUsuarios.mockReset();
    atribuirPerfil.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it('lista as pessoas em cards, com o perfil atual e o formulário dentro', async () => {
    listarPerfis.mockResolvedValue([
      perfil('p-gerente', 'gerente'),
      perfil('p-coord', 'coordenador'),
    ]);
    listarUsuarios.mockResolvedValue(
      pagina(
        [
          pessoa('u1', 'Ana', 'ana@acme.dev', 'p-gerente'),
          pessoa('u2', 'Bia', 'bia@acme.dev', 'p-coord'),
        ],
        'empresa',
      ),
    );

    render(await Page());

    const lista = screen.getByRole('list', { name: 'Pessoas e o perfil atribuído a cada uma' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('table')).toBeNull();

    const ana = cardDe('ana@acme.dev');
    expect(within(ana).getByText('Ana')).toBeTruthy();
    // O `code` é o perfil atual — o option do select tem o mesmo texto.
    expect(within(ana).getByText('gerente', { selector: 'code' })).toBeTruthy();
    expect(within(ana).getByRole('combobox', { name: 'Perfil de ana@acme.dev' })).toBeTruthy();
    expect(within(ana).getByRole('button', { name: 'Salvar perfil de ana@acme.dev' })).toBeTruthy();
  });

  it('no escopo empresa não existe a opção "— sem perfil —"', async () => {
    listarPerfis.mockResolvedValue([
      perfil('p-gerente', 'gerente'),
      perfil('p-coord', 'coordenador'),
    ]);
    listarUsuarios.mockResolvedValue(
      pagina([pessoa('u1', 'Ana', 'ana@acme.dev', 'p-gerente')], 'empresa'),
    );

    render(await Page());

    const opcoes = within(cardDe('ana@acme.dev')).getAllByRole('option');
    expect(opcoes.map((o) => o.textContent)).toEqual(['gerente ', 'coordenador ']);
  });

  it('no escopo empresa, quem veste um perfil fora da lista vê "— perfil global —" e salvar sem tocar é no-op', async () => {
    listarPerfis.mockResolvedValue([perfil('p-gerente', 'gerente')]);
    listarUsuarios.mockResolvedValue(
      pagina([pessoa('u1', 'Ana', 'ana@acme.dev', 'p-viewer-global')], 'empresa'),
    );

    render(await Page());

    const card = cardDe('ana@acme.dev');
    expect(within(card).getByText('perfil global')).toBeTruthy();
    const select = within(card).getByRole('combobox') as HTMLSelectElement;
    const global = within(card).getByRole('option', {
      name: '— perfil global —',
    }) as HTMLOptionElement;
    expect(global.value).toBe('');
    expect(select.value).toBe('');
  });

  it('no escopo sistema a opção "— sem perfil —" continua existindo', async () => {
    listarPerfis.mockResolvedValue([perfil('p-admin', 'admin', null)]);
    listarUsuarios.mockResolvedValue(
      pagina([pessoa('u1', 'Ana', 'ana@acme.dev', null)], 'sistema'),
    );

    render(await Page());

    const card = cardDe('ana@acme.dev');
    expect(within(card).getByText('sem perfil')).toBeTruthy();
    const vazia = within(card).getByRole('option', { name: '— sem perfil —' }) as HTMLOptionElement;
    expect(vazia.value).toBe('');
  });

  it('em todo card o hidden e o select concordam — "Salvar sem tocar" não escreve', async () => {
    listarPerfis.mockResolvedValue([
      perfil('p-gerente', 'gerente'),
      perfil('p-coord', 'coordenador'),
    ]);
    listarUsuarios.mockResolvedValue(
      pagina(
        [
          pessoa('u1', 'Ana', 'ana@acme.dev', 'p-gerente'),
          pessoa('u2', 'Bia', 'bia@acme.dev', 'p-fora-da-lista'),
        ],
        'empresa',
      ),
    );

    render(await Page());

    for (const card of screen.getAllByRole('listitem')) {
      const select = within(card).getByRole('combobox') as HTMLSelectElement;
      const hidden = card.querySelector('input[name="profileIdAtual"]') as HTMLInputElement;
      expect(hidden.value).toBe(select.value);
    }
  });

  it('lista vazia mostra o estado vazio, e não uma lista sem itens', async () => {
    listarPerfis.mockResolvedValue([perfil('p-gerente', 'gerente')]);
    listarUsuarios.mockResolvedValue(pagina([], 'empresa'));

    render(await Page());

    expect(screen.getByText('Nenhuma pessoa nesta lista')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('quem não é admin vê a tela do guard, e nenhum card', async () => {
    exigirAdmin.mockResolvedValue({
      bloqueio: true,
      tela: <p>Acesso restrito</p>,
    });

    render(await Page());

    expect(screen.getByText('Acesso restrito')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(listarUsuarios).not.toHaveBeenCalled();
  });
});
