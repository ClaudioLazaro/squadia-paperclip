# SquadIA Stack (Paperclip plugin)

Plugin de conectores do SquadIA Desktop. Ele registra na central de conectores
do Paperclip três apps servidos pelo worker do plugin:

- **Meta Ads (`meta-ads`)** — listar campanhas, insights, criar campanha em
  `PAUSED`, atualizar status e orçamento diário.
- **Instagram (`instagram`)** — publicar post (imagem + legenda), listar mídias
  recentes e dados da conta.
- **WhatsApp (`whatsapp`)** — métodos `cloud_api` (texto, template, templates
  aprovados) e `evolution` (texto e estado da conexão).

As credenciais continuam sendo configuradas pelo **Wizard** ou pela aba
**Conexões & Negócio** do SquadIA; o servidor sincroniza automaticamente cada
configuração com uma conexão do Paperclip (app + método + settings + segredo no
cofre), e instala a conexão para a empresa, para que os agentes usem as
ferramentas via gateway de ferramentas do Paperclip.

| App | Método | Segredo (cofre) | Settings |
| --- | --- | --- | --- |
| `meta-ads` | `access_token` | `credentials.accessToken` | `adAccountId` (obrigatório), `pageId`, `pixelId`, `instagramAccountId` |
| `instagram` | `access_token` | `credentials.accessToken` | `instagramAccountId` (obrigatório) |
| `whatsapp` | `cloud_api` | `credentials.accessToken` | `phoneNumberId` (obrigatório), `wabaId` |
| `whatsapp` | `evolution` | `credentials.evolutionApiKey` | `evolutionUrl`, `evolutionInstance` (obrigatórios) |
