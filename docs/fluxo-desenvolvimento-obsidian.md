# Popular o Obsidian — a etapa que fecha o ciclo

> **Apêndice de** [`fluxo-desenvolvimento.md`](./fluxo-desenvolvimento.md)
> §3 — a **etapa 15** da tabela do fluxo. O que o agente fez e o **não**-feito
> viram nota no vault do Obsidian — ou, numa máquina sem vault, uma **saída
> válida**.


> **Por que esta etapa existe.** O repo é o dono do **fato**; o **rascunho**,
> a **pergunta** e o **ponteiro** vivem no vault do Obsidian, **na máquina**.
> Sem esta etapa, o trabalho que o agent fez e o **não**-feito morrem com a
> sessão — e a próxima sessão começa do zero.

| Passo | O que acontece | Onde |
|-------|----------------|-------|
| **1. Consultar** | ler as notas do projeto (`1 Projetos/<projeto>/`) **antes** de decidir | Passo 2 da skill |
| **2. Popular** | escrever a nota com o frontmatter obrigatório, `origem` apontando para o artefato canônico | Passo 4 da skill |
| **3. Promover** | o que virou fato entra no repo (ADR, doc canônico, issue); a nota aponta para ele | Passo 5 da skill |

⚠️ **A nota APONTA, não COPIA.** Uma nota que repete o fato dá dois donos ao
mesmo fato — e a convenção
[`dry.md`](../.agents/specs/conventions/dry.md) reprova isso. A nota guarda o
**rastro**; o repo guarda a **lei**.

⚠️ **NUNCA entra no vault:** segredo, token, senha, chave de API, cópia de
fato canônico, ou dado pessoal de terceiro. A checagem é o `grep` do Passo 4
(o regex em
[`references/padrao-de-secret.md`](../.agents/skills/obsidian-vault/references/padrao-de-secret.md)),
e a **regra** é "nunca o valor".

⚠️ **NENHUM gate do CI mede o conteúdo do vault** — ele está fora do repo
(§7 — "Nenhum gate novo" — e a seção "O preço, declarado" do
[ADR-0013](./adr/0013-segundo-cerebro-no-vault-do-obsidian.md)). O
instrumento é o **frontmatter obrigatório** da nota + a revisão humana. O
preço está declarado, não escondido.

⚠️ **A etapa é opcional quando o vault não existe.** Numa máquina sem vault
configurado, ela é uma **saída válida** (o skill declara `vault: ausente`) —
não um erro, e não um bloqueio do fluxo.

---

**Mantido por:** projeto-base contributors
