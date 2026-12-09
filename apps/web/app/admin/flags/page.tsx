// apps/web/app/admin/flags/page.tsx
//
// pt-BR (feature-flags, 2026-10-18 — Fase 5): a tela que o ADMINISTRADOR DO
// SISTEMA usa para ligar e desligar funcionalidades. Server Component.
//
// A checagem `isAdmin` no front é DUPLICA de propósito (mesma decisão declarada
// em `app/admin/profiles/page.tsx:6-11`) — mas ela NÃO é "mais estrita" que a
// da API, como o texto desta página dizia antes da revisão de 2026-10-18: é a
// **mesma** decisão, lida do mesmo sinal. D2 exige `isAdmin` do bucket GLOBAL
// (`ehAdministradorDeSistema`: `tenantId === null && isAdmin`), e por isso o
// guard chama `obterMeuPerfilGlobal()`. `obterMeuPerfil` — a variante por
// empresa — devolveria o `isAdmin` de DONO, que é `true` em toda empresa nova
// e não é o que a API olha: a tela mostraria a tabela para um ator que a API
// recusa. MEDIDO: `prisma-tenant-onboarding.repository.ts:202` dá
// `isAdmin: true` ao gerente.
//
// Um form POR LINHA, e não um form com vários checkboxes: cada linha é a
// unidade de salvar — o mesmo formato de `app/admin/users/page.tsx` (select +
// "Salvar" por linha). Evita estado no client e mantém o botão honesto:
// "Salvar" salva o que está marcado NAQUEELA linha.
//
// ⚠️ A página segue FORA do denominador de cobertura
// (`apps/web/vitest.config.ts` exclui `app/**/*.tsx`), e `page.spec.tsx` — que
// existe ao lado — entra na suíte sem contar para o número. Ele fixa uma coisa
// só, a ESCOLHA da função de perfil na linha 41, que nenhum outro arquivo
// fixava; o resto (render, Server Action, fluxo) é do Playwright da Fase 6
// (`e2e/f14-admin-flags.spec.ts`), que carrega a página de verdade. MEDIDO
// 2026-10-19: trocar `obterMeuPerfilGlobal()` por `obterMeuPerfil()` deixava a
// suíte verde e a tela errada; a mutação deixa os 2 testes vermelhos.
//
// ⚠️ E o `next build` NÃO é essa prova. MEDIDO 2026-10-18: com a diretiva
// `'use server'` ausente de `alternar`, o build passou (saída 0, rota
// `/admin/flags` listada) e o primeiro request respondia "Application error:
// a server-side exception has occurred" (digest 2923057904). A página é
// `force-dynamic`, então o build só a COMPILA — quem a executa é o request.

import type * as React from 'react';
import { revalidatePath } from 'next/cache';
import { Botao } from '@/components/ui/botao';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { Container } from '@/components/ui/container';
import { CabecalhoTabela, CelulaTabela, Tabela } from '@/components/ui/tabela';
import { exigirAdminDoSistema, telaDaFalhaDeLeitura } from '../guard-admin';
import { definirFeatureFlag, listarFeatureFlags } from '../../../lib/flags';
import { CLASSE_CHECKBOX } from '@/components/ui/campo';

export const dynamic = 'force-dynamic';

