// apps/web/components/membros-da-empresa.tsx
//
// pt-BR: os membros de UMA empresa, em card, com pesquisa por nome, e-mail,
// papel ou perfil e revelação em lotes ao rolar.
//
// ⚠️ O `vinculo` (o rótulo `papel · perfil`) vem PRONTO de quem chama: o dono
// dele é `lib/tenancy.ts`, que importa `next/headers` — e um Client Component
// que o importasse quebraria o build. A tela monta o rótulo no servidor.
//
// shortcut: a pesquisa e os lotes rodam sobre a lista que a página já trouxe
// (o inventário inteiro, ver `lib/tenancy.ts`); não há página por cursor na
// API. Quando a base passar de ~1.000 pessoas, trocar por um endpoint paginado.

'use client';

import { useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Campo } from '@/components/ui/campo';
import type { MembroDaEmpresaDto } from '@projeto/shared-types';

/** O membro como o card mostra: o DTO da API mais o rótulo do vínculo. */
export type MembroDoCard = MembroDaEmpresaDto & { vinculo: string };

/** Quantos cards a tela revela por vez. */
const LOTE = 12;

/** Sem acento e sem caixa: `joao` acha `João`, e `Gerente` acha `gerente`. */
function normalizar(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function MembrosDaEmpresa({
  membros,
  nomeDaEmpresa,
}: {
  membros: MembroDoCard[];
  /** O nome da empresa — é o que NOMEIA a lista para quem usa leitor de tela. */
  nomeDaEmpresa: string;
}) {
  const [busca, setBusca] = useState('');
  const [visiveis, setVisiveis] = useState(LOTE);
  const sentinela = useRef<HTMLDivElement>(null);

  // ⚠️ A busca casa o que o CARD MOSTRA: o nome, o e-mail e o `vinculo`
  // (que carrega o papel e o slug do perfil). Sem o `vinculo`, digitar
  // `membro` — a palavra que está em todo card — não achava ninguém.
  // ⚠️ Os RÓTULOS (`papel:`, `perfil:`) saem antes de comparar: sem isso,
  // digitar `perfil` trazia a lista inteira, e o rótulo não é conteúdo.
  // O `sem perfil` vira `sem` dos DOIS lados: é o texto de quem não tem
  // perfil, e ele não pode casar com quem digita `perfil` para achar um.
  const semRotulo = (vinculo: string) =>
    vinculo.replace(/papel: |perfil: /g, '').replace(/sem perfil/g, 'sem');
  const termo = semRotulo(normalizar(busca));
  const filtrados =
    termo === ''
      ? membros
      : membros.filter(
          (m) =>
            normalizar(m.nome).includes(termo) ||
            normalizar(m.email).includes(termo) ||
            normalizar(semRotulo(m.vinculo)).includes(termo),
        );

  useEffect(() => {
    const alvo = sentinela.current;
    if (alvo === null || visiveis >= filtrados.length) return;
    const observador = new IntersectionObserver((entradas) => {
      if (entradas.some((entrada) => entrada.isIntersecting)) {
        setVisiveis((atual) => atual + LOTE);
      }
    });
    observador.observe(alvo);
    return () => observador.disconnect();
  }, [visiveis, filtrados.length]);

  return (
    <>
      <div className="mt-6">
        <Campo
          id="pesquisa-de-membros"
          rotulo="Pesquisar por nome, e-mail, papel ou perfil"
          type="search"
          value={busca}
          onChange={(evento) => {
            setBusca(evento.target.value);
            // pt-BR: a lista volta ao primeiro lote — senão uma pesquisa
            // depois de rolar muito deixaria buracos no começo do resultado.
            setVisiveis(LOTE);
          }}
        />
      </div>

      {filtrados.length === 0 ? (
        <p role="status" className="mt-6 text-sm text-muted-foreground">
          Nenhum membro encontrado para a pesquisa.
        </p>
      ) : (
        <ul aria-label={`Membros de ${nomeDaEmpresa}`} className="mt-6 grid gap-3 sm:grid-cols-2">
          {filtrados.slice(0, visiveis).map((membro) => (
            <li key={membro.id} className="min-w-0">
              {/* O card ABRE a pessoa: `/empresa/[id]` é do administrador do
                  sistema, e o detalhe da pessoa é dele também. */}
              <Card titulo={membro.nome} href={`/users/${membro.id}`}>
                {/* ⚠️ `wrap-anywhere`: o e-mail é uma palavra só e estoura a
                    grade a 320px (o mesmo motivo do card de `/users`).
                    ⚠️ `aria-hidden`: dentro do link ele entrava no nome
                    acessível do card ("Ana ana@x.dev papel: …"), e o leitor de
                    tela anunciava o identificador como parte do destino — o
                    mesmo tratamento do slug em `/users/[id]`. O dado continua
                    VISÍVEL; ele só para de ser lido. */}
                <div aria-hidden="true" className="wrap-anywhere text-xs text-muted-foreground">
                  {membro.email}
                </div>
                {/* ⚠️ `wrap-anywhere` também aqui: o vínculo carrega o SLUG do
                    perfil, que pode ser uma palavra de 40 caracteres. */}
                <div className="mt-2 wrap-anywhere text-xs text-muted-foreground">
                  {membro.vinculo}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {filtrados.length > 0 ? (
        // pt-BR: a contagem é o que diz a quem NÃO rola que a lista continua —
        // sem ela, o leitor de tela anuncia "lista, 12 itens" e nada mais.
        //
        // ⚠️ Só o TOTAL é região viva: o "Mostrando N de" muda a cada lote
        // revelado, e anunciado a cada rolagem ele entrava no meio da leitura
        // da lista. O total é o que a pesquisa muda — e é o que se anuncia.
        <p className="mt-4 text-sm text-muted-foreground">
          Mostrando {Math.min(visiveis, filtrados.length)} de{' '}
          <span aria-live="polite">
            {filtrados.length} {filtrados.length === 1 ? 'membro' : 'membros'}
          </span>
        </p>
      ) : null}

      {/* A sentinela do scroll infinito: quando ela entra na tela, o lote
          seguinte é revelado. */}
      <div ref={sentinela} aria-hidden="true" />

      {/* O MESMO lote por um caminho que o teclado alcança: a sentinela não
          é focalizável, e sem este botão quem navega por Tab nunca chega ao
          13º membro. ⚠️ Ele fica montado no fim da lista, com
          `aria-disabled` em vez de `disabled`/desmontado: os dois fariam o
          foco cair no `body` de quem acabou de usá-lo. */}
      {filtrados.length > 0 ? (
        <button
          type="button"
          className="mt-4 text-sm underline foco"
          aria-disabled={visiveis >= filtrados.length}
          onClick={() => {
            if (visiveis < filtrados.length) setVisiveis((atual) => atual + LOTE);
          }}
        >
          Mostrar mais
        </button>
      ) : null}
    </>
  );
}
