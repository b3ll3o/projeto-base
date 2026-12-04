# System design — o custo por empresa

> Arquivo **irmão** de [`docs/system-design/dados.md`](./dados.md) — o desenho
> canônico do modelo de dados. Ele existe porque o canônico passou do teto de
> 300 linhas (a convenção
> [`tamanho-e-revisao.md`](../../.agents/specs/conventions/tamanho-e-revisao.md)
> manda **dividir**, nunca encurtar).
>
> **Voltar ao desenho canônico:** [`docs/system-design/dados.md`](./dados.md) —
> o ERD, o escopo de empresa, a consistência e a auditoria moram lá.

## §8. O custo por empresa

O que cresce com o número de empresas:

| Recurso | Cresce com | Por quê |
|---|---|---|
| Linhas em `tenant_memberships` | **empresas × contas** | é a tabela que liga os dois |
| Custo do `EXISTS` da policy de `users` | **empresas** | o `EXISTS` varre `tenant_memberships` por linha avaliada — **é a policy mais cara do banco** |
| Índice parcial de `profiles.slug` | empresas | dois índices: um global (`tenant_id IS NULL`), um por empresa |
| I/O do banco | **empresas** | o Postgres é **um** banco, **uma** migration, **uma** operação |
| Custo de memória da aplicação | **não** | api e web são stateless |

**O que NÃO cresce:** número de migrations, de serviços, de instâncias. É o
preço da decisão "schema único + `tenant_id`" — e o
[ADR-0004](../adr/0004-tenancy-multi-empresa.md) registra a alternativa
rejeitada (schema-per-tenant / db-per-tenant) e o que ela custaria.

---

---

## Ver Também

- [`./dados.md`](./dados.md) — o desenho canônico do modelo de dados.
- [`./operacao.md`](./operacao.md) — escala e o que acontece sob carga.
- [`../adr/0004-tenancy-multi-empresa.md`](../adr/0004-tenancy-multi-empresa.md) — a alternativa rejeitada (schema-per-tenant).
