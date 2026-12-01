// FLUXO: F9 — Listagem de perfis (admin)
// Cobre: o admin vê os perfis como CARDS clicáveis; clicar num card abre AS
// PESSOAS que têm aquele perfil, e clicar numa pessoa abre a ficha dela; um
// ator que PASSA pelo guard da API e mesmo assim não chega na tela.
//
// pt-BR — o que este fluxo segura.
//
// `/admin/profiles` faz DUAS checagens que não são a mesma: `obterMeuPerfil()`
// no front e, lá atrás, `PermissionsGuard`. A primeira é mais ESTRITA — exige
// `isAdmin`, não a chave `admin.manage-profiles`. A duplicação é deliberada
// (está no cabeçalho do `page.tsx`), e é por isso que este fluxo tem dois
// testes que precisam ser lidos juntos:
//
//   1. Admin de verdade → cards, e o drill-down até a pessoa.
//   2. "Quase admin" (as TRÊS chaves `admin.manage-*`, que o guard da API
//      LIBERA) → "Acesso restrito".
//
// Sem o segundo, o primeiro passa sozinho com qualquer sessão — inclusive a
// do harness, que não tem perfil nenhum. E sem o primeiro, o segundo passa
// com uma tela que recusa todo mundo, que é o que a API sozinha já faria.
//
// ⚠️ O QUE ESTE FLUXO SEGURA ALÉM DA LISTAGEM: o drill-down. O card do
// perfil tem que LEVAR às pessoas que o têm, e o card da pessoa tem que
// LEVAR à ficha dela — se o card não for um link, o pedido ("cards
// clicáveis") não é cumprido, e a tela continuaria sendo uma lista morta.
// O que a spec NÃO mede é o CONTEÚDO da ficha (o nome e o e-mail vêm do
// `GET /users`, e o filtro por perfil efetivo tem spec próprio em
// `apps/web/lib/usuarios.spec.ts`).

import { expect, plantarSessao, test } from './support/fixtures';
import { semearContaComPerfil, semearPerfil, semearQuaseAdmin } from './support/rbac';

test.describe('F9 — Listagem de perfis (admin)', () => {
  test('admin vê os perfis como cards clicáveis, e o card leva às pessoas do perfil', async ({
    comoAdmin,
    irPara,
    page,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;
    const perfilLeitor = await semearPerfil('leitor', ['users.read']);
    await semearPerfil('escritor', ['users.read', 'users.write'], { isSystem: true });
    const pessoa = await semearContaComPerfil('Ana Leitor', perfilLeitor);

    await irPara('/admin/profiles');

    await expect(page.getByRole('heading', { name: 'Perfis de acesso' })).toBeVisible();
    const cards = page.locator('main a[href*="perfil="]');
    // O contentamento: os DOIS perfis semeados aparecem. Um slug solto na
    // página passaria num `toHaveText` do `<main>` inteiro sem provar que a
    // LISTAGEM renderiza.
    await expect(cards.filter({ hasText: 'leitor' })).toHaveCount(1);
    await expect(cards.filter({ hasText: 'escritor' })).toHaveCount(1);
    // E o conteúdo do card, não só o slug: as flags e a contagem são o que
    // a tela promete entregar.
    const leitor = cards.filter({ hasText: 'leitor' });
    await expect(leitor).toContainText('Admin: Não');
    await expect(leitor).toContainText('1 permissão');
    const escritor = cards.filter({ hasText: 'escritor' });
    await expect(escritor).toContainText('Sistema: Sim');
    await expect(escritor).toContainText('2 permissões');

    // ── O CARD É A NAVEGAÇÃO ──
    await leitor.click();

    // A pessoa que tem o perfil aparece — e o perfil do QUAL ela tem. O
    // join é o `perfilEfetivoNoEscopo`, o mesmo da coluna "Perfil atual" de
    // `/admin/users`.
    //
    // ⚠️ O NOME do perfil semeado é o próprio slug (`semearPerfil` grava
    // `name: slug`) — por isso o cabeçalho diz "leitor", e não "Editor".
    await expect(page.getByRole('heading', { name: 'Pessoas com o perfil leitor' })).toBeVisible();
    const pessoaCard = page.locator('main a[href*="usuario="]');
    await expect(pessoaCard.filter({ hasText: 'Ana Leitor' })).toHaveCount(1);
    await expect(pessoaCard.filter({ hasText: pessoa.email })).toHaveCount(1);

    // ── E O CARD DA PESSOA ABRE A FICHA DELA ──
    await pessoaCard.filter({ hasText: 'Ana Leitor' }).click();

    // O NOME é o título da ficha (`h2`) e os DADOS são a lista (`dl`) — e o
    // e-mail é o que prova que a ficha é a DA PESSOA clicada.
    await expect(page.getByRole('heading', { name: 'Ana Leitor' })).toBeVisible();
    const ficha = page.locator('main dl');
    await expect(ficha).toContainText(pessoa.email);
  });

  test('quem tem as TRÊS chaves admin.* mas não é admin vê "Acesso restrito"', async ({
    page,
    irPara,
  }) => {
    // A RECUSA que é o motivo do fluxo existir. Este ator PASSA no
    // `PermissionsGuard` da API (as três chaves estão lá) e é barrado só pelo
    // `me.isAdmin` do front — que é a duplicação que o `page.tsx` declara em
    // comentário. Se a tela passasse a mostrar os cards aqui, a afirmação
    // "duplicada de propósito" seria falsa e ninguém veria.
    const quase = await semearQuaseAdmin();
    await plantarSessao(page, quase.tokens);

    await irPara('/admin/profiles');

    await expect(page.getByRole('heading', { name: 'Acesso restrito' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Perfis de acesso' })).toHaveCount(0);
    // O conteúdo: o card de perfil é o dado que não pode ter vazado — e o
    // `href` dele é o que prova que é o card (e não um texto qualquer).
    await expect(page.locator('main a[href*="perfil="]')).toHaveCount(0);
  });
});