export default async function AdminFeatureFlagsPage(): Promise<React.JSX.Element> {
  // ⚠️ 2026-10-29 (revisão do PR #127): o guard é o COMPARTILHADO
  // (`exigirAdminDoSistema`), e não a checagem inline que esta página tinha.
  //
  // A checagem inline era uma COPIA da tela "Acesso restrito" do
  // `guard-admin.tsx` — e ela tratava 401, 403 e 5xx como a MESMA coisa: o
  // `obterMeuPerfilGlobal` converte 401 em `null`, e o `me === null` caía no
  // mesmo texto. O defeito que o #107 existe para matar — "uma administradora
  // legítima que abriu a página com a API caída lia uma tela afirmando que
  // ela não era administradora" — continuava vivo NESTA tela, e o conserto
  // estava a uma pasta de distância.
  //
  // O guard compartilhado distingue os três: 401 → login, 403 → "Acesso
  // restrito", 5xx/timeout/rede → "Serviço indisponível" com retry.
  const guarda = await exigirAdminDoSistema();
  if (guarda.bloqueio) return guarda.tela;

  let flags;
  try {
    flags = await listarFeatureFlags();
  } catch (erro) {
    return telaDaFalhaDeLeitura(erro);
  }

  async function alternar(formData: FormData): Promise<void> {
    'use server';
    const chave = String(formData.get('chave') ?? '');
    // Checkbox desmarcado NÃO é enviado pelo browser: a ausência É o `false`.
    // É por isso que este form não precisa de campo oculto "estado atual" — o
    // valor enviado é sempre o estado final que o admin deixou na tela.
    const ativada = formData.get('ativada') === 'on';
    // ⚠️ SEM guarda de chave vazia, e é deliberado. Havia um
    // `if (chave !== '')` aqui: com `FormData` adulterado ele não gravava
    // nada, revalidava, e a tela mostrava exatamente o mesmo resultado de um
    // salvamento bom — sucesso aparente sobre nenhuma escrita. Sem a guarda o
    // erro SOBE (o `ApiError` da API não é engolido aqui), e o servidor é o
    // único portão: `isFeatureFlagKey` recusa com 400
    // `FEATURE_FLAG_CHAVE_INVALIDA`. `FormData` é entrada não confiável — o
    // browser envia o que o cliente mandar.
    await definirFeatureFlag(chave, ativada);
    revalidatePath('/admin/flags');
  }

  return (
    <Container>
      <CabecalhoPagina
        titulo="Feature flags"
        descricao="Desligar vale para o sistema inteiro — para todas as empresas, não só para a sua."
      />

      <Tabela legenda="Funcionalidades do sistema e o estado de cada uma">
        <thead>
          <tr>
            <CabecalhoTabela>Chave</CabecalhoTabela>
            <CabecalhoTabela>O que faz</CabecalhoTabela>
            <CabecalhoTabela>Ativa</CabecalhoTabela>
          </tr>
        </thead>
        <tbody>
          {flags.map((f) => (
            <tr key={f.chave}>
              <CelulaTabela>
                <code>{f.chave}</code>
              </CelulaTabela>
              <CelulaTabela>{f.descricao}</CelulaTabela>
              <CelulaTabela>
                <form action={alternar} className="flex items-center gap-2">
                  <input type="hidden" name="chave" value={f.chave} />
                  <label className="sr-only" htmlFor={`flag-${f.chave}`}>
                    {f.chave} — {f.ativada ? 'ligada' : 'desligada'}
                  </label>
                  <input
                    id={`flag-${f.chave}`}
                    // O nome acessível carrega o ESTADO, não a ação. Era
                    // "Ativar <chave>" nos dois estados: descrevia o que o botão
                    // faria, e quem navega por leitor de tela não tinha como
                    // saber PELO NOME se a linha estava ligada — só inferindo do
                    // `checked`. (Revisão adversarial 2026-10-18, achado D.)
                    aria-label={`${f.chave} — ${f.ativada ? 'ligada' : 'desligada'}`}
                    className={CLASSE_CHECKBOX}
                    defaultChecked={f.ativada}
                    name="ativada"
                    type="checkbox"
                  />
                  <Botao
                    type="submit"
                    variante="secundario"
                    tamanho="sm"
                    // ⚠️ O nome acessível diz DE QUAL linha (WCAG 2.4.6): o
                    // botão é "Salvar" em N linhas da mesma tabela, e quem
                    // navega por leitor de tela ouve N "Salvar" idênticos.
                    // O checkbox da MESMA linha já se nomeia.
                    aria-label={`Salvar ${f.chave}`}
                  >
                    Salvar
                  </Botao>
                </form>
              </CelulaTabela>
            </tr>
          ))}
        </tbody>
      </Tabela>
    </Container>
  );
}
