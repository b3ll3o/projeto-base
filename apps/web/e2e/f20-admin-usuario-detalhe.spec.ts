// FLUXO: F20 — Detalhe do usuário e as empresas em que ele está (admin do sistema e dono da empresa)
//
// Cobre: `/users` → `/users/[id]` → `/empresa/[id]` — a tela que abre UMA
// pessoa da listagem e mostra as empresas em que ela está inserida (em
// cards clicáveis).
//
// ⚠️ A TELA TEM DOIS ATORES, e o que muda entre eles é o ESCOPO da leitura:
//
//   - o ADMINISTRADOR DO SISTEMA lê o inventário (bucket GLOBAL) e vê a
//     pessoa com TODAS as empresas dela — e o card abre a página da empresa;
//   - o DONO da empresa lê no bucket DA EMPRESA e vê a pessoa com as empresas
//     DO ESCOPO DELE — e o card NÃO abre nada (a página da empresa é do
//     administrador do SISTEMA).
//
// ⚠️ O dado PRECISA EXISTIR no caso da recusa: "não vê o nome" passa no
// vazio, e um teste que passa no vazio não mede nada. Por isso os DOIS
// testes semeiam a empresa e o dono antes de olhar a tela.
//
// ⚠️ O QUE ESTE SPEC SEGURA É O PAR RECUSA/LIBERDADE, nos DOIS escopos: quem
// administra em algum escopo abre o detalhe; quem não administra em nenhum
// (o MEMBRO da empresa, sem `isAdmin`) é recusado. E o dado da EMPRESA DE
// FORA — a que a pessoa também veste, e que o dono NÃO é membro — é o que
// prova que a lista é do ESCOPO e não o inventário inteiro.

import type { Page } from '@playwright/test';
import { expect, plantarEmpresa, plantarSessao, test } from './support/fixtures';
import {
  SENHA_DE_TESTE,
  aceitarConvite,
  criarEmpresa,
  emailUnico,
  emitirConvite,
  parDeTokens,
} from './support/dados';

/**
 * Semeia a empresa COM o seu dono — pela MESMA API que a tela usaria.
 *
 * `POST /tenants` é o caminho do onboarding: cria a empresa, os três perfis
 * dela e a membership do dono (`role: 'gerente'`, perfil `gerente`).
 *
 * O `id` do dono volta porque o caso da RECUSA precisa do path da página de
 * detalhe — sem ele, o teste não teria como abrir a porta que diz para fechar.
 * E os TOKENS voltam porque o caso da recusa é o DONO, acting com a própria
 * sessão.
 */
async function semearEmpresaComDono(
  semear: (nome: string, email: string) => Promise<{ id: string }>,
) {
  const emailDono = emailUnico('dona-detalhe');
  const conta = await semear('Dona Do Detalhe', emailDono);
  const tokens = await parDeTokens(emailDono, SENHA_DE_TESTE);
  const empresa = await criarEmpresa(
    tokens.accessToken,
    'Empresa Do Detalhe',
    'empresa-do-detalhe',
  );
  return { emailDono, id: conta.id, empresa, tokens };
}

/**
 * O CENÁRIO DO DONO — com uma pessoa que veste DUAS empresas, e o dono que
 * NÃO é membro de uma delas.
 *
 * ⚠️ A empresa de FORA é de um TERCEIRO, e é o ponto do cenário: se o leitor
 * (o dono) fosse membro dela, a empresa de fora apareceria na lista e o
 * spec não provaria nada. O colega é membro das DUAS — a de dentro e a de
 * fora — e o dono só da de dentro.
 *
 * ⚠️ O COLEGA aceita os DOIS convites pela TELA (`/convite/<token>`), que é o
 * caminho real de quem entra numa empresa. E o aceite da empresa DE DENTRO
 * vem por último: o cookie da sessão passa a ser o da empresa do dono, que é
 * o escopo da leitura.
 */
