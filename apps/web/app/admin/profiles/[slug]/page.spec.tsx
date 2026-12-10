// apps/web/app/admin/profiles/[slug]/page.spec.tsx
//
// O FURO que este spec fecha: `atualizarPerfil` (`lib/perfil.ts`) tinha spec
// unitário e ZERO callers de produção — o cliente estava pronto, testado, e
// nenhuma tela o usava. `name`/`description` apareciam como texto puro, e o
// `PATCH /admin/profiles/:id` nunca tinha um caminho verde na UI.
//
// Escopo: SÓ RENDER. A action é inline (como as outras 4 actions desta área),
// e uma action inline não é testável unitariamente — todas as actions com spec
// moram em `actions.ts`. A prova da gravação é o e2e, que lê o BANCO.
//
// ⚠️ Por que o gate `isSystem`/`isAdmin` é testado por AUSÊNCIA: `atualizar`
// recusa os dois (`profiles.use-cases.ts:268,271`) e o seed marca `admin` e
// `viewer` como `isSystem: true` — sem a condição, o clique leva 403
// garantido. Um formulário que aparece para todo mundo "funciona" e falha.
//
// ⚠️ Por que os dois casos negativos afirmam o `<h1>`: sem isso eles passam
// por vacuidade — a página renderizando NADA também não teria input, e o
// teste diria "o gate funciona" sobre uma página quebrada.

// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { ProfileDetail, ProfileSummary } from '@projeto/shared-types';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
// Mock PARCIAL: `telaDaFalhaDeLeitura` é a VERDADEIRA — a triagem do 403/5xx é
// dela, e um dublê escreveria o texto que a produção escreve.
vi.mock('../../guard-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../guard-admin')>()),
  exigirAdmin: vi.fn(),
}));
// Mock PARCIAL: `rotuloDaEmpresa` é a VERDADEIRA — o rótulo é o que a tela
// escreve, e um dublê escreveria o texto que a produção não escreve.
vi.mock('../../../../lib/perfil', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/perfil')>()),
  obterPerfil: vi.fn(),
  obterPerfilPorSlug: vi.fn(),
  listarPerfis: vi.fn(),
  listarPermissoes: vi.fn(),
  trocarPermissoes: vi.fn(),
  atualizarPerfil: vi.fn(),
}));

import Page from './page';
import { exigirAdmin } from '../../guard-admin';
import {
  obterPerfil,
  obterPerfilPorSlug,
  listarPerfis,
  listarPermissoes,
} from '../../../../lib/perfil';
import { ApiError } from '../../../../lib/api-client';

function perfil(over: Partial<ProfileDetail> = {}): ProfileDetail {
  return {
    id: 'e1f2a3b4-0000-4000-8000-000000000001',
    slug: 'editor',
    name: 'Editor',
    isAdmin: false,
    isSystem: false,
    description: 'Perfil de edição de conteúdo',
    permissionCount: 1,
    permissions: ['conteudo.editar'],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    version: 1,
    ...over,
  };
}

/** A dona do perfil na lista da sessão — o que `obterPerfilPorSlug` devolve junto. */
function donaDe(p: ProfileDetail): ProfileSummary {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    isAdmin: p.isAdmin,
    isSystem: p.isSystem,
    description: p.description,
    permissionCount: p.permissionCount,
    tenantId: '0190a8b6-0000-4000-8000-0000000000ac',
    tenantName: 'ACME',
  };
}

async function renderCom(p: ProfileDetail) {
  vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
  vi.mocked(obterPerfilPorSlug).mockResolvedValue({ profile: p, dona: donaDe(p) });
  vi.mocked(listarPermissoes).mockResolvedValue(['conteudo.editar']);
  const r = render(await Page({ params: Promise.resolve({ slug: p.slug }) }));
  return r.container;
}

