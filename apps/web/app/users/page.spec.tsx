// apps/web/app/users/page.spec.tsx
//
// O FURO que este spec fecha: o LINK da listagem é de QUEM ADMINISTRA EM
// ALGUM ESCOPO — o administrador do SISTEMA (bucket global) e o DONO da
// empresa (bucket da empresa, o `isAdmin` do perfil `gerente`). E o furo
// continua sendo o de não abrir para quem não administra: o `isAdmin` do
// DONO não abre o INVENTÁRIO (bucket global), e a tela do detalhe lê o
// escopo de quem pergunta.
//
// E o segundo furo: a LEITURA DO PERFIL não pode derrubar a LISTAGEM. Uma API
// fora do ar no perfil tem de devolver a lista SEM link — não a página de erro.
//
// A página é RSC e está fora do denominador de cobertura
// (`vitest.config.ts`: `app/**/*.tsx`); o comportamento no browser é do e2e
// (F20). Este spec fixa a DECISÃO da página — quem vê o link — que é a única
// coisa que nenhum outro arquivo fixa.

// @vitest-environment jsdom

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

const obterMeuPerfilGlobal = vi.fn();
const obterMeuPerfil = vi.fn();
const exigirSessao = vi.fn();
const get = vi.fn();

vi.mock('../../lib/sessao', () => ({
  exigirSessao: () => exigirSessao(),
  lerTenant: vi.fn(async (): Promise<string | null> => null),
  lerTokens: vi.fn(async () => ({ accessToken: 'token', refreshToken: null })),
}));

vi.mock('../../lib/perfil', () => ({
  obterMeuPerfilGlobal: (accessToken?: string) => obterMeuPerfilGlobal(accessToken),
  // ⚠️ O bucket DA EMPRESA também é lido: a página decide o link por DOIS
  // escopos, e o global é consultado PRIMEIRO (o administrador do sistema
  // continua sendo o do sistema mesmo com cookie de empresa).
  obterMeuPerfil: () => obterMeuPerfil(),
}));

