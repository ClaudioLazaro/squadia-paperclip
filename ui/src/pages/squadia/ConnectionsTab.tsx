import { useEffect, useState } from "react";
import { buildLeadWebhookUrl } from "@/api/squadia";
import { Button } from "@/components/ui/button";
import { CARD_CLS, INPUT_CLS } from "./constants";
import { DiagnosticsCard } from "./DiagnosticsCard";
import type { SquadiaController } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";

function StatusLabel({ connected, pendingLabel }: { connected: boolean; pendingLabel?: string }) {
  const tr = useSquadiaText();
  return (
    <span className="text-xs text-muted-foreground">{connected ? tr("Conectado") : tr(pendingLabel ?? "Pendente")}</span>
  );
}

function OAuthLink({ url }: { url: string }) {
  const tr = useSquadiaText();
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="squadia-brand-link inline-block text-xs font-medium underline"
    >
      {tr("Abrir janela de autorização")}
    </a>
  );
}

export function ConnectionsTab({ squadia }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
  const {
    navigate,
    state,
    metaFields,
    setMetaFields,
    waProvider,
    setWaProvider,
    waFields,
    setWaFields,
    googleFields,
    setGoogleFields,
    ga4Fields,
    setGa4Fields,
    crmProvider,
    setCrmProvider,
    crmFields,
    setCrmFields,
    oauthFields,
    setOauthFields,
    savingProvider,
    testingProvider,
    oauthBusy,
    oauthUrl,
    handleSaveProvider,
    handleTestProvider,
    handleStartOAuth,
    refreshState,
    loadDiagnostics,
    flash,
  } = squadia;
  const st = state?.integrationsStatus;
  const masked = state?.maskedConfig;
  const [advanced,open]=useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if(advanced)void loadDiagnostics();
  }, [advanced,loadDiagnostics]);

  const webhookUrl =
    masked?.leadWebhookKey ? buildLeadWebhookUrl(masked.leadWebhookKey) : "";

  async function copyWebhookUrl() {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      flash("err", "Não foi possível copiar automaticamente. Selecione a URL manualmente.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={() => void refreshState()}>
          {tr("Atualizar status das conexões")}
        </Button>
      </div>

      <section className={CARD_CLS}>
 <h2 className="font-semibold">{tr("Contas conectadas")}</h2>
 {([["Meta Ads",st?.metaConfigured],["WhatsApp",st?.whatsappConfigured],["Instagram",st?.instagramConfigured],["Google Ads",st?.googleAdsConfigured],["Google Analytics",st?.ga4Configured]] as const).map(([name,connected])=><div key={name} className="flex items-center justify-between gap-2 border-b py-3"><span>{name}</span><StatusLabel connected={!!connected} pendingLabel={tr("Não conectado")}/></div>)}
 <div className="flex flex-wrap gap-2 pt-4">
 {st?.metaConfigured?<Button onClick={()=>squadia.setTab("campanhas")}>{tr("Voltar às campanhas")}</Button>:masked?.oauthMetaAppId&&masked.oauthMetaHasSecret?<Button disabled={!!oauthBusy} onClick={()=>void handleStartOAuth("meta")}>{tr("Conectar com a Meta")}</Button>:<p className="text-sm">{tr("Para anunciar, peça a quem administra a conta que configure o acesso da Meta nas opções avançadas.")}</p>}
 </div>
 </section>
 <details open={advanced} onToggle={e=>open(e.currentTarget.open)}><summary>{tr("Opções avançadas e diagnóstico")}</summary>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* META */}
        <div className={`${CARD_CLS} space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{tr("Meta Ads & Instagram")}</h2>
            <StatusLabel connected={Boolean(st?.metaConfigured)} />
          </div>

          <div className="space-y-2 rounded-lg border border-border/60 p-3">
            <div className="text-xs font-semibold">{tr("Conectar via OAuth (recomendado)")}</div>
            <div className="grid grid-cols-2 gap-2">
              <input
                className={INPUT_CLS}
                placeholder={tr("App ID da Meta")}
                value={oauthFields.metaAppId}
                onChange={(e) => setOauthFields({ ...oauthFields, metaAppId: e.target.value })}
              />
              <input
                className={INPUT_CLS}
                type="password"
                placeholder={masked?.oauthMetaHasSecret ? tr("App Secret (salvo)") : tr("App Secret da Meta")}
                value={oauthFields.metaAppSecret}
                onChange={(e) => setOauthFields({ ...oauthFields, metaAppSecret: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={savingProvider === "oauth_meta"}
                onClick={() =>
                  void handleSaveProvider("oauth_meta", {
                    appId: oauthFields.metaAppId,
                    appSecret: oauthFields.metaAppSecret,
                  })
                }
              >
                {savingProvider === "oauth_meta" ? tr("Salvando...") : tr("Salvar app")}
              </Button>
              <Button
                size="sm"
                disabled={oauthBusy === "meta"}
                onClick={() => void handleStartOAuth("meta")}
              >
                {oauthBusy === "meta" ? tr("Abrindo...") : tr("Conectar com Meta")}
              </Button>
              {oauthBusy === null && <OAuthLink url={oauthUrl} />}
            </div>
            {masked?.metaTokenExpiresAt ? (
              <p className="text-xs text-muted-foreground">
                {tr("Token expira em {date} — reconecte antes do vencimento.", { date: new Date(masked.metaTokenExpiresAt).toLocaleDateString() })}
              </p>
            ) : null}
          </div>

          <input
            className={INPUT_CLS}
            type="password"
            placeholder={masked?.metaHasToken ? tr("Access Token Meta (salvo — deixe vazio para manter)") : tr("Access Token Meta (EAA...)")}
            value={metaFields.accessToken}
            onChange={(e) => setMetaFields({ ...metaFields, accessToken: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT_CLS} placeholder={tr("Ad Account ID (act_...)")} value={metaFields.adAccountId} onChange={(e) => setMetaFields({ ...metaFields, adAccountId: e.target.value })} />
            <input className={INPUT_CLS} placeholder={tr("Instagram Business ID")} value={metaFields.instagramAccountId} onChange={(e) => setMetaFields({ ...metaFields, instagramAccountId: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT_CLS} placeholder={tr("Page ID (opcional)")} value={metaFields.pageId} onChange={(e) => setMetaFields({ ...metaFields, pageId: e.target.value })} />
            <input className={INPUT_CLS} placeholder={tr("Pixel ID (opcional)")} value={metaFields.pixelId} onChange={(e) => setMetaFields({ ...metaFields, pixelId: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={savingProvider === "meta"} onClick={() => void handleSaveProvider("meta", metaFields)}>
              {savingProvider === "meta" ? tr("Salvando...") : tr("Salvar")}
            </Button>
            <Button variant="outline" size="sm" disabled={testingProvider === "meta"} onClick={() => void handleTestProvider("meta")}>
              {testingProvider === "meta" ? tr("Testando...") : tr("Testar")}
            </Button>
          </div>
        </div>

        {/* WHATSAPP */}
        <div className={`${CARD_CLS} space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{tr("WhatsApp Business")}</h2>
            <StatusLabel connected={Boolean(st?.whatsappConfigured)} />
          </div>
          <select className={INPUT_CLS} value={waProvider} onChange={(e) => setWaProvider(e.target.value as "cloud_api" | "evolution")}>
            <option value="cloud_api">{tr("Meta WhatsApp Cloud API")}</option>
            <option value="evolution">{tr("Evolution API (QR Code)")}</option>
          </select>
          {waProvider === "cloud_api" ? (
            <>
              <input
                className={INPUT_CLS}
                type="password"
                placeholder={masked?.whatsappHasToken ? tr("Access Token WhatsApp (salvo)") : tr("Access Token WhatsApp")}
                value={waFields.accessToken}
                onChange={(e) => setWaFields({ ...waFields, accessToken: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-2">
                <input className={INPUT_CLS} placeholder={tr("Phone Number ID")} value={waFields.phoneNumberId} onChange={(e) => setWaFields({ ...waFields, phoneNumberId: e.target.value })} />
                <input className={INPUT_CLS} placeholder={tr("WABA ID (opcional)")} value={waFields.wabaId} onChange={(e) => setWaFields({ ...waFields, wabaId: e.target.value })} />
              </div>
            </>
          ) : (
            <>
              <input className={INPUT_CLS} placeholder={tr("URL Evolution API")} value={waFields.evolutionUrl} onChange={(e) => setWaFields({ ...waFields, evolutionUrl: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input className={INPUT_CLS} placeholder={tr("Instância")} value={waFields.evolutionInstance} onChange={(e) => setWaFields({ ...waFields, evolutionInstance: e.target.value })} />
                <input
                  className={INPUT_CLS}
                  type="password"
                  placeholder={masked?.evolutionHasKey ? tr("API Key (salva)") : tr("API Key")}
                  value={waFields.evolutionApiKey}
                  onChange={(e) => setWaFields({ ...waFields, evolutionApiKey: e.target.value })}
                />
              </div>
            </>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={savingProvider === "whatsapp"} onClick={() => void handleSaveProvider("whatsapp", { provider: waProvider, ...waFields })}>
              {savingProvider === "whatsapp" ? tr("Salvando...") : tr("Salvar")}
            </Button>
            <Button variant="outline" size="sm" disabled={testingProvider === "whatsapp"} onClick={() => void handleTestProvider("whatsapp")}>
              {testingProvider === "whatsapp" ? tr("Testando...") : tr("Testar")}
            </Button>
          </div>
        </div>

        {/* GOOGLE */}
        <div className={`${CARD_CLS} space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{tr("Google Ads & GA4")}</h2>
            <StatusLabel
              connected={Boolean(st?.googleAdsConfigured || st?.ga4Configured)}
              pendingLabel={st?.googleAdsConfigured || st?.ga4Configured ? "Conectado" : "Pendente"}
            />
          </div>

          <div className="space-y-2 rounded-lg border border-border/60 p-3">
            <div className="text-xs font-semibold">{tr("Conectar via OAuth Google (renovação automática)")}</div>
            <div className="grid grid-cols-2 gap-2">
              <input
                className={INPUT_CLS}
                placeholder={tr("Google OAuth Client ID")}
                value={oauthFields.googleClientId}
                onChange={(e) => setOauthFields({ ...oauthFields, googleClientId: e.target.value })}
              />
              <input
                className={INPUT_CLS}
                type="password"
                placeholder={masked?.oauthGoogleHasSecret ? tr("Client Secret (salvo)") : tr("Google OAuth Client Secret")}
                value={oauthFields.googleClientSecret}
                onChange={(e) => setOauthFields({ ...oauthFields, googleClientSecret: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={savingProvider === "oauth_google"}
                onClick={() =>
                  void handleSaveProvider("oauth_google", {
                    clientId: oauthFields.googleClientId,
                    clientSecret: oauthFields.googleClientSecret,
                  })
                }
              >
                {savingProvider === "oauth_google" ? tr("Salvando...") : tr("Salvar app")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={oauthBusy === "ga4"}
                onClick={() => void handleStartOAuth("ga4")}
              >
                {oauthBusy === "ga4" ? tr("Abrindo...") : tr("Conectar GA4")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={oauthBusy === "google_ads"}
                onClick={() => void handleStartOAuth("google_ads")}
              >
                {oauthBusy === "google_ads" ? tr("Abrindo...") : tr("Conectar Google Ads")}
              </Button>
              {oauthBusy === null && <OAuthLink url={oauthUrl} />}
            </div>
            <p className="text-xs text-muted-foreground">
              {masked?.ga4HasRefreshToken || masked?.googleAdsHasRefreshToken
                ? tr("Renovação automática ativa para os provedores Google autorizados.")
                : tr("Sem OAuth, os access tokens do Google expiram em ~1 hora.")}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT_CLS} placeholder={tr("Google Ads Customer ID")} value={googleFields.customerId} onChange={(e) => setGoogleFields({ ...googleFields, customerId: e.target.value })} />
            <input className={INPUT_CLS} placeholder={tr("Login Customer ID (MCC, opcional)")} value={googleFields.loginCustomerId} onChange={(e) => setGoogleFields({ ...googleFields, loginCustomerId: e.target.value })} />
          </div>
          <input
            className={INPUT_CLS}
            type="password"
            placeholder={masked?.googleAdsHasDevToken ? tr("Developer Token (salvo)") : tr("Developer Token")}
            value={googleFields.developerToken}
            onChange={(e) => setGoogleFields({ ...googleFields, developerToken: e.target.value })}
          />
          <input
            className={INPUT_CLS}
            type="password"
            placeholder={masked?.googleAdsHasAccessToken ? tr("Google Ads Access Token (salvo)") : tr("Google Ads Access Token (ou use OAuth acima)")}
            value={googleFields.accessToken}
            onChange={(e) => setGoogleFields({ ...googleFields, accessToken: e.target.value })}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={savingProvider === "google_ads"} onClick={() => void handleSaveProvider("google_ads", googleFields)}>
              {savingProvider === "google_ads" ? tr("Salvando...") : tr("Salvar Ads")}
            </Button>
            <Button variant="outline" size="sm" disabled={testingProvider === "google_ads"} onClick={() => void handleTestProvider("google_ads")}>
              {testingProvider === "google_ads" ? tr("Testando...") : tr("Testar Ads")}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
            <input className={INPUT_CLS} placeholder={tr("GA4 Property ID")} value={ga4Fields.propertyId} onChange={(e) => setGa4Fields({ ...ga4Fields, propertyId: e.target.value })} />
            <input className={INPUT_CLS} placeholder={tr("GA4 Measurement ID (opcional)")} value={ga4Fields.measurementId} onChange={(e) => setGa4Fields({ ...ga4Fields, measurementId: e.target.value })} />
          </div>
          <input
            className={INPUT_CLS}
            type="password"
            placeholder={masked?.ga4HasToken ? tr("GA4 Access Token (salvo)") : tr("GA4 Access Token (ou use OAuth acima)")}
            value={ga4Fields.accessToken}
            onChange={(e) => setGa4Fields({ ...ga4Fields, accessToken: e.target.value })}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={savingProvider === "ga4"} onClick={() => void handleSaveProvider("ga4", ga4Fields)}>
              {savingProvider === "ga4" ? tr("Salvando...") : tr("Salvar GA4")}
            </Button>
            <Button variant="outline" size="sm" disabled={testingProvider === "ga4"} onClick={() => void handleTestProvider("ga4")}>
              {testingProvider === "ga4" ? tr("Testando...") : tr("Testar GA4")}
            </Button>
          </div>
        </div>

        {/* CRM */}
        <div className={`${CARD_CLS} space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{tr("CRM & Automações")}</h2>
            <StatusLabel connected={Boolean(st?.crmConfigured)} />
          </div>
          <select className={INPUT_CLS} value={crmProvider} onChange={(e) => setCrmProvider(e.target.value as "webhook" | "hubspot" | "rdstation")}>
            <option value="webhook">{tr("Webhook (n8n / Make / Zapier)")}</option>
            <option value="hubspot">{tr("HubSpot CRM")}</option>
            <option value="rdstation">{tr("RD Station")}</option>
          </select>
          <input className={INPUT_CLS} placeholder={tr("URL do Webhook")} value={crmFields.webhookUrl} onChange={(e) => setCrmFields({ ...crmFields, webhookUrl: e.target.value })} />
          <input
            className={INPUT_CLS}
            type="password"
            placeholder={masked?.crmHasApiKey ? tr("API Key (salva)") : tr("API Key (HubSpot / RD Station)")}
            value={crmFields.apiKey}
            onChange={(e) => setCrmFields({ ...crmFields, apiKey: e.target.value })}
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={savingProvider === "crm"} onClick={() => void handleSaveProvider("crm", { provider: crmProvider, ...crmFields })}>
              {savingProvider === "crm" ? tr("Salvando...") : tr("Salvar")}
            </Button>
            <Button variant="outline" size="sm" disabled={testingProvider === "crm"} onClick={() => void handleTestProvider("crm")}>
              {testingProvider === "crm" ? tr("Testando...") : tr("Testar")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/apps")}>
              {tr("+100 Plugins e integrações")}
            </Button>
          </div>

          {webhookUrl && (
            <div className="space-y-1 rounded-lg border border-border/60 bg-muted/40 p-3">
              <div className="text-xs font-semibold">{tr("Webhook para receber leads")}</div>
              <code className="block break-all rounded bg-background px-2 py-1 text-xs">{webhookUrl}</code>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => void copyWebhookUrl()}>
                  {copied ? tr("Copiado!") : tr("Copiar URL")}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {tr("Envie POST JSON com name, phone, email, source e message.")}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <DiagnosticsCard squadia={squadia} />
    </details>
    </div>
  );
}
