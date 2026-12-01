// apps/web/lib/datas.ts
//
// pt-BR: a DATA de um dado do servidor, na tela — em pt-BR e com o fuso
// DECLARADO.
//
// ⚠️ Por que o fuso é EXPLICITO: a página é um Server Component, e o
// container roda em UTC. Sem `America/Sao_Paulo`, a pessoa de Brasília lê
// 12:30 onde eram 09:30 — e o número está certo, o horário é que mente.
//
// ⚠️ Este arquivo é o DONO da regra. A tela de detalhe do usuário (`/users/[id]`)
// tinha a MESMA formatação escrita à mão; duas cópias divergem com o tempo, e
// a data que aparece na tela é um dado — não um detalhe de layout.

/**
 * Uma data ISO vira data e hora em pt-BR, no fuso de São Paulo.
 *
 * ⚠️ A data INVÁLIDA vira `—` (e não "Invalid Date"): o texto que o runtime
 * devolve é inglês e é ilegível na tela, que é toda pt-BR.
 */
export function quandoDe(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '—';
  return data.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}
