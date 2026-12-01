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
 * ⚠️ **O CHAMADOR DÁ O `min-w-0` DO ITEM.** O `h-full` só produz borda
 * reta porque o card é o filho de um item de grid esticado, e a grade não
 * estoura porque o `<li>` tem `min-w-0`. As DUAS condições são do chamador.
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
  /** Marca o card como o item ABERTO (`aria-current="true"`). */
  atual?: boolean | undefined;
}) {
  const base = 'block h-full rounded-md bg-surface p-4';
  const conteudo = (
    <>
      {/* ⚠️ `wrap-anywhere` (e não `break-words`): o `break-word` NÃO
          reduz a contribuição min-content, e o nome do item pode ser UMA
          palavra longa — o card estouraria a grade a 320px (o mesmo motivo do
          e-mail no card da pessoa, MEDIDO no F20). */}
      <div className="wrap-anywhere font-medium text-foreground">{titulo}</div>
      {children}
    </>
  );

  if (href !== undefined) {
    return (
      <NextLink
        href={href}
        aria-current={atual === true ? 'true' : undefined}
        className={`foco ${base} hover:bg-muted`}
      >
        {conteudo}
      </NextLink>
    );
  }
  return <div className={base}>{conteudo}</div>;
}
