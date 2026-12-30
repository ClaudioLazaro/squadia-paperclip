import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Gauge,
  Globe,
  History,
  Layers,
  Loader2,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  Rocket,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  creativeLandingApi,
  creativeStudioApi,
  getSquadiaSessionToken,
  type CreativeAsset,
  type CreativeLandingPayload,
  type CreativeLandingVersionDetail,
  type CreativeStudioProject,
} from "@/api/squadia";
import { useSquadiaText } from "@/i18n/squadia-text";
import { cn } from "@/lib/utils";
import { openUrlInDefaultBrowser } from "@/lib/open-external";

type LandingStudioProps = {
  companyId: string | null;
  clientId?: string;
  campaignId?: string;
  referenceAnalysisId?: string | null;
  initialProjectId?: string | null;
};

type Notice = { kind: "ok" | "err"; text: string } | null;
type PanelKey = "content" | "brand" | "forms" | "ai" | "quality" | "versions" | "ab" | "deliver";
type ViewportKey = "desktop" | "tablet" | "mobile";

const ARCHETYPE_OPTIONS: Array<{ value: string; label: string; idea: string }> = [
  { value: "auto", label: "IA escolhe (recomendado)", idea: "Descreva o negócio; a IA escolhe o arquétipo, a direção de arte e a arquitetura." },
  { value: "saas", label: "SaaS / software", idea: "Produto SaaS com demonstração interativa, calculadora de ROI e planos." },
  { value: "restaurant", label: "Restaurante / delivery", idea: "Restaurante com cardápio por categorias, reserva e pedido por WhatsApp." },
  { value: "launch", label: "Lançamento de produto", idea: "Revelação cinematográfica do produto com lista de espera." },
  { value: "lead-capture", label: "Captação de leads", idea: "Página de agendamento em etapas com prova de processo e WhatsApp." },
  { value: "agency", label: "Agência / marketing", idea: "Portfólio editorial com estudos de caso conceituais e formulário de contato." },
  { value: "digital-product", label: "Venda de produto digital", idea: "Página longa de vendas com oferta única, módulos e garantia." },
  { value: "three-d", label: "Experiência 3D interativa", idea: "Palco Three.js com produto giratório, acabamentos e reserva." },
  { value: "custom", label: "Personalizado (direção livre)", idea: "Use o briefing e as instruções para conduzir a direção criativa." },
];

