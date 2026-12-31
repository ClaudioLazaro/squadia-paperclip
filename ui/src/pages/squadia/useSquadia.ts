import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/api/client";
import {
  setSquadiaCompanyId,
  squadiaApi,
  type GoogleCampaign,
  type Lead,
  type LeadStatus,
  type MetaCampaign,
  type MetaInsights,
  type ReportSnapshot,
  type ScheduledPost,
  type SquadiaBusinessContext,
  type SquadiaDiagnostics,
  type SquadiaState,
  type WhatsAppTemplate,
} from "@/api/squadia";
import { useCompany } from "@/context/CompanyContext";
import { useLocation, useNavigate } from "@/lib/router";
import { EMPTY_CONTEXT, type AgencyTab } from "./constants";
import { findAgentByTarget, isAgentUnavailable, type RoutingAgent } from "./agent-routing";

export type OAuthKind = "google_ads" | "ga4" | "meta";

const AGENCY_TABS: readonly AgencyTab[] = [
  "hoje", "agencia", "projetos", "campanhas", "whatsapp", "aprovacoes", "resultados", "conexoes",
];

function tabFromSearch(search: string): AgencyTab | null {
  const raw = new URLSearchParams(search).get("tab");
  return raw && (AGENCY_TABS as readonly string[]).includes(raw) ? (raw as AgencyTab) : null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function useSquadia() {
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedCompanyId } = useCompany();

  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<SquadiaState | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [tab, setTabState] = useState<AgencyTab>(() => tabFromSearch(location.search) ?? "hoje");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const onAgencyPage = /\/squadia\/?$/.test(location.pathname);

  // Sidebar links navigate with `?tab=`; keep the visible tab in sync without
  // remounting the controller or losing form drafts.
  useEffect(() => {
    if (!onAgencyPage) return;
    const requested = tabFromSearch(location.search);
    if (requested) setTabState(requested);
  }, [location.search, onAgencyPage]);

  const setTab = useCallback(
    (next: AgencyTab) => {
      setTabState(next);
      if (!onAgencyPage) return;
      const params = new URLSearchParams(location.search);
      params.set("tab", next);
      navigate({ search: `?${params.toString()}` }, { replace: true });
    },
    [location.search, navigate, onAgencyPage],
  );

  const [bizForm, setBizForm] = useState<SquadiaBusinessContext>(EMPTY_CONTEXT);
  const [savingContext, setSavingContext] = useState(false);

  const [metaPeriod, setMetaPeriod] = useState("last_7d");
  const [metaInsights, setMetaInsights] = useState<MetaInsights | null>(null);
  const [metaCampaigns, setMetaCampaigns] = useState<MetaCampaign[]>([]);
  const [googleCampaigns, setGoogleCampaigns] = useState<GoogleCampaign[]>([]);
  const [campObjective, setCampObjective] = useState("whatsapp");
  const [campName, setCampName] = useState("");
  const [campBudget, setCampBudget] = useState("50");
  const [igImageUrl, setIgImageUrl] = useState("");
  const [igCaption, setIgCaption] = useState("");
  const [igScheduledAt, setIgScheduledAt] = useState(() =>
    toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [schedules, setSchedules] = useState<ScheduledPost[]>([]);

  const [waTo, setWaTo] = useState("");
  const [waMessage, setWaMessage] = useState("");
  const [waTemplate, setWaTemplate] = useState("");
  const [waTemplates, setWaTemplates] = useState<WhatsAppTemplate[]>([]);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadForm, setLeadForm] = useState({ name: "", phone: "", email: "", message: "" });
  const [savingLead, setSavingLead] = useState(false);

  const [reports, setReports] = useState<ReportSnapshot[]>([]);
  const [generatingReport, setGeneratingReport] = useState(false);

  const [diagnostics, setDiagnostics] = useState<SquadiaDiagnostics | null>(null);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);

  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [oauthBusy, setOAuthBusy] = useState<OAuthKind | null>(null);
  const [oauthUrl, setOauthUrl] = useState("");

  const [waProvider, setWaProvider] = useState<"cloud_api" | "evolution">("cloud_api");
  const [crmProvider, setCrmProvider] = useState<"webhook" | "hubspot" | "rdstation">("webhook");
  const [metaFields, setMetaFields] = useState({
    accessToken: "",
    adAccountId: "",
    instagramAccountId: "",
    pageId: "",
    pixelId: "",
  });
  const [waFields, setWaFields] = useState({
    accessToken: "",
    phoneNumberId: "",
    wabaId: "",
    evolutionUrl: "",
    evolutionApiKey: "",
    evolutionInstance: "",
  });
  const [googleFields, setGoogleFields] = useState({
    customerId: "",
    developerToken: "",
    accessToken: "",
    loginCustomerId: "",
  });
  const [ga4Fields, setGa4Fields] = useState({
    propertyId: "",
    measurementId: "",
    accessToken: "",
  });
  const [crmFields, setCrmFields] = useState({
    apiKey: "",
    webhookUrl: "",
  });
  const [oauthFields, setOauthFields] = useState({
    googleClientId: "",
    googleClientSecret: "",
    metaAppId: "",
    metaAppSecret: "",
  });

  const flash = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    if (kind === "err") return;
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null;
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const hydrateFromState = useCallback((next: SquadiaState, autoWizard: boolean) => {
    setState(next);
    setBizForm(next.businessContext);
    setWaProvider(next.maskedConfig.whatsappProvider);
    setCrmProvider(next.maskedConfig.crmProvider);
    setMetaFields((prev) => ({
      ...prev,
      adAccountId: next.maskedConfig.metaAdAccountId,
      instagramAccountId: next.maskedConfig.metaInstagramAccountId,
      pageId: next.maskedConfig.metaPageId,
      pixelId: next.maskedConfig.metaPixelId,
    }));
    setWaFields((prev) => ({
      ...prev,
      phoneNumberId: next.maskedConfig.whatsappPhoneNumberId,
      wabaId: next.maskedConfig.whatsappWabaId,
      evolutionUrl: next.maskedConfig.evolutionUrl,
      evolutionInstance: next.maskedConfig.evolutionInstance,
    }));
    setGoogleFields((prev) => ({
      ...prev,
      customerId: next.maskedConfig.googleAdsCustomerId,
      loginCustomerId: next.maskedConfig.googleAdsLoginCustomerId,
    }));
    setGa4Fields((prev) => ({
      ...prev,
      propertyId: next.maskedConfig.ga4PropertyId,
      measurementId: next.maskedConfig.ga4MeasurementId,
    }));
    setCrmFields((prev) => ({
      ...prev,
      webhookUrl: next.maskedConfig.crmWebhookUrl,
    }));
    setOauthFields((prev) => ({
      ...prev,
      googleClientId: next.maskedConfig.oauthGoogleClientId,
      metaAppId: next.maskedConfig.oauthMetaAppId,
    }));
    if (autoWizard && !next.wizardCompleted) {
      setWizardOpen(true);
      setWizardStep(1);
    }
  }, []);

  const [leadError, setLeadError] = useState(false);
  const [campaignError, setCampaignError] = useState(false);
  const loadLeads = useCallback(async () => {
    try {
      setLeads((await squadiaApi.listLeads()).leads);
      setLeadError(false);
    } catch {
      setLeadError(true);
    }
  }, []);

  const loadSchedules = useCallback(async () => {
    try {
      setSchedules((await squadiaApi.listSchedules()).schedules);
    } catch {
      // Secondary data.
    }
  }, []);

  const loadReports = useCallback(async () => {
    try {
      setReports((await squadiaApi.listReports()).reports);
    } catch {
      // Secondary data.
    }
  }, []);

  const loadState = useCallback(
    async (autoWizard = false) => {
      try {
        const next = await squadiaApi.getState();
        hydrateFromState(next, autoWizard);
        void loadLeads();
        void loadSchedules();
        void loadReports();
      } catch (err) {
        flash("err", errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [hydrateFromState, flash, loadLeads, loadSchedules, loadReports],
  );

  const loadMeta = useCallback(
    async (preset = metaPeriod, silent = true) => {
      try {
        const [insights, list] = await Promise.allSettled([
          squadiaApi.getMetaInsights(preset),
          squadiaApi.listMetaCampaigns(),
        ]);
        setCampaignError(list.status === "rejected");
        setMetaCampaigns(list.status === "fulfilled" ? list.value.campaigns : []);
        if (insights.status === "rejected") throw insights.reason;
        setMetaInsights(insights.value);
        if (list.status === "rejected" && !silent) flash("err", errorMessage(list.reason));
      } catch (err) {
        setMetaInsights(null);
        if (!silent) flash("err", errorMessage(err));
      }
    },
    [metaPeriod, flash],
  );

  useEffect(() => {
    setSquadiaCompanyId(selectedCompanyId);
    setLoading(true);
    void loadState(true);
  }, [selectedCompanyId, loadState]);

  useEffect(() => {
    if (state?.integrationsStatus.metaConfigured) {
      void loadMeta(metaPeriod, true);
    }
  }, [state?.integrationsStatus.metaConfigured, state?.maskedConfig.metaAdAccountId, metaPeriod, loadMeta]);

  async function handleSaveContext(event: FormEvent, goToNextStep = false) {
    event.preventDefault();
    setSavingContext(true);
    try {
      const res = await squadiaApi.saveContext(bizForm);
      setState((prev) =>
        prev ? { ...prev, businessContext: res.businessContext, wizardCompleted: res.wizardCompleted } : prev,
      );
      setBizForm(res.businessContext);
      flash("ok", "Informações do negócio salvas! Todos os especialistas já estão atualizados.");
      if (goToNextStep) setWizardStep(2);
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setSavingContext(false);
    }
  }

  async function handleSaveProvider(provider: string, values: Record<string, string>) {
    setSavingProvider(provider);
    try {
      const res = await squadiaApi.saveIntegration(provider, values);
      setState((prev) =>
        prev
          ? {
              ...prev,
              integrationsStatus: res.integrationsStatus,
              maskedConfig: res.maskedConfig,
            }
          : prev,
      );
      if (provider === "oauth_google") {
        setOauthFields((prev) => ({ ...prev, googleClientSecret: "" }));
      }
      if (provider === "oauth_meta") {
        setOauthFields((prev) => ({ ...prev, metaAppSecret: "" }));
      }
      flash("ok", "Conexão salva com segurança e sincronizada com a plataforma.");
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleTestProvider(provider: string) {
    setTestingProvider(provider);
    try {
      const res = await squadiaApi.testIntegration(provider);
      flash("ok", res.message);
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setTestingProvider(null);
    }
  }

  async function handleStartOAuth(kind: OAuthKind) {
    setOAuthBusy(kind);
    try {
      const res =
        kind === "meta" ? await squadiaApi.startMetaOAuth() : await squadiaApi.startGoogleOAuth(kind);
      setOauthUrl(res.url);
      let opened = false;
      try {
        await squadiaApi.openExternalUrl(res.url);
        opened = true;
      } catch {
        try {
          opened = Boolean(window.open(res.url, "_blank", "noopener,noreferrer"));
        } catch {
          opened = false;
        }
      }
      if (opened) {
        flash("ok", "Janela de autorização aberta. Conclua o login e volte para atualizar o status.");
      } else {
        flash("ok", "Clique em 'Abrir janela de autorização' para concluir o login.");
      }
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setOAuthBusy(null);
    }
  }

  async function handleCreateCampaign(event: FormEvent) {
    event.preventDefault();
    try {
      const created = await squadiaApi.createMetaCampaign({
        name: campName.trim(),
        objective: campObjective,
        dailyBudgetBrl: Number(campBudget) || undefined,
      });
      setCampName("");
      flash("ok", `Campanha "${created.name}" criada em modo PAUSADO para sua revisão.`);
      await loadMeta(metaPeriod, false);
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleToggleCampaign(campaign: MetaCampaign) {
    const activate = campaign.status !== "ACTIVE";
    try {
      await squadiaApi.toggleMetaCampaign(
        campaign.id,
        activate,
        activate ? campaign.lifetimeBudgetCents || campaign.dailyBudgetCents || undefined : undefined,
      );
      flash("ok", activate ? "Ativação solicitada. Confira a entrega em Resultados." : "Campanha pausada!");
      await loadMeta(metaPeriod, true);
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleUpdateBudget(campaign: MetaCampaign, value: number) {
    if (!Number.isFinite(value) || value < 5) {
      flash("err", "Informe um orçamento válido a partir de R$ 5,00.");
      return false;
    }
    if (!window.confirm(`Aprovar R$ ${value.toFixed(2)} por dia para ${campaign.name}?`)) return false;
    try {
      await squadiaApi.updateMetaBudget(campaign.id, value);
      flash(
        "ok",
        `Orçamento atualizado para ${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value)}/dia.`,
      );
      await loadMeta(metaPeriod, true);
      return true;
    } catch (err) {
      flash("err", errorMessage(err));
      return false;
    }
  }

  async function handlePublishInstagram(event?: { preventDefault(): void }) {
    event?.preventDefault();
    if (!window.confirm("Aprovar e publicar este post no Instagram? A publicação fica visível ao público.")) return;
    try {
      const res = await squadiaApi.publishInstagram(igImageUrl.trim(), igCaption.trim());
      setIgImageUrl("");
      setIgCaption("");
      flash("ok", `Post publicado no Instagram (ID: ${res.id}).`);
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleScheduleInstagram(event?: { preventDefault(): void }) {
    event?.preventDefault();
    const when = new Date(igScheduledAt);
    if (!igImageUrl.trim()) {
      flash("err", "Informe uma URL pública válida para a imagem.");
      return;
    }
    if (Number.isNaN(when.getTime())) {
      flash("err", "Informe data e hora válidas para o agendamento.");
      return;
    }
    if (!window.confirm("Aprovar o agendamento desta publicação no Instagram?")) return;
    try {
      const { schedule } = await squadiaApi.createSchedule({
        imageUrl: igImageUrl.trim(),
        caption: igCaption.trim(),
        scheduledAt: when.toISOString(),
      });
      flash("ok", `Post agendado para ${new Date(schedule.scheduledAt).toLocaleString("pt-BR")}.`);
      await loadSchedules();
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleCancelSchedule(id: string) {
    try {
      await squadiaApi.cancelSchedule(id);
      flash("ok", "Agendamento cancelado.");
      await loadSchedules();
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleRunDueSchedules() {
    try {
      const res = await squadiaApi.runDueSchedules();
      flash("ok", `${res.processed} agendamento(s) processado(s) agora.`);
      await loadSchedules();
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleLoadGoogleCampaigns() {
    try {
      const res = await squadiaApi.listGoogleCampaigns();
      setGoogleCampaigns(res.campaigns);
      flash("ok", `${res.campaigns.length} campanha(s) Google Ads carregada(s).`);
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleLoadTemplates() {
    try {
      const res = await squadiaApi.listWhatsAppTemplates();
      setWaTemplates(res.templates);
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleSendWhatsApp(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm("Aprovar o envio desta mensagem de WhatsApp?")) return;
    try {
      const res = await squadiaApi.sendWhatsApp({
        to: waTo.trim(),
        message: waMessage.trim(),
        templateName: waTemplate.trim() || null,
      });
      flash("ok", `Mensagem enviada para ${res.to} (${res.provider}).`);
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleCreateLead(event: FormEvent) {
    event.preventDefault();
    setSavingLead(true);
    try {
      await squadiaApi.createLead({
        name: leadForm.name.trim(),
        phone: leadForm.phone.trim(),
        email: leadForm.email.trim(),
        message: leadForm.message.trim(),
      });
      setLeadForm({ name: "", phone: "", email: "", message: "" });
      flash("ok", "Lead adicionado à sua lista.");
      await loadLeads();
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setSavingLead(false);
    }
  }

  async function handleUpdateLeadStatus(
    id: string,
    status: LeadStatus,
    saleCents?: number,
    campaignId?: string,
  ) {
    try {
      await squadiaApi.updateLeadStatus(id, status, saleCents, campaignId);
      if (saleCents) flash("ok", "Venda confirmada. Confira a atribuição em Resultados.");
      await loadLeads();
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function handleGenerateReport() {
    setGeneratingReport(true);
    try {
      const { report } = await squadiaApi.generateReport(metaPeriod);
      flash("ok", "Relatório gerado e salvo no histórico.");
      setReports((prev) => [report, ...prev]);
      void loadReports();
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setGeneratingReport(false);
    }
  }

  const loadDiagnostics = useCallback(async () => {
    setLoadingDiagnostics(true);
    try {
      setDiagnostics(await squadiaApi.getDiagnostics());
    } catch (err) {
      flash("err", errorMessage(err));
    } finally {
      setLoadingDiagnostics(false);
    }
  }, [flash]);

  async function loadRoutingAgents(): Promise<RoutingAgent[]> {
    if (!selectedCompanyId) return [];
    const agents = await api
      .get<RoutingAgent[]>(`/companies/${selectedCompanyId}/agents`)
      .catch(() => []);
    return Array.isArray(agents) ? agents : [];
  }

  async function handleDispatchPlaybook(title: string, description: string, agentTarget: string, stay = false) {
    if (!selectedCompanyId) {
      flash("err", "Nenhuma empresa selecionada ainda.");
      return;
    }
    try {
      const agents = await loadRoutingAgents();
      const found = findAgentByTarget(agents, agentTarget);
      if (!found)
        throw new Error(
          `Especialista "${agentTarget}" indisponível ou ambíguo. Confira a equipe em Minha agência antes de tentar novamente.`,
        );
      if (isAgentUnavailable(found)) {
        throw new Error(
          `Especialista "${found.name}" está pausado ou indisponível. Retome-o em Agentes antes de enviar novas demandas.`,
        );
      }

      const created = await api.post<{ id: string; identifier?: string }>(
        `/companies/${selectedCompanyId}/issues`,
        {
          title,
          description,
          priority: "medium",
          assigneeAgentId: found.id,
        },
      );
      flash("ok", `Demanda criada (${created.identifier ?? "nova tarefa"}) e enviada ao time!`);
      if (!stay) navigate(`/issues/${created.identifier ?? created.id}`);
      return created.identifier ?? created.id;
    } catch (err) {
      flash("err", errorMessage(err));
    }
  }

  async function openAgentChat(agentTarget: string) {
    const agents = await loadRoutingAgents();
    const found = findAgentByTarget(agents, agentTarget);
    const ref = found?.urlKey || found?.id;
    if (ref) {
      navigate(`/chats/${encodeURIComponent(ref)}`);
      return;
    }
    navigate("/chats");
  }

  function applyWhatsAppPreset(preset: "boas-vindas" | "d1" | "d3" | "d7") {
    const biz = bizForm.businessName || "nossa equipe";
    const offer = bizForm.mainOfferName || "nosso serviço";
    const map = {
      "boas-vindas": `Olá, [Nome]! Tudo bem? Aqui é da ${biz}. Obrigado pelo contato sobre ${offer}. Qual é o seu principal objetivo hoje para eu te indicar o melhor caminho?`,
      d1: `Oi, [Nome]! Só passando para facilitar: ficou alguma dúvida sobre ${offer} ou algum ponto que prefere ajustar antes de avançarmos?`,
      d3: `[Nome], lembrei de você por aqui. Um ponto que mais ajuda nossos clientes em ${offer} é ter clareza nos primeiros passos. Quer que eu te mande um resumo prático?`,
      d7: `[Nome], ainda faz sentido priorizar ${offer} este mês ou prefere retomarmos mais pra frente? Sem problema algum me avisar.`,
    };
    setWaMessage(map[preset]);
  }

  return {
    selectedCompanyId,
    dismiss: () => setNotice(null),
    retryState: () => loadState(true),
    leadError,
    campaignError,
    loadLeads,
    navigate,
    loading,
    state,
    wizardOpen,
    setWizardOpen,
    wizardStep,
    setWizardStep,
    tab,
    setTab,
    notice,
    flash,
    bizForm,
    setBizForm,
    savingContext,
    handleSaveContext,
    metaPeriod,
    setMetaPeriod,
    metaInsights,
    metaCampaigns,
    googleCampaigns,
    loadMeta,
    campObjective,
    setCampObjective,
    campName,
    setCampName,
    campBudget,
    setCampBudget,
    handleCreateCampaign,
    handleToggleCampaign,
    handleUpdateBudget,
    igImageUrl,
    setIgImageUrl,
    igCaption,
    setIgCaption,
    igScheduledAt,
    setIgScheduledAt,
    schedules,
    handlePublishInstagram,
    handleScheduleInstagram,
    handleCancelSchedule,
    handleRunDueSchedules,
    handleLoadGoogleCampaigns,
    waTo,
    setWaTo,
    waMessage,
    setWaMessage,
    waTemplate,
    setWaTemplate,
    waTemplates,
    handleLoadTemplates,
    handleSendWhatsApp,
    applyWhatsAppPreset,
    leads,
    leadForm,
    setLeadForm,
    savingLead,
    handleCreateLead,
    handleUpdateLeadStatus,
    reports,
    generatingReport,
    handleGenerateReport,
    diagnostics,
    loadingDiagnostics,
    loadDiagnostics,
    waProvider,
    setWaProvider,
    crmProvider,
    setCrmProvider,
    metaFields,
    setMetaFields,
    waFields,
    setWaFields,
    googleFields,
    setGoogleFields,
    ga4Fields,
    setGa4Fields,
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
    refreshState: () => loadState(false),
    handleDispatchPlaybook,
    openAgentChat,
  };
}

export type SquadiaController = ReturnType<typeof useSquadia>;
