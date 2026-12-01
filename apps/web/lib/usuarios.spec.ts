// apps/web/lib/usuarios.spec.ts
//
// O DONO da lista de pessoas do escopo — e o JOIN que liga pessoa a perfil.
//
// ⚠️ O QUE ESTE SPEC FECHA: `usuariosDoPerfil` compara pelo perfil EFETIVO NO
// ESCOPO (`perfilEfetivoNoEscopo`), e não pelo `profileId` GLOBAL. O
// `profileId` é `null` para toda conta criada pelo produto — a ação de
// atribuir perfil escreve a MEMBERSHIP, e a leitura que a tela usa é a da
// membership. Trocar um campo pelo outro faria a lista de "/admin/profiles"
// mostrar zero pessoas para todo perfil de empresa, e a de "/admin/users"
// discordar dela.
//
// ⚠️ E O `nextCursor`: a função devolve `truncada` — e é esse sinal que
// impede a tela de dizer "Nenhuma pessoa tem este perfil" quando a página
// da API só devolveu as primeiras 100. Sem ele, uma empresa com mais gente
// que a página affirmaria um vazio que é mentira.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiClient } from './api-client';

const { clientMock, exigirSessaoMock, lerTenantMock } = vi.hoisted(() => ({
  clientMock: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
  exigirSessaoMock: vi.fn(async () => 'token-admin'),
  lerTenantMock: vi.fn(async (): Promise<string | null> => 'empresa-1'),
}));

vi.mock('./api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api-client')>();
  return { ...actual, ApiClient: vi.fn(() => clientMock) };
});
vi.mock('./sessao', () => ({
  exigirSessao: () => exigirSessaoMock(),
  lerTenant: () => lerTenantMock(),
  lerTokens: vi.fn(async () => ({ accessToken: 'token-admin', refreshToken: null })),
}));

const { LIMITE_DE_USUARIOS, listarUsuarios, usuariosDoPerfil } = await import('./usuarios');
type Usuario = Awaited<ReturnType<typeof listarUsuarios>>['usuarios'][number];

function usuario(over: Partial<Usuario> = {}): Usuario {
  return {
    id: 'u1',
    nome: 'Ana',
    email: 'ana@exemplo.dev',
    profileId: null,
    perfilEfetivoNoEscopo: null,
    version: 1,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    deletedAt: null,
    isDeleted: false,
    ...over,
  } as Usuario;
}

beforeEach(() => {
  clientMock.get.mockReset();
  clientMock.get.mockResolvedValue({ users: [], nextCursor: null });
  // ⚠️ O `lerTenant` também é resetado: um teste que muda a empresa da sessão
  // (o do ESCOPO) mudaria o bucket dos testes seguintes, e o teste seguinte
  // passaria por um estado que ele não montou. O default é a EMPRESA — o
  // bucket em que o produto vive.
  lerTenantMock.mockReset();
  lerTenantMock.mockResolvedValue('empresa-1');
});

describe('listarUsuarios', () => {
  it('lê a lista no ESCOPO DA EMPRESA da sessão', async () => {
    await listarUsuarios();

    expect(clientMock.get).toHaveBeenCalledWith(`/users?limit=${LIMITE_DE_USUARIOS}`);
    // O header de empresa é o que impede a lista de atravessar empresas — e
    // ele sai do `lerTenant`, não de um literal na chamada.
    const ctor = ApiClient as unknown as { mock: { calls: unknown[][] } };
    const config = (ctor.mock.calls[ctor.mock.calls.length - 1]?.[0] ?? {}) as {
      getTenant?: () => string | null;
    };
    expect(config.getTenant?.()).toBe('empresa-1');
  });

  it('diz que a lista está TRUNCADA quando a API tem mais páginas', async () => {
    clientMock.get.mockResolvedValue({ users: [usuario()], nextCursor: 'u2' });

    const pagina = await listarUsuarios();

    expect(pagina.truncada).toBe(true);
    expect(pagina.usuarios).toHaveLength(1);
  });

  it('diz que a lista está COMPLETA quando a API não devolve cursor', async () => {
    clientMock.get.mockResolvedValue({ users: [usuario()], nextCursor: null });

    const pagina = await listarUsuarios();

    expect(pagina.truncada).toBe(false);
  });

  it('diz o ESCOPO da lista — e ele muda com a empresa da sessão', async () => {
    // ⚠️ O escopo decide o que a lista CONSEGUE dizer: no bucket de SISTEMA a
    // lista é da base inteira e o perfil efetivo de cada pessoa é o GLOBAL — o
    // perfil de uma EMPRESA vive na membership e não é alcançável por ela.
    // Quem mostra a lista precisa do sinal, ou afirma um total que não mediu.
    lerTenantMock.mockResolvedValue('empresa-1');
    expect((await listarUsuarios()).escopo).toBe('empresa');

    lerTenantMock.mockResolvedValue(null);
    expect((await listarUsuarios()).escopo).toBe('sistema');
  });
});

describe('usuariosDoPerfil', () => {
  it('devolve só quem tem o perfil EFETIVO NO ESCOPO', () => {
    const pessoas = [
      usuario({ id: 'u1', perfilEfetivoNoEscopo: 'p1' }),
      usuario({ id: 'u2', perfilEfetivoNoEscopo: 'p2' }),
      usuario({ id: 'u3', perfilEfetivoNoEscopo: null }),
    ];

    const doPerfil = usuariosDoPerfil(pessoas, 'p1');

    expect(doPerfil.map((u) => u.id)).toEqual(['u1']);
  });

  it('NÃO usa o `profileId` global — que é nulo para toda conta do produto', () => {
    // ⚠️ A pessoa tem `profileId` global (o perfil do bucket de SISTEMA) e
    // `perfilEfetivoNoEscopo` diferente (o perfil da membership da empresa).
    // Comparar pelo global devolveria a pessoa no lugar errado — e a tela
    // "/admin/profiles" e a "/admin/users" passariam a discordar.
    const pessoa = usuario({ id: 'u1', profileId: 'p-global', perfilEfetivoNoEscopo: 'p-empresa' });

    expect(usuariosDoPerfil([pessoa], 'p-empresa').map((u) => u.id)).toEqual(['u1']);
    expect(usuariosDoPerfil([pessoa], 'p-global')).toHaveLength(0);
  });

  it('quem está SEM perfil não entra em nenhum perfil', () => {
    // ⚠️ Os DOIS estados de "sem perfil" são testados: `null` (a projeção veio
    // e a pessoa não tem perfil) e o campo AUSENTE (a projeção não foi pedida).
    // O campo ausente é o `undefined` — e o `exactOptionalPropertyTypes` do repo
    // não aceita `undefined` explícito, então o objeto é montado SEM o campo.
    const semProjecao = usuario({ id: 'u2' });
    delete semProjecao.perfilEfetivoNoEscopo;
    const pessoas = [usuario({ id: 'u1', perfilEfetivoNoEscopo: null }), semProjecao];

    expect(usuariosDoPerfil(pessoas, 'p1')).toHaveLength(0);
  });
});
