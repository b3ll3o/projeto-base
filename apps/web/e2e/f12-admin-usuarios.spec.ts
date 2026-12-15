// FLUXO: F12 — Atribuição de perfil a usuário (admin)
//
// Cobre: `/admin/users` — a lista em CARDS, o select por pessoa e o PUT que
// persiste a atribuição, nos DOIS escopos: o global (sem `tenant_id` na
// sessão) e o da empresa.
//
// ⚠️ (2026-12-14) A tela era uma tabela e saiu a opção "— sem perfil —" do
// escopo empresa: todo membro tem perfil (o banco resolve o `funcionario`
// quando a membership nasce sem um) e a API responde 400 a `profileId: null`
// com `X-Tenant-Id`. O caso da empresa é o que mede isso.

import { expect, itensDaLista, plantarEmpresa, plantarSessao, test } from './support/fixtures';
import {
  SENHA_DE_TESTE,
  aceitarConvite,
  criarEmpresa,
  emailUnico,
  emitirConvite,
  parDeTokens,
  prismaE2E,
  semearUsuario,
} from './support/dados';
import { semearPerfil, semearQuaseAdmin } from './support/rbac';

test.describe('F12 — Atribuição de perfil a usuário (admin)', () => {
  test('admin atribui um perfil e o card passa a mostrá-lo (escopo global)', async ({
    comoAdmin,
    irPara,
    page,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;
    const perfilId = await semearPerfil('editor-x', ['users.read']);
    const alvo = await semearUsuario('Alice Alvo', emailUnico('alvo'));

    await irPara('/admin/users');

    const card = itensDaLista(page).filter({ hasText: alvo.email });
    await expect(card).toHaveCount(1);
    // Sem perfil GLOBAL é o estado normal de quem tem perfil só por empresa.
    await expect(card.getByText('sem perfil', { exact: true })).toBeVisible();

    await card.locator('select').selectOption(perfilId);
    await card.getByRole('button', { name: 'Salvar' }).click();

    // Sem `reload` de novo: o que muda o card é o `revalidatePath`, não o
    // banco sendo lido de novo. Recarregar tornaria o teste verde mesmo com
    // o PUT descartado, porque a segunda leitura traria o estado certo.
    await expect(card.locator('code')).toHaveText('editor-x');
  });

  test('na empresa, o membro entra com `funcionario`, não há "sem perfil", e a troca persiste', async ({
    irPara,
    page,
    semear,
  }) => {
    // A dona cria a empresa (`POST /tenants`): é `gerente`, com o trio de
    // perfis. O membro entra pelo caminho do produto — convite e aceite.
    const emailDona = emailUnico('dona-f12');
    await semear('Dona F12', emailDona);
    const tokensDona = await parDeTokens(emailDona, SENHA_DE_TESTE);
    const empresa = await criarEmpresa(tokensDona.accessToken, 'Empresa F12', 'empresa-f12');

    const emailMembro = emailUnico('membro-f12');
    await semear('Membro F12', emailMembro);
    const tokensMembro = await parDeTokens(emailMembro, SENHA_DE_TESTE);
    const token = await emitirConvite(tokensDona.accessToken, empresa.id, emailMembro);
    await aceitarConvite(tokensMembro.accessToken, token);

    const coordenador = await prismaE2E().profile.findFirstOrThrow({
      where: { tenantId: empresa.id, slug: 'coordenador' },
    });

    await plantarSessao(page, tokensDona);
    await plantarEmpresa(page, empresa.id);
    await irPara('/admin/users');

    const card = itensDaLista(page).filter({ hasText: emailMembro });
    await expect(card).toHaveCount(1);
    // O convite não deixa ninguém sem perfil: o `criar_membership` resolve o
    // `funcionario` da empresa.
    await expect(card.locator('code')).toHaveText('funcionario');
    await expect(card.locator('select option', { hasText: 'sem perfil' })).toHaveCount(0);

    await card.locator('select').selectOption(coordenador.id);
    await card.getByRole('button', { name: 'Salvar' }).click();

    await expect(card.locator('code')).toHaveText('coordenador');
  });

  test('quem não é admin vê "Acesso restrito" em vez da lista de usuários', async ({
    page,
    irPara,
  }) => {
    await semearUsuario('Bob Visivel', emailUnico('bob'));
    const quase = await semearQuaseAdmin();
    await plantarSessao(page, quase.tokens);

    await irPara('/admin/users');

    await expect(page.getByRole('heading', { name: 'Acesso restrito' })).toBeVisible();
    // O conteúdo: nome e e-mail dos usuários são o dado protegido. Um
    // `toHaveCount(0)` nos ITENS DA LISTA é o que separa "recusou" de
    // "renderizou" — sem tabela, olhar `main table` passaria no vazio.
    await expect(itensDaLista(page)).toHaveCount(0);
    await expect(page.getByText('Bob Visivel')).toHaveCount(0);
  });
});