async function semearCenarioDoDono(
  semear: (nome: string, email: string) => Promise<{ id: string }>,
  page: Page,
  irPara: (caminho: string) => Promise<void>,
) {
  // O DONO e a empresa DE DENTRO.
  const emailDono = emailUnico('dono-do-detalhe');
  await semear('Dono Do Detalhe', emailDono);
  const tokensDono = await parDeTokens(emailDono, SENHA_DE_TESTE);
  const empresaDeDentro = await criarEmpresa(
    tokensDono.accessToken,
    'Empresa De Dentro',
    'empresa-de-dentro',
  );

  // O TERCEIRO e a empresa DE FORA — dele, e não do dono.
  const emailTerceiro = emailUnico('terceiro-do-detalhe');
  await semear('Terceiro Do Detalhe', emailTerceiro);
  const tokensTerceiro = await parDeTokens(emailTerceiro, SENHA_DE_TESTE);
  const empresaDeFora = await criarEmpresa(
    tokensTerceiro.accessToken,
    'Empresa De Fora',
    'empresa-de-fora',
  );

  // O COLEGA: membro das DUAS.
  const emailColega = emailUnico('colega-do-detalhe');
  const contaColega = await semear('Colega Do Detalhe', emailColega);
  const tokensColega = await parDeTokens(emailColega, SENHA_DE_TESTE);

  const conviteDeFora = await emitirConvite(
    tokensTerceiro.accessToken,
    empresaDeFora.id,
    emailColega,
  );
  const conviteDeDentro = await emitirConvite(
    tokensDono.accessToken,
    empresaDeDentro.id,
    emailColega,
  );

  // Os DOIS aceites, pela tela. O de DENTRO por último: o cookie da sessão
  // fica na empresa do dono — que é o escopo da leitura.
  await plantarSessao(page, tokensColega);
  await irPara(`/convite/${conviteDeFora}`);
  await page.getByRole('button', { name: 'Aceitar convite' }).click();
  await expect(page).toHaveURL(/\/users$/);
  await irPara(`/convite/${conviteDeDentro}`);
  await page.getByRole('button', { name: 'Aceitar convite' }).click();
  await expect(page).toHaveURL(/\/users$/);

  return {
    emailDono,
    tokensDono,
    empresaDeDentro,
    empresaDeFora,
    emailColega,
    idColega: contaColega.id,
    tokensColega,
  };
}

/** O link da listagem que ABRE a pessoa — o nome é o que a pessoa lê. */
function linkDaPessoa(page: Page, nome: string) {
  return page.getByRole('link', { name: nome });
}

