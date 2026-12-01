import type * as React from 'react';
import NextLink from 'next/link';

/**
 * O card do app — a superfície clicável que mostra UM item de uma lista.
 *
 * pt-BR: o card existe em quatro telas (`/admin/profiles` com perfis e com
 * pessoas, `/users/[id]` com as empresas e `/users` com as pessoas) e a
 * SUPERFÍCIE era escrita à mão em cada uma. O que se repete não é só a
 * classe: é a DECISÃO de que a superfície é o alvo.
 *
 * ⚠️ **A SUPERFÍCIE É O ALVO, e não o item da lista.** Com o `p-4` no
 * `<li>` e o link dentro dele, a faixa de 16px em volta do texto era zona
 * morta (não abria nada no toque) e o anel de foco desenhava um retângulo
 * solto da superfície. Aqui o link É a superfície.
 *
 * ⚠️ **O CARD TEM ALTURA CHEIA** (`h-full`). Sem ela, a borda inferior da
 * linha do grid fica serrilhada quando os nomes têm alturas diferentes.
 *
 * ⚠️ **O CONTEÚDO SECUNDÁRIO É DO CHAMADOR.** O nome (o título) é dono
 * desta primitiva; o identificador (slug, e-mail), o vínculo e os metadados
 * são dados de cada tela e cada um tem a sua tinta e o seu `aria-hidden`.
 * O que muda entre as telas é o que o card DIZ — não como ele é pintado.
 *
 * ⚠️ **`hover:bg-muted` SÓ NO LINK.** A variante sem `href` é texto (uma
 * linha da listagem que não é clicável), e o realce de hover nela seria uma
 * pista falsa.
 *
 * ⚠️ **O CARD ABERTO (`atual`) TEM ESTADO VISUAL, e não só para a
 * tecnologia assistiva.** Sem o `bg-muted` de quem está aberto, a pessoa que
 * enxerga não distingue o card aberto dos outros ao percorrer a lista — o
 * `aria-current` announce, e o olho não vê. A tinta é a MESMA do hover (a
 * superfície em foco), e o `hover` some no card aberto: realçar o que já está
 * realçado não diz nada.
 *
 * ⚠️ **O CHAMADOR DÁ O `min-w-0` DO ITEM.** O `h-full` só produz borda
 * reta porque o card é o filho de um item de grid esticado, e a grade não
 * estoura porque o `<li>` tem `min-w-0`. As DUAS condições são do chamador —
 * e as DUAS valem nos chamadores de GRADE (o `<ul>` de `/users` é `space-y-2`,
 * e ali o `min-w-0` não é preciso).
 *
 * ⚠️ **A `Card` NÃO ACEITA `className`.** As outras primitivas aceitam (o
 * `className` do chamador é ADICIONAL, nunca substituto); aqui a
 * SUPERFÍCIE é do dono — quem chama troca o CONTEÚDO (o slug, o e-mail, o
 * vínculo), não a tinta da superfície.
 */
export function Card({
  titulo,
  href,
  children,
  atual,
}: {
  /** O nome do item — o título do card. */
  titulo: string;
  /** Com `href`, o card é um link (a superfície é o alvo). */
  href?: string | undefined;
  /** O conteúdo abaixo do título: identificador, vínculo, metadados. */
  children?: React.ReactNode;
  /**
   * Marca o card como o item ABERTO (`aria-current="page"` + fundo `bg-muted`).
   *
   * ⚠️ SEM `href` O MARCADOR É IGNORADO: a variante sem link é texto, e um
   * `aria-current` nela não tem a quem se ligar.
   */
  atual?: boolean | undefined;
}) {
  const base = 'block h-full rounded-md bg-surface p-4';
  const conteudo = (
    <>
      {/* ⚠️ `wrap-anywhere` (e não `break-words`): o `break-word` NÃO
          reduz a contribuição min-content, e o nome do item pode ser UMA
          palavra longa — o card estouraria a grade a 320px (o mesmo motivo do
          e-mail do card da pessoa, MEDIDO no F20). */}
      <div className="wrap-anywhere font-medium text-foreground">{titulo}</div>
      {children}
    </>
  );

  if (href !== undefined) {
    return (
      <NextLink
        href={href}
        // ⚠️ `page` (e não `true`): o link do card ABERTO aponta exatamente
        // para a URL que está aberta — é a PÁGINA atual dentro do conjunto, e
        // é o que o leitor de tela anuncia ("current page") em vez do
        // genérico "current".
        aria-current={atual === true ? 'page' : undefined}
        className={`foco ${base} ${atual === true ? 'bg-muted' : 'hover:bg-muted'}`}
      >
        {conteudo}
      </NextLink>
    );
  }
  return <div className={base}>{conteudo}</div>;
}
