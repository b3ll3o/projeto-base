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

O Passo 4 da skill extrai o padrão **daqui** (dono único do regex) e aborta
se a extração vier vazia — `grep -qE ""` casa **qualquer** linha e reprovaria
toda nota:

```bash
PADRAO=$(sed -n "s/^PADRAO='\(.*\)'$/\1/p" \
  .agents/skills/obsidian-vault/references/padrao-de-secret.md)
[ -n "$PADRAO" ] || { echo "PADRAO vazio — não mova" >&2; rm -f "$NOTA"; exit 1; }
```

E o `grep` precisa do **código de saída**, não só do resultado booleano:
`grep -qE` devolve **0** (achou), **1** (não achou) e **2** (erro — regex
inválida, arquivo ilegível). Um `if grep ...; then` trata o 2 como "não
achou" e o `mv` roda sem checagem. MEDIDO 2026-12-03: `grep -qE "$PADRAO"`
num arquivo sem permissão de leitura devolve **2**.

```bash
grep -qE "$PADRAO" "$NOTA"; rc=$?
case "$rc" in
  0) echo "SEGREDO na nota — não mova" >&2; rm -f "$NOTA"; exit 1 ;;
  1) : ;;                    # limpo: pode mover
  *) echo "ERRO na checagem (grep exit $rc) — não mova" >&2; rm -f "$NOTA"; exit 1 ;;
esac
```

⚠️ **`grep -q`, nunca `grep -n`.** O `-n` imprime a **linha** que casou — e
essa linha é a que tem o token, no stdout do agent. O `-q` diz apenas "achei"
ou "não achei". MEDIDO 2026-12-02: `grep -nE 'sk-[A-Za-z0-9_-]{20,}'` num
arquivo com `ANTHROPIC_AUTH_TOKEN=sk-ant-supersecreto-abc123` imprime
`1:ANTHROPIC_AUTH_TOKEN=sk-ant-supersecreto-abc123`; o `-q` devolve exit 0
sem imprimir nada.

## Por que cada parte

O padrão tem **10 alternativas de token** (a tabela lista as 10), mais o
prefixo `(^|[^A-Za-z0-9_-])` (o bloco ⚠️ do falso-positivo, adiante), que não
é um formato e sim um delimitador.

| Parte | O que pega | Por que |
|---|---|---|
| `sk-` | token com prefixo `sk-` (OpenAI, Anthropic) | o `ghp_` sozinho não pega |
| `github_pat_` | PAT fine-grained do GitHub | o formato **novo** — o `ghp_` sozinho não pega |
| `gh[pousr]_` | `ghp_` `gho_` `ghu_` `ghs_` `ghr_` (GitHub) | o `ghp_` sozinho não pega o `gho_` do OAuth |
| `glpat-` | GitLab | e o GitHub e o GitLab publicam tokens com o mesmo nome |
| `AKIA` | chave longa da AWS | o par `AKIA`/`ASIA` cobre as duas |
| `ASIA` | credencial temporária da AWS (STS) | o `AKIA` sozinho não pega a temporária |
| `xox[baprs]-` | Slack (`xoxb-` `xoxa-` `xoxp-` `xoxr-` `xoxs-`) | o `sk-` não casa com `xoxb-` |
| `AIza` | chave de API do Google | e o `sk-` não casa com ela |
| `eyJ...\....\....` | JWT | o formato do token web |
| `-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----` | chave privada (RSA, EC, OpenSSH, PGP) | o `-----BEGIN` genérico pega o PGP, que o `PRIVATE KEY` sozinho não pega |

⚠️ **O `(^|[^A-Za-z0-9_-])` na frente é o que impede o FALSO-POSITIVO.**
Sem ele, `sk-` casa **dentro** de `ta**sk-**manager` — e uma nota legítima
sobre "task orchestration" é apagada pela checagem. Com ele, o `sk-` só
casa como token inteiro.

## O que ele pega — medido

MEDIDO 2026-12-03: o padrão casa **20 de 20** tokens de um corpus de 20 —
`sk-`, `github_pat_`, os 5 `gh[pousr]_`, `glpat-`, `AKIA`, `ASIA`, os 5
`xox[baprs]-`, `AIza`, 3 `-----BEGIN … PRIVATE KEY` e 1 JWT — e **zero**
falsos-positivos nas linhas de controle (`task-manager`, `risk-assessment`,
path de vault). Comando de conferência (rode na raiz do repo):

```bash
PADRAO=$(sed -n "s/^PADRAO='\(.*\)'$/\1/p" \
  .agents/skills/obsidian-vault/references/padrao-de-secret.md)
CORPUS=$(mktemp)
for t in "sk-ant-abcdefghijklmnopqrst" \
  "github_pat_11ABCDEFG0abcdefghijklmnopqrstuvwxyz1" \
  "ghp_1234567890abcdefghijklmnopqrstuvwx" "gho_1234567890abcdefghijklmnopqrstuvwx" \
  "ghu_1234567890abcdefghijklmnopqrstuvwx" "ghs_1234567890abcdefghijklmnopqrstuvwx" \
  "ghr_1234567890abcdefghijklmnopqrstuvwx" "glpat-1234567890abcdefghij" \
  "AKIA1234567890ABCDEF" "ASIA1234567890ABCDEF" \
  "xoxb-1234567890-abcdefghij" "xoxa-1234567890-abcdefghij" "xoxp-1234567890-abcdefghij" \
  "xoxr-1234567890-abcdefghij" "xoxs-1234567890-abcdefghij" \
  "AIzaSyA1234567890abcdefghijklmnopqrstuv" \
  "-----BEGIN RSA PRIVATE KEY-----" "-----BEGIN OPENSSH PRIVATE KEY-----" \
  "-----BEGIN PGP PRIVATE KEY BLOCK-----" \
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N"; do
  echo "$t" >> "$CORPUS"
done
grep -cE "$PADRAO" "$CORPUS"   # → 20
# controle: linhas que NÃO são token
printf 'task-manager\nrisk-assessment\n1 Projetos/projeto-base\n' \
  | grep -cE "$PADRAO"            # → 0
rm -f "$CORPUS"
```

## O que ele NÃO pega

Cinco tokens de formato **não** coberto: `sk_live_` e `sk_test_` (Stripe),
`shpat_` (Shopify), `hf_` (Hugging Face) e `gsk_` (Groq). O padrão casa
`sk-` com **hífen** — o `sk_` com sublinhado **não** casa. Comando:

```bash
for t in sk_live_1234567890abcdefghijkl sk_test_1234567890abcdefghijkl \
  shpat_1234567890abcdefghijklmnop hf_abcdefghijklmnopqrstuvwxyzABCDEFGHIJK \
  gsk_1234567890abcdefghijklmnopqrstuvwx; do
  printf '%s\n' "$t" | grep -qE "$PADRAO" && echo "pega: ${t:0:8}" || echo "nao pega: ${t:0:8}"
done
```

Isso não é defeito do padrão: é o **piso** declarado logo abaixo. A regra
que fecha esse buraco é "nunca cole o valor".

## O limite declarado

Este padrão é um **piso**, não um detector completo. Ele pega o formato
**conhecido** de token; um segredo com formato exótico (uma senha de banco
com pontuação, uma chave base64 sem prefixo) **passa**. A regra que fecha
esse buraco é a da skill: **nunca cole o valor** — cole o **nome** do
segredo e o path do dono dele.

E o que **não** entra no vault está na §5 do
[ADR-0013](../../../../docs/adr/0013-segundo-cerebro-no-vault-do-obsidian.md) —
que é a lei; este arquivo é o piso do instrumento.
