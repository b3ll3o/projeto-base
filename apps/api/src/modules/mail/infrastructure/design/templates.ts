// apps/api/src/modules/mail/infrastructure/design/templates.ts
//
// OS 11 TEMPLATES — um por gatilho.
//
// O NOME do template é o que o handler entrega (`PendingEmail.template`),
// então o nome aqui é o contrato com a camada de application.
//
// ⚠️ O QUE ESTE ARQUIVO NÃO FAZ: não monta a URL do link secreto. A
// recuperação de senha e o convite recebem o link JÁ pronto (ele carrega
// o token), e o template só o coloca no CTA. O segredo viaja na URL do
// link — nunca no texto que a pessoa lê.
//
// ⚠️ O ESTADO É COMUNICADO POR PALAVRA: a cor (`--color-success` /
// `--color-destructive`) só ACOMPANHA a palavra do estado. Um email que
// só muda a cor não diz nada para quem não distingue as duas cores —
// nem para o leitor de tela.
//
// ⚠️ MICROCOPY EM pt-BR: o repo é pt-BR obrigatório em toda prosa
// (`.agents/specs/conventions/idioma.md`).

import { renderizaHtml, renderizaTexto, type EstadoDoEmail, type PartesDoEmail } from './layout.js';

/** Os 11 gatilhos — o nome é o contrato com o handler. */
export const NOMES_DOS_TEMPLATES = [
  'usuario-criado',
  'usuario-atualizado',
  'usuario-excluido',
  'usuario-restaurado',
  'perfil-criado',
  'perfil-atualizado',
  'perfil-excluido',
  'login-em-dispositivo-novo',
  'conta-bloqueada',
  'recuperacao-de-senha',
  'convite',
] as const;

/** O nome de um template. */
export type NomeTemplate = (typeof NOMES_DOS_TEMPLATES)[number];

/**
 * O que o template precisa saber para montar o email.
 *
 * ⚠️ `urlBase` e `linkSecreto` são o ÚNICO dado de URL que entra aqui:
 * o template não concatena query string de segredo — recebe o link
 * inteiro.
 */
export interface ContextoEmail {
  /** A URL base do app (ex.: `https://app.exemplo`). */
  readonly urlBase: string;
  /** O nome do destinatário, quando conhecido. */
  readonly nome?: string | null;
  /** O nome da empresa — só o email de convite o usa. */
  readonly empresa?: string | null;
  /**
   * O link que carrega o segredo (reset de senha, aceite de convite).
   *
   * ⚠️ Quando é `null`, o template usa a página do app — é o que
   * acontece com um link que ainda não foi gerado.
   */
  readonly linkSecreto?: string | null;
  /**
   * O link de descadastro do rodapé legal.
   *
   * ⚠️ O PADRÃO (`/descadastro`) é uma ROTA QUE AINDA NÃO EXISTE em
   * `apps/web` — o app não tem tela de descadastro. O chamador (o worker
   * de email) sobrescreve este caminho quando a rota existir; o padrão
   * fica declarado aqui para o rodapé nunca quebrar a casca.
   */
  readonly caminhoDoDescadastro?: string | null;
}

/** A ação principal, antes de resolver o destino. */
interface CtaDoTemplate {
  readonly rotulo: string;
  /** O caminho no app — relativo à `urlBase`. */
  readonly caminho?: string;
  /** Usa o `linkSecreto` como destino (quando houver). */
  readonly usaLinkSecreto?: boolean;
}

/** A definição de um template. */
interface TemplateDoEmail {
  readonly assunto: string;
  readonly preheader: string;
  readonly titulo: string;
  readonly corpo: readonly string[];
  readonly cta: CtaDoTemplate;
  readonly estado?: EstadoDoEmail;
  readonly palavraDoEstado?: string;
}

/**
 * Os 11 templates.
 *
 * ⚠️ O corpo NÃO traz URL, token nem senha — só a palavra do estado.
 */
