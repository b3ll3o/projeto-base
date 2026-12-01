// apps/web/app/admin/profiles/page.spec.tsx
//
// O FURO que este spec fecha: o drill-down dos perfis.
//
// A tela virou um CARTÃO por perfil, e o cartão leva às PESSOAS que o têm
// (`?perfil=`) e de cada pessoa à ficha dela (`?usuario=`). O join que faz
// isso é o `perfilEfetivoNoEscopo` — o perfil DA PESSOA NO ESCOPO — e é o
// mesmo campo que a coluna "Perfil atual" de `/admin/users` mostra.
//
// ⚠️ O QUE ESTE SPEC SEGURA:
//
//   1. O CARTÃO É O LINK — o destino é `?perfil=<slug>`, e o slug é o que o
//      admin lê (não o UUID). Um cartão que não é link não é clicável, e o
//      pedido é clicável.
//   2. A LISTA FILTRA PELO PERFIL EFETIVO — uma pessoa de OUTRO perfil não
//      aparece, e uma pessoa SEM perfil não aparece.
//   3. A PESSOA CLICADA ABRE A FICHA — nome e e-mail na tela.
//   4. O GUARD CONTINUA BLOQUEANDO — o ator que não é admin não vê card
//      nenhum, e a lista de pessoas NÃO é buscada.
//
// ⚠️ E O QUE ELE NÃO SEGURA: a paginação e o `nextCursor` da API (o dado
// truncado é do `lib/usuarios.ts`, que tem spec próprio). Aqui o que
// interessa é o COMPORTAMENTO da tela.
//
// A página é RSC e está fora do denominador de cobertura
// (`vitest.config.ts`: `app/**/*.tsx`), e o `next build` só a compila. Este
// spec não muda essa decisão — ele fixa o DRILL-DOWN, que nenhuma outra
// camada mede.

// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ApiError } from '../../../lib/api-client';

const exigirAdmin = vi.fn();
const listarPerfis = vi.fn();
const listarUsuarios = vi.fn();

// ⚠️ O mock é PARCIAL: `ServicoIndisponivel` é o VERDADEIRO. A tela de
// "Serviço indisponível" é do `guard-admin.tsx`, e um dublê escreveria o texto
// que a PRODUÇÃO escreve — o spec passaria com o texto errado em produção.
vi.mock('../guard-admin', async (importOriginal) => {
  const real = await importOriginal<typeof import('../guard-admin')>();
  return { ...real, exigirAdmin: () => exigirAdmin() };
});
// ⚠️ `usuariosDoPerfil` é o VERDADEIRO — ele é o dono do join, e um dublê
// aqui mediria o dublê (a tela "funcionaria" com qualquer filtro).
vi.mock('../../../lib/usuarios', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../lib/usuarios')>();
  return { ...real, listarUsuarios: () => listarUsuarios() };
});
// ⚠️ O mock é PARCIAL, como o de `lib/usuarios`: o módulo tem outras
// exportações (`obterMeuPerfil`, `obterMeuPerfilGlobal`) que o
// `guard-admin.tsx` importa, e um mock TOTAL as apagaria — o spec passaria
// hoje e morreria com "No `obterMeuPerfil` export is defined on the mock"
// no dia que a página chamasse uma delas (erro de harness, não de
// comportamento).
vi.mock('../../../lib/perfil', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../lib/perfil')>();
  return { ...real, listarPerfis: () => listarPerfis() };
});

const { default: Page } = await import('./page');
type Usuario = Awaited<ReturnType<typeof listarUsuarios>>['usuarios'][number];

/** O corpo de um `problem-details` — o que o `ApiError` carrega. */
const PROBLEMA = {
  type: 'about:blank',
  title: 'erro',
  status: 500,
  detail: 'detalhe',
  instance: '/admin/profiles',
  code: 'ERRO',
  traceId: 'trace-1',
};

const PERFIL = {
  id: 'e1f2a3b4-0000-4000-8000-000000000001',
  slug: 'editor',
  name: 'Editor',
  isAdmin: false,
  isSystem: false,
  description: null,
  permissionCount: 2,
};

