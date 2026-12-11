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
//   1. O CARTÃO É O LINK — o destino é `?perfil=<id>`, e o id é a única chave
//      que distingue dois perfis de mesmo slug (o de duas empresas). Um
//      cartão que não é link não é clicável, e o pedido é clicável.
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
import { render, screen, cleanup, within } from '@testing-library/react';
import { ApiError } from '../../../lib/api-client';
// ⚠️ Os mocks são TIPADOS com o contrato REAL: um `vi.fn()` solto devolve
// `any`, e o fixture passaria a conferir contra a forma que o spec inventou —
// renomear um campo do DTO não quebraria nada. Os tipos vêm do
// `shared-types` (o wire format que a API serializa) e do dono da lista.
import type { MeProfileDto, ProfileSummary, UserOutputDto } from '@projeto/shared-types';
import type { PaginaDeUsuarios } from '../../../lib/usuarios';
import type * as React from 'react';

/** O retorno do guard — a UNIÃO discriminada do `guard-admin.tsx`. */
type Guarda = { bloqueio: true; tela: React.JSX.Element } | { bloqueio: false; me: MeProfileDto };

const exigirAdmin = vi.fn<() => Promise<Guarda>>();
const listarPerfis = vi.fn<() => Promise<ProfileSummary[]>>();
const listarUsuarios = vi.fn<() => Promise<PaginaDeUsuarios>>();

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
/** A pessoa do wire format — e o tipo é o do DTO real, não um `any`. */
type Usuario = UserOutputDto;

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

const PERFIL: ProfileSummary = {
  id: 'e1f2a3b4-0000-4000-8000-000000000001',
  slug: 'editor',
  name: 'Editor',
  isAdmin: false,
  isSystem: false,
  description: null,
  permissionCount: 2,
  tenantId: '0190a8b6-0000-4000-8000-0000000000ac',
  tenantName: 'ACME',
};

/** O ator: um `MeProfileDto` de verdade, e não um `{}`. */
const ME: MeProfileDto = {
  profileId: PERFIL.id,
  profileSlug: PERFIL.slug,
  profileName: PERFIL.name,
  isAdmin: true,
  permissions: [],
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
  };
}

async function renderCom(query: { perfil?: string | string[]; usuario?: string | string[] } = {}) {
  return render(await Page({ searchParams: Promise.resolve(query) }));
}