// O projeto não usa `globals: true`: sem `cleanup`, o DOM acumulado faz o
// segundo teste achar o input do primeiro (mesmo problema do spec do login).
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('admin/profiles/[slug] — os metadados são editáveis', () => {
  it('perfil comum: nome e descrição viram inputs com o valor do perfil', async () => {
    const container = await renderCom(perfil());

    const nome = container.querySelector<HTMLInputElement>('input[name="name"]');
    const descricao = container.querySelector<HTMLInputElement>('input[name="description"]');

    expect(nome?.value).toBe('Editor');
    expect(descricao?.value).toBe('Perfil de edição de conteúdo');
  });

  it('perfil de SISTEMA: nenhum formulário de metadados — a API recusa o rename', async () => {
    const container = await renderCom(perfil({ isSystem: true }));

    expect(container.querySelector('input[name="name"]')).toBeNull();
    // anti-vacuidade: a página RENDERIZOU, e mesmo assim não há o formulário.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Perfil: Editor');
  });

  it('perfo ADMINISTRADOR: nenhum formulário de metadados — `isAdmin` também é travado', async () => {
    // `isSystem: false` de propósito: é o caso que o gate `isSystem` sozinho
    // deixaria vazar, e é o que o seed de `admin` produz num tenant.
    const container = await renderCom(perfil({ isAdmin: true, name: 'Administrador' }));

    expect(container.querySelector('input[name="name"]')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Perfil: Administrador');
  });
});

// A lista aponta para o ID: o slug se repete entre empresas, e pelo slug o
// "Editar perfil" do card da ACME abriria o perfil da GLOBEX.
describe('admin/profiles/[slug] — o segmento pode ser o ID do perfil', () => {
  const PROBLEMA = {
    type: 'about:blank',
    title: 'erro',
    status: 404,
    detail: 'detalhe',
    instance: '/admin/profiles',
    code: 'PROFILE_NOT_FOUND',
    traceId: 'trace-1',
  };

  it('um UUID busca por ID — e não passa pelo slug', async () => {
    const p = perfil();
    vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
    vi.mocked(obterPerfil).mockResolvedValue(p);
    vi.mocked(listarPermissoes).mockResolvedValue(['conteudo.editar']);
    vi.mocked(listarPerfis).mockResolvedValue([]);

    render(await Page({ params: Promise.resolve({ slug: p.id }) }));

    expect(obterPerfil).toHaveBeenCalledWith(p.id);
    expect(obterPerfilPorSlug).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Perfil: Editor');
    // A lista é lida UMA vez por render — o rótulo da dona não pode custar
    // uma segunda leitura.
    expect(listarPerfis).toHaveBeenCalledTimes(1);
  });

  // O VO do slug aceita `^[a-z0-9]+(?:-[a-z0-9]+)*$` até 40 chars, e um UUID
  // (36) passa: um perfil com slug em forma de UUID existe, e sem este ramo
  // ele seria inalcançável — inclusive pelo redirect da criação.
  it('um UUID que não é ID de ninguém cai no SLUG', async () => {
    const p = perfil({ slug: 'e1f2a3b4-0000-4000-8000-0000000000ff' });
    vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
    vi.mocked(obterPerfil).mockRejectedValue(
      new ApiError('Not Found', 'PROFILE_NOT_FOUND', 404, PROBLEMA),
    );
    vi.mocked(obterPerfilPorSlug).mockResolvedValue({ profile: p, dona: donaDe(p) });
    vi.mocked(listarPermissoes).mockResolvedValue([]);
    vi.mocked(listarPerfis).mockResolvedValue([]);

    render(await Page({ params: Promise.resolve({ slug: p.slug }) }));

    expect(obterPerfilPorSlug).toHaveBeenCalledWith(p.slug);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Perfil: Editor');
    // A dona veio da MESMA lista que resolveu o slug: o ramo do slug não lê
    // a lista de novo.
    expect(listarPerfis).not.toHaveBeenCalled();
  });

  it('um ID que não existe (e nenhum slug com ele) é 404 — e não "serviço indisponível"', async () => {
    vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
    vi.mocked(obterPerfil).mockRejectedValue(
      new ApiError('Not Found', 'PROFILE_NOT_FOUND', 404, PROBLEMA),
    );
    vi.mocked(obterPerfilPorSlug).mockResolvedValue(null);
    vi.mocked(listarPermissoes).mockResolvedValue([]);
    vi.mocked(listarPerfis).mockResolvedValue([]);

    await expect(
      Page({ params: Promise.resolve({ slug: 'e1f2a3b4-0000-4000-8000-0000000000ff' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  // O 404 é o ÚNICO erro que pode virar "não encontrado". Sem este caso, soltar
  // o `status === 404` (e tratar qualquer `ApiError` como inexistente) deixa a
  // suíte verde e faz um 500 virar 404 — o defeito que o cabeçalho deste
  // arquivo diz já ter sido corrigido uma vez.
  it('um 500 na leitura por ID é serviço fora — e NÃO vira "não encontrado"', async () => {
    vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
    vi.mocked(obterPerfil).mockRejectedValue(
      new ApiError('Boom', 'ERRO', 500, { ...PROBLEMA, status: 500, code: 'ERRO' }),
    );
    vi.mocked(listarPermissoes).mockResolvedValue([]);
    vi.mocked(listarPerfis).mockResolvedValue([]);

    render(
      await Page({ params: Promise.resolve({ slug: 'e1f2a3b4-0000-4000-8000-0000000000ff' }) }),
    );

    expect(obterPerfilPorSlug).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Serviço indisponível' })).toBeInTheDocument();
  });

  // Para a sessão de EMPRESA, um ID de perfil de outra empresa respondia 403 e
  // um ID inexistente 404: a diferença de status é um oráculo de existência. Os
  // dois passam a cair no slug, que só resolve o que a lista da sessão mostra.
  it('um 403 por ID cai no slug — e sem slug é 404', async () => {
    vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
    vi.mocked(obterPerfil).mockRejectedValue(
      new ApiError('Erro', 'ERRO', 403, { ...PROBLEMA, status: 403, code: 'ERRO' }),
    );
    vi.mocked(obterPerfilPorSlug).mockResolvedValue(null);
    vi.mocked(listarPermissoes).mockResolvedValue([]);
    vi.mocked(listarPerfis).mockResolvedValue([]);

    await expect(
      Page({ params: Promise.resolve({ slug: 'e1f2a3b4-0000-4000-8000-0000000000ff' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(obterPerfilPorSlug).toHaveBeenCalledWith('e1f2a3b4-0000-4000-8000-0000000000ff');
  });
});

// O `ProfileDetail` não traz empresa, e o detalhe é alcançado pelo ID de um
// perfil de qualquer empresa: depois de um F5 ou de um link colado, nada na
// tela diria de quem ele é.
describe('admin/profiles/[slug] — a dona do perfil', () => {
  const daAcme = {
    id: 'e1f2a3b4-0000-4000-8000-000000000001',
    tenantId: '0190a8b6-0000-4000-8000-0000000000ac',
    tenantName: 'ACME',
  } as ProfileSummary;

  /** O ramo do ID, que é o que a lista aponta. */
  async function renderPorId(lista: ProfileSummary[] | Error) {
    vi.mocked(exigirAdmin).mockResolvedValue({ bloqueio: false, me: {} } as never);
    vi.mocked(obterPerfil).mockResolvedValue(perfil());
    vi.mocked(listarPermissoes).mockResolvedValue(['conteudo.editar']);
    if (lista instanceof Error) vi.mocked(listarPerfis).mockRejectedValue(lista);
    else vi.mocked(listarPerfis).mockResolvedValue(lista);
    return render(await Page({ params: Promise.resolve({ slug: daAcme.id }) })).container;
  }

  it('pelo ID, o cabeçalho diz a empresa do perfil', async () => {
    const container = await renderPorId([daAcme]);

    const titulo = screen.getByRole('heading', { level: 1, name: 'Perfil: Editor' });
    expect(titulo.parentElement?.querySelector('p')?.textContent).toContain('Empresa: ACME');
    expect(container.querySelector('input[name="name"]')).not.toBeNull();
  });

  // A dona é rótulo: o perfil e as permissões são o que a tela promete, e uma
  // falha da lista não pode trocar o perfil por "Serviço indisponível".
  it('a falha da LISTA não troca o perfil por "Serviço indisponível"', async () => {
    const container = await renderPorId(
      new ApiError('Boom', 'ERRO', 500, {
        type: 'about:blank',
        title: 'erro',
        status: 500,
        detail: 'detalhe',
        instance: '/admin/profiles',
        code: 'ERRO',
        traceId: 'trace-1',
      }),
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Perfil: Editor' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Serviço indisponível' })).not.toBeInTheDocument();
    expect(container.querySelector('input[name="name"]')).not.toBeNull();
    const titulo = screen.getByRole('heading', { level: 1, name: 'Perfil: Editor' });
    expect(titulo.parentElement?.querySelector('p')?.textContent).not.toContain('Empresa:');
  });

  it('sem a dona na lista, o cabeçalho não inventa empresa', async () => {
    await renderPorId([{ ...daAcme, id: 'e1f2a3b4-0000-4000-8000-0000000000ff' }]);

    const titulo = screen.getByRole('heading', { level: 1, name: 'Perfil: Editor' });
    expect(titulo.parentElement?.querySelector('p')?.textContent).not.toContain('Empresa:');
  });
});