function usuario(over: Partial<Usuario> = {}): Usuario {
  return {
    id: 'u1',
    nome: 'Ana',
    email: 'ana@exemplo.dev',
    profileId: null,
    perfilEfetivoNoEscopo: null,
    version: 3,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    deletedAt: null,
    isDeleted: false,
    ...over,
  } as Usuario;
}

async function renderCom(query: { perfil?: string; usuario?: string } = {}) {
  return render(await Page({ searchParams: Promise.resolve(query) }));
}

beforeEach(() => {
  exigirAdmin.mockReset();
  listarPerfis.mockReset();
  listarUsuarios.mockReset();
  exigirAdmin.mockResolvedValue({ bloqueio: false, me: {} });
  listarPerfis.mockResolvedValue([PERFIL]);
  listarUsuarios.mockResolvedValue({ usuarios: [], truncada: false, escopo: 'empresa' });
});

afterEach(() => {
  cleanup();
});

describe('admin/profiles — os perfis são cards clicáveis', () => {
  it('o card do perfil é um LINK para as pessoas que o têm', async () => {
    const { container } = await renderCom();

    const card = container.querySelector<HTMLAnchorElement>('a[href*="perfil="]');
    expect(card).not.toBeNull();
    // O slug é o identificador LEGÍVEL (é o que o admin digita) — e o
    // destino é codificado, para que um slug com caractere especial não
    // quebre a URL.
    expect(card?.getAttribute('href')).toBe('/admin/profiles?perfil=editor');
    expect(screen.getByText('Editor')).toBeInTheDocument();
  });

  it('a tela traz o nome e o slug do perfil no card', async () => {
    await renderCom();

    expect(screen.getByText('Editor')).toBeInTheDocument();
    expect(screen.getByText('editor')).toBeInTheDocument();
    // As flags e a contagem são o que a tela promete entregar (o que a
    // tabela entregava antes).
    expect(screen.getByText('Admin: Não')).toBeInTheDocument();
    expect(screen.getByText('2 permissões')).toBeInTheDocument();
  });
});

