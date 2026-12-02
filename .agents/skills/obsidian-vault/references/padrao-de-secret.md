# O padrão de secret da nota

> **Por que este arquivo existe.** O padrão de secret do Passo 4 da skill
> [`obsidian-vault`](../SKILL.md) é um regex **longo** — e um regex longo
> dentro do `SKILL.md` empurra o arquivo para o teto de 300 linhas. Ele mora
> aqui, e a skill o linka.

## O padrão

```bash
PADRAO='(^|[^A-Za-z0-9_-])(sk-[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})'
```

## Como usar

```bash
if grep -qE "$PADRAO" "$NOTA"; then
  echo "SEGREDO na nota — não mova" >&2; rm -f "$NOTA"; exit 1
fi
```

⚠️ **`grep -q`, nunca `grep -n`.** O `-n` imprime a **linha** que casou — e
essa linha é a que tem o token, no stdout do agent. O `-q` diz apenas "achei"
ou "não achei". MEDIDO 2026-12-02: `grep -nE 'sk-[A-Za-z0-9_-]{20,}'` num
arquivo com `ANTHROPIC_AUTH_TOKEN=sk-ant-supersecreto-abc123` imprime
`1:ANTHROPIC_AUTH_TOKEN=sk-ant-supersecreto-abc123`; o `-q` devolve exit 0
sem imprimir nada.

## Por que cada parte

| Parte | O que pega | Por que |
|---|---|---|
| `github_pat_` | PAT fine-grained do GitHub | o formato **novo** — o `ghp_` sozinho não pega |
| `ASIA` | credencial temporária da AWS (STS) | o `AKIA` sozinho não pega a temporária |
| `glpat-` | GitLab | e o GitHub e o GitLab publicam tokens com o mesmo nome |
| `xox[baprs]-` | Slack | o `sk-` não casa com `xoxb-` |
| `AIza` | chave de API do Google | e o `sk-` não casa com ela |
| `eyJ...\....\....` | JWT | o formato do token web |
| `-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----` | chave privada (RSA, EC, OpenSSH, PGP) | o `-----BEGIN` genérico pega o PGP, que o `PRIVATE KEY` sozinho não pega |

⚠️ **O `(^|[^A-Za-z0-9_-])` na frente é o que impede o FALSO-POSITIVO.**
Sem ele, `sk-` casa **dentro** de `ta**sk-**manager` — e uma nota legítima
sobre "task orchestration" é apagada pela checagem. Com ele, o `sk-` só
casa como token inteiro.

MEDIDO 2026-12-02: o padrão acima pega **10** linhas de token (os 10
formatos acima, com `ghp_` e `ghp_` do GitHub) e **zero** falsos-positivos
em linhas com `task-`, `risk-` e path de vault.

## O limite declarado

Este padrão é um **piso**, não um detector completo. Ele pega o formato
**conhecido** de token; um segredo com formato exótico (uma senha de banco
com pontuação, uma chave base64 sem prefixo) **passa**. A regra que fecha
esse buraco é a da skill: **nunca cole o valor** — cole o **nome** do
segredo e o path do dono dele.

E o que **não** entra no vault está na §5 do
[ADR-0013](../../../../docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md) —
que é a lei; este arquivo é o piso do instrumento.