export const TEMPLATES: Record<NomeTemplate, TemplateDoEmail> = {
  'usuario-criado': {
    assunto: 'Sua conta foi criada',
    preheader: 'Sua conta está pronta para usar.',
    titulo: 'Conta criada',
    corpo: [
      'Olá, {nome}. Sua conta foi criada e já pode ser usada.',
      'Se você não fez esta solicitação, ignore este email — ninguém precisa de senha para criar uma conta.',
    ],
    cta: { rotulo: 'Entrar na plataforma', caminho: '/login' },
    estado: 'sucesso',
    palavraDoEstado: 'Sucesso',
  },
  'usuario-atualizado': {
    assunto: 'Seus dados foram atualizados',
    preheader: 'Uma informação da sua conta mudou.',
    titulo: 'Dados atualizados',
    corpo: [
      'Olá, {nome}. Os dados da sua conta foram atualizados.',
      'Se não foi você, fale com a administração da empresa.',
    ],
    cta: { rotulo: 'Entrar na plataforma', caminho: '/login' },
  },
  'usuario-excluido': {
    assunto: 'Sua conta foi excluída',
    preheader: 'A conta associada a este email não existe mais.',
    titulo: 'Conta excluída',
    corpo: [
      'Olá. A conta associada a este email foi excluída e o acesso foi encerrado.',
      'Se não foi você, fale com a administração da empresa.',
    ],
    cta: { rotulo: 'Entrar na plataforma', caminho: '/login' },
    estado: 'erro',
    palavraDoEstado: 'Erro',
  },
  'usuario-restaurado': {
    assunto: 'Sua conta foi restaurada',
    preheader: 'O acesso à sua conta voltou.',
    titulo: 'Conta restaurada',
    corpo: [
      'Olá, {nome}. Sua conta foi restaurada e o acesso está disponível de novo.',
      'Se não foi você, redefina sua senha assim que entrar.',
    ],
    cta: { rotulo: 'Entrar na plataforma', caminho: '/login' },
    estado: 'sucesso',
    palavraDoEstado: 'Sucesso',
  },
  'perfil-criado': {
    assunto: 'Um perfil foi criado',
    preheader: 'Um novo perfil entrou na sua empresa.',
    titulo: 'Perfil criado',
    corpo: [
      'Um perfil foi criado na sua empresa.',
      'Confira os dados do perfil e ajuste o que estiver errado.',
    ],
    cta: { rotulo: 'Ver perfis', caminho: '/admin/profiles' },
    estado: 'sucesso',
    palavraDoEstado: 'Sucesso',
  },
  'perfil-atualizado': {
    assunto: 'Um perfil foi atualizado',
    preheader: 'Os dados de um perfil da sua empresa mudaram.',
    titulo: 'Perfil atualizado',
    corpo: [
      'Um perfil da sua empresa foi atualizado.',
      'Confira os dados do perfil e ajuste o que estiver errado.',
    ],
    cta: { rotulo: 'Ver perfis', caminho: '/admin/profiles' },
  },
  'perfil-excluido': {
    assunto: 'Um perfil foi excluído',
    preheader: 'Um perfil da sua empresa deixou de existir.',
    titulo: 'Perfil excluído',
    corpo: [
      'Um perfil da sua empresa foi excluído.',
      'Se a exclusão não foi esperada, fale com a administração.',
    ],
    cta: { rotulo: 'Ver perfis', caminho: '/admin/profiles' },
    estado: 'erro',
    palavraDoEstado: 'Erro',
  },
  'login-em-dispositivo-novo': {
    assunto: 'Um novo dispositivo entrou na sua conta',
    preheader: 'Houve um acesso à sua conta que ainda não conhecia.',
    titulo: 'Novo dispositivo',
    corpo: [
      'Sua conta foi acessada de um dispositivo que não conhecia.',
      'Se não foi você, troque sua senha e encerre as sessões abertas.',
    ],
    cta: { rotulo: 'Entrar na plataforma', caminho: '/login' },
    estado: 'erro',
    palavraDoEstado: 'Alerta de segurança',
  },
  'conta-bloqueada': {
    assunto: 'Sua conta foi bloqueada',
    preheader: 'O acesso à sua conta está suspenso.',
    titulo: 'Conta bloqueada',
    corpo: [
      'Sua conta foi bloqueada depois de tentativas de acesso que falharam.',
      'Fale com a administração da empresa para pedir a liberação.',
    ],
    cta: { rotulo: 'Entrar na plataforma', caminho: '/login' },
    estado: 'erro',
    palavraDoEstado: 'Erro',
  },
  'recuperacao-de-senha': {
    assunto: 'Redefinição de senha',
    preheader: 'Você pediu para redefinir a sua senha.',
    titulo: 'Redefinir a senha',
    corpo: [
      'Você pediu para redefinir a senha da sua conta.',
      'O botão abaixo abre a página de redefinição. O link vale uma única vez.',
      'Se você não pediu isso, ignore este email — sua senha continua a mesma.',
    ],
    cta: { rotulo: 'Redefinir minha senha', usaLinkSecreto: true },
  },
  convite: {
    assunto: 'Você recebeu um convite',
    preheader: 'Alguém convidou você para entrar na empresa.',
    titulo: 'Convite para entrar',
    corpo: [
      'Olá, {nome}. Você recebeu um convite para entrar na empresa {empresa}.',
      'O botão abaixo aceita o convite. Se você não esperava isso, ignore este email.',
    ],
    cta: { rotulo: 'Aceitar convite', usaLinkSecreto: true },
  },
};