describe('admin/profiles — o drill-down do perfil', () => {
  it('lista SÓ as pessoas cujo perfil efetivo é o escolhido', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [
        usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id }),
        usuario({ id: 'u2', nome: 'Bruno', perfilEfetivoNoEscopo: 'outro-perfil' }),
        usuario({ id: 'u3', nome: 'Carla', perfilEfetivoNoEscopo: null }),
      ],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: 'editor' });

    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.queryByText('Bruno')).not.toBeInTheDocument();
    expect(screen.queryByText('Carla')).not.toBeInTheDocument();
  });

  it('o card da pessoa é um LINK para a ficha dela', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: 'editor' });

    const card = container.querySelector<HTMLAnchorElement>('a[href*="usuario="]');
    // ⚠️ O `#ficha` no fim: o clique numa pessoa da 40ª linha deixava a
    // ficha renderizada longe acima, fora do viewport (o Next.js não rola
    // quando só a query muda) — o fragmento é o que faz a tela rolar até
    // ela, sem Client Component.
    expect(card?.getAttribute('href')).toBe('/admin/profiles?perfil=editor&usuario=u1#ficha');
  });

  it('a ficha tem o `id` que o link da pessoa aponta — é o alvo do scroll', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: 'editor', usuario: 'u1' });

    // O `#ficha` do link e o `id` da ficha são o MESMO contrato — se um dos
    // dois mudar, o scroll deixa de acontecer e ninguém vê.
    const ficha = container.querySelector('#ficha');
    expect(ficha).not.toBeNull();
    expect(ficha?.tagName).toBe('SECTION');
  });

  it('a pessoa escolhida abre a ficha dela', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [
        usuario({
          id: 'u1',
          nome: 'Ana',
          email: 'ana@exemplo.dev',
          perfilEfetivoNoEscopo: PERFIL.id,
        }),
        usuario({
          id: 'u2',
          nome: 'Bruno',
          email: 'bruno@exemplo.dev',
          perfilEfetivoNoEscopo: PERFIL.id,
        }),
      ],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: 'editor', usuario: 'u2' });

    // A ficha da ESCOLHIDA. A busca é na FICHA (o `<dl>`), e não na página
    // inteira: o e-mail de cada pessoa está TAMBÉM no card da lista — e é
    // por isso que a ficha é o que distingue "abri o Bruno" de "abri a Ana".
    const ficha = container.querySelector('dl');
    expect(ficha?.textContent).toContain('bruno@exemplo.dev');
    expect(ficha?.textContent).not.toContain('ana@exemplo.dev');
  });

  it('um slug que não existe volta para a grade de perfis — não é um 404', async () => {
    await renderCom({ perfil: 'nao-existe' });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    // E a lista de pessoas NÃO é buscada: não há perfil para o qual ela
    // responderia.
    expect(listarUsuarios).not.toHaveBeenCalled();
  });

  it('o slug que não existe é DECLARADO — a grade não cala', async () => {
    // ⚠️ O `?usuario=` sem `?perfil=` já era declarado; o slug INEXISTENTE
    // (o perfil foi apagado, ou o link foi escrito errado) caía na grade
    // sem dizer nada — e a pessoa procurava o perfil sem saber que o
    // endereço estava errado.
    await renderCom({ perfil: 'nao-existe' });

    expect(screen.getByText(/aponta para o perfil/)).toBeInTheDocument();
    expect(screen.getByText('nao-existe')).toBeInTheDocument();
  });

  it('a URL com `?usuario=` SEM `?perfil=` é DECLARADA — não some em silêncio', async () => {
    // ⚠️ Sem o perfil, a ficha não tem a quem se ligar: o `?usuario=` ficava
    // na URL e a tela caía na grade sem dizer nada — o link compartilhado
    // parecia quebrado.
    await renderCom({ usuario: 'u1' });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    expect(screen.getByText(/aponta para uma pessoa sem dizer o perfil dela/)).toBeInTheDocument();
  });

  it('a lista truncada é DECLARADA na tela', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: true,
      escopo: 'empresa',
    });

    await renderCom({ perfil: 'editor' });

    expect(screen.getByText(/primeiras 100 pessoas da empresa/)).toBeInTheDocument();
    // ⚠️ A CONTAGEM TAMBÉM É QUALIFICADA: "1 pessoa" sem o "nesta lista"
    // seria um total — e o total não foi medido.
    expect(screen.getByText(/1 pessoa nesta lista/)).toBeInTheDocument();
  });

  it('sem empresa na sessão, a tela DIZ que a lista resolve o perfil global', async () => {
    // ⚠️ No bucket de SISTEMA o perfil efetivo de cada pessoa é o GLOBAL — o
    // perfil de uma empresa vive na membership e não aparece aqui. Sem esta
    // frase, o vazio de um perfil de empresa diria "ninguém tem este perfil".
    listarUsuarios.mockResolvedValue({
      usuarios: [],
      truncada: false,
      escopo: 'sistema',
    });

    await renderCom({ perfil: 'editor' });

    // ⚠️ A ASSERÇÃO É SOBRE O PARÁGRAFO, e não sobre a descrição do vazio:
    // o texto "resolve o perfil global de cada pessoa" aparece nos DOIS — e o
    // regex do vazio casaria com a descrição, deixando o parágrafo (que é o
    // que o comentário justifica) sem cobertura nenhuma.
    expect(screen.getByText(/Sem empresa na sessão/)).toBeInTheDocument();
    expect(
      screen.getByText(/o perfil que ela resolve de cada pessoa é o perfil global/),
    ).toBeInTheDocument();
  });

  it('um id de pessoa que não está na lista é DECLARADO, não ignorado', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: 'editor', usuario: 'u9' });

    expect(screen.getByText(/não está com este perfil nesta lista/)).toBeInTheDocument();
    // E a ficha NÃO aparece — o id não resolveu para ninguém.
    expect(container.querySelector('dl')).toBeNull();
  });

  it('o vazio oferece ATRIBUIR — a ação que resolve "ninguém tem este perfil"', async () => {
    // ⚠️ O VAZIO É "ninguém tem ESTE perfil", e a ação que o resolve é
    // ATRIBUIR o perfil a alguém. Criar um perfil NOVO não põe ninguém nele
    // — ele deixa o vazio como estava, e manda a pessoa para outra tela sem
    // resposta. O botão aponta para `/admin/users`, que é onde a atribuição
    // acontece.
    listarUsuarios.mockResolvedValue({
      usuarios: [],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: 'editor' });

    expect(screen.getByText('Nenhuma pessoa com este perfil')).toBeInTheDocument();
    const acao = screen.getByRole('link', { name: 'Atribuir perfis' });
    expect(acao).toHaveAttribute('href', '/admin/users');
    // E NÃO há botão de "criar perfil" no vazio.
    expect(screen.queryByRole('link', { name: /Novo perfil/ })).not.toBeInTheDocument();
  });

  it('o vazio TRUNCADO se qualifica — e não afirma um total', async () => {
    // ⚠️ Com a lista truncada, "Nenhuma pessoa com este perfil" seria uma
    // negativa ABSOLUTA e falsa: a pessoa pode estar além das primeiras N.
    listarUsuarios.mockResolvedValue({
      usuarios: [],
      truncada: true,
      escopo: 'empresa',
    });

    await renderCom({ perfil: 'editor' });

    expect(screen.getByText('Nenhuma pessoa com este perfil nesta lista')).toBeInTheDocument();
    // E a negativa absoluta NÃO aparece.
    expect(screen.queryByText('Nenhuma pessoa com este perfil')).not.toBeInTheDocument();
  });

  it('o vazio no bucket de SISTEMA também se qualifica — a negativa absoluta seria falsa', async () => {
    // ⚠️ Sem empresa na sessão, a lista é da base INTEIRA e resolve o perfil
    // GLOBAL: o perfil de uma EMPRESA vive na membership e NÃO aparece aqui.
    // O título "Nenhuma pessoa com este perfil" afirmaria que ninguém tem o
    // perfil — e a pessoa tem, em outra empresa. É a MESMA mentira que a
    // truncagem produz, e ela se qualifica do mesmo jeito.
    listarUsuarios.mockResolvedValue({
      usuarios: [],
      truncada: false,
      escopo: 'sistema',
    });

    await renderCom({ perfil: 'editor' });

    expect(screen.getByText('Nenhuma pessoa com este perfil nesta lista')).toBeInTheDocument();
    // E a negativa absoluta NÃO aparece.
    expect(screen.queryByText('Nenhuma pessoa com este perfil')).not.toBeInTheDocument();
  });

  it('a pessoa ABERTA é marcada — e só ela', async () => {
    // ⚠️ O `aria-current` diz ao leitor de tela QUAL pessoa está aberta, e a
    // lista tem até 100 itens. Sem o marcador, "qual deles?" é pergunta sem
    // resposta; e o marcador no card ERRADO é pior que nenhum.
    listarUsuarios.mockResolvedValue({
      usuarios: [
        usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id }),
        usuario({ id: 'u2', nome: 'Bruno', perfilEfetivoNoEscopo: PERFIL.id }),
      ],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: 'editor', usuario: 'u1' });

    const cardDaAna = screen.getByRole('link', { name: /Ana/ });
    const cardDoBruno = screen.getByRole('link', { name: /Bruno/ });
    expect(cardDaAna).toHaveAttribute('aria-current', 'page');
    expect(cardDoBruno).not.toHaveAttribute('aria-current');
  });
});