beforeEach(() => {
  exigirAdmin.mockReset();
  listarPerfis.mockReset();
  listarUsuarios.mockReset();
  exigirAdmin.mockResolvedValue({ bloqueio: false, me: ME });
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
    // O destino é o ID: duas empresas têm o mesmo slug ("gerente"), e o
    // slug escolheria o perfil da empresa errada.
    expect(card?.getAttribute('href')).toBe(`/admin/profiles?perfil=${PERFIL.id}`);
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

    await renderCom({ perfil: PERFIL.id });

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

    const { container } = await renderCom({ perfil: PERFIL.id });

    const card = container.querySelector<HTMLAnchorElement>('a[href*="usuario="]');
    // ⚠️ O `#ficha` no fim: o clique numa pessoa da 40ª linha deixava a
    // ficha renderizada longe acima, fora do viewport (o Next.js não rola
    // quando só a query muda) — o fragmento é o que faz a tela rolar até
    // ela, sem Client Component.
    expect(card?.getAttribute('href')).toBe(`/admin/profiles?perfil=${PERFIL.id}&usuario=u1#ficha`);
  });

  it('a ficha tem o `id` que o link da pessoa aponta — é o alvo do scroll', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: PERFIL.id, usuario: 'u1' });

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

    const { container } = await renderCom({ perfil: PERFIL.id, usuario: 'u2' });

    // A ficha da ESCOLHIDA. A busca é na FICHA (o `<dl>`), e não na página
    // inteira: o e-mail de cada pessoa está TAMBÉM no card da lista — e é
    // por isso que a ficha é o que distingue "abri o Bruno" de "abri a Ana".
    const ficha = container.querySelector('dl');
    expect(ficha?.textContent).toContain('bruno@exemplo.dev');
    expect(ficha?.textContent).not.toContain('ana@exemplo.dev');
  });

  it('um perfil que não existe volta para a grade de perfis — não é um 404', async () => {
    await renderCom({ perfil: 'nao-existe' });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    // E a lista de pessoas NÃO é buscada: não há perfil para o qual ela
    // responderia.
    expect(listarUsuarios).not.toHaveBeenCalled();
  });

  it('o perfil que não está na lista é DECLARADO — a grade não cala', async () => {
    // ⚠️ O `?usuario=` sem `?perfil=` já era declarado; o perfil INEXISTENTE
    // (o perfil foi apagado, ou o link foi escrito errado) caía na grade
    // sem dizer nada — e a pessoa procurava o perfil sem saber que o
    // endereço estava errado. A frase NÃO afirma que o perfil não existe nem
    // que não está na lista: um link antigo traz o slug de um perfil que
    // está na lista — e de vários, quando o slug se repete entre empresas.
    await renderCom({ perfil: 'nao-existe' });

    expect(screen.getByText(/não identifica um perfil desta lista/)).toBeInTheDocument();
    expect(screen.getByText('nao-existe')).toBeInTheDocument();
  });

  // Link compartilhado ANTES da troca para ID: ele traz o slug. O slug vale
  // quando é de UM perfil só na lista — e não vale quando se repete, porque
  // "o primeiro" seria o perfil de uma empresa arbitrária.
  it('um link antigo com o slug abre o perfil — quando o slug é de um só', async () => {
    await renderCom({ perfil: PERFIL.slug });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' }),
    ).toBeInTheDocument();
    // E as saídas do drill-down apontam para o ID, não para o slug da URL.
    expect(screen.getByRole('link', { name: 'Editar perfil' })).toHaveAttribute(
      'href',
      `/admin/profiles/${PERFIL.id}`,
    );
  });

  it('um link antigo com slug AMBÍGUO cai na grade — e a tela diz por quê', async () => {
    const daGlobex: ProfileSummary = {
      ...PERFIL,
      id: 'e1f2a3b4-0000-4000-8000-000000000002',
      tenantId: '0190a8b6-0000-4000-8000-0000000000ab',
      tenantName: 'Globex',
    };
    listarPerfis.mockResolvedValue([PERFIL, daGlobex]);

    await renderCom({ perfil: PERFIL.slug });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    expect(screen.getByText(/não identifica um perfil desta lista/)).toBeInTheDocument();
    // Nenhuma pessoa foi buscada: não há perfil para o qual ela responderia.
    expect(listarUsuarios).not.toHaveBeenCalled();
  });

  it('a URL com `?usuario=` SEM `?perfil=` é DECLARADA — não some em silêncio', async () => {
    // ⚠️ Sem o perfil, a ficha não tem a quem se ligar: o `?usuario=` ficava
    // na URL e a tela caía na grade sem dizer nada — o link compartilhado
    // parecia quebrado.
    await renderCom({ usuario: 'u1' });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    expect(screen.getByText(/aponta para uma pessoa sem dizer o perfil dela/)).toBeInTheDocument();
  });

  // `?perfil=` vazio (link truncado) é o MESMO que nenhum perfil: acusar "não
  // identifica um perfil desta lista" com o valor VAZIO é um aviso que não diz
  // nada.
  it('um `?perfil=` VAZIO é o mesmo que nenhum — a grade não acusa um valor que não existe', async () => {
    await renderCom({ perfil: '' });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    expect(screen.queryByText(/não identifica um perfil desta lista/)).not.toBeInTheDocument();
  });

  // O perfil FOI dito — só não está na lista. O aviso do `?usuario=` afirma
  // que o perfil não foi dito, e isso mente quando o `?perfil=` veio junto.
  it('com `?perfil=` fora da lista, o aviso do `?usuario=` NÃO mente', async () => {
    await renderCom({ perfil: 'nao-existe', usuario: 'u1' });

    expect(screen.getByText(/não identifica um perfil desta lista/)).toBeInTheDocument();
    expect(
      screen.queryByText(/aponta para uma pessoa sem dizer o perfil dela/),
    ).not.toBeInTheDocument();
  });

  // `?perfil=%20` (ou `%09`, `%0A`) chega como `" "`, que é truthy: sem o
  // `trim`, o aviso volta com um valor que ninguém lê.
  it('um `?perfil=` só com ESPAÇO é o mesmo que nenhum', async () => {
    await renderCom({ perfil: ' \t\n' });

    expect(screen.getByRole('heading', { name: 'Perfis de acesso' })).toBeInTheDocument();
    expect(screen.queryByText(/não identifica um perfil desta lista/)).not.toBeInTheDocument();
  });

  // O cruzamento das duas regras — o link truncado mais provável: o `?perfil=`
  // vazio NÃO é "perfil dito", então o aviso da pessoa tem que aparecer.
  it('com `?perfil=` VAZIO e `?usuario=` preenchido, o aviso da pessoa aparece', async () => {
    await renderCom({ perfil: '', usuario: 'u1' });

    expect(screen.getByText(/aponta para uma pessoa sem dizer o perfil dela/)).toBeInTheDocument();
    expect(screen.queryByText(/não identifica um perfil desta lista/)).not.toBeInTheDocument();
  });

  // O `0` é a string que uma conversão numérica perderia (`Number('0')` é
  // falsy) — e o `0` é um VALOR, não um vazio.
  it('um `?perfil=0` é um valor — e a grade acusa que ele não identifica um perfil', async () => {
    await renderCom({ perfil: '0' });

    expect(screen.getByText(/não identifica um perfil desta lista/)).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  // `?perfil=&perfil=<id>`: o parâmetro repetido traz o id na segunda posição,
  // e o primeiro valor vazio não pode apagar o que a URL disse.
  it('`?perfil=&perfil=<id>` abre o perfil do segundo valor', async () => {
    await renderCom({ perfil: ['', PERFIL.id] });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' }),
    ).toBeInTheDocument();
  });

  it('a lista truncada é DECLARADA na tela', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: true,
      escopo: 'empresa',
    });

    await renderCom({ perfil: PERFIL.id });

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

    await renderCom({ perfil: PERFIL.id });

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

    const { container } = await renderCom({ perfil: PERFIL.id, usuario: 'u9' });

    expect(screen.getByText(/não está com este perfil nesta lista/)).toBeInTheDocument();
    // E a ficha NÃO aparece — o id não resolveu para ninguém.
    expect(container.querySelector('dl')).toBeNull();
  });

  // Mesma classe do `?perfil=` vazio, no outro parâmetro: o aviso afirmaria que
  // "ela trocou de perfil" sobre uma pessoa que o link não nomeia.
  it('um `?usuario=` VAZIO é o mesmo que nenhum — a tela não acusa quem o link não nomeia', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: PERFIL.id, usuario: '' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/não está com este perfil nesta lista/)).not.toBeInTheDocument();
  });

  it('um `?usuario=` só com ESPAÇO é o mesmo que nenhum', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: PERFIL.id, usuario: ' ' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/não está com este perfil nesta lista/)).not.toBeInTheDocument();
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

    await renderCom({ perfil: PERFIL.id });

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

    await renderCom({ perfil: PERFIL.id });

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

    await renderCom({ perfil: PERFIL.id });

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

    await renderCom({ perfil: PERFIL.id, usuario: 'u1' });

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

    await expect(Page({ searchParams: Promise.resolve({ perfil: PERFIL.id }) })).rejects.toThrow(
      'NEXT_REDIRECT',
    );
  });

  it('um 403 na leitura das PESSOAS é a API recusando o ator — e vira "Acesso restrito"', async () => {
    listarUsuarios.mockRejectedValue(new ApiError('Forbidden', 'FORBIDDEN', 403, PROBLEMA));

    render(await Page({ searchParams: Promise.resolve({ perfil: PERFIL.id }) }));

    expect(screen.getByRole('heading', { name: 'Acesso restrito' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Serviço indisponível' })).not.toBeInTheDocument();
  });

  it('um 5xx na leitura das PESSOAS é serviço fora — e oferece retry', async () => {
    listarUsuarios.mockRejectedValue(new ApiError('Boom', 'ERRO', 500, PROBLEMA));

    render(await Page({ searchParams: Promise.resolve({ perfil: PERFIL.id }) }));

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
    // O `cast` é do objeto-dublê (que não é um elemento React): o TYPE do
    // guard continua o de verdade, e é o que o mock confere.
    exigirAdmin.mockResolvedValue({ bloqueio: true, tela: tela as unknown as React.JSX.Element });

    expect(await Page({ searchParams: Promise.resolve({}) })).toBe(tela);
    expect(listarPerfis).not.toHaveBeenCalled();
    expect(listarUsuarios).not.toHaveBeenCalled();
  });
});

describe('admin/profiles — o que a tela AFIRMA, e o que ela NÃO afirma', () => {
  it('a contagem do cabeçalho é a das pessoas COM o perfil — não a da página', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [
        usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id }),
        usuario({ id: 'u2', nome: 'Bruno', perfilEfetivoNoEscopo: 'outro-perfil' }),
        usuario({ id: 'u3', nome: 'Carla', perfilEfetivoNoEscopo: null }),
      ],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: PERFIL.id });

    // ⚠️ A CONTAGEM é o FILTRO: contando a página, a tela diria "3 pessoas"
    // com uma só pessoa do perfil. A legenda do cabeçalho é o `<p>` ao lado
    // do `h1` — e é ela que se mede.
    const titulo = screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' });
    const legenda = titulo.parentElement?.querySelector('p')?.textContent ?? '';
    expect(legenda).toContain('1 pessoa');
    expect(legenda).not.toContain('3 pessoas');
  });

  it('a ficha é a da pessoa ESCOLHIDA — o nome dela é o `h2` da ficha', async () => {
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

    await renderCom({ perfil: PERFIL.id, usuario: 'u2' });

    // O `h2` da FICHA — e não o nome de qualquer pessoa da página: com o
    // `h2` trocado pelo nome de outra pessoa, o `<dl>` continuava certo.
    expect(screen.getByRole('heading', { level: 2, name: 'Bruno' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Ana' })).not.toBeInTheDocument();
  });

  it('a ficha mostra os OUTROS campos — perfil, versão e datas', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: PERFIL.id, usuario: 'u1' });

    // ⚠️ Só o e-mail era asseverado: trocar `{perfil.name} ({perfil.slug})` por
    // `{perfil.name}`, ou a versão por `0`, deixava o spec verde.
    const ficha = container.querySelector('dl');
    expect(ficha?.textContent).toContain('Editor (editor)');
    expect(ficha?.textContent).toContain('Versão');
    expect(ficha?.textContent).toContain('3');
    expect(ficha?.textContent).toContain('Criado em');
    expect(ficha?.textContent).toContain('Atualizado em');
  });

  it('a pessoa que está na LISTA mas tem OUTRO perfil não abre ficha', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [
        usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id }),
        usuario({ id: 'u2', nome: 'Bruno', perfilEfetivoNoEscopo: 'outro-perfil' }),
      ],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: PERFIL.id, usuario: 'u2' });

    // ⚠️ O CASO que faltava: o id EXISTE na página, mas com outro perfil. Sem
    // ele, um filtro que buscasse na PÁGINA (e não no perfil) abriria a ficha
    // do Bruno — e anunciaria "Perfil Editor" para quem tem outro.
    expect(screen.getByText(/não está com este perfil nesta lista/)).toBeInTheDocument();
    expect(container.querySelector('dl')).toBeNull();
  });

  it('sem `?usuario=`, o aviso de "não está com este perfil" NÃO aparece', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: PERFIL.id });

    // A AUSÊNCIA é o que o aviso mede: o aviso mente se aparece na visita
    // normal ao drill-down.
    expect(screen.queryByText(/não está com este perfil/)).not.toBeInTheDocument();
  });

  it('na grade normal, o aviso do perfil que não existe NÃO aparece', async () => {
    await renderCom();

    expect(screen.queryByText(/aponta para o perfil/)).not.toBeInTheDocument();
  });

  it('no bucket de SISTEMA, a truncagem diz "do sistema"', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: true,
      escopo: 'sistema',
    });

    await renderCom({ perfil: PERFIL.id });

    // ⚠️ O ESCOPO entra na frase: com o bucket fixo em "da empresa", a tela
    // mentia no caso do sistema.
    expect(screen.getByText(/primeiras 100 pessoas do sistema/)).toBeInTheDocument();
  });

  it('o card de cada perfil aponta para o ID DELE — não para o slug', async () => {
    // Duas empresas têm o perfil "gerente": o href com o slug abriria o da
    // empresa errada, e o card diria "ACME" para um perfil da Globex.
    const daGlobex: ProfileSummary = {
      ...PERFIL,
      id: 'e1f2a3b4-0000-4000-8000-000000000002',
      name: 'Gerente da Globex',
      tenantId: '0190a8b6-0000-4000-8000-0000000000ab',
      tenantName: 'Globex',
    };
    listarPerfis.mockResolvedValue([PERFIL, daGlobex]);

    const { container } = await renderCom();

    const card = [...container.querySelectorAll('a[href*="perfil="]')].find((a) =>
      (a.textContent ?? '').includes('Gerente da Globex'),
    );
    expect(card?.getAttribute('href')).toBe(`/admin/profiles?perfil=${daGlobex.id}`);
  });

  it('o NOME ACESSÍVEL do card do perfil é o nome e o slug — e não as flags', async () => {
    await renderCom();

    // ⚠️ As FLAGS e a contagem são METADADO: dentro do link elas entravam no
    // nome acessível ("Editor, editor, Admin: Não, Sistema: Não, 2
    // permissões, link"). O `getByText` ignora o `aria-hidden` — só o nome
    // acessível denuncia.
    const card = screen.getByRole('link', { name: /^Editor editor — Empresa: ACME$/ });
    expect(card).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /permissões/ })).not.toBeInTheDocument();
  });

  // Depois do agrupamento, nome E slug se repetem entre empresas: sem a
  // empresa no nome acessível, a lista de links do leitor de tela tem N
  // entradas "Gerente gerente" e quem ouve não tem como escolher a da ACME.
  it('dois perfis de mesmo nome e slug têm nomes acessíveis DIFERENTES', async () => {
    const daGlobex: ProfileSummary = {
      ...PERFIL,
      id: 'e1f2a3b4-0000-4000-8000-000000000002',
      tenantId: '0190a8b6-0000-4000-8000-0000000000ab',
      tenantName: 'Globex',
    };
    listarPerfis.mockResolvedValue([PERFIL, daGlobex]);

    await renderCom();

    expect(screen.getByRole('link', { name: /^Editor editor — Empresa: ACME$/ })).toHaveAttribute(
      'href',
      `/admin/profiles?perfil=${PERFIL.id}`,
    );
    expect(screen.getByRole('link', { name: /^Editor editor — Empresa: Globex$/ })).toHaveAttribute(
      'href',
      `/admin/profiles?perfil=${daGlobex.id}`,
    );
  });

  it('a ficha aceita FOCO — é o `tabIndex` que o handler do scroll usa', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    const { container } = await renderCom({ perfil: PERFIL.id, usuario: 'u1' });

    expect(container.querySelector('#ficha')).toHaveAttribute('tabindex', '-1');
  });

  it('o drill-down tem as SAÍDAS — "Todos os perfis" e "Editar perfil"', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: PERFIL.id });

    // Sem as duas saídas, a pessoa ficava PRESA no drill-down.
    expect(screen.getByRole('link', { name: 'Todos os perfis' })).toHaveAttribute(
      'href',
      '/admin/profiles',
    );
    // O destino é o ID, pelo mesmo motivo do card: o slug se repete entre
    // empresas, e o "Editar perfil" abriria o da empresa errada.
    expect(screen.getByRole('link', { name: 'Editar perfil' })).toHaveAttribute(
      'href',
      `/admin/profiles/${PERFIL.id}`,
    );
  });

  it('o aviso do perfil que não está na lista diz o valor INTEIRO', async () => {
    await renderCom({ perfil: 'nao-existe' });

    // ⚠️ O valor está num `<code>` — e o `getByText` só enxerga o texto
    // DIRETO do elemento (o do `<code>` fica de fora). Por isso a frase
    // inteira é conferida no `textContent` do parágrafo.
    const aviso = screen.getByText(/não identifica um perfil desta lista/).closest('p');
    expect(aviso?.textContent).toContain('nao-existe');
    // O valor vem da URL e pode ser uma palavra sem espaço: a 320px ele
    // transbordaria a tela sem o `wrap-anywhere`.
    expect(aviso).toHaveClass('wrap-anywhere');
  });

  it('um `?perfil=` REPETIDO usa o primeiro', async () => {
    listarUsuarios.mockResolvedValue({
      usuarios: [usuario({ id: 'u1', nome: 'Ana', perfilEfetivoNoEscopo: PERFIL.id })],
      truncada: false,
      escopo: 'empresa',
    });

    await renderCom({ perfil: [PERFIL.id, 'outro'] });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' }),
    ).toBeInTheDocument();
  });
});

