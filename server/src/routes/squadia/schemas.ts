import { z } from "zod";
import { SquadiaError } from "./errors.js";

function parseWith<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue.path.join(".");
    throw new SquadiaError(
      400,
      `Dados inválidos${path ? ` (${path})` : ""}: ${issue.message ?? "verifique os campos enviados"}`,
    );
  }
  return result.data;
}

export const businessContextSchema = z.object({
  businessName: z.string().max(300).optional(),
  segment: z.string().max(500).optional(),
  description: z.string().max(2000).optional(),
  differential: z.string().max(1000).optional(),
  toneOfVoice: z.string().max(500).optional(),
  avoidInCommunication: z.string().max(500).optional(),
  goal90Days: z.string().max(1000).optional(),
  idealCustomer: z.string().max(1000).optional(),
  location: z.string().max(500).optional(),
  painPoints: z.string().max(2000).optional(),
  mainDesire: z.string().max(1000).optional(),
  mainOfferName: z.string().max(300).optional(),
  mainOfferPromise: z.string().max(1000).optional(),
  mainOfferDeliverables: z.string().max(2000).optional(),
  mainOfferPrice: z.string().max(300).optional(),
  mainOfferGuarantee: z.string().max(500).optional(),
  salesProcess: z.string().max(1000).optional(),
  objections: z.string().max(1000).optional(),
  socialProof: z.string().max(1000).optional(),
  ctaDefault: z.string().max(500).optional(),
});

export const metaValuesSchema = z.object({
  accessToken: z.string().optional(),
  adAccountId: z.string().optional(),
  pageId: z.string().optional(),
  pixelId: z.string().optional(),
  instagramAccountId: z.string().optional(),
});

export const whatsappValuesSchema = z.object({
  provider: z.enum(["cloud_api", "evolution"]).optional(),
  accessToken: z.string().optional(),
  phoneNumberId: z.string().optional(),
  wabaId: z.string().optional(),
  evolutionUrl: z.string().optional(),
  evolutionApiKey: z.string().optional(),
  evolutionInstance: z.string().optional(),
});

export const googleAdsValuesSchema = z.object({
  customerId: z.string().optional(),
  developerToken: z.string().optional(),
  accessToken: z.string().optional(),
  refreshToken: z.string().optional(),
  loginCustomerId: z.string().optional(),
});

export const ga4ValuesSchema = z.object({
  propertyId: z.string().optional(),
  measurementId: z.string().optional(),
  accessToken: z.string().optional(),
  refreshToken: z.string().optional(),
});

export const crmValuesSchema = z.object({
  provider: z.enum(["webhook", "hubspot", "rdstation"]).optional(),
  apiKey: z.string().optional(),
  webhookUrl: z.string().optional(),
});

export const oauthGoogleValuesSchema = z.object({
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
});

export const oauthMetaValuesSchema = z.object({
  appId: z.string().optional(),
  appSecret: z.string().optional(),
});

export const integrationPayloadSchema = z.object({
  provider: z.string().min(1),
  values: z.record(z.string(), z.unknown()).optional(),
});

export const providerTestSchema = z.object({
  provider: z.string().min(1),
});

export const leadTouchpointSchema = z.object({
  at: z.string().max(60).optional(),
  channel: z.string().max(100).optional(),
  campaignId: z.string().max(300).optional(),
  adSetId: z.string().max(300).optional(),
  adId: z.string().max(300).optional(),
  creativeId: z.string().max(300).optional(),
  variant: z.string().max(40).optional(),
  page: z.string().max(300).optional(),
});

