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
//
// ⚠️ E OS DOIS ESCOPOS SÃO CASOS DIFERENTES. O primeiro teste roda no
// bucket de SISTEMA (sem `tenant_id` na sessão): o perfil efetivo de cada
// pessoa é o perfil GLOBAL. O segundo roda no bucket de EMPRESA (com o cookie
// `tenant_id`): o perfil efetivo de cada pessoa é o da MEMBERSHIP — e é
// ESSA a associação que o produto usa (o `users.profile_id` é nulo para
// toda conta criada pelo produto). Sem o segundo teste, o drill-down estaria
// provado só no escopo em que a conta tem perfil global — e o escopo em que
// ele NÃO funciona é justamente o do admin de empresa.
//
// O que a spec NÃO mede é o CONTEÚDO da ficha (o nome e o e-mail vêm do
// `GET /users`, e o filtro por perfil efetivo tem spec próprio em
// `apps/web/lib/usuarios.spec.ts`).

import { expect, plantarEmpresa, plantarSessao, test } from './support/fixtures';
import { semearAdmin, semearContaComPerfil, semearPerfil, semearQuaseAdmin } from './support/rbac';
import { criarEmpresa, emailUnico, parDeTokens, prismaE2E, SENHA_DE_TESTE } from './support/dados';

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
    // ⚠️ A CONTAGEM TOTAL é o que segura o FILTRO: sem ela, o teste passaria
    // com o filtro quebrado — a Ana está lá de qualquer jeito, e o resto da
    // base (o admin semeado, o quase-admin) também viraria card. Asserting
    // "tem Ana" prova que a Ana está; assertindo "tem SÓ a Ana" prova que o
    // recorte é o das pessoas que têm o perfil.
    await expect(pessoaCard).toHaveCount(1);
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

  // ⚠️ O QUE SÓ O NAVEGADOR MEDE: os specs de unidade semeiam o `searchParams`
  // na mão (`{ perfil: '' }`), e a regressão real é a URL — `/admin/profiles?perfil=`
  // não pode virar aviso. O CONTROLE (`?perfil=nao-existe` acusa) é o que dá
  // dente à ausência: sem ele, um regex errado ou uma tela que nunca
  // renderiza o aviso deixariam o `toHaveCount(0)` verde sem nada medido.
  test('um `?perfil=` VAZIO (ou só com espaço) na URL não vira aviso', async ({
    comoAdmin,
    irPara,
    page,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;
    await semearPerfil('vazio', ['users.read']);

    for (const query of ['?perfil=', '?perfil=%20']) {
      await irPara(`/admin/profiles${query}`);

      await expect(page.getByRole('heading', { name: 'Perfis de acesso' })).toBeVisible();
      await expect(page.getByText(/não identifica um perfil desta lista/)).toHaveCount(0);
      // E a grade é a de sempre — a tela não "sumiu" com o parâmetro.
      await expect(
        page.locator('main a[href*="perfil="]').filter({ hasText: 'vazio' }),
      ).toHaveCount(1);
    }

    // O controle: com um valor de verdade a tela acusa — o aviso existe e é
    // alcançável pela URL, então a ausência dos dois casos acima é medida.
    await irPara('/admin/profiles?perfil=nao-existe');
    await expect(page.getByText(/não identifica um perfil desta lista/)).toBeVisible();
  });

  test('o admin da EMPRESA vê as pessoas do perfil — pelo vínculo da membership', async ({
    irPara,
    page,
    semear,
  }) => {
    // ⚠️ O CASO REAL DO PRODUTO: o dono cria a empresa e a membership dele
    // aponta para o perfil `gerente` — e o `users.profile_id` da conta é NULO
    // (é assim que toda conta criada pelo produto nasce). O drill-down que
    // resolve o perfil pela membership é o que funciona; o que resolve pelo
    // `profile_id` global é o que NÃO funciona para conta de produto.
    const email = emailUnico('dono-f9');
    await semear('Dona Do F9', email);
    const tokens = await parDeTokens(email, SENHA_DE_TESTE);
    const empresa = await criarEmpresa(tokens.accessToken, 'Empresa Do F9', 'empresa-do-f9');

    await plantarSessao(page, tokens);
    // ⚠️ O COOKIE DA EMPRESA é o que tira o ator do bucket GLOBAL — e sem ele
    // o `GET /users` responde no bucket de sistema, onde o perfil efetivo de
    // cada pessoa é o GLOBAL (e a conta da dona não tem nenhum).
    await plantarEmpresa(page, empresa.id);

    await irPara('/admin/profiles');

    // A empresa nasce com TRÊS perfis, e o `gerente` é o da membership da
    // dona — é o card que a drill-down tem que responder.
    const cards = page.locator('main a[href*="perfil="]');
    const gerente = cards.filter({ hasText: 'gerente' });
    await expect(gerente).toHaveCount(1);
    await gerente.click();

    // A DONA é a pessoa que tem o perfil `gerente` — e ela aparece pelo
    // VÍNCULO da membership, não pelo `users.profile_id` (que é nulo para toda
    // conta criada pelo produto). É por isso que a lista tem exatamente UMA
    // pessoa: se o join fosse pelo perfil global, a lista viria VAZIA.
    const pessoaCard = page.locator('main a[href*="usuario="]');
    await expect(pessoaCard).toHaveCount(1);
    await expect(pessoaCard.filter({ hasText: 'Dona Do F9' })).toHaveCount(1);
    await expect(pessoaCard.filter({ hasText: email })).toHaveCount(1);
  });

  // Toda empresa nasce com "gerente": sem o grupo e sem o ID no card, o admin
  // de SISTEMA vê dois cards iguais e o clique abre o da empresa errada.
  test('o admin de SISTEMA vê os perfis de duas empresas com o MESMO slug, agrupados por empresa', async ({
    irPara,
    page,
  }) => {
    const admin = await semearAdmin();
    await plantarSessao(page, admin.tokens);
    const acme = await criarEmpresa(admin.tokens.accessToken, 'ACME', 'acme-f9');
    const globex = await criarEmpresa(admin.tokens.accessToken, 'Globex', 'globex-f9');
    const gerenteDaAcme = await prismaE2E().profile.findFirstOrThrow({
      where: { tenantId: acme.id, slug: 'gerente' },
      select: { id: true },
    });
    const gerenteDaGlobex = await prismaE2E().profile.findFirstOrThrow({
      where: { tenantId: globex.id, slug: 'gerente' },
      select: { id: true },
    });

    await irPara('/admin/profiles');

    const secao = (nome: string) =>
      page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: nome }) });
    await expect(secao('Empresa: ACME')).toBeVisible();
    await expect(secao('Empresa: Globex')).toBeVisible();
    // O MESMO slug nas duas — e cada card aponta para o SEU id.
    await expect(
      secao('Empresa: ACME').locator('a[href*="perfil="]').filter({ hasText: 'gerente' }),
    ).toHaveAttribute('href', `/admin/profiles?perfil=${gerenteDaAcme.id}`);
    await expect(
      secao('Empresa: Globex').locator('a[href*="perfil="]').filter({ hasText: 'gerente' }),
    ).toHaveAttribute('href', `/admin/profiles?perfil=${gerenteDaGlobex.id}`);
  });

  test('o clique numa pessoa do fim da lista ROLA a ficha para a viewport', async ({
    comoAdmin,
    irPara,
    page,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;
    // ⚠️ A VIEWPORT CURTA é o que torna o SCROLL NECESSÁRIO (e o teste
    // honesto): com a janela cheia a página inteira coube, a ficha (que é
    // renderizada ACIMA da lista) já estaria visível, e a asserção passaria
    // sem provar nada. Com 300px de altura a lista de 6 pessoas passa da
    // dobra — e a ficha, depois do clique, nasce ACIMA do ponto em que a
    // tela está.
    await page.setViewportSize({ width: 1280, height: 300 });
    const perfil = await semearPerfil('rolagem', ['users.read']);
    for (let i = 0; i < 6; i += 1) {
      await semearContaComPerfil(`Pessoa Da Lista ${i}`, perfil);
    }

    await irPara('/admin/profiles');
    const cards = page.locator('main a[href*="perfil="]');
    await cards.filter({ hasText: 'rolagem' }).click();

    // A pessoa do FIM da lista — e a tela está rolada até o fim, que é onde
    // a pessoa clica.
    const pessoaCard = page.locator('main a[href*="usuario="]');
    await expect(pessoaCard).toHaveCount(6);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await pessoaCard.last().click();

    // ⚠️ A FICHA NASCEU ACIMA da lista, e a rolagem NÃO a persegue: sem o
    // `#ficha` no link, o Next.js não rola quando só a query muda, e a ficha
    // ficaria ACIMA da dobra (a 40ª pessoa de uma lista de 100 via a ficha
    // renderizada longe acima). O `y` do bounding box é a MEDIDA: com o
    // fragmento, o Next alinha a ficha no topo da janela (`scrollIntoView`);
    // sem ele, ela fica na posição natural do documento, acima da dobra.
    await expect
      .poll(async () => (await page.locator('#ficha').boundingBox())?.y ?? 9999)
      .toBeLessThan(20);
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