const FONT_OPTIONS = ["Inter", "Poppins", "DM Serif Display", "Bebas Neue", "system-ui"];
const SECTION_TYPE_OPTIONS = ["statement", "problem", "product-demo", "features", "showcase", "visual-break", "specs", "comparison", "pricing", "calculator", "process", "who-for", "faq", "form", "cta", "contact"];

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
}
function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}
function tokenizedUrl(base: string, extra?: Record<string, string | undefined>): string {
  if (!base) return base;
  const params = new URLSearchParams();
  const token = getSquadiaSessionToken();
  if (token) params.set("token", token);
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  if (!qs) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${qs}`;
}
function formatDate(value: unknown): string {
  const raw = asString(value);
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString();
}
function sectionTitle(section: Record<string, any>): string {
  const props = asRecord(section.props);
  return asString(props.headline) || asString(props.title) || asString(section.label) || asString(section.id);
}

export function LandingStudio({ companyId, clientId, campaignId, referenceAnalysisId, initialProjectId }: LandingStudioProps) {
  const tr = useSquadiaText();
  const [notice, setNotice] = useState<Notice>(null);
  const noticeTimer = useRef<number | null>(null);
  const showNotice = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 9000);
  }, []);
  useEffect(() => () => { if (noticeTimer.current) window.clearTimeout(noticeTimer.current); }, []);
  const openInDefaultBrowser = useCallback(async (rawUrl: string) => {
    if (!rawUrl) return;
    const ok = await openUrlInDefaultBrowser(rawUrl);
    if (!ok) showNotice("err", tr("Não foi possível abrir no navegador padrão."));
  }, [showNotice, tr]);

  const [projects, setProjects] = useState<CreativeStudioProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string>(initialProjectId ?? "");
  const [payload, setPayload] = useState<CreativeLandingPayload | null>(null);
  const [loadingProject, setLoadingProject] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [progress, setProgress] = useState(0);

  // Create form
  const [createPrompt, setCreatePrompt] = useState("");
  const [createArchetype, setCreateArchetype] = useState("auto");
  const [createName, setCreateName] = useState("");
  const [createObjective, setCreateObjective] = useState("");
  const [logoAssetId, setLogoAssetId] = useState("");
  const [heroAssetId, setHeroAssetId] = useState("");
  const [refAssetId, setRefAssetId] = useState("");
  const [analyzingRef, setAnalyzingRef] = useState(false);
  const [refAnalysisId, setRefAnalysisId] = useState<string>(referenceAnalysisId ?? "");
  const [refAnalysisSummary, setRefAnalysisSummary] = useState<Record<string, any> | null>(null);
  const [assets, setAssets] = useState<CreativeAsset[]>([]);

  // Preview
  const [viewport, setViewport] = useState<ViewportKey>("desktop");
  const [previewNonce, setPreviewNonce] = useState(1);
  const [previewVariant, setPreviewVariant] = useState<string>("");

  // Editor panels
  const [panel, setPanel] = useState<PanelKey>("content");
  const [heroDraft, setHeroDraft] = useState({ headline: "", subheadline: "", eyebrow: "", primaryCta: "", primaryHref: "" });
  const [themeDraft, setThemeDraft] = useState<{ palette: Record<string, string>; heading: string; body: string; dark: boolean; motion: string }>({
    palette: { primary: "#0F6B4F", accent: "#D89B3C", background: "#F7F5EF", surface: "#FFFFFF", ink: "#13201B", muted: "#59645E", border: "#DDE3DE", surfaceAlt: "#EDF1EC" },
    heading: "Poppins", body: "Inter", dark: false, motion: "subtle",
  });
  const [seoDraft, setSeoDraft] = useState({ title: "", description: "", canonical: "" });
  const [integrationsDraft, setIntegrationsDraft] = useState<Record<string, string>>({});
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [sectionDraft, setSectionDraft] = useState<Record<string, string>>({ label: "", headline: "", subheadline: "", title: "", description: "", text: "", body: "", primaryCta: "", secondaryCta: "" });
  const [newSectionType, setNewSectionType] = useState("faq");
  const [aiInstruction, setAiInstruction] = useState("");

  // Results
  const [auditResult, setAuditResult] = useState<Record<string, any> | null>(null);
  const [renderResult, setRenderResult] = useState<Record<string, any> | null>(null);
  const [optimizeResult, setOptimizeResult] = useState<Record<string, any> | null>(null);
  const [exportFormat, setExportFormat] = useState("zip");
  const [exportResult, setExportResult] = useState<Record<string, any> | null>(null);
  const [publishAdapter, setPublishAdapter] = useState("local");
  const [publishResult, setPublishResult] = useState<Record<string, any> | null>(null);
  const [publishForm, setPublishForm] = useState({
    siteName: "", authorize: false, branch: "", teamId: "", projectName: "", accountId: "", siteId: "",
    endpoint: "", bucket: "", region: "", prefix: "", apiBaseUrl: "", publicBaseUrl: "",
    tokenRef: "", accessKeyIdRef: "", secretAccessKeyRef: "", sessionTokenRef: "", webhookSecretRef: "",
  });
  const [abResult, setAbResult] = useState<Record<string, any> | null>(null);
  const [abName, setAbName] = useState("Teste A/B do hero");
  const [abHypothesis, setAbHypothesis] = useState("Uma variação de headline/CTA aumenta a conversão principal sem perder clareza.");
  const [abHeadlineB, setAbHeadlineB] = useState("");
  const [abCtaB, setAbCtaB] = useState("");
  const [abTestId, setAbTestId] = useState("");
  const [evalA, setEvalA] = useState({ visitors: "", conversions: "" });
  const [evalB, setEvalB] = useState({ visitors: "", conversions: "" });

  // Versions
  const [compareVersion, setCompareVersion] = useState<number | null>(null);
  const [compareDetail, setCompareDetail] = useState<CreativeLandingVersionDetail | null>(null);
  const [comparing, setComparing] = useState(false);

  const doc = asRecord(payload?.document);
  const sections = useMemo(() => asArray(doc.sections).map((entry) => asRecord(entry)), [doc.sections]);
  const forms = useMemo(() => asArray(doc.forms).map((entry) => asRecord(entry)), [doc.forms]);
  const abTests = useMemo(() => asArray(doc.abTests).map((entry) => asRecord(entry)), [doc.abTests]);
  const heroSection = useMemo(() => sections.find((s) => s.type === "hero") ?? null, [sections]);
  const selectedSection = useMemo(() => sections.find((s) => s.id === selectedSectionId) ?? null, [sections, selectedSectionId]);
  const imageAssets = useMemo(() => assets.filter((asset) => /^image\//i.test(asset.contentType || "") && asset.status !== "archived"), [assets]);
  const palette = asRecord(asRecord(doc.theme).palette);

  const loadProjects = useCallback(async () => {
    if (!companyId) return;
    setProjectsLoading(true);
    try {
      const response = await creativeStudioApi.listProjects(companyId, { kind: "landing", limit: 60 });
      setProjects(response.projects ?? []);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    } finally {
      setProjectsLoading(false);
    }
  }, [companyId, showNotice]);

  const loadAssets = useCallback(async () => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.listAssets(companyId, { limit: 120 });
      setAssets(response.assets ?? []);
    } catch {
      setAssets([]);
    }
  }, [companyId]);

  const loadProject = useCallback(async (projectId: string) => {
    if (!companyId || !projectId) return;
    setLoadingProject(true);
    try {
      const response = await creativeLandingApi.getProject(companyId, projectId);
      setActiveProjectId(projectId);
      setPayload(response);
      setPreviewNonce((n) => n + 1);
      try { window.history.replaceState(null, "", `/studio?project=${encodeURIComponent(projectId)}&tab=landing`); } catch { /* ignore */ }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingProject(false);
    }
  }, [companyId, showNotice]);

  useEffect(() => { void loadProjects(); void loadAssets(); }, [loadProjects, loadAssets]);
  useEffect(() => {
    if (!companyId || !initialProjectId) return;
    if (initialProjectId !== activeProjectId || !payload) void loadProject(initialProjectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, initialProjectId]);

  // Hydrate drafts when the document version changes.
  useEffect(() => {
    if (!payload) return;
    const d = asRecord(payload.document);
    const h = asArray(d.sections).map((s) => asRecord(s)).find((s) => s.type === "hero") ?? {};
    const hp = asRecord(h.props);
    setHeroDraft({
      headline: asString(hp.headline),
      subheadline: asString(hp.subheadline),
      eyebrow: asString(hp.eyebrow),
      primaryCta: asString(hp.primaryCta),
      primaryHref: asString(hp.primaryHref),
    });
    const th = asRecord(d.theme);
    const pal = asRecord(th.palette);
    setThemeDraft({
      palette: Object.fromEntries(Object.keys(paletteKeys).map((key) => [key, asString(pal[key]) || paletteKeys[key as keyof typeof paletteKeys]])),
      heading: asString(asRecord(th.fonts).heading) || "Poppins",
      body: asString(asRecord(th.fonts).body) || "Inter",
      dark: th.dark === true,
      motion: asString(th.motion) || "subtle",
    });
    const seo = asRecord(d.seo);
    setSeoDraft({ title: asString(seo.title), description: asString(seo.description), canonical: asString(seo.canonical) });
    const integ = asRecord(d.integrations);
    setIntegrationsDraft({
      whatsappNumber: asString(integ.whatsappNumber),
      whatsappMessage: asString(integ.whatsappMessage),
      checkoutUrl: asString(integ.checkoutUrl),
      leadEndpoint: asString(integ.leadEndpoint),
      eventsEndpoint: asString(integ.eventsEndpoint),
      webhookUrl: asString(integ.webhookUrl),
      crmWebhookUrl: asString(integ.crmWebhookUrl),
      cdpWebhookUrl: asString(integ.cdpWebhookUrl),
      analyticsWebhookUrl: asString(integ.analyticsWebhookUrl),
    });
    setAbResult(null);
    setCompareVersion(null);
    setCompareDetail(null);
    if (payload.landing?.lastAudit && Object.keys(asRecord(payload.landing.lastAudit)).length > 0) {
      setAuditResult((prev) => prev ?? { passed: payload.landing.lastAudit?.passed, scores: payload.landing.lastAudit?.scores, criticalFailures: payload.landing.lastAudit?.criticalFailures, checkedAt: payload.landing.lastAudit?.checkedAt, fromMeta: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload?.sourceHash, payload?.project?.id]);

  useEffect(() => {
    if (!selectedSection) {
      setSectionDraft({ label: "", headline: "", subheadline: "", title: "", description: "", text: "", body: "", primaryCta: "", secondaryCta: "" });
      return;
    }
    const props = asRecord(selectedSection.props);
    setSectionDraft({
      label: asString(selectedSection.label),
      headline: asString(props.headline),
      subheadline: asString(props.subheadline),
      title: asString(props.title),
      description: asString(props.description),
      text: asString(props.text),
      body: asString(props.body),
      primaryCta: asString(props.primaryCta),
      secondaryCta: asString(props.secondaryCta),
    });
  }, [selectedSectionId, selectedSection, payload?.sourceHash]);

  const pollJob = useCallback((starter: () => Promise<{ jobId: string }>, label: string, onDone: (result: Record<string, any>) => Promise<void> | void) => {
    if (!companyId) return;
    setBusy(true);
    setBusyLabel(label);
    setProgress(2);
    void (async () => {
      try {
        const accepted = await starter();
        const startedAt = Date.now();
        const tick = async () => {
          try {
            const response = await creativeStudioApi.getJob(companyId, accepted.jobId);
            setProgress(Number(response.job.progress) || 0);
            if (response.job.progressLabel) setBusyLabel(response.job.progressLabel);
            if (["succeeded", "failed", "canceled", "timed_out"].includes(response.job.status)) {
              setBusy(false);
              setBusyLabel("");
              if (response.job.status === "succeeded") {
                setProgress(100);
                await onDone(asRecord(response.job.result));
              } else {
                showNotice("err", response.job.error || tr("A operação da landing page falhou."));
              }
              return;
            }
          } catch (err) {
            setBusy(false);
            setBusyLabel("");
            showNotice("err", err instanceof Error ? err.message : String(err));
            return;
          }
          if (Date.now() - startedAt < 30 * 60 * 1000) window.setTimeout(() => { void tick(); }, 1500);
          else { setBusy(false); setBusyLabel(""); showNotice("err", tr("Tempo esgotado aguardando a operação da landing page.")); }
        };
        void tick();
      } catch (err) {
        setBusy(false);
        setBusyLabel("");
        showNotice("err", err instanceof Error ? err.message : String(err));
      }
    })();
  }, [companyId, showNotice, tr]);

  const refreshAfterJob = useCallback(async (projectId?: string, message?: string) => {
    const id = projectId || activeProjectId;
    if (!id) return;
    await loadProject(id);
    if (message) showNotice("ok", message);
  }, [activeProjectId, loadProject, showNotice]);

  // --- Actions ---

  const analyzeReference = () => {
    if (!companyId || !refAssetId) { showNotice("err", tr("Selecione uma imagem de referência da biblioteca.")); return; }
    setAnalyzingRef(true);
    pollJob(
      () => creativeLandingApi.analyzeReference(companyId, { assetId: refAssetId, clientId: clientId || undefined, campaignId: campaignId || undefined, platform: "custom", visualReview: false }),
      tr("Analisando referência visual (princípios, sem cópia)"),
      (result) => {
        setAnalyzingRef(false);
        const id = asString(result.analysisId || result.memoryId);
        if (id) setRefAnalysisId(id);
        setRefAnalysisSummary(asRecord(result.analysis));
        showNotice("ok", tr("Referência analisada: princípios extraídos para orientar a direção de arte."));
      },
    );
  };

  const createLanding = () => {
    if (!companyId) return;
    if (!createPrompt.trim() && !createName.trim()) { showNotice("err", tr("Descreva o negócio e o objetivo da página.")); return; }
    pollJob(
      () => creativeLandingApi.create(companyId, {
        archetype: createArchetype === "auto" ? undefined : createArchetype,
        prompt: createPrompt.trim() || undefined,
        name: createName.trim() || undefined,
        objective: createObjective.trim() || undefined,
        logoAssetId: logoAssetId || undefined,
        heroAssetId: heroAssetId || undefined,
        referenceAnalysisId: refAnalysisId || undefined,
        clientId: clientId || undefined,
        campaignId: campaignId || undefined,
      }),
      tr("Criando landing page (estratégia, direção de arte e ativos originais)"),
      async (result) => {
        const projectId = asString(result.projectId);
        await loadProjects();
        await loadAssets();
        if (projectId) await loadProject(projectId);
        showNotice("ok", tr("Landing page criada e versionada. Use o preview ao lado para revisar."));
      },
    );
  };

  const applyEdits = (operations: Array<Record<string, unknown>>, label: string) => {
    if (!companyId || !activeProjectId || operations.length === 0) return;
    pollJob(
      () => creativeLandingApi.edit(companyId, activeProjectId, { operations }),
      label,
      async (result) => {
        if (result.preserved !== undefined || result.changed !== undefined) {
          const warnings = asArray(result.warnings).map((w) => String(w));
          await refreshAfterJob(activeProjectId, warnings.length > 0 ? warnings.join(" · ") : tr("Alterações salvas em uma nova versão."));
        } else {
          await refreshAfterJob(activeProjectId, tr("Nova versão salva."));
        }
      },
    );
  };

  const saveHero = () => {
    if (!heroSection) return;
    const props: Record<string, unknown> = {};
    for (const key of ["headline", "subheadline", "eyebrow", "primaryCta", "primaryHref"] as const) {
      const value = heroDraft[key].trim();
      if (value !== asString(asRecord(heroSection.props)[key])) props[key] = value;
    }
    if (Object.keys(props).length === 0) { showNotice("ok", tr("Nenhuma alteração no hero.")); return; }
    applyEdits([{ type: "update_section", sectionId: heroSection.id, patch: { props } }], tr("Atualizando hero"));
  };

  const saveSection = () => {
    if (!selectedSection) return;
    const currentProps = asRecord(selectedSection.props);
    const props: Record<string, unknown> = {};
    for (const key of ["headline", "subheadline", "title", "description", "text", "body", "primaryCta", "secondaryCta"] as const) {
      const nextValue = sectionDraft[key] ?? "";
      const prevValue = asString(currentProps[key]);
      if (nextValue.trim() !== prevValue) props[key] = nextValue.trim();
    }
    const patch: Record<string, unknown> = {};
    if (Object.keys(props).length > 0) patch.props = props;
    if ((sectionDraft.label ?? "").trim() !== asString(selectedSection.label)) patch.label = (sectionDraft.label ?? "").trim();
    if (Object.keys(patch).length === 0) { showNotice("ok", tr("Nenhuma alteração nesta seção.")); return; }
    applyEdits([{ type: "update_section", sectionId: selectedSection.id, patch }], tr("Atualizando seção"));
  };

  const moveSection = (sectionId: string, direction: "up" | "down") => {
    applyEdits([{ type: "move_section", sectionId, direction }], tr("Reordenando seções"));
  };

  const removeSection = (sectionId: string) => {
    applyEdits([{ type: "remove_section", sectionId }], tr("Removendo seção"));
  };

  const addSection = () => {
    const props: Record<string, unknown> = { title: `Nova seção (${newSectionType})`, description: "Edite o conteúdo desta seção para alinhar à proposta da página." };
    if (newSectionType === "faq") props.items = [{ question: "Pergunta frequente?", answer: "Resposta objetiva e verificável." }];
    if (newSectionType === "statement") props.text = "Uma afirmação editorial que resume a proposta.";
    if (newSectionType === "cta") props.primaryCta = "Falar com a equipe";
    applyEdits([{ type: "add_section", section: { type: newSectionType, label: newSectionType, props } }], tr("Adicionando seção"));
  };

  const saveBrand = () => {
    const operations: Array<Record<string, unknown>> = [{
      type: "set_theme",
      palette: themeDraft.palette,
      fonts: { heading: themeDraft.heading, body: themeDraft.body },
      dark: themeDraft.dark,
      motion: themeDraft.motion,
    }];
    applyEdits(operations, tr("Aplicando cores, tipografia e movimento"));
  };

  const saveSeoAndIntegrations = () => {
    const operations: Array<Record<string, unknown>> = [];
    const seo: Record<string, unknown> = { title: seoDraft.title.trim(), description: seoDraft.description.trim() };
    if (seoDraft.canonical.trim()) seo.canonical = seoDraft.canonical.trim();
    if (seo.title !== asString(asRecord(doc.seo).title) || seo.description !== asString(asRecord(doc.seo).description)) operations.push({ type: "set_seo", seo });
    const currentInteg = asRecord(doc.integrations);
    const integPatch: Record<string, unknown> = {};
    for (const key of Object.keys(integrationsDraft)) {
      const value = (integrationsDraft[key] ?? "").trim();
      if (value !== asString(currentInteg[key])) integPatch[key] = value;
    }
    if (Object.keys(integPatch).length > 0) operations.push({ type: "set_integrations", integrations: integPatch });
    if (operations.length === 0) { showNotice("ok", tr("Nenhuma alteração em SEO/integrações.")); return; }
    applyEdits(operations, tr("Atualizando SEO, formulários e integrações"));
  };

  const saveFormField = (formId: string, patch: Record<string, unknown>) => {
    applyEdits([{ type: "set_form", formId, patch }], tr("Atualizando formulário"));
  };

  const runAiInstruction = () => {
    if (!aiInstruction.trim()) return;
    pollJob(
      () => creativeLandingApi.edit(companyId as string, activeProjectId, { instruction: aiInstruction.trim() }),
      tr("Aplicando edição com IA"),
      async () => {
        setAiInstruction("");
        await refreshAfterJob(activeProjectId, tr("Edição incremental aplicada com IA."));
      },
    );
  };

  const runAudit = () => {
    if (!companyId || !activeProjectId) return;
    pollJob(
      () => creativeLandingApi.audit(companyId, activeProjectId, { threshold: 85, visualReview: false }),
      tr("Auditando qualidade (estático + Chromium headless)"),
      async (result) => {
        setAuditResult(result);
        await refreshAfterJob(activeProjectId);
        showNotice("ok", asRecord(result).passed === true ? tr("Auditoria aprovada no limiar de qualidade.") : tr("Auditoria concluída com pontos a corrigir."));
      },
    );
  };

  const runOptimize = () => {
    if (!companyId || !activeProjectId) return;
    pollJob(
      () => creativeLandingApi.optimize(companyId, activeProjectId, { threshold: 85, cycles: 2 }),
      tr("Otimizando com ciclo auditar → corrigir → reavaliar"),
      async (result) => {
        setOptimizeResult(result);
        const report = asRecord(result.finalReport);
        if (Object.keys(report).length > 0) setAuditResult(report);
        await refreshAfterJob(activeProjectId);
        showNotice("ok", tr("Ciclo de otimização concluído."));
      },
    );
  };

  const runRender = () => {
    if (!companyId || !activeProjectId) return;
    pollJob(
      () => creativeLandingApi.render(companyId, activeProjectId, { viewports: ["desktop", "tablet", "mobile"] }),
      tr("Renderizando screenshots reais em Chromium headless"),
      async (result) => {
        setRenderResult(result);
        await refreshAfterJob(activeProjectId, tr("Render concluído nos três viewports."));
      },
    );
  };

  const runExport = () => {
    if (!companyId || !activeProjectId) return;
    pollJob(
      () => creativeLandingApi.exportPage(companyId, activeProjectId, { format: exportFormat }),
      tr("Exportando código-fonte editável"),
      (result) => {
        setExportResult(result);
        showNotice("ok", tr("Exportação concluída."));
      },
    );
  };

  const runPublish = () => {
    if (!companyId || !activeProjectId) return;
    const external = publishAdapter !== "local";
    if (external && !publishForm.authorize) {
      showNotice("err", tr("Publicação externa exige marcar a autorização explícita."));
      return;
    }
    const body: Record<string, unknown> = {
      adapter: publishAdapter,
      authorize: publishForm.authorize === true,
      siteName: publishForm.siteName.trim() || undefined,
      branch: publishForm.branch.trim() || undefined,
      teamId: publishForm.teamId.trim() || undefined,
      projectName: publishForm.projectName.trim() || undefined,
      accountId: publishForm.accountId.trim() || undefined,
      siteId: publishForm.siteId.trim() || undefined,
      endpoint: publishForm.endpoint.trim() || undefined,
      bucket: publishForm.bucket.trim() || undefined,
      region: publishForm.region.trim() || undefined,
      prefix: publishForm.prefix.trim() || undefined,
      apiBaseUrl: publishForm.apiBaseUrl.trim() || undefined,
      publicBaseUrl: publishForm.publicBaseUrl.trim() || undefined,
      tokenRef: publishForm.tokenRef.trim() || undefined,
      accessKeyIdRef: publishForm.accessKeyIdRef.trim() || undefined,
      secretAccessKeyRef: publishForm.secretAccessKeyRef.trim() || undefined,
      sessionTokenRef: publishForm.sessionTokenRef.trim() || undefined,
      webhookSecretRef: publishForm.webhookSecretRef.trim() || undefined,
    };
    pollJob(
      () => creativeLandingApi.publish(companyId, activeProjectId, body),
      external ? tr("Publicando em provedor externo") : tr("Publicando site local"),
      async (result) => {
        setPublishResult(result);
        await refreshAfterJob(activeProjectId);
        if (result.published === true) showNotice("ok", tr("Landing page publicada."));
        else if (result.authorizationRequired === true) showNotice("err", tr("Publicação externa requer autorização explícita."));
      },
    );
  };

  const createAbTest = () => {
    if (!companyId || !activeProjectId) return;
    if (!abHeadlineB.trim() && !abCtaB.trim()) { showNotice("err", tr("Informe ao menos um headline ou CTA alternativo para a variante B.")); return; }
    const variant: Record<string, unknown> = {};
    if (abHeadlineB.trim()) variant.headline = abHeadlineB.trim();
    if (abCtaB.trim()) variant.primaryCta = abCtaB.trim();
    pollJob(
      () => creativeLandingApi.abTest(companyId, activeProjectId, { action: "create", name: abName.trim() || undefined, hypothesis: abHypothesis.trim() || undefined, variant }),
      tr("Configurando teste A/B"),
      async (result) => {
        setAbResult(result);
        setAbTestId(asString(asRecord(result.test).id) || "hero-test");
        await refreshAfterJob(activeProjectId, tr("Teste A/B configurado."));
      },
    );
  };

  const evaluateAbTest = () => {
    if (!companyId || !activeProjectId) return;
    const results = [
      { variant: "a", visitors: Number(evalA.visitors) || 0, conversions: Number(evalA.conversions) || 0 },
      { variant: "b", visitors: Number(evalB.visitors) || 0, conversions: Number(evalB.conversions) || 0 },
    ].filter((entry) => entry.visitors > 0);
    if (results.length === 0) { showNotice("err", tr("Informe resultados reais observados (visitantes e conversões).")); return; }
    pollJob(
      () => creativeLandingApi.abTest(companyId, activeProjectId, { action: "evaluate", testId: abTestId || abTests[0]?.id || undefined, results }),
      tr("Avaliando significância estatística do teste A/B"),
      async (result) => {
        setAbResult(result);
        await refreshAfterJob(activeProjectId, tr("Avaliação A/B registrada na versão."));
      },
    );
  };

  const loadCompare = async (version: number) => {
    if (!companyId || !activeProjectId) return;
    setComparing(true);
    try {
      const detail = await creativeLandingApi.getVersion(companyId, activeProjectId, version);
      setCompareVersion(version);
      setCompareDetail(detail);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    } finally {
      setComparing(false);
    }
  };

  const restoreVersion = (version: number) => {
    if (!companyId || !activeProjectId) return;
    pollJob(
      () => creativeLandingApi.edit(companyId, activeProjectId, { rollbackVersion: version }),
      tr("Restaurando versão anterior"),
      async () => {
        setCompareVersion(null);
        setCompareDetail(null);
        await refreshAfterJob(activeProjectId, tr("Versão restaurada como nova versão."));
      },
    );
  };

  const refreshPreview = () => {
    if (!companyId || !activeProjectId) return;
    pollJob(
      () => creativeLandingApi.preview(companyId, activeProjectId, {}),
      tr("Regenerando preview isolado"),
      async () => {
        await refreshAfterJob(activeProjectId);
      },
    );
  };

  const downloadArtifact = async (artifactId: string, filename: string) => {
    if (!companyId || !artifactId) return;
    try {
      const blob = await creativeStudioApi.fetchArtifactBlob(companyId, artifactId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename || "landing-artifact";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  };

  const previewSrc = payload?.previewUrl
    ? tokenizedUrl(payload.previewUrl, { v: String(previewNonce), variant: previewVariant || undefined })
    : "";
  const publicPreviewHref = payload?.previewUrl ? tokenizedUrl(payload.previewUrl) : "";
  const landingPublication = asRecord(payload?.landing?.publication);
  const publishedLocalUrl = asString(asRecord(landingPublication.local).siteUrl);
  const publishedExternalUrl = asString(asRecord(landingPublication.external).url);
  const browserOpenHref = publicPreviewHref || publishedLocalUrl || publishedExternalUrl;

  const auditScores = asRecord(auditResult?.scores);
  const auditPassed = auditResult?.passed === true;
  const auditCritical = asArray(auditResult?.criticalFailures).map((entry) => String(entry));

  const sectionDiffRows = useMemo(() => {
    if (!compareDetail || !payload) return [];
    const older = asRecord(compareDetail.landing);
    const current = asRecord(payload.document);
    const oldHero = asArray(older.sections).map((s) => asRecord(s)).find((s) => s.type === "hero") ?? {};
    const newHero = heroSection ?? {};
    const oldProps = asRecord(oldHero.props);
    const newProps = asRecord(newHero.props);
    const oldTheme = asRecord(older.theme);
    const newTheme = asRecord(current.theme);
    const rows: Array<{ label: string; before: string; after: string }> = [
      { label: "Headline", before: asString(oldProps.headline), after: asString(newProps.headline) },
      { label: "Subheadline", before: asString(oldProps.subheadline), after: asString(newProps.subheadline) },
      { label: "CTA principal", before: asString(oldProps.primaryCta), after: asString(newProps.primaryCta) },
      { label: "Cor primária", before: asString(asRecord(oldTheme.palette).primary), after: asString(asRecord(newTheme.palette).primary) },
      { label: "Cor de fundo", before: asString(asRecord(oldTheme.palette).background), after: asString(asRecord(newTheme.palette).background) },
      { label: "Fonte de título", before: asString(asRecord(oldTheme.fonts).heading), after: asString(asRecord(newTheme.fonts).heading) },
      { label: "SEO title", before: asString(asRecord(older.seo).title), after: asString(asRecord(current.seo).title) },
      {
        label: "Seções",
        before: asArray(older.sections).map((s) => asString(asRecord(s).id)).join(", "),
        after: asArray(current.sections).map((s) => asString(asRecord(s).id)).join(", "),
      },
    ];
    return rows;
  }, [compareDetail, payload, heroSection]);

  const panelButtons: Array<{ key: PanelKey; label: string; icon: ReactNode }> = [
    { key: "content", label: tr("Conteúdo"), icon: <Layers className="size-4" /> },
    { key: "brand", label: tr("Marca"), icon: <Palette className="size-4" /> },
    { key: "forms", label: tr("Formulário e SEO"), icon: <Globe className="size-4" /> },
    { key: "ai", label: tr("Editar com IA"), icon: <Wand2 className="size-4" /> },
    { key: "quality", label: tr("Qualidade"), icon: <Gauge className="size-4" /> },
    { key: "versions", label: tr("Versões"), icon: <History className="size-4" /> },
    { key: "ab", label: tr("Teste A/B"), icon: <Sparkles className="size-4" /> },
    { key: "deliver", label: tr("Exportar e publicar"), icon: <Rocket className="size-4" /> },
  ];

  const inputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40";
  const labelClass = "mb-1 block text-xs font-medium text-muted-foreground";

  return (
    <div className="space-y-4">
      {notice && (
        <div role="status" className={cn("flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm", notice.kind === "ok" ? "squadia-notice-ok" : "squadia-notice-err")}>
          <span>{notice.text}</span>
          <button type="button" className="opacity-70 hover:opacity-100" onClick={() => setNotice(null)} aria-label={tr("Fechar aviso")}>×</button>
        </div>
      )}

      {/* Creation + project picker */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Sparkles className="size-4" /> {tr("Nova landing page com IA")}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {tr("Descreva o negócio, o público e o objetivo comercial. A IA define estratégia, arquitetura, direção de arte própria (sem clichês de IA), copy, SEO e ativos originais.")}
          </p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className={labelClass} htmlFor="landing-prompt">{tr("O que a página precisa vender ou converter?")}</label>
              <textarea id="landing-prompt" className={cn(inputClass, "min-h-[84px]")} value={createPrompt} onChange={(e) => setCreatePrompt(e.target.value)}
                placeholder={tr("Ex.: Landing page para vender o Café Aurora, torra artesanal em grãos, com assinatura mensal e entrega em 48h em São Paulo. Público: amantes de café especial.")} />
            </div>
            <div>
              <label className={labelClass} htmlFor="landing-archetype">{tr("Arquétipo / direção")}</label>
              <select id="landing-archetype" className={inputClass} value={createArchetype} onChange={(e) => setCreateArchetype(e.target.value)}>
                {ARCHETYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{tr(option.label)}</option>)}
              </select>
              <p className="mt-1 text-[11px] text-muted-foreground">{tr(ARCHETYPE_OPTIONS.find((o) => o.value === createArchetype)?.idea ?? "")}</p>
            </div>
            <div>
              <label className={labelClass} htmlFor="landing-name">{tr("Nome do projeto (opcional)")}</label>
              <input id="landing-name" className={inputClass} value={createName} onChange={(e) => setCreateName(e.target.value)} placeholder={tr("Ex.: Café Aurora — assinatura")} />
              <label className={cn(labelClass, "mt-2")} htmlFor="landing-objective">{tr("Objetivo (opcional)")}</label>
              <input id="landing-objective" className={inputClass} value={createObjective} onChange={(e) => setCreateObjective(e.target.value)} placeholder={tr("Ex.: gerar assinaturas pelo WhatsApp")} />
            </div>
            <div>
              <label className={labelClass} htmlFor="landing-logo">{tr("Logo da biblioteca (opcional)")}</label>
              <select id="landing-logo" className={inputClass} value={logoAssetId} onChange={(e) => setLogoAssetId(e.target.value)}>
                <option value="">{tr("Gerar logotipo original para a página")}</option>
                {imageAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="landing-hero">{tr("Imagem principal da biblioteca (opcional)")}</label>
              <select id="landing-hero" className={inputClass} value={heroAssetId} onChange={(e) => setHeroAssetId(e.target.value)}>
                <option value="">{tr("Gerar imagens originais (sem placeholders finais)")}</option>
                {imageAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="landing-ref">{tr("Referência visual (opcional, da biblioteca)")}</label>
              <div className="flex gap-2">
                <select id="landing-ref" className={inputClass} value={refAssetId} onChange={(e) => setRefAssetId(e.target.value)}>
                  <option value="">{tr("Sem referência")}</option>
                  {imageAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
                </select>
                <Button type="button" variant="outline" size="sm" disabled={!refAssetId || analyzingRef || busy} onClick={analyzeReference}>
                  {analyzingRef ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
                </Button>
              </div>
              {refAnalysisId && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {tr("Referência analisada:")} {asArray(refAnalysisSummary?.learnFrom).slice(0, 2).map(String).join(" · ") || refAnalysisId}
                </p>
              )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={busy || !companyId} onClick={createLanding}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Sparkles className="mr-1.5 size-4" />} {tr("Criar landing page")}
            </Button>
            {busy && (
              <span className="text-xs text-muted-foreground">
                {busyLabel} {progress > 0 ? `(${Math.round(progress)}%)` : ""}
              </span>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-foreground">{tr("Projetos de landing page")}</div>
            <Button type="button" variant="ghost" size="sm" disabled={projectsLoading} onClick={() => void loadProjects()}>
              <RefreshCw className={cn("size-4", projectsLoading && "animate-spin")} />
            </Button>
          </div>
          <div className="mt-2 max-h-[290px] space-y-1.5 overflow-y-auto pr-1">
            {projects.length === 0 && !projectsLoading && (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">{tr("Nenhuma landing page ainda. Crie a primeira descrevendo o negócio ao lado.")}</p>
            )}
            {projects.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => void loadProject(project.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition",
                  project.id === activeProjectId ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">{project.name}</span>
                  <span className="text-muted-foreground">{tr("v")}{project.version} · {formatDate(project.updatedAt)}</span>
                </span>
                {project.id === activeProjectId && <CheckCircle2 className="size-4 shrink-0 text-primary" />}
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Active project workspace */}
      {payload && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          {/* Preview */}
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-foreground">{payload.project.name}</div>
                <div className="text-[11px] text-muted-foreground">
                  {asString(doc.archetype)} · {asString(asRecord(doc.artDirection).name)} · v{payload.project.version} · {asString(payload.sourceHash).slice(0, 12)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(["desktop", "tablet", "mobile"] as ViewportKey[]).map((vp) => (
                  <Button key={vp} type="button" size="sm" variant={viewport === vp ? "default" : "outline"} onClick={() => setViewport(vp)} aria-label={vp}>
                    {vp === "desktop" ? <Monitor className="size-4" /> : vp === "tablet" ? <Tablet className="size-4" /> : <Smartphone className="size-4" />}
                  </Button>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={refreshPreview} disabled={busy} title={tr("Atualizar preview isolado")}>
                  <RefreshCw className="size-4" />
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void openInDefaultBrowser(browserOpenHref)} disabled={!browserOpenHref} title={tr("Abrir no navegador padrão")}>
                  <ExternalLink className="mr-1 size-3.5" /> {tr("Abrir no navegador")}
                </Button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{tr("Variante no preview:")}</span>
              {(["", "a", "b"] as const).map((variant) => (
                <button key={variant || "none"} type="button" onClick={() => setPreviewVariant(variant)} className={cn("rounded-full border px-2.5 py-0.5", previewVariant === variant ? "border-primary bg-primary/10 text-foreground" : "border-border")}>
                  {variant === "" ? tr("Original") : variant.toUpperCase()}
                </button>
              ))}
              <span className="ml-auto">{tr("CSP estrita, sem rede, formulários em modo prévia")}</span>
            </div>
            <div className="mt-3 overflow-auto rounded-xl border border-border bg-muted/30 p-3">
              <div className={cn("mx-auto bg-white shadow-sm transition-all", viewport === "desktop" ? "w-full" : viewport === "tablet" ? "w-[834px] max-w-full" : "w-[390px] max-w-full")}>
                {loadingProject && !previewSrc ? (
                  <div className="flex h-[520px] items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
                ) : previewSrc ? (
                  <iframe
                    key={`${previewSrc}`}
                    title={tr("Preview da landing page")}
                    src={previewSrc}
                    className="block w-full rounded-lg border-0 bg-white"
                    style={{ height: viewport === "mobile" ? 760 : viewport === "tablet" ? 820 : 680 }}
                    sandbox="allow-scripts allow-same-origin allow-popups"
                  />
                ) : (
                  <div className="flex h-[520px] items-center justify-center text-sm text-muted-foreground">{tr("Preview indisponível.")}</div>
                )}
              </div>
            </div>
            {payload.landing?.publication && Object.keys(asRecord(payload.landing.publication)).length > 0 && (
              <div className="mt-3 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                <div className="font-medium text-foreground">{tr("Publicação")}</div>
                {asString(asRecord(asRecord(payload.landing.publication).local).siteUrl) && (
                  <div className="mt-1">
                    {tr("Site local:")}{" "}
                    <button type="button" className="text-primary underline" onClick={() => void openInDefaultBrowser(publishedLocalUrl)}>
                      {publishedLocalUrl}
                    </button>
                  </div>
                )}
                {asString(asRecord(asRecord(payload.landing.publication).external).url) && (
                  <div className="mt-1">
                    {tr("Externo:")}{" "}
                    <button type="button" className="text-primary underline" onClick={() => void openInDefaultBrowser(publishedExternalUrl)}>
                      {publishedExternalUrl}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Editor panels */}
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap gap-1.5">
              {panelButtons.map((item) => (
                <Button key={item.key} type="button" size="sm" variant={panel === item.key ? "default" : "outline"} onClick={() => setPanel(item.key)}>
                  {item.icon}
                  <span className="ml-1.5">{item.label}</span>
                </Button>
              ))}
            </div>

            <div className="mt-4 space-y-4">
              {panel === "content" && (
                <>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Hero (abertura)")}</div>
                    <div className="mt-2 grid gap-2">
                      <div>
                        <label className={labelClass}>{tr("Sobrancelha (eyebrow)")}</label>
                        <input className={inputClass} value={heroDraft.eyebrow} onChange={(e) => setHeroDraft({ ...heroDraft, eyebrow: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelClass}>{tr("Headline")}</label>
                        <textarea className={cn(inputClass, "min-h-[56px]")} value={heroDraft.headline} onChange={(e) => setHeroDraft({ ...heroDraft, headline: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelClass}>{tr("Subheadline")}</label>
                        <textarea className={cn(inputClass, "min-h-[56px]")} value={heroDraft.subheadline} onChange={(e) => setHeroDraft({ ...heroDraft, subheadline: e.target.value })} />
                      </div>
                      <div className="grid gap-2 md:grid-cols-2">
                        <div>
                          <label className={labelClass}>{tr("CTA principal")}</label>
                          <input className={inputClass} value={heroDraft.primaryCta} onChange={(e) => setHeroDraft({ ...heroDraft, primaryCta: e.target.value })} />
                        </div>
                        <div>
                          <label className={labelClass}>{tr("Âncora/link do CTA")}</label>
                          <input className={inputClass} value={heroDraft.primaryHref} onChange={(e) => setHeroDraft({ ...heroDraft, primaryHref: e.target.value })} placeholder="#formulario" />
                        </div>
                      </div>
                      <div>
                        <Button type="button" size="sm" disabled={busy} onClick={saveHero}>{tr("Salvar hero")}</Button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Seções")}</div>
                      <div className="flex items-center gap-1.5">
                        <select className="rounded-md border border-border bg-background px-2 py-1 text-xs" value={newSectionType} onChange={(e) => setNewSectionType(e.target.value)}>
                          {SECTION_TYPE_OPTIONS.map((type) => <option key={type} value={type}>{type}</option>)}
                        </select>
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={addSection}><Plus className="mr-1 size-3.5" />{tr("Adicionar")}</Button>
                      </div>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {sections.map((section, index) => {
                        const id = asString(section.id);
                        return (
                          <div key={id} className={cn("flex items-center gap-1.5 rounded-lg border px-2 py-1.5", selectedSectionId === id ? "border-primary bg-primary/5" : "border-border")}>
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelectedSectionId(id)}>
                              <span className="block truncate text-xs font-medium text-foreground">{index + 1}. {sectionTitle(section)}</span>
                              <span className="text-[11px] text-muted-foreground">{asString(section.type)}{section.variant ? ` · ${asString(section.variant)}` : ""}</span>
                            </button>
                            <Button type="button" size="sm" variant="ghost" disabled={busy || index === 0} onClick={() => moveSection(id, "up")} aria-label={tr("Mover para cima")}><ArrowUp className="size-3.5" /></Button>
                            <Button type="button" size="sm" variant="ghost" disabled={busy || index === sections.length - 1} onClick={() => moveSection(id, "down")} aria-label={tr("Mover para baixo")}><ArrowDown className="size-3.5" /></Button>
                            <Button type="button" size="sm" variant="ghost" disabled={busy || asString(section.type) === "hero"} onClick={() => removeSection(id)} aria-label={tr("Remover seção")}><Trash2 className="size-3.5" /></Button>
                          </div>
                        );
                      })}
                    </div>
                    {selectedSection && (
                      <div className="mt-3 rounded-lg border border-border p-3">
                        <div className="text-xs font-medium text-foreground">{tr("Editar seção:")} {asString(selectedSection.id)}</div>
                        <div className="mt-2 grid gap-2">
                          <div>
                            <label className={labelClass}>{tr("Rótulo interno")}</label>
                            <input className={inputClass} value={sectionDraft.label ?? ""} onChange={(e) => setSectionDraft({ ...sectionDraft, label: e.target.value })} />
                          </div>
                          {["headline", "title", "subheadline", "description", "text", "body", "primaryCta", "secondaryCta"].map((key) => (
                            <div key={key}>
                              <label className={labelClass}>{key}</label>
                              <textarea className={cn(inputClass, "min-h-[44px]")} value={sectionDraft[key] ?? ""} onChange={(e) => setSectionDraft({ ...sectionDraft, [key]: e.target.value })} />
                            </div>
                          ))}
                          <div>
                            <Button type="button" size="sm" disabled={busy} onClick={saveSection}>{tr("Salvar seção")}</Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {panel === "brand" && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Paleta, tipografia e movimento")}</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {Object.keys(paletteKeys).map((key) => (
                      <div key={key}>
                        <label className={labelClass}>{key} ({tr("token")})</label>
                        <div className="flex items-center gap-2">
                          <input type="color" className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent" value={/^#[0-9a-fA-F]{6}$/.test(themeDraft.palette[key] ?? "") ? themeDraft.palette[key] : "#000000"} onChange={(e) => setThemeDraft({ ...themeDraft, palette: { ...themeDraft.palette, [key]: e.target.value.toUpperCase() } })} />
                          <input className={inputClass} value={themeDraft.palette[key] ?? ""} onChange={(e) => setThemeDraft({ ...themeDraft, palette: { ...themeDraft.palette, [key]: e.target.value } })} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className={labelClass}>{tr("Fonte de títulos")}</label>
                      <select className={inputClass} value={themeDraft.heading} onChange={(e) => setThemeDraft({ ...themeDraft, heading: e.target.value })}>
                        {FONT_OPTIONS.map((font) => <option key={font} value={font}>{font}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>{tr("Fonte de corpo")}</label>
                      <select className={inputClass} value={themeDraft.body} onChange={(e) => setThemeDraft({ ...themeDraft, body: e.target.value })}>
                        {FONT_OPTIONS.map((font) => <option key={font} value={font}>{font}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>{tr("Movimento")}</label>
                      <select className={inputClass} value={themeDraft.motion} onChange={(e) => setThemeDraft({ ...themeDraft, motion: e.target.value })}>
                        <option value="none">none</option>
                        <option value="subtle">subtle</option>
                        <option value="expressive">expressive</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>{tr("Tema")}</label>
                      <select className={inputClass} value={themeDraft.dark ? "dark" : "light"} onChange={(e) => setThemeDraft({ ...themeDraft, dark: e.target.value === "dark" })}>
                        <option value="light">{tr("Claro")}</option>
                        <option value="dark">{tr("Escuro")}</option>
                      </select>
                    </div>
                  </div>
                  <Button type="button" size="sm" disabled={busy} onClick={saveBrand}>{tr("Aplicar tema")}</Button>
                </div>
              )}

              {panel === "forms" && (
                <div className="space-y-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("SEO")}</div>
                  <div className="grid gap-2">
                    <div>
                      <label className={labelClass}>{tr("Title (SEO)")}</label>
                      <input className={inputClass} value={seoDraft.title} onChange={(e) => setSeoDraft({ ...seoDraft, title: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelClass}>{tr("Meta description")}</label>
                      <textarea className={cn(inputClass, "min-h-[52px]")} value={seoDraft.description} onChange={(e) => setSeoDraft({ ...seoDraft, description: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelClass}>{tr("URL canônica (opcional)")}</label>
                      <input className={inputClass} value={seoDraft.canonical} onChange={(e) => setSeoDraft({ ...seoDraft, canonical: e.target.value })} placeholder="https://www.exemplo.com/" />
                    </div>
                  </div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Integrações de conversão")}</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {([
                      ["whatsappNumber", "WhatsApp (DDI+DDD+número)"],
                      ["whatsappMessage", "Mensagem padrão do WhatsApp"],
                      ["checkoutUrl", "Link de checkout"],
                      ["leadEndpoint", "Endpoint de leads"],
                      ["eventsEndpoint", "Endpoint de eventos"],
                      ["webhookUrl", "Webhook geral"],
                      ["crmWebhookUrl", "Webhook de CRM"],
                      ["cdpWebhookUrl", "Webhook de CDP"],
                      ["analyticsWebhookUrl", "Webhook de analytics"],
                    ] as Array<[string, string]>).map(([key, label]) => (
                      <div key={key}>
                        <label className={labelClass}>{tr(label)}</label>
                        <input className={inputClass} value={integrationsDraft[key] ?? ""} onChange={(e) => setIntegrationsDraft({ ...integrationsDraft, [key]: e.target.value })} />
                      </div>
                    ))}
                  </div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Formulários")}</div>
                  {forms.map((form) => {
                    const id = asString(form.id);
                    return (
                      <div key={id} className="rounded-lg border border-border p-3">
                        <div className="text-xs font-medium text-foreground">{asString(form.name) || id} · {asString(form.mode)} · {asArray(form.steps).length} {tr("etapa(s)")}</div>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <div>
                            <label className={labelClass}>{tr("Texto do botão")}</label>
                            <input className={inputClass} defaultValue={asString(form.submitLabel)} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== asString(form.submitLabel)) saveFormField(id, { submitLabel: e.target.value.trim() }); }} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Título de sucesso")}</label>
                            <input className={inputClass} defaultValue={asString(form.successTitle)} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== asString(form.successTitle)) saveFormField(id, { successTitle: e.target.value.trim() }); }} />
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">{tr("Consentimento LGPD, honeypot anti-spam e captura de UTMs são obrigatórios e aplicados automaticamente.")}</p>
                      </div>
                    );
                  })}
                  <Button type="button" size="sm" disabled={busy} onClick={saveSeoAndIntegrations}>{tr("Salvar SEO e integrações")}</Button>
                </div>
              )}

              {panel === "ai" && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Edição incremental com IA")}</div>
                  <textarea className={cn(inputClass, "min-h-[96px]")} value={aiInstruction} onChange={(e) => setAiInstruction(e.target.value)}
                    placeholder={tr('Ex.: troque o título para "Café especial torrado toda semana" · cor primária #1B4332 · remova a seção de comparação · mova a seção de planos para cima')} />
                  <Button type="button" size="sm" disabled={busy || !aiInstruction.trim()} onClick={runAiInstruction}>
                    <Wand2 className="mr-1.5 size-4" /> {tr("Aplicar instrução")}
                  </Button>
                  <p className="text-[11px] text-muted-foreground">{tr("A edição é incremental: apenas o que você pediu muda; o restante da página permanece igual e cada alteração gera uma nova versão.")}</p>
                </div>
              )}

              {panel === "quality" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" disabled={busy} onClick={runAudit}><Gauge className="mr-1.5 size-4" />{tr("Auditar qualidade")}</Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={runOptimize}><Sparkles className="mr-1.5 size-4" />{tr("Otimizar (auto-correção)")}</Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={runRender}><Monitor className="mr-1.5 size-4" />{tr("Renderizar (screenshots)")}</Button>
                  </div>
                  {auditResult && (
                    <div className="rounded-lg border border-border p-3 text-xs">
                      <div className="flex items-center gap-2">
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium", auditPassed ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300")}>
                          {auditPassed ? <CheckCircle2 className="size-3.5" /> : <Gauge className="size-3.5" />}
                          {auditPassed ? tr("Aprovada") : tr("Ajustes recomendados")} · {String(auditScores.overall ?? "—")}/100
                        </span>
                        <span className="text-muted-foreground">{formatDate(auditResult.checkedAt)}</span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {["seo", "accessibility", "performance", "conversion", "content", "security", "antiSlop", "brand", "responsive", "forms", "visual"].map((key) => (
                          <div key={key} className="flex items-center justify-between rounded bg-muted/40 px-2 py-1">
                            <span className="text-muted-foreground">{key}</span>
                            <span className="font-medium text-foreground">{String(auditScores[key] ?? "—")}</span>
                          </div>
                        ))}
                      </div>
                      {auditCritical.length > 0 && (
                        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-red-600 dark:text-red-400">
                          {auditCritical.slice(0, 6).map((item, i) => <li key={i}>{item}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                  {optimizeResult && (
                    <div className="rounded-lg border border-border p-3 text-xs">
                      <div className="font-medium text-foreground">{tr("Otimização")} · {optimizeResult.changed === true ? tr("nova versão") : tr("sem alterações")}</div>
                      {asArray(optimizeResult.applied).length > 0 && (
                        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                          {asArray(optimizeResult.applied).slice(0, 8).map((item, i) => <li key={i}>{String(item)}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                  {renderResult && (
                    <div className="rounded-lg border border-border p-3 text-xs">
                      <div className="font-medium text-foreground">{tr("Render")} · {asArray(renderResult.screenshots).length} screenshots · {asString(asRecord(renderResult.browser))}</div>
                      <ul className="mt-1 space-y-0.5 text-muted-foreground">
                        {asArray(renderResult.screenshots).map((shot, i) => {
                          const entry = asRecord(shot);
                          const artifact = asRecord(entry.artifact);
                          const artifactId = asString(artifact.artifactId || artifact.id);
                          return (
                            <li key={i} className="flex items-center justify-between gap-2">
                              <span>{asString(entry.viewport)} · {asString(entry.filename)}</span>
                              {artifactId && (
                                <Button type="button" size="sm" variant="ghost" onClick={() => void downloadArtifact(artifactId, asString(entry.filename))}>
                                  <Download className="size-3.5" />
                                </Button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {panel === "versions" && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Histórico de versões")}</div>
                  {payload.versions.length === 0 && <p className="text-xs text-muted-foreground">{tr("Nenhuma versão registrada.")}</p>}
                  <div className="max-h-[280px] space-y-1.5 overflow-y-auto pr-1">
                    {payload.versions.map((version) => (
                      <div key={version.id} className={cn("flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs", version.version === payload.project.version ? "border-primary/60 bg-primary/5" : "border-border")}>
                        <div className="min-w-0">
                          <div className="font-medium text-foreground">v{version.version} {version.version === payload.project.version ? `· ${tr("atual")}` : ""}</div>
                          <div className="truncate text-muted-foreground">{formatDate(version.createdAt)} · {asString(asRecord(version.summary).note) || asString(version.sha256).slice(0, 10)}</div>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          {version.version !== payload.project.version && (
                            <>
                              <Button type="button" size="sm" variant="outline" disabled={comparing || busy} onClick={() => void loadCompare(version.version)}>{tr("Comparar")}</Button>
                              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => restoreVersion(version.version)}>{tr("Restaurar")}</Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {compareDetail && compareVersion !== null && (
                    <div className="rounded-lg border border-border p-3 text-xs">
                      <div className="font-medium text-foreground">{tr("Comparação:")} v{compareVersion} → v{payload.project.version}</div>
                      <div className="mt-2 space-y-1.5">
                        {sectionDiffRows.map((row) => (
                          <div key={row.label} className={cn("rounded px-2 py-1", row.before !== row.after ? "bg-amber-500/10" : "bg-muted/30")}>
                            <div className="font-medium text-foreground">{row.label}</div>
                            <div className="text-muted-foreground">v{compareVersion}: {row.before || "—"}</div>
                            <div className="text-foreground">v{payload.project.version}: {row.after || "—"}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {panel === "ab" && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Teste A/B do hero")}</div>
                  <div className="grid gap-2">
                    <div>
                      <label className={labelClass}>{tr("Nome do teste")}</label>
                      <input className={inputClass} value={abName} onChange={(e) => setAbName(e.target.value)} />
                    </div>
                    <div>
                      <label className={labelClass}>{tr("Hipótese")}</label>
                      <input className={inputClass} value={abHypothesis} onChange={(e) => setAbHypothesis(e.target.value)} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className={labelClass}>{tr("Headline da variante B")}</label>
                        <input className={inputClass} value={abHeadlineB} onChange={(e) => setAbHeadlineB(e.target.value)} placeholder={asString(asRecord(heroSection?.props).headline).slice(0, 60)} />
                      </div>
                      <div>
                        <label className={labelClass}>{tr("CTA da variante B")}</label>
                        <input className={inputClass} value={abCtaB} onChange={(e) => setAbCtaB(e.target.value)} />
                      </div>
                    </div>
                    <div>
                      <Button type="button" size="sm" disabled={busy} onClick={createAbTest}>{tr("Criar/atualizar teste A/B")}</Button>
                    </div>
                  </div>
                  {asArray(doc.abTests).length > 0 && (
                    <div className="rounded-lg border border-border p-3 text-xs">
                      <div className="font-medium text-foreground">{tr("Testes configurados")}</div>
                      {asArray(doc.abTests).map((test, i) => {
                        const t = asRecord(test);
                        return (
                          <button key={i} type="button" onClick={() => setAbTestId(asString(t.id))} className={cn("mt-1 block w-full rounded border px-2 py-1 text-left", abTestId === asString(t.id) ? "border-primary bg-primary/5" : "border-border")}>
                            <span className="font-medium">{asString(t.name)}</span> · {asString(t.id)} · {asString(t.status)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="rounded-lg border border-border p-3 text-xs">
                    <div className="font-medium text-foreground">{tr("Avaliar resultados reais observados")}</div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelClass}>{tr("A · visitantes")}</label>
                        <input className={inputClass} type="number" min={0} value={evalA.visitors} onChange={(e) => setEvalA({ ...evalA, visitors: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelClass}>{tr("A · conversões")}</label>
                        <input className={inputClass} type="number" min={0} value={evalA.conversions} onChange={(e) => setEvalA({ ...evalA, conversions: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelClass}>{tr("B · visitantes")}</label>
                        <input className={inputClass} type="number" min={0} value={evalB.visitors} onChange={(e) => setEvalB({ ...evalB, visitors: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelClass}>{tr("B · conversões")}</label>
                        <input className={inputClass} type="number" min={0} value={evalB.conversions} onChange={(e) => setEvalB({ ...evalB, conversions: e.target.value })} />
                      </div>
                    </div>
                    <div className="mt-2">
                      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={evaluateAbTest}>{tr("Avaliar significância")}</Button>
                    </div>
                    {abResult?.evaluation && (
                      <div className="mt-2 rounded bg-muted/40 p-2">
                        <div>{tr("Confiança:")} {String(asRecord(abResult.evaluation).confidence ?? "—")}% · {tr("Vencedor:")} {asString(asRecord(abResult.evaluation).winner) || tr("nenhum (sem significância)")}</div>
                        <div className="text-muted-foreground">{asString(asRecord(abResult.evaluation).recommendation)}</div>
                      </div>
                    )}
                    {abResult && !abResult.evaluation && asString(abResult.message) && (
                      <p className="mt-2 text-muted-foreground">{asString(abResult.message)}</p>
                    )}
                  </div>
                </div>
              )}

              {panel === "deliver" && (
                <div className="space-y-4">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Exportar código-fonte independente")}</div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <select className="rounded-md border border-border bg-background px-2 py-1.5 text-sm" value={exportFormat} onChange={(e) => setExportFormat(e.target.value)}>
                        <option value="zip">ZIP estático (HTML/CSS/JS/ativos)</option>
                        <option value="html">HTML único autocontido</option>
                        <option value="react">Projeto React + Vite (ZIP)</option>
                        <option value="astro">Projeto Astro (ZIP)</option>
                        <option value="json">Documento-fonte JSON</option>
                      </select>
                      <Button type="button" size="sm" disabled={busy} onClick={runExport}><Download className="mr-1.5 size-4" />{tr("Exportar")}</Button>
                    </div>
                    {exportResult && (
                      <div className="mt-2 rounded-lg border border-border p-3 text-xs">
                        <div className="font-medium text-foreground">{asString(exportResult.filename)} · {Math.round((Number(exportResult.byteSize) || 0) / 1024)} KB · {String(exportResult.files ?? 1)} {tr("arquivo(s)")}</div>
                        {asString(asRecord(exportResult.artifact).artifactId) && (
                          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => void downloadArtifact(asString(asRecord(exportResult.artifact).artifactId), asString(exportResult.filename))}>
                            <Download className="mr-1.5 size-3.5" />{tr("Baixar artefato")}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-border pt-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Publicar")}</div>
                    <div className="mt-2 grid gap-2">
                      <div>
                        <label className={labelClass}>{tr("Adaptador")}</label>
                        <select className={inputClass} value={publishAdapter} onChange={(e) => { setPublishAdapter(e.target.value); setPublishResult(null); }}>
                          <option value="local">{tr("Local (servidor do SquadIA, sem credenciais)")}</option>
                          <option value="cloudflare_pages">Cloudflare Pages</option>
                          <option value="vercel">Vercel</option>
                          <option value="netlify">Netlify</option>
                          <option value="s3">S3-compatível (S3/R2/MinIO)</option>
                          <option value="custom_server">{tr("Servidor próprio (ZIP via endpoint)")}</option>
                        </select>
                      </div>
                      <div>
                        <label className={labelClass}>{tr("Nome do site")}</label>
                        <input className={inputClass} value={publishForm.siteName} onChange={(e) => setPublishForm({ ...publishForm, siteName: e.target.value })} placeholder="meu-site" />
                      </div>
                      {publishAdapter === "cloudflare_pages" && (
                        <>
                          <div>
                            <label className={labelClass}>{tr("Conta Cloudflare (accountId)")}</label>
                            <input className={inputClass} value={publishForm.accountId} onChange={(e) => setPublishForm({ ...publishForm, accountId: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Branch (opcional)")}</label>
                            <input className={inputClass} value={publishForm.branch} onChange={(e) => setPublishForm({ ...publishForm, branch: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Referência do segredo do token (tokenRef)")}</label>
                            <input className={inputClass} value={publishForm.tokenRef} onChange={(e) => setPublishForm({ ...publishForm, tokenRef: e.target.value })} placeholder="vault://cloudflare-pages-token" />
                          </div>
                        </>
                      )}
                      {publishAdapter === "vercel" && (
                        <>
                          <div>
                            <label className={labelClass}>{tr("Projeto Vercel (opcional)")}</label>
                            <input className={inputClass} value={publishForm.projectName} onChange={(e) => setPublishForm({ ...publishForm, projectName: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Time Vercel (opcional)")}</label>
                            <input className={inputClass} value={publishForm.teamId} onChange={(e) => setPublishForm({ ...publishForm, teamId: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Referência do segredo do token (tokenRef)")}</label>
                            <input className={inputClass} value={publishForm.tokenRef} onChange={(e) => setPublishForm({ ...publishForm, tokenRef: e.target.value })} placeholder="vault://vercel-token" />
                          </div>
                        </>
                      )}
                      {publishAdapter === "netlify" && (
                        <>
                          <div>
                            <label className={labelClass}>{tr("Site ID Netlify (opcional)")}</label>
                            <input className={inputClass} value={publishForm.siteId} onChange={(e) => setPublishForm({ ...publishForm, siteId: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Referência do segredo do token (tokenRef)")}</label>
                            <input className={inputClass} value={publishForm.tokenRef} onChange={(e) => setPublishForm({ ...publishForm, tokenRef: e.target.value })} placeholder="vault://netlify-token" />
                          </div>
                        </>
                      )}
                      {publishAdapter === "s3" && (
                        <>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div>
                              <label className={labelClass}>{tr("Bucket")}</label>
                              <input className={inputClass} value={publishForm.bucket} onChange={(e) => setPublishForm({ ...publishForm, bucket: e.target.value })} />
                            </div>
                            <div>
                              <label className={labelClass}>{tr("Região")}</label>
                              <input className={inputClass} value={publishForm.region} onChange={(e) => setPublishForm({ ...publishForm, region: e.target.value })} placeholder="us-east-1" />
                            </div>
                            <div>
                              <label className={labelClass}>{tr("Prefixo (opcional)")}</label>
                              <input className={inputClass} value={publishForm.prefix} onChange={(e) => setPublishForm({ ...publishForm, prefix: e.target.value })} placeholder="sites/meu-site" />
                            </div>
                            <div>
                              <label className={labelClass}>{tr("Endpoint S3-compatível (opcional)")}</label>
                              <input className={inputClass} value={publishForm.endpoint} onChange={(e) => setPublishForm({ ...publishForm, endpoint: e.target.value })} placeholder="https://<account>.r2.cloudflarestorage.com" />
                            </div>
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Referência accessKeyId (accessKeyIdRef)")}</label>
                            <input className={inputClass} value={publishForm.accessKeyIdRef} onChange={(e) => setPublishForm({ ...publishForm, accessKeyIdRef: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Referência secretAccessKey (secretAccessKeyRef)")}</label>
                            <input className={inputClass} value={publishForm.secretAccessKeyRef} onChange={(e) => setPublishForm({ ...publishForm, secretAccessKeyRef: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("URL pública base (opcional)")}</label>
                            <input className={inputClass} value={publishForm.publicBaseUrl} onChange={(e) => setPublishForm({ ...publishForm, publicBaseUrl: e.target.value })} />
                          </div>
                        </>
                      )}
                      {publishAdapter === "custom_server" && (
                        <>
                          <div>
                            <label className={labelClass}>{tr("Endpoint de publicação (POST recebe ZIP)")}</label>
                            <input className={inputClass} value={publishForm.endpoint} onChange={(e) => setPublishForm({ ...publishForm, endpoint: e.target.value })} placeholder="https://sites.exemplo.com/deploy" />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("URL pública base (opcional)")}</label>
                            <input className={inputClass} value={publishForm.publicBaseUrl} onChange={(e) => setPublishForm({ ...publishForm, publicBaseUrl: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass}>{tr("Referência do segredo do token (tokenRef, opcional)")}</label>
                            <input className={inputClass} value={publishForm.tokenRef} onChange={(e) => setPublishForm({ ...publishForm, tokenRef: e.target.value })} />
                          </div>
                        </>
                      )}
                      {publishAdapter !== "local" && (
                        <label className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                          <input type="checkbox" className="mt-0.5" checked={publishForm.authorize} onChange={(e) => setPublishForm({ ...publishForm, authorize: e.target.checked })} />
                          <span>{tr("Autorizo publicar esta landing page em um provedor externo usando as credenciais referenciadas. Sem esta confirmação nada é enviado.")}</span>
                        </label>
                      )}
                      <div>
                        <Button type="button" size="sm" disabled={busy || (publishAdapter !== "local" && !publishForm.authorize)} onClick={runPublish}>
                          <Rocket className="mr-1.5 size-4" /> {publishAdapter === "local" ? tr("Publicar localmente") : tr("Publicar externamente")}
                        </Button>
                      </div>
                    </div>
                    {publishResult && (
                      <div className="mt-2 rounded-lg border border-border p-3 text-xs">
                        {publishResult.published === true ? (
                          <>
                            <div className="font-medium text-foreground">{tr("Publicado com sucesso via")} {asString(publishResult.adapter)}</div>
                            {asString(publishResult.url) && (
                              <div className="mt-1 flex flex-wrap items-center gap-2">
                                <button type="button" className="text-primary underline break-all text-left" onClick={() => void openInDefaultBrowser(asString(publishResult.url))}>
                                  {asString(publishResult.url)}
                                </button>
                                <Button type="button" size="sm" variant="outline" onClick={() => void openInDefaultBrowser(asString(publishResult.url))}>
                                  <ExternalLink className="mr-1 size-3.5" /> {tr("Abrir no navegador")}
                                </Button>
                              </div>
                            )}
                            {asString(publishResult.leadEndpoint) && <div className="mt-1 text-muted-foreground">{tr("Endpoint de leads:")} {asString(publishResult.leadEndpoint)}</div>}
                            {asString(publishResult.deploymentId) && <div className="text-muted-foreground">Deployment: {asString(publishResult.deploymentId)}</div>}
                          </>
                        ) : (
                          <>
                            <div className="font-medium text-foreground">{tr("Autorização necessária")}</div>
                            <div className="text-muted-foreground">{asString(publishResult.message)}</div>
                          </>
                        )}
                        {asArray(publishResult.warnings).length > 0 && (
                          <ul className="mt-1 list-disc pl-4 text-amber-600 dark:text-amber-400">
                            {asArray(publishResult.warnings).map((w, i) => <li key={i}>{String(w)}</li>)}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const paletteKeys: Record<string, string> = {
  primary: "#0F6B4F",
  accent: "#D89B3C",
  background: "#F7F5EF",
  surface: "#FFFFFF",
  ink: "#13201B",
  muted: "#59645E",
  border: "#DDE3DE",
  surfaceAlt: "#EDF1EC",
};
