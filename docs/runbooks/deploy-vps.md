# Runbook de deploy na VPS — do push em `main` à aplicação no ar

> Parte do [runbook canônico](../como-rodar.md). Índices:
> [Ambiente 1 (dev local pnpm nativo) →](../como-rodar.md#1-ambiente-1--dev-local-pnpm-nativo)
> · [Ambientes 2 e 3 (Docker) →](./docker.md)
> · [Ambiente 6 (CI) →](./e2e-e-ci.md)

Ambiente **8** — a VPS que serve a aplicação. Um push na branch `main` vira um
deploy: o GitHub Actions abre um SSH na VPS e o script de deploy reconstrói as
imagens de produção.

> ⚠️ **Este ambiente é HOMOLOGAÇÃO, não produção.** Não há ambiente de
> produção montado hoje (MEDIDO 2026-11-30, por quem opera). As imagens são as
> de produção (`target: prod`), o `NODE_ENV` é `production` e o TLS é válido —
> mas o **dado** aqui é de homologação, e nada aqui deve ser tratado como
> dado de produção. Quando existir um ambiente de produção, este runbook é
> copiado e a diferença fica declarada no topo do novo.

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
| `VPS_KNOWN_HOSTS` | a chave pública do **host** da VPS, **com o prefixo de host** |
| `VPS_HOST` | o IP da VPS |
| `VPS_USER` | `deployer` |

`StrictHostKeyChecking=yes` **fica ligado**: sem ele, o job aceitaria qualquer
host que respondesse no lugar da VPS. `VPS_KNOWN_HOSTS` é uma chave pública —
o segredo é a *verificação*, não o material.

⚠️ A linha do `known_hosts` **precisa** do prefixo de host
(`<host> ssh-ed25519 AAAA...`). O conteúdo de
`/etc/ssh/ssh_host_ed25519_key.pub` **não** tem prefixo e não casa com nenhum
host — o resultado seria `Host key verification failed` em todo deploy. ✅
MEDIDO 2026-11-30: `ssh-keygen -F <host> -f <arquivo>` devolve `Host not found`
sem o prefixo, e casa com ele.

```bash
gh secret set VPS_KNOWN_HOSTS --repo <repo> < <(echo "<host> $(cat /etc/ssh/ssh_host_ed25519_key.pub)")
```

### §1.2 A chave é de uso único

A chave de CI **não** é a chave pessoal do root. É uma chave dedicada, com
`command="..."` no `authorized_keys`:

```
command="sudo -n /usr/local/bin/deploy-projeto-base \"$SSH_ORIGINAL_COMMAND\"",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA... ci-deploy-projeto-base
```

O `command="..."` faz o SSH **ignorar** o que vier depois do host e rodar o
script. ✅ MEDIDO 2026-11-30: `ssh deployer@vps "id"` devolveu a saída do
deploy — o `id` não foi executado.

⚠️ **O SHA viaja como ARGUMENTO, não por variável de ambiente.** O `sudo` faz
`env_reset` e **descarta** `SSH_ORIGINAL_COMMAND` — ✅ MEDIDO 2026-11-30: o
script via `SSH_ORIGINAL_COMMAND` chegou **vazio**, e o deploy implantava
`origin/main` em vez do SHA pedido, **sem dar erro**. O `$SSH_ORIGINAL_COMMAND`
é expandido pelo shell do `deployer`, ANTES do `sudo`, e chega como argv (`"$1"`).

**O que a chave NÃO dá:** shell, e nem o grupo `docker`. O `deployer` **não**
está no grupo `docker` — acesso ao socket do Docker é root por equivalência, e
um `deployer` no grupo `docker` seria root na VPS com a chave. O `sudoers` dele
permite **uma** linha, sem senha (`deployer ALL=(root) NOPASSWD:
/usr/local/bin/deploy-projeto-base`), e o script é `root:root`, `755` — o
`deployer` o executa, mas não o escreve. O `.env.production` é `root:root`,
`600`: só o script (root) o lê.

### §1.3 O script de deploy

`/usr/local/bin/deploy-projeto-base`, na VPS, `root:root`. Ele valida o SHA que
chegou em `$1` (só hex de 40 passa; o resto aborta com `[deploy] SHA invalido` —
o script **não** executa o que veio no comando), busca o SHA no `origin`, faz
`git checkout --detach` + `git reset --hard`, constrói as **duas imagens de
produção** (`docker compose build api web`), sobe com `up -d --remove-orphans`, e
**aguarda o health** de api e web — deploy "verde" com o app no ar é o que o job
mede; sem a espera, reportaria sucesso com a stack ainda subindo.

✅ MEDIDO 2026-11-30: um SHA de 39 caracteres foi **rejeitado**, e um SHA de 40
válido foi **instalado** — o log mostrou `[deploy] commit: 6a3652cc13dc...`.

### §1.4 O `--env-file` e o override são obrigatórios

```bash
docker compose --env-file .env.production \
  -f docker-compose.yml -f /etc/projeto-base/docker-compose.vps.yml \
  build api web
```

Sem o `--env-file`, a stack não sobe — e a causa não é óbvia:

> O `docker-compose.yml` declara `ALLOWED_ORIGINS: ${ALLOWED_ORIGINS:-http://localhost:3001}`
> no bloco `environment:` do serviço `api`. A interpolação do Compose roda
> **antes** do `env_file` ler o arquivo — e `environment:` tem precedência
> sobre `env_file`. Sem o `--env-file`, o container recebia o default de dev e
> a API recusava a subida (`Bootstrap falhou: … ALLOWED_ORIGINS contém apenas o
> default de dev`). É a mesma classe do issue #105 (`DATABASE_URL`), que tirou a
> chave do bloco `environment:` para o `env_file` decidir.

Sem o `-f` do override, o compose versionado publica `3000:3000` e `3001:3001`
em `0.0.0.0` — a API exposta na internet e em colisão com as portas do vhost do
apex. O override move as duas para o loopback (§1.5) e usa `!override` (Compose
≥ 2.24).

### §1.5 A stack escuta no loopback, atrás do nginx

O override `/etc/projeto-base/docker-compose.vps.yml` move as portas publicadas
para o loopback (`8080` e `8081`):

```yaml
services:
  api:
    ports: !override ['127.0.0.1:8080:3000']
  web:
    ports: !override ['127.0.0.1:8081:3001']
```

O motivo: o vhost do apex (`andreazzi.tech`) já usa `3000`/`3001` — as portas
publicadas pelo compose do repo sequestrariam o domínio. O nginx da VPS é o
único que fala com a stack: o vhost `base.andreazzi.tech` faz proxy para
`127.0.0.1:8081` — o **web**. A API **não** é exposta: o browser só fala com o
web, e o web chama a API **server-side**, dentro da rede do compose
(`API_BASE_URL=http://api:3000/api/v1`).

---

## §2. O domínio — DNS e TLS ✅ medido 2026-11-30

O **TLS** do subdomínio depende do DNS, e o DNS do domínio é da Hostinger
(`ns nebula/aurora.dns-parking.com`). Sem registro, o subdomínio não resolve e o
ACME HTTP-01 não tem para onde falar.

**O que foi feito** ✅ MEDIDO 2026-11-30: o registro **A** de `base` → o IP da VPS
foi criado na zona da Hostinger, e o `certbot --nginx -d base.andreazzi.tech`
emitiu o certificado (válido até 2027-02-28, com renovação automática — o
`certbot renew --dry-run` passou nos dois certificados da máquina).

```bash
certbot --nginx -d base.andreazzi.tech   # o que roda quando o registro A falta
nginx -t && systemctl reload nginx

curl -sI https://base.andreazzi.tech/login | head -1   # conferir: 200
curl -s  https://base.andreazzi.tech/api/health        # {"status":"ok",...}
```

O `certbot` reescreve o vhost: acrescenta o `listen 443 ssl`, o
`ssl_certificate`, e o redirect do `80` para o `443`.

---

## §3. Diagnóstico

| Sintoma | Causa | O que fazer |
|---|---|---|
| Job verde, app fora do ar | o health do container delay — o job mede o health **de dentro** do container | `docker logs projeto-base-api --tail 40` |
| `Bootstrap falhou: ALLOWED_ORIGINS` | o compose rodou **sem** `--env-file` | ver §1.4 |
| `Permission denied (publickey)` | a chave do secret não é a de `ci-deploy-projeto-base` | `ssh-keygen -lf ~/.ssh/ci_deploy_vps.pub` e compare com o `authorized_keys` |
| `Host key verification failed` | a linha do `known_hosts` está sem o prefixo de host, ou o host foi recriado | ver §1.1 |
| `deploy: commit <sha> nao encontrado` | o SHA não está no `origin` baixado | o workflow passa `github.sha` do push — se a branch foi reescrita, o SHA sumiu |
| `sudo: a password is required` | o `sudoers` não tem a linha, ou o script mudou de caminho | `/etc/sudoers.d/deploy-projeto-base` — o caminho tem que bater com o do `command=` |
| `sh: 1: ./node_modules/.bin/prisma: not found` | o seed subiu com `-v`, que substitui o `node_modules` da imagem | ver §4.2 |

---

## §4. O seed e o admin — a parte que o deploy NÃO faz

O deploy sobe a aplicação. Ele **não** roda o seed e **não** cria admin — e essa
separação é deliberada (o guard do seed é default-deny fora de `development`).

### §4.1 O que o seed cria, e o que ele recusa

| Passo | O que faz | Quando |
|---|---|---|
| 1–3 | cria os profiles GLOGAIS `admin` (`is_admin=true`, com as 8 permissions do catálogo) e `viewer` (sem nenhuma) | sempre |
| 4 | cria o usuário `admin@admin.com` / `Admin@123` | só em `development` |
| 5 | promove o primeiro usuário do banco a admin global | só em `development` |

Os passos 4 e 5 são default-deny (`decisao-do-admin-local.ts`): fora de
`development`, o seed **ignora** o passo 4, e no passo 5 ele diz que o primeiro
user **não** foi promovido — "a promoção só acontece em dev local, e `POST /users`
é público, então a primeira conta cadastrada viraria admin global. Vincule pelo
caminho auditado: `POST /api/v1/admin/users/:id/profile`".

O motivo está no código: `admin@admin.com` / `Admin@123` é senha **pública**
(no repositório), com TODAS as permissions e `is_admin=true` — o bypass total.
Ela não pode nascer fora de dev.

### §4.2 Rodar o seed na VPS

A imagem `prod` **não** tem `tsx` (é devDependency do `@projeto/api`), então o
seed roda numa imagem `dev` descartável — o comando completo está no script
`/usr/local/bin/seed-projeto-base`, na VPS. ⚠️ Três armadilhas, todas medidas em
2026-11-30:

- **SEM `-v apps/api:/repo/apps/api`** — o volume SUBSTITUI o `node_modules` da
  imagem, e o `prisma`/`tsx` somem do PATH (`sh: 1: ./node_modules/.bin/prisma:
  not found`).
- **`--user root`** — o `prisma generate` escreve no `node_modules` da imagem, que
  é do root (`Can't write to /repo/node_modules/...`).
- **`tsx` está em `/repo/node_modules/.bin`** (raiz do workspace).

O `NODE_ENV=production` é o que mantém o seed nos passos 1–3.

### §4.3 Criar o admin (o caminho que o seed não faz)

**Criar a conta** pelo form `/users/novo` (o web chama `POST /api/v1/users`
server-side — a API não é exposta na internet, §1.5). Depois, **vestir o profile
`admin`**: pela API (`PUT /api/v1/admin/users/:id/profile`) isso exige
`admin.manage-users`, ou seja, **já** ser admin — o bootstrap é circular por API,
e quem fecha o círculo é o banco:

```sql
-- na VPS, como DONO
UPDATE users SET profile_id = (SELECT id FROM profiles WHERE slug = 'admin' AND tenant_id IS NULL)
WHERE email = '<email-do-admin>' AND profile_id IS NULL;
```

É o mesmo movimento do passo 5 do seed — a diferença é que aqui é **um** admin
nomeado, com senha escolhida por quem opera.

### §4.4 O que foi feito neste ambiente

✅ MEDIDO 2026-11-30: o seed rodou (`admin` com `is_admin=true` e 8 permissions;
`viewer` com 0) e **recusou** criar usuário e promover o primeiro. O admin foi
criado pelo form `/users/novo` e vestido com o profile `admin`; login medido no
browser.

---

## §5. O estado da VPS

O que o deploy espera encontrar na máquina:

| Caminho | Papel |
|---|---|
| `/srv/projeto-base` | clone do repo — o script de deploy faz o `git fetch` |
| `/srv/projeto-base/.env.production` | as 25 chaves (segredos e URLs) — **fora do repo**, `root:root`, `600` |
| `/etc/projeto-base/docker-compose.vps.yml` | override de portas (loopback) |
| `/etc/nginx/sites-available/base.andreazzi.tech` | vhost do subdomínio |
| `/usr/local/bin/deploy-projeto-base` | o script que o `command=` chama — `root:root`, `755` |
| `/usr/local/bin/seed-projeto-base` | o seed, num container descartável |
| `/etc/sudoers.d/deploy-projeto-base` | a **uma** linha que o `deployer` pode rodar |
| `/home/deployer/.ssh/authorized_keys` | a chave de CI, com `command=` |

⚠️ **A stack da VPS ganhou um serviço**: o `worker` de email (o processo que
tira a linha da outbox e chama o SMTP — ver
[`docs/api/mail.md`](../api/mail.md)). Ele sobe com a **mesma** imagem da api,
com o `entrypoint` trocado (`cd /repo/apps/api && unset DIRECT_DATABASE_URL &&
exec node dist/worker.js` — o `cd` porque o `WORKDIR` é `/repo`, e o `unset`
porque o `env_file` traz a URI de dono que o guard de boot recusa), e depende
do `postgres` e do `redis` saudáveis. A migration continua sendo do serviço
`api` — e a corrida entre os dois (o worker subindo antes da migration) se
autocorrige, porque o dispatcher volta em 5 s.

O `.env.production` **nunca** é versionado: o `.gitignore` da raiz fecha a
classe (`.env.*`, com exceção dos dois `*.example`). O `git reset --hard` do
deploy não o apaga — o arquivo é ignorado, não rastreado.

### §5.1 Os segredos que o `.env.production` precisa

As 25 chaves do template (`.env.production.example`) — as que **não** podem ficar
com o valor do exemplo:

| Chave | Como gerar |
|---|---|
| `POSTGRES_PASSWORD` e a senha dentro de `DIRECT_DATABASE_URL` | `openssl rand -hex 32` — **URI-safe**: o `/` do `base64` encerraria a URI |
| `DATABASE_URL` (papel `app_runtime`) e `SYSTEM_DATABASE_URL` (papel `app_system`) | `openssl rand -hex 32` cada |
| `JWT_SECRET` | `openssl rand -base64 48` |
| `GF_SECURITY_ADMIN_PASSWORD` | `openssl rand -base64 18` |
| `SMTP_PASSWORD` | `openssl rand -base64 18` |
| `SMTP_USER` | o usuário da conta SMTP do provedor (o `SMTP_HOST` e o `SMTP_FROM` também saem do provedor — nenhum dos três é um segredo, mas os três precisam sair do valor de exemplo) |

A senha do papel `app_runtime` **não** é a do dono: `migrate deploy` e o
`prepara-papeis.sh` (no entrypoint da imagem) aplicam a senha do arquivo no papel
criado pela migration.

---

## §6. Ver Também

- [`docs/como-rodar.md`](../como-rodar.md) — o runbook canônico (o mapa dos
  ambientes, as variáveis e os scripts).
- [`docs/runbooks/docker.md`](./docker.md) — a stack completa em Docker, local.
- [`docs/runbooks/e2e-e-ci.md`](./e2e-e-ci.md) — o CI que roda antes do deploy.
