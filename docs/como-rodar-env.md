# Como rodar — as chaves que o código lê e que não estão em nenhum exemplo

> Arquivo **irmão** de [`docs/como-rodar.md`](./como-rodar.md) — o mapa canônico
> do runbook. Ele existe porque o canônico passou do teto de 300 linhas
> (a convenção [`tamanho-e-revisao.md`](../.agents/specs/conventions/tamanho-e-revisao.md)
> manda **dividir**, nunca encurtar).
>
> **Voltar ao mapa:** [`docs/como-rodar.md`](./como-rodar.md) — a tabela de
> variáveis (§2) e os comandos canônicos (§3) moram lá, e é o que o gate
> [`check-runbook-drift`](../.tooling/scripts/ci/check-runbook-drift.ts) mede.

## §2.1 Chaves lidas pelo código que não estão em nenhum `.env.example`

Três chaves são lidas pelo código e **não** aparecem em nenhum `.env.example` do repo.
Por isso não estão na tabela: o gate `check-runbook-drift` casa a 1ª coluna com as
chaves dos `.env.example`, e uma chave só do código reprovaria o gate.

- `THROTTLE_TTL_MS` — `apps/api/src/app.module.ts:26-31`; default **60000 ms**. No
  `.env.production.example` está **comentada** (`# THROTTLE_TTL_MS=60000`).
- `THROTTLE_LIMIT` — mesma linha; default **100** req/min por IP. Comentada no example.
- `OPENAPI_OUTPUT_PATH` — `apps/api/scripts/export-openapi.ts:81`; caminho alternativo do
  `openapi:export`. Lida pelo **script**, não pela API em execução.

---
