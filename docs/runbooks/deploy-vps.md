# Runbook de deploy na VPS — do push em `main` à aplicação no ar

> Parte do [runbook canônico](../como-rodar.md). Índices:
> [Ambiente 1 (dev local pnpm nativo) →](../como-rodar.md#1-ambiente-1--dev-local-pnpm-nativo)
> · [Ambientes 2 e 3 (Docker) →](./docker.md)
> · [Ambiente 6 (CI) →](./e2e-e-ci.md)

Ambiente **8** — a VPS que serve a aplicação. Um push na branch `main` vira um
deploy: o GitHub Actions abre um SSH na VPS e o script de deploy reconstrói as
imagens de produção.

Legenda: **✅ medido** = executado, com saída observada · **📖 lido do código** =
derivado do YAML/script, não executado.

---

## §1. O caminho do push ao deploy ✅ medido 2026-11-30

```
push em main  →  .github/workflows/deploy.yml  →  SSH na VPS  →  git fetch + build + up -d
```

O workflow (`.github/workflows/deploy.yml`) não usa **nenhuma** action de
terceiro — só `run:`. O repo é público, e uma action de terceiro é código de
fora que roda com os segredos do job.

### §1.1 Os quatro secrets

| Secret | O que é |
|---|---|
| `VPS_SSH_KEY` | a chave privada ed25519 da conta `deployer` na VPS |
| `VPS_KNOWN_HOSTS` | a chave pública do **host** da VPS (`/etc/ssh/ssh_host_ed25519_key.pub`) |
| `VPS_HOST` | `187.77.204.108` |
| `VPS_USER` | `deployer` |

`StrictHostKeyChecking=yes` **fica ligado**: sem ele, o job aceitaria qualquer
host que respondesse no lugar da VPS. `VPS_KNOWN_HOSTS` é uma chave pública —
o segredo é a *verificação*, não o material.

### §1.2 A chave é de uso único

A chave de CI **não é** a chave pessoal do root. É uma chave dedicada, com
`command="/usr/local/bin/deploy-projeto-base"` no `authorized_keys`:

```
command="/usr/local/bin/deploy-projeto-base",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA... ci-deploy-projeto-base
```

O `command="..."` faz o SSH **ignorar** o que vier depois do host e rodar o
script. Se a chave vazar, o atacante consegue no máximo pedir um deploy de
`main` — não ganha shell na VPS, não pode abrir porta, não pode tunelar.

### §1.3 O script de deploy

`/usr/local/bin/deploy-projeto-base`, na VPS:

1. `git fetch origin main` e resolve o SHA alvo (o que veio em
   `SSH_ORIGINAL_COMMAND`; sem ele, `origin/main`).
2. `git checkout --detach <sha>` + `git reset --hard`.
3. `docker compose build api web` — **as duas imagens de produção**.
4. `docker compose up -d --remove-orphans`.
5. Aguarda o health de api e web (`/api/v1/health` e `/api/health`). Deploy
   "verde" com o app no ar é o que o job mede; sem a espera, o job reportaria
   sucesso com a stack ainda subindo.

### §1.4 O `--env-file .env.production` é obrigatório

O script chama `docker compose --env-file .env.production`. **Sem ele, a
stack não sobe** — e a causa não é óbvia:

> O `docker-compose.yml` declara `ALLOWED_ORIGINS: ${ALLOWED_ORIGINS:-http://localhost:3001}`
> no bloco `environment:` do serviço `api`. A interpolação do Compose roda
> **antes** do `env_file` ler o arquivo — e `environment:` tem precedência
> sobre `env_file`. Sem o `--env-file`, o container recebia o **default de dev**
> e o bootstrap da API **recusava a subida**:
>
> ```
> Bootstrap falhou: Error: ALLOWED_ORIGINS contém apenas o default de dev
> (http://localhost:3001) em produção.
> ```
>
> É a mesma classe do issue #105 (`DATABASE_URL`), que tirou a chave do bloco
> `environment:` para o `env_file` decidir. O `--env-file` é o contorno
> equivalente, e ele **também** faz a interpolação do `POSTGRES_USER` e do
> `POSTGRES_DB` vir do arquivo de produção.

### §1.5 A stack escuta no loopback

O `docker-compose.yml` do repo publica `3000:3000` e `3001:3001` em `0.0.0.0`.
Na VPS, o override `/etc/projeto-base/docker-compose.vps.yml` move as duas
portas para o loopback (`8080` e `8081`):

```yaml
services:
  api:
    ports: !override ['127.0.0.1:8080:3000']
  web:
    ports: !override ['127.0.0.1:8081:3001']
```

O motivo: o vhost do apex (`andreazzi.tech`) já usa `3000`/`3001` — as portas
publicadas pelo compose do repo sequestrariam o domínio. O nginx da VPS é o
único que fala com a stack.

### §1.6 O que o nginx serve

`/etc/nginx/sites-available/base.andreazzi.tech` (linkado em `sites-enabled/`)
faz proxy de `base.andreazzi.tech` para `127.0.0.1:8081` — o **web**. A API
não é exposta: o browser só fala com o web, e o web chama a API **server-side**,
dentro da rede do compose (`API_BASE_URL=http://api:3000/api/v1`).

---

## §2. O que falta para o domínio funcionar ✅ medido 2026-11-30

O **TLS** do subdomínio depende do DNS, e o DNS do domínio é da Hostinger
(`ns nebula/aurora.dns-parking.com`). Sem registro, o subdomínio não resolve
e o ACME HTTP-01 não tem para onde falar.

### §2.1 O passo manual

Criar o registro **A** na zona da Hostinger:

| Nome | Tipo | Valor |
|---|---|---|
| `base` | A | `187.77.204.108` |

Sem esse registro, `base.andreazzi.tech` não resolve e o vhost não é
alcançável — o `curl` com `Host:` manual funciona, o nome não.

### §2.2 Emitir o certificado, depois do registro

```bash
# na VPS, depois do registro A propagar
certbot --nginx -d base.andreazzi.tech
nginx -t && systemctl reload nginx
```

O `certbot` reescreve o vhost: acrescenta o `listen 443 ssl`, o
`ssl_certificate`, e o redirect do `80` para o `443`.

### §2.3 Conferir o resultado

```bash
curl -sI https://base.andreazzi.tech/login | head -1   # 200
curl -s  https://base.andreazzi.tech/api/health        # {"status":"ok",...}
```

---

## §3. Diagnóstico

| Sintoma | Causa | O que fazer |
|---|---|---|
| Job verde, app fora do ar | o health do container delay — o job mede o health **de dentro** do container | `docker logs projeto-base-api --tail 40` |
| `Bootstrap falhou: ALLOWED_ORIGINS` | o compose rodou **sem** `--env-file` | ver §1.4 |
| `Permission denied (publickey)` | a chave do secret não é a de `ci-deploy-projeto-base` | `ssh-keygen -lf ~/.ssh/ci_deploy_vps.pub` e compare com o `authorized_keys` |
| `Host key verification failed` | o host da VPS foi recriado e a chave mudou | `gh secret set VPS_KNOWN_HOSTS --repo <repo>` com a chave nova |
| `deploy: commit <sha> nao encontrado` | o SHA não está no `origin` baixado | o workflow passa `github.sha` do push — se a branch foi reescrita, o SHA sumiu |

---

## §4. O estado da VPS

O que o deploy espera encontrar na máquina, e quem configura:

| Caminho | Papel | Dono |
|---|---|---|
| `/srv/projeto-base` | clone do repo, na branch de deploy | o script de deploy (`git fetch`) |
| `/srv/projeto-base/.env.production` | os 17 segredos e URLs da produção | **fora do repo** — `chmod 600`, `deployer:deployer` |
| `/etc/projeto-base/docker-compose.vps.yml` | override de portas (loopback) | VPS |
| `/etc/projeto-base/nginx-base.andreazzi.tech.conf` | vhost do subdomínio | VPS (nginx) |
| `/usr/local/bin/deploy-projeto-base` | o script que o `command=` chama | VPS |
| `/home/deployer/.ssh/authorized_keys` | a chave de CI, com `command=` | VPS |

O `.env.production` **nunca** é versionado: o `.gitignore` da raiz fecha a
classe (`.env.*`, com exceção dos dois `*.example`). O `git reset --hard` do
deploy não o apaga — o arquivo é ignorado, não rastreado.

### §4.1 Os segredos que o `.env.production` precisa

As 17 chaves do template (`.env.production.example`) — as que **não** podem
ficar com o valor do exemplo:

| Chave | Como gerar |
|---|---|
| `POSTGRES_PASSWORD` e a senha dentro de `DIRECT_DATABASE_URL` | `openssl rand -hex 32` — **URI-safe**: o `/` do `base64` encerraria a URI |
| `DATABASE_URL` (papel `app_runtime`) e `SYSTEM_DATABASE_URL` (papel `app_system`) | `openssl rand -hex 32` cada |
| `JWT_SECRET` | `openssl rand -base64 48` |
| `GF_SECURITY_ADMIN_PASSWORD` | `openssl rand -base64 18` |

A senha do papel `app_runtime` **não** é a do dono: `migrate deploy` e o
`prepara-papeis.sh` (no entrypoint da imagem) aplicam a senha do arquivo no
papel criado pela migration.

---

## §5. Ver Também

- [`docs/como-rodar.md`](../como-rodar.md) — o runbook canônico (o mapa dos
  ambientes, as variáveis e os scripts).
- [`docs/runbooks/docker.md`](./docker.md) — a stack completa em Docker, local.
- [`docs/runbooks/e2e-e-ci.md`](./e2e-e-ci.md) — o CI que roda antes do deploy.