describe('admin/profiles — os perfis são agrupados por empresa', () => {
  const GLOBEX = '0190a8b6-0000-4000-8000-0000000000ab';
  const daGlobex: ProfileSummary = {
    ...PERFIL,
    id: 'e1f2a3b4-0000-4000-8000-000000000002',
    slug: PERFIL.slug,
    name: 'Gerente da Globex',
    tenantId: GLOBEX,
    tenantName: 'Globex',
  };
  const doSistema: ProfileSummary = {
    ...PERFIL,
    id: 'e1f2a3b4-0000-4000-8000-000000000003',
    slug: 'admin',
    name: 'Administrador',
    tenantId: null,
    tenantName: null,
  };

  // Toda empresa nasce com "Gerente", "Coordenador" e "Funcionário": sem o
  // grupo, o admin de SISTEMA vê N cards iguais sem saber de quem são.
  it('cada empresa é uma seção com o nome dela, e os globais ficam em "Sistema (global)"', async () => {
    listarPerfis.mockResolvedValue([PERFIL, daGlobex, doSistema]);

    await renderCom();

    // ⚠️ O card é conferido DENTRO da seção: só o `h2` existir passaria com
    // a lista plana renderizada em cada seção, ou com os títulos trocados.
    const secao = (nome: string) =>
      screen.getByRole('heading', { level: 2, name: nome }).closest('section');
    expect(within(secao('Empresa: ACME') as HTMLElement).getByText('Editor')).toBeInTheDocument();
    expect(
      within(secao('Empresa: Globex') as HTMLElement).getByText('Gerente da Globex'),
    ).toBeInTheDocument();
    expect(
      within(secao('Sistema (global)') as HTMLElement).getByText('Administrador'),
    ).toBeInTheDocument();
    expect(within(secao('Empresa: ACME') as HTMLElement).queryByText('Administrador')).toBeNull();
    // O nome da empresa é texto livre sem regra de espaço: a 320px, uma
    // palavra de 100 caracteres transborda a tela sem o `wrap-anywhere`.
    expect(screen.getByRole('heading', { level: 2, name: 'Empresa: ACME' })).toHaveClass(
      'wrap-anywhere',
    );
  });

  // Depois de um F5 ou de um link colado, o drill-down é a única tela que
  // diz de qual empresa é o perfil aberto.
  it('o cabeçalho do drill-down diz a empresa do perfil', async () => {
    await renderCom({ perfil: PERFIL.id });

    const titulo = screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Editor' });
    expect(titulo.parentElement?.querySelector('p')?.textContent).toContain('Empresa: ACME');
  });

  it('o perfil aberto é o do ID da URL — o de MESMO slug na outra empresa não abre', async () => {
    listarPerfis.mockResolvedValue([PERFIL, daGlobex]);

    await renderCom({ perfil: daGlobex.id });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pessoas com o perfil Gerente da Globex' }),
    ).toBeInTheDocument();
  });
});