// ⚠️ A TRIAGEM da falha mora em `guard-admin.tsx` (`telaDaFalhaDeLeitura`) —
// e ela tem TRÊS respostas, não uma: a 401 é SESSÃO EXPIRADA (o login
// resolve), a 403 é a API RECUSANDO o ator (o serviço está de pé), e o resto
// é serviço fora (retry resolve). Sem o `catch`, um 5xx caía na página de
// erro genérica do Next — que não oferece retry.
describe('admin/profiles — a leitura que falha tem dono', () => {
  it('um 401 na leitura dos PERFIS é sessão expirada — e vai para o login', async () => {
    listarPerfis.mockRejectedValue(new ApiError('Unauthorized', 'UNAUTHORIZED', 401, PROBLEMA));

    // O `redirect` lança NEXT_REDIRECT: a página NÃO renderiza, e o Next
    // transforma o lançamento no redirecionamento.
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT');
  });

  it('um 403 na leitura dos PERFIS é a API recusando o ator — e vira "Acesso restrito"', async () => {
    listarPerfis.mockRejectedValue(new ApiError('Forbidden', 'FORBIDDEN', 403, PROBLEMA));

    render(await Page({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole('heading', { name: 'Acesso restrito' })).toBeInTheDocument();
    // E NÃO a de serviço fora — que é a tela que mente sobre a causa.
    expect(screen.queryByRole('heading', { name: 'Serviço indisponível' })).not.toBeInTheDocument();
  });

  it('um 5xx na leitura dos PERFIS é serviço fora — e oferece retry', async () => {
    listarPerfis.mockRejectedValue(new ApiError('Boom', 'ERRO', 500, PROBLEMA));

    render(await Page({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole('heading', { name: 'Serviço indisponível' })).toBeInTheDocument();
    // E o retry é o que a pessoa pode fazer.
    expect(screen.getByText('Tentar de novo')).toBeInTheDocument();
  });

  it('um 401 na leitura das PESSOAS é sessão expirada — e vai para o login', async () => {
    // ⚠️ A LEITURA DAS PESSOAS é a SEGUNDA, e ela falha DEPOIS do guard: o
    // token pode expirar entre o guard e a leitura. Sem o `catch`, esse 401
    // viraria a página de erro genérica do Next.
    listarUsuarios.mockRejectedValue(new ApiError('Unauthorized', 'UNAUTHORIZED', 401, PROBLEMA));

    await expect(Page({ searchParams: Promise.resolve({ perfil: 'editor' }) })).rejects.toThrow(
      'NEXT_REDIRECT',
    );
  });

  it('um 403 na leitura das PESSOAS é a API recusando o ator — e vira "Acesso restrito"', async () => {
    listarUsuarios.mockRejectedValue(new ApiError('Forbidden', 'FORBIDDEN', 403, PROBLEMA));

    render(await Page({ searchParams: Promise.resolve({ perfil: 'editor' }) }));

    expect(screen.getByRole('heading', { name: 'Acesso restrito' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Serviço indisponível' })).not.toBeInTheDocument();
  });

  it('um 5xx na leitura das PESSOAS é serviço fora — e oferece retry', async () => {
    listarUsuarios.mockRejectedValue(new ApiError('Boom', 'ERRO', 500, PROBLEMA));

    render(await Page({ searchParams: Promise.resolve({ perfil: 'editor' }) }));

    expect(screen.getByRole('heading', { name: 'Serviço indisponível' })).toBeInTheDocument();
    expect(screen.getByText('Tentar de novo')).toBeInTheDocument();
  });
});

describe('admin/profiles — o guard bloqueia a tela inteira', () => {
  it('quem não é admin recebe a TELA do guard — e nada é buscado', async () => {
    // ⚠️ A tela do guard é um objeto (a identidade é comparada, e não
    // renderizada): renderizar um objeto que não é React element quebra o
    // `render` com "Objects are not valid as a React child" — o erro do
    // harness, não do código.
    const tela = { tipo: 'negativa-do-guard' };
    exigirAdmin.mockResolvedValue({ bloqueio: true, tela });

    expect(await Page({ searchParams: Promise.resolve({}) })).toBe(tela);
    expect(listarPerfis).not.toHaveBeenCalled();
    expect(listarUsuarios).not.toHaveBeenCalled();
  });
});
