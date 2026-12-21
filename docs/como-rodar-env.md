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

Quatro chaves são lidas pelo código e **não** aparecem em nenhum `.env.example` do repo
(`grep -c '^- \`' docs/como-rodar-env.md` → 4).
Por isso não estão na tabela: o gate `check-runbook-drift` casa a 1ª coluna com as
chaves dos `.env.example`, e uma chave só do código reprovaria o gate.

- `THROTTLE_TTL_MS` — `apps/api/src/app.module.ts:88`; default **60000 ms**. No
  `.env.production.example` está **comentada** (`# THROTTLE_TTL_MS=60000`).
- `THROTTLE_LIMIT` — `apps/api/src/app.module.ts:85`; default **100** req/min por
  IP. Comentada no example.
- `OPENAPI_OUTPUT_PATH` — `apps/api/scripts/export-openapi.ts:81`; caminho alternativo do
  `openapi:export`. Lida pelo **script**, não pela API em execução.
- `TESTCONTAINERS_NA_VPS` — `apps/api/test/host-de-producao.ts:23`; escape (`=1`) da
  guarda que recusa subir container de teste no host de produção (#234). Lida
  pelo **harness de teste**, não pela API em execução.

---