export const leadInputSchema = z
  .object({
    name: z.string().max(200).optional(),
    phone: z.string().max(40).optional(),
    email: z.string().max(200).optional(),
    attribution: z
      .object({
        campaignId: z.string().max(300).optional(),
        adId: z.string().max(300).optional(),
        adSetId: z.string().max(300).optional(),
        creativeId: z.string().max(300).optional(),
        variant: z.string().max(40).optional(),
        channel: z.string().max(100).optional(),
        page: z.string().max(300).optional(),
        projectId: z.string().max(120).optional(),
        siteSlug: z.string().max(120).optional(),
        utmSource: z.string().max(120).optional(),
        utmMedium: z.string().max(120).optional(),
        utmCampaign: z.string().max(200).optional(),
        utmContent: z.string().max(200).optional(),
        utmTerm: z.string().max(200).optional(),
        gclid: z.string().max(200).optional(),
        fbclid: z.string().max(200).optional(),
      })
      .optional(),
    touchpoints: z.array(leadTouchpointSchema).max(30).optional(),
    source: z.string().max(100).optional(),
    message: z.string().max(2000).optional(),
  })
  .refine((v) => Boolean((v.phone ?? "").trim() || (v.email ?? "").trim() || (v.name ?? "").trim()), {
    message: "Informe ao menos nome, telefone ou e-mail do lead.",
  });

export const leadStatusSchema = z.object({
  saleCents: z.number().int().positive().max(100000000000).optional(),
  campaignId: z.string().max(300).optional(),
  refundedCents: z.number().int().min(0).max(100000000000).optional(),
  canceled: z.boolean().optional(),
  status: z.enum(["novo", "em_atendimento", "qualificado", "ganho", "perdido"]),
});

export const metaCampaignSchema = z.object({
  name: z.string().trim().min(1, "Informe um nome para a campanha.").max(200),
  objective: z.string().max(60).optional(),
  dailyBudgetBrl: z.number().nonnegative().optional(),
  idempotencyKey: z.string().min(1).max(240).optional(),
  projectId: z.string().max(120).optional(),
});

export const campaignStatusSchema = z.object({
  active: z.boolean(),
  approvedCents: z.number().int().positive().optional(),
  approvalId: z.string().max(120).optional(),
  idempotencyKey: z.string().min(1).max(240).optional(),
});

export const campaignBudgetSchema = z.object({
  dailyBudgetBrl: z.number().min(5, "O orçamento diário mínimo sugerido é R$ 5,00."),
  approvedCents: z.number().int().positive(),
  approvalId: z.string().max(120).optional(),
  idempotencyKey: z.string().min(1).max(240).optional(),
});

const publicImageUrl = z.string().min(1, "Informe uma URL pública http(s) válida para a imagem.").refine((value) => /^https?:\/\//i.test(value.trim()), "Informe uma URL pública http(s) válida para a imagem.");

export const instagramPublishSchema = z.object({
  imageUrl: publicImageUrl,
  caption: z.string().max(2200).optional(),
  approvalId: z.string().max(120).optional(),
  idempotencyKey: z.string().min(1).max(240).optional(),
});

export const instagramScheduleSchema = z.object({
  imageUrl: publicImageUrl,
  caption: z.string().max(2200).optional(),
  scheduledAt: z.string().min(1, "Informe data e hora do agendamento."),
  approvalId: z.string().max(120).optional(),
  idempotencyKey: z.string().min(1).max(240).optional(),
});

export const whatsappSendSchema = z.object({
  to: z.string().min(1, "Informe um número de WhatsApp válido com DDD."),
  message: z.string().max(4096).optional(),
  templateName: z.string().nullable().optional(),
  languageCode: z.string().optional(),
  approvalId: z.string().max(120).optional(),
  idempotencyKey: z.string().min(1).max(240).optional(),
});

export const reportGenerateSchema = z.object({
  datePreset: z.string().optional(),
});

export const oauthGoogleStartSchema = z.object({
  service: z.enum(["google_ads", "ga4"]),
});

export const openUrlSchema = z.object({
  url: z.string().min(1, "Informe a URL."),
});

export function parseBusinessContext(input: unknown) {
  return parseWith(businessContextSchema, input);
}

export function parseBody<T>(schema: z.ZodType<T>, input: unknown): T {
  return parseWith(schema, input);
}
