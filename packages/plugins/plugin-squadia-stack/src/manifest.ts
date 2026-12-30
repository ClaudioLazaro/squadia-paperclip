import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";

export const PLUGIN_ID = "squadia.meta-stack";

const metaAdsSettingsSchema = {
  type: "object",
  properties: {
    adAccountId: {
      type: "string",
      title: "ID da conta de anúncios",
      description: "Formato act_123456789 (o SquadIA normaliza automaticamente).",
    },
    pageId: { type: "string", title: "Page ID (Facebook, opcional)" },
    pixelId: { type: "string", title: "Pixel ID (opcional)" },
    instagramAccountId: { type: "string", title: "Instagram Business ID (opcional)" },
  },
  required: ["adAccountId"],
  additionalProperties: false,
};

const instagramSettingsSchema = {
  type: "object",
  properties: {
    instagramAccountId: {
      type: "string",
      title: "Instagram Business ID",
      description: "ID da conta Instagram Business vinculada à Página.",
    },
  },
  required: ["instagramAccountId"],
  additionalProperties: false,
};

const whatsappCloudSettingsSchema = {
  type: "object",
  properties: {
    phoneNumberId: { type: "string", title: "Phone Number ID" },
    wabaId: { type: "string", title: "WABA ID (opcional)" },
  },
  required: ["phoneNumberId"],
  additionalProperties: false,
};

const whatsappEvolutionSettingsSchema = {
  type: "object",
  properties: {
    evolutionUrl: { type: "string", title: "URL da Evolution API" },
    evolutionInstance: { type: "string", title: "Instância" },
  },
  required: ["evolutionUrl", "evolutionInstance"],
  additionalProperties: false,
};

