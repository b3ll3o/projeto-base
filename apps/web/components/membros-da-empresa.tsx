// apps/web/components/membros-da-empresa.tsx
//
// pt-BR: os membros de UMA empresa, em card, com pesquisa por nome e perfil e
// revelação em lotes ao rolar.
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

  const termo = normalizar(busca);
  const filtrados =
    termo === ''
      ? membros
      : membros.filter(
          (m) =>
            normalizar(m.nome).includes(termo) ||
            (m.perfil !== null && normalizar(m.perfil).includes(termo)),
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
          rotulo="Pesquisar por nome ou perfil"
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
              <Card titulo={membro.nome}>
                {/* ⚠️ `wrap-anywhere`: o e-mail é uma palavra só e estoura a
                    grade a 320px (o mesmo motivo do card de `/users`). */}
                <div className="wrap-anywhere text-xs text-muted-foreground">{membro.email}</div>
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
        <p aria-live="polite" className="mt-4 text-sm text-muted-foreground">
          Mostrando {Math.min(visiveis, filtrados.length)} de {filtrados.length}{' '}
          {filtrados.length === 1 ? 'membro' : 'membros'}
        </p>
      ) : null}

      {/* A sentinela do scroll infinito: quando ela entra na tela, o lote
          seguinte é revelado. */}
      <div ref={sentinela} aria-hidden="true" />
    </>
  );
}