// ⚠️ O `ApiClient` é dublê: o que esta spec mede é a DECISÃO da página (link
// ou não), e não o contrato HTTP. O `ApiError` é uma classe de verdade,
// porque a página testa `err instanceof ApiError`.
vi.mock('../../lib/api-client', () => {
  class ApiError extends Error {
    constructor(
      public readonly status: number,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    baseUrlDaApi: () => 'http://api.test',
    revogarRefreshToken: vi.fn(),
    ApiClient: class {
      constructor(_config: unknown) {}
      get<T>(caminho: string): Promise<T> {
        return get(caminho) as Promise<T>;
      }
    },
  };
});

vi.mock('./actions', () => ({ sair: vi.fn() }));

const { default: Page } = await import('./page');

const SEM_CURSOR = { searchParams: Promise.resolve({}) };

const PAGINA = {
  users: [{ id: 'u1', nome: 'Dona Da Empresa', email: 'dona@exemplo.dev', version: 3 }],
  nextCursor: null,
};

describe('users — a listagem só é clicável pelo ADMINISTRADOR DO SISTEMA', () => {
  beforeEach(() => {
    obterMeuPerfilGlobal.mockReset();
    // O bucket DA EMPRESA, por padrão, é o mesmo veredito do global: quem
    // não administra em nenhum escopo. Cada caso muda o que precisa.
    obterMeuPerfil.mockReset().mockResolvedValue({ isAdmin: false });
    exigirSessao.mockReset().mockResolvedValue('token');
    get.mockReset().mockResolvedValue(PAGINA);
  });

  // O projeto não usa `globals: true`: sem `cleanup`, o DOM acumulado faz o
  // segundo teste achar o link do primeiro.
  afterEach(() => {
    cleanup();
  });

  it('para o administrador do sistema, a pessoa abre o detalhe', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: true });

    render(await Page(SEM_CURSOR));

    expect(screen.getByRole('link', { name: /Dona Da Empresa/ })).toHaveAttribute(
      'href',
      '/users/u1',
    );
  });

  it('para o DONO da empresa, a pessoa também abre o detalhe — no escopo DELE', async () => {
    // O bucket GLOBAL diz que não; o bucket DA EMPRESA diz que sim — e o
    // segundo é o do DONO (`gerente`, `isAdmin: true` na empresa dele).
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: false });
    obterMeuPerfil.mockResolvedValue({ isAdmin: true });

    render(await Page(SEM_CURSOR));

    expect(screen.getByRole('link', { name: /Dona Da Empresa/ })).toHaveAttribute(
      'href',
      '/users/u1',
    );
  });

  it('para quem não administra em nenhum escopo, a linha é texto — e a lista continua', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: false });
    obterMeuPerfil.mockResolvedValue({ isAdmin: false });

    render(await Page(SEM_CURSOR));

    expect(screen.queryByRole('link', { name: /Dona Da Empresa/ })).not.toBeInTheDocument();
    expect(screen.getByText('Dona Da Empresa')).toBeInTheDocument();
  });

  it('a leitura do perfil que falha NÃO derruba a listagem — e ela AVISA que não deu', async () => {
    obterMeuPerfilGlobal.mockRejectedValue(new Error('500 Internal Server Error'));

    render(await Page(SEM_CURSOR));

    expect(screen.getByText('Dona Da Empresa')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Dona Da Empresa/ })).not.toBeInTheDocument();
    // ⚠️ O AVISO é o que separa "a API do perfil caiu" de "eu não sou
    // administrador do sistema". Sem ele, o `false` do `catch` era a MESMA
    // resposta dos dois — e o administrador via a lista sem link sem
    // explicação nenhuma.
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Não foi possível confirmar seu acesso de administrador',
    );
  });

  // A listagem pede `limit=20`: com mais gente, `nextCursor` vem preenchido e
  // a tela afirmava "20 usuários cadastrados" — uma contagem que MENTE.
  it('com nextCursor, a tela diz que há mais e oferece a próxima página', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: true });
    get.mockResolvedValue({
      users: [{ id: 'u1', nome: 'Dona Da Empresa', email: 'dona@exemplo.dev', version: 3 }],
      nextCursor: 'u1',
    });

    render(await Page(SEM_CURSOR));

    expect(screen.queryByText('1 usuário cadastrado')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Próxima página' })).toHaveAttribute(
      'href',
      '/users?cursor=u1',
    );
  });

  it('o cursor da URL chega ao pedido', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: true });

    render(await Page({ searchParams: Promise.resolve({ cursor: 'abc' }) }));

    expect(get).toHaveBeenCalledWith('/users?limit=20&cursor=abc');
  });

  it('cursor repetido na URL é ignorado — a API recusaria `a,b` com 400', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: true });

    render(await Page({ searchParams: Promise.resolve({ cursor: ['a', 'b'] }) }));

    expect(get).toHaveBeenCalledWith('/users?limit=20');
  });

  // Na SEGUNDA página, `nextCursor: null` prova só que a página acabou — não
  // que a lista inteira foi lida. "5 usuários cadastrados" seria mentira.
  it('a partir da segunda página a contagem não afirma o total', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: true });
    get.mockResolvedValue({
      users: [{ id: 'u1', nome: 'Dona Da Empresa', email: 'dona@exemplo.dev', version: 3 }],
      nextCursor: null,
    });

    render(await Page({ searchParams: Promise.resolve({ cursor: 'u1' }) }));

    expect(screen.queryByText('1 usuário cadastrado')).not.toBeInTheDocument();
    expect(screen.getByText('Mostrando 1 usuário nesta página')).toBeInTheDocument();
  });

  it('quem NÃO administra em nenhum escopo não recebe aviso — a resposta da API É o veredito', async () => {
    obterMeuPerfilGlobal.mockResolvedValue({ isAdmin: false });
    obterMeuPerfil.mockResolvedValue({ isAdmin: false });

    render(await Page(SEM_CURSOR));

    // A API respondeu, e a resposta é "não é admin" — nada a avisar. O aviso
    // é para quando a RESPOSTA não veio.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