const manifest: PaperclipPluginManifestV1 = {
  id: PLUGIN_ID,
  apiVersion: 1,
  version: "0.1.0",
  displayName: "SquadIA — Meta, Instagram e WhatsApp",
  description:
    "Conectores nativos do SquadIA para Meta Ads, Instagram e WhatsApp (Cloud API e Evolution). Configuráveis pelo Wizard/Conexões do SquadIA e usáveis pelos agentes como ferramentas do Paperclip.",
  author: "SquadIA",
  categories: ["connector"],
  capabilities: ["connectors.provide"],
  entrypoints: {
    worker: "./dist/worker.js",
  },
  apps: [
    {
      schemaVersion: 1,
      slug: "meta-ads",
      name: "Meta Ads (SquadIA)",
      description:
        "Liste campanhas, consulte métricas, crie campanhas em PAUSED e ajuste status/orçamento via Meta Marketing API (Graph API v21.0).",
      categories: ["commerce", "analytics"],
      branding: { logoUrl: "/brands/apps/squadia-meta.svg" },
      urlPatterns: ["https://graph.facebook.com/*"],
      docsUrl: "https://developers.facebook.com/docs/marketing-apis",
      methods: [
        {
          key: "access_token",
          label: "Token de acesso Meta",
          transport: "plugin",
          auth: "api_key",
          ownershipModes: ["customer"],
          riskTier: "S3",
          whenToUse:
            "Use as ferramentas de Meta Ads do SquadIA (campanhas, orçamento e insights) da conta configurada em Conexões > Meta Ads.",
          guidanceMd:
            "Configurado pelo Wizard ou por Conexões & Negócio do SquadIA. Campanhas são sempre criadas em PAUSED; nunca ative gasto sem confirmação explícita do usuário. O orçamento diário mínimo é R$ 5,00.",
          credentialFields: [
            {
              key: "accessToken",
              label: "Access Token Meta",
              type: "password",
              required: true,
              secret: true,
              placeholder: "EAA...",
            },
          ],
          settingsSchema: metaAdsSettingsSchema,
          tools: {
            kind: "static",
            list: [
              {
                name: "meta_list_campaigns",
                displayName: "Listar campanhas Meta Ads",
                description: "Lista as campanhas da conta de anúncios configurada (status, orçamento, objetivo).",
                risk: "read",
                parametersSchema: { type: "object", properties: {}, additionalProperties: false },
              },
              {
                name: "meta_get_insights",
                displayName: "Métricas Meta Ads",
                description:
                  "Retorna investimento, impressões, cliques, CTR, CPC, leads, conversas, compras e CPL separado para um período.",
                risk: "read",
                parametersSchema: {
                  type: "object",
                  properties: {
                    datePreset: {
                      type: "string",
                      description: "Período das métricas (padrão last_7d).",
                      enum: ["last_7d", "last_14d", "last_30d", "today", "yesterday", "this_month"],
                    },
                  },
                  additionalProperties: false,
                },
              },
              {
                name: "meta_create_campaign",
                displayName: "Criar campanha Meta Ads",
                description: "Cria uma nova campanha sempre em modo PAUSED para revisão antes de ativar.",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "Nome da campanha." },
                    objective: {
                      type: "string",
                      description: "Objetivo da campanha.",
                      enum: ["whatsapp", "traffic", "sales", "engagement", "awareness"],
                    },
                    dailyBudgetBrl: {
                      type: "number",
                      description: "Orçamento diário em reais (opcional).",
                      minimum: 5,
                    },
                  },
                  required: ["name", "objective"],
                  additionalProperties: false,
                },
              },
              {
                name: "meta_set_campaign_status",
                displayName: "Pausar campanha Meta Ads",
                description:
                  "Pausa a campanha. O usuário deve confirmar a ativação na tela Campanhas.",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    campaignId: { type: "string", description: "ID da campanha." },
                    active: { type: "boolean", description: "Use false para pausar. Ative somente pela interface." },
                  },
                  required: ["campaignId", "active"],
                  additionalProperties: false,
                },
              },
              {
                name: "meta_set_campaign_budget",
                displayName: "Propor orçamento diário Meta Ads",
                description: "Calcula a proposta em centavos. O usuário aplica em Campanhas (mínimo R$ 5,00).",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    campaignId: { type: "string", description: "ID da campanha." },
                    dailyBudgetBrl: {
                      type: "number",
                      description: "Novo orçamento diário em reais (mínimo 5).",
                      minimum: 5,
                    },
                  },
                  required: ["campaignId", "dailyBudgetBrl"],
                  additionalProperties: false,
                },
              },
            ],
          },
        },
      ],
    },
    {
      schemaVersion: 1,
      slug: "instagram",
      name: "Instagram (SquadIA)",
      description:
        "Publique posts no Instagram Business, liste mídias recentes e consulte dados da conta via Instagram Graph API v21.0.",
      categories: ["content", "communication"],
      branding: { logoUrl: "/brands/apps/squadia-instagram.svg" },
      urlPatterns: ["https://graph.facebook.com/*"],
      docsUrl: "https://developers.facebook.com/docs/instagram-platform",
      methods: [
        {
          key: "access_token",
          label: "Token de acesso Meta",
          transport: "plugin",
          auth: "api_key",
          ownershipModes: ["customer"],
          riskTier: "S3",
          whenToUse: "Use as ferramentas de publicação e leitura do Instagram do SquadIA.",
          guidanceMd:
            "Configurado pelo Wizard ou por Conexões & Negócio do SquadIA. A imagem precisa estar em URL pública acessível pela Meta; nunca publique sem aprovação explícita do usuário.",
          credentialFields: [
            {
              key: "accessToken",
              label: "Access Token Meta",
              type: "password",
              required: true,
              secret: true,
              placeholder: "EAA...",
            },
          ],
          settingsSchema: instagramSettingsSchema,
          tools: {
            kind: "static",
            list: [
              {
                name: "instagram_publish_post",
                displayName: "Publicar post no Instagram",
                description: "Cria e publica um post de imagem única com legenda (a imagem precisa ser uma URL pública).",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    imageUrl: { type: "string", description: "URL pública da imagem (http/https)." },
                    caption: { type: "string", description: "Legenda do post (opcional)." },
                  },
                  required: ["imageUrl"],
                  additionalProperties: false,
                },
              },
              {
                name: "instagram_get_recent_media",
                displayName: "Mídias recentes do Instagram",
                description: "Lista as publicações recentes da conta com legenda, tipo, link e métricas básicas.",
                risk: "read",
                parametersSchema: {
                  type: "object",
                  properties: {
                    limit: { type: "integer", description: "Quantidade de posts (1 a 25, padrão 10).", minimum: 1, maximum: 25 },
                  },
                  additionalProperties: false,
                },
              },
              {
                name: "instagram_get_account",
                displayName: "Dados da conta Instagram",
                description: "Retorna usuário, nome, seguidores, mídias e biografia da conta configurada.",
                risk: "read",
                parametersSchema: { type: "object", properties: {}, additionalProperties: false },
              },
            ],
          },
        },
      ],
    },
    {
      schemaVersion: 1,
      slug: "whatsapp",
      name: "WhatsApp Business (SquadIA)",
      description:
        "Envie mensagens e templates pelo WhatsApp Business Cloud API (Meta) ou pela Evolution API (QR Code).",
      categories: ["communication", "commerce"],
      branding: { logoUrl: "/brands/apps/squadia-whatsapp.svg" },
      urlPatterns: ["https://graph.facebook.com/*"],
      docsUrl: "https://developers.facebook.com/docs/whatsapp/cloud-api",
      methods: [
        {
          key: "cloud_api",
          label: "WhatsApp Cloud API (Meta oficial)",
          transport: "plugin",
          auth: "api_key",
          ownershipModes: ["customer"],
          riskTier: "S3",
          whenToUse: "Use as ferramentas de WhatsApp Cloud API do SquadIA.",
          guidanceMd:
            "Configure no Wizard ou em Conexões & Negócio. Mantenha mensagens curtas e naturais; fora da janela de 24h use templates aprovados. Nunca dispare mensagens sem aprovação do usuário.",
          credentialFields: [
            {
              key: "accessToken",
              label: "Token de acesso WhatsApp",
              type: "password",
              required: true,
              secret: true,
              placeholder: "EAA...",
            },
          ],
          settingsSchema: whatsappCloudSettingsSchema,
          tools: {
            kind: "static",
            list: [
              {
                name: "whatsapp_send_text",
                displayName: "Enviar mensagem de texto no WhatsApp",
                description: "Envia uma mensagem de texto para um número no formato brasileiro (DDD + número).",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    to: { type: "string", description: "Número com DDD (ex.: 11999998888)." },
                    message: { type: "string", description: "Texto da mensagem." },
                  },
                  required: ["to", "message"],
                  additionalProperties: false,
                },
              },
              {
                name: "whatsapp_send_template",
                displayName: "Enviar template aprovado no WhatsApp",
                description: "Envia um template aprovado pela Meta para iniciar conversas fora da janela de 24h.",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    to: { type: "string", description: "Número com DDD." },
                    templateName: { type: "string", description: "Nome do template aprovado." },
                    languageCode: { type: "string", description: "Idioma do template (padrão pt_BR)." },
                  },
                  required: ["to", "templateName"],
                  additionalProperties: false,
                },
              },
              {
                name: "whatsapp_list_templates",
                displayName: "Listar templates aprovados",
                description: "Lista os templates aprovados da WABA configurada (requer WABA ID nas configurações).",
                risk: "read",
                parametersSchema: { type: "object", properties: {}, additionalProperties: false },
              },
            ],
          },
        },
        {
          key: "evolution",
          label: "Evolution API (QR Code)",
          transport: "plugin",
          auth: "api_key",
          ownershipModes: ["customer"],
          riskTier: "S3",
          whenToUse: "Use as ferramentas de WhatsApp via Evolution API do SquadIA.",
          guidanceMd:
            "Configure no Wizard ou em Conexões & Negócio com URL, instância e API key da Evolution API. Nunca dispare mensagens sem aprovação do usuário.",
          credentialFields: [
            {
              key: "evolutionApiKey",
              label: "API Key Evolution",
              type: "password",
              required: true,
              secret: true,
              placeholder: "sua-api-key",
            },
          ],
          settingsSchema: whatsappEvolutionSettingsSchema,
          tools: {
            kind: "static",
            list: [
              {
                name: "whatsapp_evolution_send_text",
                displayName: "Enviar texto via Evolution API",
                description: "Envia uma mensagem de texto usando a instância configurada da Evolution API.",
                risk: "write",
                parametersSchema: {
                  type: "object",
                  properties: {
                    to: { type: "string", description: "Número com DDD." },
                    message: { type: "string", description: "Texto da mensagem." },
                  },
                  required: ["to", "message"],
                  additionalProperties: false,
                },
              },
              {
                name: "whatsapp_evolution_connection_state",
                displayName: "Estado da instância Evolution",
                description: "Consulta se a instância da Evolution API está conectada.",
                risk: "read",
                parametersSchema: { type: "object", properties: {}, additionalProperties: false },
              },
            ],
          },
        },
      ],
    },
  ],
};

export default manifest;