test.describe('F20 — Detalhe do usuário e as empresas em que ele está (admin)', () => {
  test('o admin do sistema abre a pessoa, vê as empresas em cards e chega na empresa', async ({
    comoAdmin,
    irPara,
    page,
    semear,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;

    const { emailDono } = await semearEmpresaComDono(semear);

    await irPara('/users');

    // ── a PORTA: a pessoa da listagem é clicável ──
    const pessoa = linkDaPessoa(page, 'Dona Do Detalhe');
    await expect(pessoa).toHaveCount(1);
    await pessoa.click();

    // ── o DETALHE: quem é a pessoa ──
    await expect(page.getByRole('heading', { level: 1, name: 'Dona Do Detalhe' })).toBeVisible();
    // O e-mail é o que distingue a pessoa — o nome, não.
    //
    // ⚠️ O e-mail da pessoa aparece na tela DUAS vezes desde o F21: na
    // legenda do cabeçalho e na coluna "Nome e e-mail" do HISTÓRICO (a
    // versão de criação). A asserção mede a PESSOA DE HOJE — a legenda —
    // e é `h1 + p` porque o `p` da descrição é o IRMÃO do `h1` (o
    // `CabecalhoPagina`). Sem o escopo, o `getByText` page-wide casaria os
    // dois e o spec cairia em strict mode.
    await expect(page.locator('main h1 + p')).toHaveText(emailDono);

    // ── os CARDS: as empresas em que ela está inserida ──
    const card = page.getByRole('link', { name: 'Empresa Do Detalhe' });
    await expect(card).toHaveCount(1);
    // O slug é o identificador legível da empresa — e é o que a distingue da
    // pessoa de outra empresa com o mesmo nome.
    await expect(card).toContainText('empresa-do-detalhe');
    // E o VÍNCULO: a papel que a pessoa veste na empresa.
    await expect(card).toContainText('gerente');

    // ── o CLIQUE no card abre a EMPRESA ──
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Empresa Do Detalhe' })).toBeVisible();
    await expect(page.getByText('empresa-do-detalhe')).toBeVisible();
    // E a empresa mostra QUEM está nela — a direção que o inventário também
    // mostra, e que a tela da pessoa não mostra sozinha.
    await expect(page.getByText('Dona Do Detalhe')).toBeVisible();
  });

  test('o DONO da empresa abre um colega e vê SÓ a empresa do escopo dele', async ({
    irPara,
    page,
    semear,
  }) => {
    const { tokensDono, empresaDeDentro, emailColega, idColega } = await semearCenarioDoDono(
      semear,
      page,
      irPara,
    );

    // O DONO, com a sessão e a empresa DELE.
    await plantarSessao(page, tokensDono);
    await plantarEmpresa(page, empresaDeDentro.id);

    await irPara(`/users/${idColega}`);

    // ── a PESSOA ──
    await expect(page.getByRole('heading', { level: 1, name: 'Colega Do Detalhe' })).toBeVisible();
    await expect(page.locator('main h1 + p')).toHaveText(emailColega);

    // ── o CARD da empresa DO ESCOPO ──
    const card = page.getByText('Empresa De Dentro');
    await expect(card).toBeVisible();
    await expect(page.getByText('empresa-de-dentro')).toBeVisible();

    // ⚠️ E A EMPRESA DE FORA NÃO APARECE — a pessoa a veste, mas ela é de
    // outra empresa, e o dono não é membro dela. É esta asserção que diz que
    // a lista é do ESCOPO: sem ela, uma tela que mostrasse o inventário
    // inteiro passaria.
    await expect(page.getByText('Empresa De Fora')).toHaveCount(0);
    await expect(page.getByText('empresa-de-fora')).toHaveCount(0);

    // ⚠️ E O CARD NÃO É LINK: a página da empresa (`/empresa/[id]`) é do
    // administrador do SISTEMA, e um card clicável que leva a "Acesso
    // restrito" é pior do que um card que não é link.
    await expect(page.getByRole('link', { name: /Empresa De Dentro/ })).toHaveCount(0);

    // E a TELA DIZ O QUE A LISTA É — uma lista de um item sem isso parece a
    // lista inteira.
    await expect(page.getByText(/no seu escopo/i)).toBeVisible();
  });

  test('quem não administra em nenhum escopo não abre o detalhe e não vê os dados', async ({
    irPara,
    page,
    semear,
  }) => {
    // ⚠️ O ATOR NEGATIVO É O MEMBRO DA EMPRESA — o caso exato que esta tela
    // precisa recusar. Ele VESTE a membership (o papel `member`), e o
    // `isAdmin` do perfil efetivo é o do DONO — o membro não o tem, e por
    // isso o guard o recusa.
    //
    // ⚠️ E O COLEGA DO OUTRO CASO SERVE DE MEMBRO: ele é membro da empresa
    // de dentro, com o papel `member` — e o dono (que é `gerente`) não é.
    const { emailColega, idColega, tokensColega, empresaDeDentro } = await semearCenarioDoDono(
      semear,
      page,
      irPara,
    );

    await plantarSessao(page, tokensColega);
    // ⚠️ O COOKIE DA EMPRESA é o que tira o ator do bucket GLOBAL — e sem
    // ele, o guard da EMPRESA leria o mesmo perfil (o global) que o do
    // SISTEMA, e o ator não seria o caso que esta tela precisa recusar.
    await plantarEmpresa(page, empresaDeDentro.id);

    await irPara('/users');

    // ⚠️ O DADO ESTÁ NA LISTAGEM — e isso é o que dá sentido à asserção
    // seguinte. Sem esta linha, "não é clicável" passaria no VAZIO: uma
    // listagem que quebrasse para esse ator manteria o teste verde.
    await expect(page.getByText('Colega Do Detalhe')).toBeVisible();

    // A LISTAGEM continua sendo a da empresa — mas a pessoa NÃO é clicável:
    // o clique é o que leva ao detalhe, e o detalhe é de quem administra.
    await expect(linkDaPessoa(page, 'Colega Do Detalhe')).toHaveCount(0);

    // E a página de detalhe, aberta pelo path, recusa.
    await irPara(`/users/${idColega}`);
    await expect(page.getByRole('heading', { name: 'Acesso restrito' })).toBeVisible();
    // O `<main>` EXISTE: um digest de erro do Next também não tem o nome da
    // pessoa, e as contagens abaixo sozinhas passariam com a tela em 500.
    // Quem diz "recusou" é o heading acima.
    await expect(page.locator('main')).toHaveCount(1);
    // O conteúdo protegido não é entregue: nem o nome, nem o e-mail, nem o
    // slug da empresa.
    await expect(page.getByText('Colega Do Detalhe')).toHaveCount(0);
    await expect(page.getByText(emailColega)).toHaveCount(0);
    await expect(page.getByText('empresa-de-dentro')).toHaveCount(0);
  });

  test('um id que não existe é 404 — e a tela é a de "não encontrado", em pt-BR', async ({
    appUrl,
    comoAdmin,
    page,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;

    // ⚠️ O STATUS é a asserção — e não o texto. Um id inexistente que
    // CAÍSSE na tela de "serviço indisponível" teria status 200, e a tela
    // mentiria sobre a causa ("não existe" e "a API está fora" são
    // respostas diferentes).
    const resposta = await page.goto(appUrl(`/users/${UUID_INEXISTENTE}`));
    expect(resposta?.status()).toBe(404);
    // E a tela é a de NOT FOUND do app — em português, com o `<main>`: sem
    // `app/not-found.tsx` o Next renderiza a página default, em inglês e sem
    // o landmark do app.
    await expect(page.getByRole('heading', { name: 'Não encontrado' })).toBeVisible();
    await expect(page.locator('main')).toHaveCount(1);

    const respostaDaEmpresa = await page.goto(appUrl(`/empresa/${UUID_INEXISTENTE}`));
    expect(respostaDaEmpresa?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Não encontrado' })).toBeVisible();
  });

  test('os membros da empresa vêm em cards, com pesquisa e mais lotes ao rolar', async ({
    comoAdmin,
    irPara,
    page,
    semear,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;

    const { empresa, tokens } = await semearEmpresaComDono(semear);

    // 12 membros + a dona = 13 — um a mais que o lote, e é o 13º que prova
    // que rolar revela mais. Semear pela API (convite + aceite) é o caminho
    // do produto; o que o spec mede é a TELA.
    for (let i = 1; i <= 12; i++) {
      const email = emailUnico(`membro-${i}-do-detalhe`);
      await semear(`Membro ${i} Do Detalhe`, email);
      const tokensDoMembro = await parDeTokens(email, SENHA_DE_TESTE);
      const convite = await emitirConvite(tokens.accessToken, empresa.id, email);
      await aceitarConvite(tokensDoMembro.accessToken, convite);
    }

    await irPara(`/empresa/${empresa.id}`);

    const lista = page.getByRole('list', { name: 'Membros de Empresa Do Detalhe' });
    await expect(lista.locator('li')).toHaveCount(12);
    await expect(page.getByText('Mostrando 12 de 13 membros')).toBeVisible();

    // ── o SCROLL: a sentinela entra na tela e o 13º card aparece ──
    await page.getByText('Mostrando 12 de 13 membros').scrollIntoViewIfNeeded();
    await expect(lista.locator('li')).toHaveCount(13);
    await expect(page.getByText('Mostrando 13 de 13 membros')).toBeVisible();

    // ── a PESQUISA por nome ──
    const campo = page.getByLabel('Pesquisar por nome, e-mail, papel ou perfil');
    await campo.fill('Membro 7');
    await expect(lista.locator('li')).toHaveCount(1);
    await expect(lista).toContainText('Membro 7 Do Detalhe');

    // ── a PESQUISA por perfil: a dona veste o perfil `gerente` ──
    await campo.fill('gerente');
    await expect(lista.locator('li')).toHaveCount(1);
    await expect(lista).toContainText('Dona Do Detalhe');

    // ── a PESQUISA pelo que o card MOSTRA: o papel `membro` (a dona é
    // `gerente`, e por isso fica de fora) ──
    //
    // ⚠️ O termo é `papel: membro`, e não `membro`: o nome e o e-mail dos 12
    // também contêm `membro`, e com 13 filtrados o `toHaveCount(12)` seria o
    // teto do LOTE — passaria sem a busca pelo vínculo.
    await campo.fill('papel: membro');
    await expect(lista.locator('li')).toHaveCount(12);
    await expect(lista).not.toContainText('Dona Do Detalhe');
    await expect(page.getByText('Mostrando 12 de 12 membros')).toBeVisible();

    // ── e o NADA encontrado é uma RESPOSTA, não uma lista vazia ──
    await campo.fill('ninguem-com-esse-nome');
    await expect(page.getByRole('status')).toHaveText('Nenhum membro encontrado para a pesquisa.');

    // ── e o CARD ABRE a pessoa — o caminho de volta da empresa para ela ──
    await campo.fill('Membro 7');
    await lista.getByRole('link', { name: /Membro 7 Do Detalhe/ }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Membro 7 Do Detalhe' }),
    ).toBeVisible();
  });

  test('a 320px as duas telas não rolam na horizontal (WCAG 1.4.10)', async ({
    comoAdmin,
    irPara,
    page,
    semear,
  }) => {
    // Fixture sem valor: o que importa é o cookie de admin plantado.
    void comoAdmin;

    const { id } = await semearEmpresaComDono(semear);

    await page.setViewportSize({ width: 320, height: 640 });

    await irPara(`/users/${id}`);
    const medidaDoDetalhe = await medirLargura(page);
    expect(medidaDoDetalhe.scrollWidth).toBeLessThanOrEqual(medidaDoDetalhe.clientWidth);

    // E a página da empresa — o grid de cards de membros.
    const empresaId = await idDaEmpresaPeloCard(page);
    await irPara(`/empresa/${empresaId}`);
    const medidaDaEmpresa = await medirLargura(page);
    expect(medidaDaEmpresa.scrollWidth).toBeLessThanOrEqual(medidaDaEmpresa.clientWidth);
  });
});

/** Um UUID que não existe — a forma do path, com um id fora do inventário. */
const UUID_INEXISTENTE = '00000000-0000-7000-8000-000000000000';

/**
 * A largura da tela — a MESMA medida que o F6 faz (`scrollWidth` contra
 * `clientWidth`).
 */
async function medirLargura(page: Page): Promise<{ scrollWidth: number; clientWidth: number }> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
}

/**
 * O id da empresa da dona — pelo LINK do card.
 *
 * ⚠️ O id vem do card, e não da API: o spec que mede o reflow precisa do
 * MESMO destino que a pessoa veria, e o card é o caminho que ela clica.
 */
async function idDaEmpresaPeloCard(page: Page): Promise<string> {
  const href = await page.getByRole('link', { name: /Empresa Do Detalhe/ }).getAttribute('href');
  expect(href).toBeTruthy();
  return href!.split('/').pop()!;
}