/** O nome do produto, no wordmark de texto (não há logo no repo). */
const PRODUTO = 'Projeto Base';

/**
 * Troca os marcadores `{nome}` e `{empresa}` pelos dados do contexto.
 *
 * ⚠️ O que NÃO tem valor é omitido, e não virado `undefined` no corpo
 * do email: a pessoa lê o texto, e `undefined` no email é defeito
 * visível.
 */
function preenche(texto: string, contexto: ContextoEmail): string {
  return texto
    .replace(/\{nome\}/g, contexto.nome?.trim() || 'tudo bem')
    .replace(/\{empresa\}/g, contexto.empresa?.trim() || 'a empresa');
}

/** Junta a URL base com o caminho, sem barra duplicada. */
function url(base: string, caminho: string): string {
  return `${base.replace(/\/+$/, '')}${caminho.startsWith('/') ? caminho : `/${caminho}`}`;
}

/**
 * O destino do CTA.
 *
 * ⚠️ O `linkSecreto` tem precedência: é o link que carrega o token, e
 * a página do app não serviria para nada.
 */
function destinoDoCta(cta: CtaDoTemplate, contexto: ContextoEmail): string {
  if (cta.usaLinkSecreto && contexto.linkSecreto) {
    // O reset e o convite gravam o link RELATIVO na outbox; um href relativo
    // não abre nada no cliente de email.
    return /^https?:\/\//i.test(contexto.linkSecreto)
      ? contexto.linkSecreto
      : url(contexto.urlBase, contexto.linkSecreto);
  }
  return url(contexto.urlBase, cta.caminho ?? '/');
}

/** O email renderizado — as duas partes que o cliente escolhe. */
export interface EmailRenderizado {
  /** O assunto — SEM quebra de linha (o `from`/`to` são do ambiente). */
  readonly assunto: string;
  /** O corpo HTML. */
  readonly html: string;
  /** O corpo `text/plain` do MESMO email. */
  readonly texto: string;
}

/**
 * Renderiza um template.
 *
 * ⚠️ Nome desconhecido é ERRO (não um email vazio): um template faltando
 * é defeito de código, e um email sem corpo é pior que um email atrasado.
 */
export function renderizaEmail(nome: NomeTemplate, contexto: ContextoEmail): EmailRenderizado {
  const template = TEMPLATES[nome];
  if (template === undefined) {
    throw new Error(`template de email desconhecido: ${nome}`);
  }

  // ⚠️ O spread condicional (e não `estado: template.estado`) é o que
  // satisfaz o `exactOptionalPropertyTypes`: a chave SÓ existe quando há
  // estado, e não quando o valor é `undefined`.
  const partes: PartesDoEmail = {
    preheader: preenche(template.preheader, contexto),
    titulo: preenche(template.titulo, contexto),
    corpo: template.corpo.map((paragrafo) => preenche(paragrafo, contexto)),
    cta: { rotulo: template.cta.rotulo, destino: destinoDoCta(template.cta, contexto) },
    descadastro: url(contexto.urlBase, contexto.caminhoDoDescadastro ?? '/descadastro'),
    produto: PRODUTO,
    ...(template.estado !== undefined ? { estado: template.estado } : {}),
    ...(template.palavraDoEstado !== undefined
      ? { palavraDoEstado: template.palavraDoEstado }
      : {}),
  };

  return {
    assunto: template.assunto,
    html: renderizaHtml(partes),
    texto: renderizaTexto(partes),
  };
}
