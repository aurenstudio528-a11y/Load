# Login com Google, GitHub ou Discord e sincronização

## 1. Banco (uma vez)
Supabase > **SQL Editor** > New query > cole todo o `supabase/schema.sql` > **Run**.

## 2. Endereços (Supabase > Authentication > URL Configuration)
- **Site URL:** `https://radarlocaal.netlify.app`
- **Redirect URLs:** `https://radarlocaal.netlify.app/**`

## 3. Google Cloud (confira)
Credenciais > seu cliente OAuth > **URIs de redirecionamento autorizados**:
`https://nxeoucnmeymqpmcfsjro.supabase.co/auth/v1/callback`

Se a tela de consentimento estiver em "Teste", só os e-mails cadastrados como testadores conseguem entrar. Publique o app para liberar para todos.

### GitHub
No GitHub > Settings > Developer settings > OAuth Apps, o **Authorization callback URL** é o mesmo endereço acima.
No Supabase > Authentication > Providers > GitHub, o provedor precisa estar ativado com o Client ID e o Client Secret.

### Discord
No Discord Developer Portal > sua aplicação > OAuth2 > **Redirects**, adicione o mesmo endereço do item 3.
No Supabase > Authentication > Providers > Discord, ative e informe o Client ID e o Client Secret.

Contas com o **mesmo e-mail verificado** entram na mesma conta. Com e-mails diferentes, são contas separadas, cada uma com seus dados.

## 4. Variáveis de ambiente no Netlify (opcional)
`SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`. Com deploy ligado ao GitHub, o `build.sh` gera o `config.js` com elas.
Sem elas, vale o `config.js` do repositório. A chave publicável é pública por natureza; quem protege os dados é o RLS.
**Nunca** use `sb_secret_...` ou `service_role` no site.

## O que é sincronizado
- Empresas salvas, etapas, anotações, análises, prompts, sites, histórico, atividade, sequência e uso
- Conversas do assistente, preferências de IA, modelos, e-mail em massa, menu lateral
- Aparência, perfil, foto, banner e imagem de fundo

## O que fica só no aparelho
Chaves de API, tokens, a senha do Mercado Pago e o cache de bios. Em um aparelho novo, informe as chaves de novo.

## Conferir depois de publicar
1. Entrar com Google e ver seu nome e e-mail no menu da conta.
2. Salvar uma empresa, abrir em outro aparelho e ver se ela aparece.
3. Sair e entrar de novo.
