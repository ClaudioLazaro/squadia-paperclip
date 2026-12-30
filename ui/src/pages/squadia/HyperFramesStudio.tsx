import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Download,
  Film,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { creativeStudioApi, getSquadiaSessionToken, type CreativeRenderJob, type CreativeStudioProject, type CreativeStudioVersion } from "@/api/squadia";
import { useSquadiaText } from "@/i18n/squadia-text";
import { cn } from "@/lib/utils";

const HfScriptId = "hyperframes-player-script";
const CURATED_COMPONENTS = [
  { id: "grain-overlay", label: "Grain Overlay (textura de filme)" },
  { id: "cinematic-zoom", label: "Cinematic Zoom (transição)" },
  { id: "bar-chart-race", label: "Bar Chart Race (dados)" },
  { id: "lt-clean-bar", label: "Lower Third limpo" },
  { id: "whip-pan", label: "Whip Pan (transição)" },
];
const TEMPLATES = [
  { value: "ad", label: "Anúncio animado" },
  { value: "institutional", label: "Institucional multicenas" },
  { value: "product", label: "Apresentação de produto" },
  { value: "vertical", label: "Vertical com legendas animadas" },
  { value: "data", label: "Visualização de dados animada" },
  { value: "explainer", label: "Vídeo explicativo" },
  { value: "kinetic", label: "Animação tipográfica" },
];
const RESOLUTIONS = [
  { value: "", label: "Resolução nativa do projeto" },
  { value: "landscape", label: "1920×1080 (landscape)" },
  { value: "portrait", label: "1080×1920 (portrait)" },
  { value: "square", label: "1080×1080 (square)" },
  { value: "landscape-1440p", label: "2560×1440 (1440p)" },
  { value: "portrait-1440p", label: "1440×2560 (1440p vertical)" },
  { value: "landscape-4k", label: "3840×2160 (4K)" },
  { value: "portrait-4k", label: "2160×3840 (4K vertical)" },
];

type HfProjectPayload = {
  project: CreativeStudioProject & { document?: Record<string, unknown> };
  versions: CreativeStudioVersion[];
};
type HfDoc = Record<string, unknown>;
type HfTimelineClip = Record<string, unknown>;

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function asNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function loadPlayerScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (customElements.get("hyperframes-player")) return Promise.resolve();
  const existing = document.getElementById(HfScriptId) as HTMLScriptElement | null;
  if (existing) {
    return new Promise((resolve, reject) => {
      if (customElements.get("hyperframes-player")) { resolve(); return; }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Falha ao carregar player HyperFrames.")), { once: true });
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = HfScriptId;
    script.type = "module";
    script.src = "/hyperframes-player.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Falha ao carregar player HyperFrames."));
    document.head.appendChild(script);
  });
}

function sourceUrl(base: string): string {
  const token = getSquadiaSessionToken();
  if (!token) return base;
  return `${base}${base.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}

export function HyperFramesStudio({ companyId, clientId, campaignId, referenceAnalysisId }: {
  companyId: string | null;
  clientId?: string;
  campaignId?: string;
  referenceAnalysisId?: string | null;
}) {
  const tr = useSquadiaText();
  const [componentsLoaded, setComponentsLoaded] = useState(false);
  const [hfInstalled, setHfInstalled] = useState<boolean | null>(null);
  const [componentMeta, setComponentMeta] = useState<Record<string, unknown>>({});
  const [authorizeInstall, setAuthorizeInstall] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installJob, setInstallJob] = useState<CreativeRenderJob | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [projects, setProjects] = useState<CreativeStudioProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [activeProject, setActiveProject] = useState<HfProjectPayload | null>(null);
  const [projectBusy, setProjectBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string>("");
  const [job, setJob] = useState<CreativeRenderJob | null>(null);

  const [prompt, setPrompt] = useState("");
  const [template, setTemplate] = useState("ad");
  const [durationSeconds, setDurationSeconds] = useState("8");
  const [motion, setMotion] = useState("dynamic");
  const [selectedComponents, setSelectedComponents] = useState<string[]>([]);
  const [selectedRefAnalysis, setSelectedRefAnalysis] = useState("");
  const [analyses, setAnalyses] = useState<Array<Record<string, unknown>>>([]);
  const [componentQuery, setComponentQuery] = useState("");

  const [timelineClips, setTimelineClips] = useState<HfTimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState("");
  const [editTarget, setEditTarget] = useState("role:headline");
  const [editText, setEditText] = useState("");
  const [editColor, setEditColor] = useState("#F7F6F2");
  const [editBackground, setEditBackground] = useState("");
  const [editDuration, setEditDuration] = useState("");
  const [editInstruction, setEditInstruction] = useState("");
  const [editResult, setEditResult] = useState<Record<string, unknown> | null>(null);

  const [renderFormat, setRenderFormat] = useState("mp4");
  const [renderQuality, setRenderQuality] = useState("standard");
  const [renderResolution, setRenderResolution] = useState("");
  const [renderResult, setRenderResult] = useState<Record<string, unknown> | null>(null);
  const [renderedVideoUrl, setRenderedVideoUrl] = useState("");
  const [validationResult, setValidationResult] = useState<Record<string, unknown> | null>(null);
  const [exportResult, setExportResult] = useState<Record<string, unknown> | null>(null);
  const [snapshots, setSnapshots] = useState<Array<{ timeSeconds?: number | null; artifact?: Record<string, unknown> }>>([]);
  const [downloadingArtifactId, setDownloadingArtifactId] = useState("");
  const noticeTimer = useRef<number | null>(null);

  const showNotice = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 7000);
  }, []);

  const loadComponents = useCallback(async () => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.listComponents(companyId);
      const hf = response.components.find((component) => component.componentId === "hyperframes" && component.status === "installed");
      setHfInstalled(Boolean(hf));
      setComponentMeta(asRecord(hf?.metadata));
    } catch {
      setHfInstalled(null);
    } finally {
      setComponentsLoaded(true);
    }
  }, [companyId]);

  const loadProjects = useCallback(async () => {
    if (!companyId) return;
    setProjectsLoading(true);
    try {
      const response = await creativeStudioApi.listProjects(companyId, { kind: "video", limit: 80 });
      const hfProjects = response.projects.filter((project) => {
        return Boolean(project.id);
      });
      setProjects(hfProjects);
    } catch {
      // list best effort
    } finally {
      setProjectsLoading(false);
    }
  }, [companyId]);

  const loadAnalyses = useCallback(async () => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.listVideoAnalyses(companyId, {
        clientId: clientId || undefined,
        campaignId: campaignId || undefined,
        limit: 20,
      });
      setAnalyses(response.analyses.filter((a) => a.status === "succeeded") as unknown as Array<Record<string, unknown>>);
    } catch {
      // optional
    }
  }, [companyId, clientId, campaignId]);

  const loadProject = useCallback(async (projectId: string, options?: { preserveResults?: boolean }) => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.getProject(companyId, projectId) as unknown as HfProjectPayload;
      const doc = asRecord(response.project.document);
      const hf = asRecord(asRecord(doc.metadata).hyperframes);
      if (hf.schema !== "squadia.hyperframes.v1") {
        showNotice("err", tr("Este projeto não é uma composição HyperFrames."));
        return;
      }
      setActiveProject(response);
      const timeline = asRecord(asRecord(doc.metadata).hyperframesTimeline);
      const clips = Array.isArray(timeline.clips) ? timeline.clips.filter((c) => c && typeof c === "object") as HfTimelineClip[] : [];
      setTimelineClips(clips);
      setSelectedClipId((current) => current || asString(clips[0]?.id));
      setEditTarget((current) => current || "role:headline");
      if (!options?.preserveResults) {
        setEditResult(null);
        setValidationResult(null);
        setRenderResult(null);
        setExportResult(null);
        setSnapshots([]);
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [companyId, showNotice, tr]);

  const loadProjectsWithHf = useCallback(async () => {
    if (!companyId) return;
    setProjectsLoading(true);
    try {
      const response = await creativeStudioApi.listProjects(companyId, { kind: "video", limit: 80 });
      const hfList: CreativeStudioProject[] = [];
      for (const project of response.projects) {
        try {
          const detail = await creativeStudioApi.getProject(companyId, project.id) as unknown as HfProjectPayload;
          const doc = asRecord(detail.project.document);
          const hf = asRecord(asRecord(doc.metadata).hyperframes);
          if (hf.schema === "squadia.hyperframes.v1") hfList.push(project);
        } catch { /* skip */ }
      }
      setProjects(hfList);
    } catch {
      // best effort
    } finally {
      setProjectsLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadComponents(); }, [loadComponents]);
  useEffect(() => { void loadProjectsWithHf(); }, [loadProjectsWithHf]);
  useEffect(() => { void loadAnalyses(); }, [loadAnalyses]);
  useEffect(() => {
    let active = true;
    void loadPlayerScript().then(() => { if (active) setPlayerReady(true); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const pollJob = useCallback((jobId: string, label: string, onDone: (finished: CreativeRenderJob) => Promise<void> | void) => {
    if (!companyId) return;
    setProjectBusy(true);
    setBusyLabel(label);
    const startedAt = Date.now();
    const tick = async () => {
      try {
        const response = await creativeStudioApi.getJob(companyId, jobId);
        setJob(response.job);
        if (["succeeded", "failed", "canceled", "timed_out"].includes(response.job.status)) {
          setProjectBusy(false);
          setBusyLabel("");
          if (response.job.status === "succeeded") {
            await onDone(response.job);
          } else {
            showNotice("err", response.job.error || tr("O processamento HyperFrames falhou."));
          }
          return;
        }
      } catch (err) {
        setProjectBusy(false);
        setBusyLabel("");
        showNotice("err", err instanceof Error ? err.message : String(err));
        return;
      }
      if (Date.now() - startedAt < 30 * 60 * 1000) {
        window.setTimeout(() => { void tick(); }, 1500);
      } else {
        setProjectBusy(false);
        setBusyLabel("");
        showNotice("err", tr("Tempo esgotado aguardando o HyperFrames."));
      }
    };
    void tick();
  }, [companyId, showNotice, tr]);

  const installHyperframes = useCallback(async () => {
    if (!companyId || installing) return;
    if (!authorizeInstall) {
      showNotice("err", tr("Autorize a instalação do componente HyperFrames (~650 MB; Apache-2.0, Node.js MIT, Chromium BSD, GSAP Standard no-charge) antes de continuar."));
      return;
    }
    setInstalling(true);
    try {
      const response = await creativeStudioApi.installComponent(companyId, "hyperframes", true, "install");
      showNotice("ok", tr("Instalando HyperFrames com verificação de integridade. O progresso aparece aqui."));
      pollJob(response.jobId, tr("Instalando componente HyperFrames"), async () => {
        await loadComponents();
        setInstalling(false);
        showNotice("ok", tr("Componente HyperFrames instalado. Crie sua composição em linguagem natural."));
      });
    } catch (err) {
      setInstalling(false);
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [authorizeInstall, companyId, installing, loadComponents, pollJob, showNotice, tr]);

  const createComposition = useCallback(async () => {
    if (!companyId || projectBusy) return;
    if (!prompt.trim()) {
      showNotice("err", tr("Descreva em linguagem natural o vídeo ou motion graphic que você quer criar."));
      return;
    }
    try {
      const response = await creativeStudioApi.hyperframesCreate(companyId, {
        prompt: prompt.trim(),
        template,
        durationSeconds: Math.max(1, Math.min(60, Number(durationSeconds) || 8)),
        motion,
        kind: template === "vertical" ? "story" : "video",
        components: selectedComponents,
        ...(clientId ? { clientId } : {}),
        ...(campaignId ? { campaignId } : {}),
        ...(selectedRefAnalysis || referenceAnalysisId ? { referenceAnalysisId: selectedRefAnalysis || referenceAnalysisId } : {}),
      });
      showNotice("ok", tr("Criação HyperFrames enviada para a fila."));
      pollJob(response.jobId, tr("Gerando composição HTML/CSS/JS/GSAP"), async (finished) => {
        const result = asRecord(finished.result);
        const projectId = asString(result.projectId);
        await loadProjectsWithHf();
        if (projectId) await loadProject(projectId);
        showNotice("ok", tr("Composição HyperFrames criada e versionada no Creative Studio."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [campaignId, clientId, companyId, durationSeconds, loadProject, loadProjectsWithHf, motion, pollJob, projectBusy, prompt, referenceAnalysisId, selectedComponents, selectedRefAnalysis, showNotice, template, tr]);

  const applyEdit = useCallback(async (instruction?: string) => {
    if (!companyId || !activeProject || projectBusy) return;
    const operations: Array<Record<string, unknown>> = [];
    if (!instruction?.trim()) {
      const t = editTarget.trim();
      if (editText.trim() && /^(#|role:|\[)/.test(t)) operations.push({ type: "set_text", target: t, text: editText.trim() });
      if (editColor.trim() && /^#[0-9a-fA-F]{3,8}$/.test(editColor.trim()) && t) operations.push({ type: "set_style", target: t, style: { color: editColor.trim() } });
      if (editBackground.trim()) operations.push({ type: "set_background", value: editBackground.trim() });
      if (editDuration.trim() && Number(editDuration) > 0 && t) operations.push({ type: "set_timing", target: t, duration: Number(editDuration) });
    }
    if (!instruction?.trim() && operations.length === 0) {
      showNotice("err", tr("Informe uma instrução ou preencha texto/cor/fundo/duração para editar."));
      return;
    }
    try {
      const response = await creativeStudioApi.hyperframesEdit(companyId, activeProject.project.id, {
        ...(instruction?.trim() ? { instruction: instruction.trim() } : {}),
        ...(operations.length > 0 ? { operations } : {}),
      });
      pollJob(response.jobId, tr("Aplicando edição incremental no HTML via SDK"), async (finished) => {
        const result = asRecord(finished.result);
        setEditInstruction("");
        await loadProject(activeProject.project.id);
        setEditResult(result);
        await loadProjectsWithHf();
        const warnings = Array.isArray(result.warnings) ? result.warnings.length : 0;
        showNotice(warnings > 0 ? "err" : "ok", warnings > 0 ? tr("Edição aplicada com avisos: {n}", { n: warnings }) : tr("Edição incremental aplicada e nova versão criada."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [activeProject, companyId, editBackground, editColor, editDuration, editTarget, editText, loadProject, loadProjectsWithHf, pollJob, projectBusy, showNotice, tr]);

  const restoreVersion = useCallback(async (version: number) => {
    if (!companyId || !activeProject || projectBusy) return;
    try {
      await creativeStudioApi.restoreProject(companyId, activeProject.project.id, version);
      await loadProject(activeProject.project.id);
      showNotice("ok", tr("Versão {v} restaurada no projeto HyperFrames.", { v: version }));
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [activeProject, companyId, loadProject, projectBusy, showNotice, tr]);

  const runValidate = useCallback(async () => {
    if (!companyId || !activeProject || projectBusy) return;
    try {
      const response = await creativeStudioApi.hyperframesValidate(companyId, activeProject.project.id, { visualReview: true, threshold: 85 });
      pollJob(response.jobId, tr("Validando lint, check, sandbox e revisão visual"), async (finished) => {
        const result = asRecord(finished.result);
        setValidationResult(result);
        const snaps = Array.isArray(result.snapshots) ? result.snapshots as Array<Record<string, unknown>> : [];
        setSnapshots(snaps.map((s) => ({ timeSeconds: typeof s.timeSeconds === "number" ? s.timeSeconds : null, artifact: asRecord(s.artifact) })));
        const ok = result.ok === true;
        showNotice(ok ? "ok" : "err", ok ? tr("Validação HyperFrames aprovada.") : tr("Validação encontrou problemas; veja os findings e sugestões."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [activeProject, companyId, pollJob, projectBusy, showNotice, tr]);

  const runRender = useCallback(async () => {
    if (!companyId || !activeProject || projectBusy) return;
    try {
      const response = await creativeStudioApi.hyperframesRender(companyId, activeProject.project.id, {
        format: renderFormat, quality: renderQuality,
        ...(renderResolution ? { resolution: renderResolution } : {}),
        checkPreviewConsistency: true,
      });
      pollJob(response.jobId, tr("Renderizando com HyperFrames (Chromium + FFmpeg)"), async (finished) => {
        const result = asRecord(finished.result);
        await loadProject(activeProject.project.id, { preserveResults: true });
        setRenderResult(result);
        await loadProjectsWithHf();
        showNotice("ok", tr("Vídeo HyperFrames renderizado e registrado no Artifact Manager."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [activeProject, companyId, loadProject, loadProjectsWithHf, pollJob, projectBusy, renderFormat, renderQuality, renderResolution, showNotice, tr]);

  const runSnapshot = useCallback(async () => {
    if (!companyId || !activeProject || projectBusy) return;
    try {
      const response = await creativeStudioApi.hyperframesSnapshot(companyId, activeProject.project.id, { frames: 4 });
      pollJob(response.jobId, tr("Capturando frames representativos"), async (finished) => {
        const result = asRecord(finished.result);
        const snaps = Array.isArray(result.snapshots) ? result.snapshots as Array<Record<string, unknown>> : [];
        setSnapshots(snaps.map((s) => ({ timeSeconds: typeof s.timeSeconds === "number" ? s.timeSeconds : null, artifact: asRecord(s.artifact) })));
        showNotice("ok", tr("Snapshots capturados e anexados como artefatos."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [activeProject, companyId, pollJob, projectBusy, showNotice, tr]);

  const runExport = useCallback(async () => {
    if (!companyId || !activeProject || projectBusy) return;
    try {
      const response = await creativeStudioApi.hyperframesExport(companyId, activeProject.project.id, { includeAssets: true });
      pollJob(response.jobId, tr("Exportando projeto editável (HTML/CSS/JS + assets)"), async (finished) => {
        setExportResult(asRecord(finished.result));
        showNotice("ok", tr("Projeto editável exportado como ZIP."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [activeProject, companyId, pollJob, projectBusy, showNotice, tr]);

  const downloadArtifact = useCallback(async (artifactId: string, filename?: string) => {
    if (!companyId || !artifactId) return;
    setDownloadingArtifactId(artifactId);
    try {
      const blob = await creativeStudioApi.fetchArtifactBlob(companyId, artifactId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename || "hyperframes-artifact";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingArtifactId("");
    }
  }, [companyId, showNotice, tr]);

  const hfDoc = useMemo<HfDoc>(() => {
    const doc = asRecord(activeProject?.project.document);
    return asRecord(asRecord(doc.metadata).hyperframes);
  }, [activeProject]);
  const hfFiles = useMemo<string[]>(() => Object.keys(asRecord(hfDoc.files)), [hfDoc]);
  const hfSceneIds = useMemo<string[]>(() => Array.isArray(hfDoc.sceneIds) ? hfDoc.sceneIds.map(String) : [], [hfDoc]);
  const sourceHash = asString(hfDoc.sourceHash);
  const projectWidth = asNum(hfDoc.width) ?? activeProject?.project.width ?? 1920;
  const projectHeight = asNum(hfDoc.height) ?? activeProject?.project.height ?? 1080;
  const previewPath = activeProject && companyId ? `/api/squadia/creative/hyperframes/projects/${encodeURIComponent(activeProject.project.id)}/view/${encodeURIComponent(companyId)}/index.html` : "";
  const previewBase = previewPath ? sourceUrl(previewPath) : "";
  const previewSrc = previewBase ? `${previewBase}${previewBase.includes("?") ? "&" : "?"}v=${encodeURIComponent(`${activeProject?.project.version ?? 0}-${sourceHash}`)}` : "";
  const installedRegistry = useMemo<string[]>(() => {
    const items = Array.isArray(componentMeta.registryItems) ? componentMeta.registryItems as Array<Record<string, unknown>> : [];
    return items.map((i) => asString(i.name)).filter(Boolean);
  }, [componentMeta]);
  const availableComponents = useMemo(() => {
    const q = componentQuery.trim().toLowerCase();
    return CURATED_COMPONENTS.filter((c) => (installedRegistry.length === 0 || installedRegistry.includes(c.id) || c.id === "grain-overlay") && (!q || `${c.id} ${c.label}`.toLowerCase().includes(q)));
  }, [componentQuery, installedRegistry]);
  const validationOk = validationResult ? validationResult.ok === true : null;
  const validationReview = asRecord(validationResult?.visualReview);
  const renderArtifact = asRecord(renderResult?.artifact);
  const exportArtifact = asRecord(exportResult?.artifact);
  const editWarnings = editResult && Array.isArray(editResult.warnings) ? editResult.warnings.map(String) : [];
  const editChanged = editResult && Array.isArray(editResult.changed) ? editResult.changed.map(String) : [];
  const editPreserved = editResult && Array.isArray(editResult.preserved) ? editResult.preserved.map(String) : [];
  const consistency = asRecord(renderResult?.previewConsistency);
  const renderArtifactId = asString(renderArtifact.id);
  const renderFormatValue = asString(renderResult?.format).toLowerCase();
  useEffect(() => {
    if (!companyId || !renderResult || !renderArtifactId || !["mp4", "webm", "mov"].includes(renderFormatValue)) {
      setRenderedVideoUrl("");
      return;
    }
    let cancelled = false;
    let objectUrl = "";
    void creativeStudioApi.fetchArtifactBlob(companyId, renderArtifactId).then((blob) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setRenderedVideoUrl(objectUrl);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [companyId, renderArtifactId, renderFormatValue, renderResult]);

  if (!companyId) return null;

  return (
    <div className="space-y-4">
      {notice && (
        <div role="status" className={cn("flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm", notice.kind === "ok" ? "squadia-notice-ok" : "squadia-notice-err")}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs opacity-70 hover:opacity-100">✕</button>
        </div>
      )}

      {componentsLoaded && hfInstalled === false && (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-3xl">
              <h2 className="flex items-center gap-2 text-base font-semibold"><AlertTriangle className="size-4 text-amber-500" /> {tr("Componente HyperFrames não instalado")}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("A instalação automática baixa Node.js 22.19.0 fixo, pacotes HyperFrames 0.10.82 (@hyperframes/sdk, player, producer, engine), GSAP 3.15.0 e Chromium headless-shell 158.0.8127.107 verificados. São cerca de 650 MB; depois o render funciona offline, com rede bloqueada e telemetria desabilitada.")}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={authorizeInstall} onChange={(e) => setAuthorizeInstall(e.target.checked)} />
                {tr("Autorizo instalar HyperFrames (~650 MB) e li as licenças (Apache-2.0; Node.js MIT; Chromium BSD; GSAP Standard no-charge).")}
              </label>
              <Button size="sm" onClick={() => void installHyperframes()} disabled={installing || projectBusy}>
                {installing ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Download className="mr-1.5 size-3.5" />}
                {installing ? tr("Instalando HyperFrames...") : tr("Instalar HyperFrames")}
              </Button>
            </div>
          </div>
          {projectBusy && job && (
            <div className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between"><span>{busyLabel || job.progressLabel || tr("Processando...")}</span><span>{job.progress}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-amber-500 transition-all" style={{ width: `${job.progress}%` }} /></div>
            </div>
          )}
        </section>
      )}

      {hfInstalled && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[color:var(--squadia-blue)]/15 text-[color:var(--squadia-blue)]">
              <Clapperboard className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold">{tr("Motion HTML com HyperFrames")}</h2>
              <p className="text-sm text-muted-foreground">
                {tr("Descreva em linguagem natural um motion graphic, anúncio animado, vídeo institucional, apresentação de produto, dados animados ou legendas dinâmicas. A IA gera uma composição original HTML/CSS/JS/GSAP editável, com preview embarcado, timeline, revisão e render local.")}
              </p>
            </div>
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={tr("Ex.: Crie um motion graphic vertical de 8s anunciando a Colheita 2026 do Café Serra Alta, com tipografia cinética, barras de dados animadas e CTA final.")}
            className="mt-4 w-full resize-y rounded-xl border border-border bg-background px-3.5 py-3 text-sm leading-relaxed outline-none focus:border-[color:var(--squadia-blue)]"
          />
          <div className="mt-3 grid gap-3 md:grid-cols-4">
            <label className="text-xs">
              <span className="text-muted-foreground">{tr("Estilo")}</span>
              <select value={template} onChange={(e) => setTemplate(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm">
                {TEMPLATES.map((t) => <option key={t.value} value={t.value}>{tr(t.label)}</option>)}
              </select>
            </label>
            <label className="text-xs">
              <span className="text-muted-foreground">{tr("Duração (s)")}</span>
              <input type="number" min={1} max={60} step={0.5} value={durationSeconds} onChange={(e) => setDurationSeconds(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm" />
            </label>
            <label className="text-xs">
              <span className="text-muted-foreground">{tr("Movimento")}</span>
              <select value={motion} onChange={(e) => setMotion(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm">
                <option value="dynamic">{tr("Dinâmico")}</option>
                <option value="calm">{tr("Calmo")}</option>
                <option value="cinematic">{tr("Cinematográfico")}</option>
                <option value="playful">{tr("Divertido")}</option>
                <option value="corporate">{tr("Corporativo")}</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="text-muted-foreground">{tr("Referência audiovisual (opcional)")}</span>
              <select value={selectedRefAnalysis} onChange={(e) => setSelectedRefAnalysis(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm">
                <option value="">{tr("Sem referência")}</option>
                {analyses.map((a) => (
                  <option key={String(a.analysisId ?? a.id)} value={String(a.analysisId ?? a.id)}>
                    {String(a.sourceFilename ?? a.analysisId)} ({String(a.durationMs ? `${Math.round(Number(a.durationMs) / 1000)}s` : "")})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Layers className="size-3.5" /> {tr("Componentes visuais do Registry (opcional)")}
              <div className="relative ml-auto">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input value={componentQuery} onChange={(e) => setComponentQuery(e.target.value)} placeholder={tr("Buscar componente")} className="w-44 rounded-lg border border-border bg-background py-1 pl-7 pr-2 text-xs" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableComponents.map((c) => {
                const selected = selectedComponents.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedComponents((current) => selected ? current.filter((id) => id !== c.id) : [...current, c.id])}
                    className={cn("rounded-full border px-3 py-1 text-xs transition-colors", selected ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/15 text-foreground" : "border-border bg-background text-muted-foreground hover:border-foreground/40")}
                  >
                    {c.label}
                  </button>
                );
              })}
              {availableComponents.length === 0 && <span className="text-xs text-muted-foreground">{tr("Nenhum componente corresponde à busca.")}</span>}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void createComposition()} disabled={projectBusy}>
              {projectBusy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
              {tr("Criar composição com IA")}
            </Button>
            {(referenceAnalysisId || selectedRefAnalysis) && (
              <span className="text-xs text-muted-foreground">{tr("Orientado por referência ReaVideo (técnicas, conteúdo original)")}</span>
            )}
            {projectBusy && (
              <span className="text-xs text-muted-foreground">{busyLabel} {job ? `${job.progress}%` : ""}</span>
            )}
          </div>
        </section>
      )}

      {hfInstalled && (
        <section className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="space-y-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{tr("Projetos HyperFrames")}</h3>
              <Button size="sm" variant="ghost" onClick={() => void loadProjectsWithHf()} disabled={projectsLoading}>
                <RefreshCw className={cn("size-3.5", projectsLoading && "animate-spin")} />
              </Button>
            </div>
            <div className="space-y-1.5">
              {projects.length === 0 && !projectsLoading && <p className="text-xs text-muted-foreground">{tr("Nenhum projeto ainda. Crie o primeiro acima.")}</p>}
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void loadProject(p.id)}
                  className={cn("w-full rounded-xl border px-3 py-2 text-left text-xs transition-colors", activeProject?.project.id === p.id ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10" : "border-border bg-background hover:border-foreground/30")}
                >
                  <div className="truncate font-semibold">{p.name}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">v{p.version} · {p.width}×{p.height} · {(p.durationMs / 1000).toFixed(1)}s</div>
                </button>
              ))}
            </div>
          </aside>

          <div className="space-y-4">
            {!activeProject && (
              <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                {tr("Selecione um projeto HyperFrames ou crie uma nova composição com IA.")}
              </div>
            )}
            {activeProject && (
              <>
                <section className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">{activeProject.project.name}</h2>
                      <p className="text-xs text-muted-foreground">
                        v{activeProject.project.version} · {projectWidth}×{projectHeight} @ {asNum(hfDoc.fps) ?? activeProject.project.fps} fps · {asNum(hfDoc.durationSeconds) ?? Math.round(activeProject.project.durationMs / 1000)}s · {hfFiles.length} {tr("arquivos-fonte")} · {hfSceneIds.length} {tr("cenas")}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => void runValidate()} disabled={projectBusy}>
                        <ShieldCheck className="mr-1.5 size-3.5" /> {tr("Validar e revisar")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void runSnapshot()} disabled={projectBusy}>
                        <Film className="mr-1.5 size-3.5" /> {tr("Capturar frames")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void runExport()} disabled={projectBusy}>
                        <Download className="mr-1.5 size-3.5" /> {tr("Exportar projeto editável")}
                      </Button>
                    </div>
                  </div>
                  <div className="mt-4 overflow-hidden rounded-xl border border-border bg-black">
                    {playerReady && previewSrc ? (
                      <div className="mx-auto w-full" style={{ maxWidth: projectWidth >= projectHeight ? "100%" : "420px" }}>
                        {/* @hyperframes/player public web component (bundle local; sem CDN) */}
                        {createElement("hyperframes-player" as never, {
                          key: `${activeProject.project.id}-${activeProject.project.version}-${sourceHash}`,
                          src: previewSrc,
                          "runtime-src": "/hyperframe.runtime.iife.js",
                          width: projectWidth,
                          height: projectHeight,
                          controls: true,
                          style: { width: "100%", height: "auto", aspectRatio: `${projectWidth} / ${projectHeight}` },
                        })}
                      </div>
                    ) : (
                      <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">{tr("Carregando player HyperFrames local...")}</div>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                    <span>{tr("Preview embarcado: @hyperframes/player (HTML original, rede bloqueada por CSP)")}</span>
                    <span>· <code>{sourceHash.slice(0, 12)}</code></span>
                    {asNum(componentMeta.hyperframesVersion) !== undefined && <span>· HyperFrames {String(componentMeta.hyperframesVersion)}</span>}
                  </div>
                </section>

                <div className="grid gap-4 lg:grid-cols-2">
                  <section className="rounded-2xl border border-border bg-card p-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold"><Layers className="size-4" /> {tr("Timeline editável (derivada do HTML/GSAP)")}</h3>
                    {timelineClips.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">{tr("Timeline não disponível; valide/salve o projeto para recalcular.")}</p>
                    ) : (
                      <div className="mt-3 space-y-1.5">
                        {timelineClips.slice(0, 24).map((clip) => {
                          const id = asString(clip.id);
                          const selected = selectedClipId === id;
                          return (
                            <button
                              key={id || String(clip.absStart)}
                              type="button"
                              onClick={() => { setSelectedClipId(id); setEditTarget(`#${id}`); }}
                              className={cn("flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs", selected ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10" : "border-border bg-background hover:border-foreground/30")}
                            >
                              <span className="truncate font-mono">{id || "(sem id)"}</span>
                              <span className="shrink-0 text-muted-foreground">{asNum(clip.absStart)?.toFixed(2)}–{asNum(clip.absEnd)?.toFixed(2)}s</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="mt-3 space-y-2 border-t border-border pt-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Editar elemento / propriedades")}</div>
                      <input value={editTarget} onChange={(e) => setEditTarget(e.target.value)} placeholder={tr("Alvo: #id ou role:headline / role:cta / role:body")} className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs" />
                      <input value={editText} onChange={(e) => setEditText(e.target.value)} placeholder={tr("Novo texto (deixe vazio para manter)")} className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs" />
                      <div className="grid grid-cols-3 gap-2">
                        <label className="text-[11px] text-muted-foreground">
                          {tr("Cor do texto/propriedade")}
                          <input value={editColor} onChange={(e) => setEditColor(e.target.value)} placeholder="#F7F6F2" className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 font-mono text-xs" />
                        </label>
                        <label className="text-[11px] text-muted-foreground">
                          {tr("Fundo")}
                          <input value={editBackground} onChange={(e) => setEditBackground(e.target.value)} placeholder="#0B101C" className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 font-mono text-xs" />
                        </label>
                        <label className="text-[11px] text-muted-foreground">
                          {tr("Duração do clipe (s)")}
                          <input value={editDuration} onChange={(e) => setEditDuration(e.target.value)} placeholder="2.5" className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs" />
                        </label>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => void applyEdit()} disabled={projectBusy}>
                        <Wand2 className="mr-1.5 size-3.5" /> {tr("Aplicar edição estrutural")}
                      </Button>
                      <div className="border-t border-border pt-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Refinamento incremental por IA")}</div>
                        <div className="mt-1.5 flex gap-2">
                          <input value={editInstruction} onChange={(e) => setEditInstruction(e.target.value)} placeholder={tr("Ex.: troque o título para \"Nova oferta\" e deixe o fundo #0b1220")} className="flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs" />
                          <Button size="sm" onClick={() => void applyEdit(editInstruction)} disabled={projectBusy || !editInstruction.trim()}>
                            <Sparkles className="mr-1.5 size-3.5" /> {tr("Refinar")}
                          </Button>
                        </div>
                      </div>
                    </div>
                    {editResult && (
                      <div className="mt-3 rounded-lg border border-border bg-background p-2.5 text-[11px]">
                        <div className="font-semibold">{tr("Edição aplicada (v{version})", { version: Number(editResult.version ?? activeProject.project.version) })}</div>
                        <div className="mt-1 text-muted-foreground">{tr("Alterados")}: {editChanged.join(", ") || "—"}</div>
                        <div className="text-muted-foreground">{tr("Preservados")}: {editPreserved.slice(0, 10).join(", ") || "—"}</div>
                        {editWarnings.length > 0 && <div className="mt-1 text-amber-500">{editWarnings.join(" · ")}</div>}
                      </div>
                    )}
                  </section>

                  <section className="space-y-4">
                    <div className="rounded-2xl border border-border bg-card p-4">
                      <h3 className="flex items-center gap-2 text-sm font-semibold"><Play className="size-4" /> {tr("Renderização")}</h3>
                      <div className="mt-3 grid gap-2 md:grid-cols-3">
                        <label className="text-[11px] text-muted-foreground">
                          {tr("Formato")}
                          <select value={renderFormat} onChange={(e) => setRenderFormat(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
                            <option value="mp4">MP4 (H.264/AAC)</option>
                            <option value="webm">WebM (VP9/Opus)</option>
                            <option value="mov">MOV</option>
                            <option value="gif">GIF</option>
                          </select>
                        </label>
                        <label className="text-[11px] text-muted-foreground">
                          {tr("Qualidade")}
                          <select value={renderQuality} onChange={(e) => setRenderQuality(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
                            <option value="draft">{tr("Rascunho")}</option>
                            <option value="standard">{tr("Padrão")}</option>
                            <option value="high">{tr("Alta")}</option>
                          </select>
                        </label>
                        <label className="text-[11px] text-muted-foreground">
                          {tr("Resolução")}
                          <select value={renderResolution} onChange={(e) => setRenderResolution(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
                            {RESOLUTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                          </select>
                        </label>
                      </div>
                      <Button size="sm" className="mt-3" onClick={() => void runRender()} disabled={projectBusy}>
                        {projectBusy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Clapperboard className="mr-1.5 size-3.5" />}
                        {tr("Renderizar vídeo")}
                      </Button>
                      {projectBusy && job && (
                        <div className="mt-3 space-y-1 text-xs">
                          <div className="flex justify-between"><span>{busyLabel || job.progressLabel || tr("Processando...")}</span><span>{job.progress}%</span></div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-[color:var(--squadia-blue)] transition-all" style={{ width: `${job.progress}%` }} /></div>
                        </div>
                      )}
                      {renderResult && (
                        <div className="mt-3 rounded-lg border border-border bg-background p-2.5 text-xs">
                          <div className="font-semibold text-emerald-500">{tr("Render concluído")}: {asString(renderResult.filename)}</div>
                          <div className="mt-1 text-muted-foreground">{asString(renderResult.width)}×{asString(renderResult.height)} · {((asNum(renderResult.durationMs) ?? 0) / 1000).toFixed(2)}s · {Math.round((asNum(renderResult.byteSize) ?? 0) / 1024)} KB · {asString(renderResult.format).toUpperCase()}</div>
                          {Object.keys(consistency).length > 0 && (
                            <div className={cn("mt-1", consistency.passed === true ? "text-emerald-500" : "text-amber-500")}>
                              {tr("Consistência preview × render")}: {String(consistency.similarityPct ?? "—")}% (limiar {String(consistency.thresholdPct ?? 85)}%)
                            </div>
                          )}
                          {renderedVideoUrl && (
                            <video
                              controls
                              playsInline
                              src={renderedVideoUrl}
                              className="mt-2 w-full rounded-lg border border-border bg-black"
                            />
                          )}
                          {asString(renderArtifact.id) && (
                            <Button size="sm" variant="outline" className="mt-2" onClick={() => void downloadArtifact(asString(renderArtifact.id), asString(renderResult.filename))} disabled={downloadingArtifactId === asString(renderArtifact.id)}>
                              <Download className="mr-1.5 size-3.5" /> {tr("Baixar vídeo")}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>

                    {validationResult && (
                      <div className="rounded-2xl border border-border bg-card p-4 text-xs">
                        <h3 className="flex items-center gap-2 text-sm font-semibold">
                          {validationOk ? <CheckCircle2 className="size-4 text-emerald-500" /> : <AlertTriangle className="size-4 text-amber-500" />}
                          {tr("Validação HyperFrames")}
                        </h3>
                        <div className="mt-2 space-y-1 text-muted-foreground">
                          <div>{tr("Sandbox")}: {asRecord(validationResult.security).ok === true ? tr("aprovado") : tr("bloqueado")}</div>
                          <div>{tr("Lint")}: {asRecord(validationResult.lint).ok === true ? tr("sem erros") : tr("com problemas")} · {tr("Check browser")}: {asRecord(validationResult.check).ok === true ? tr("aprovado") : tr("com problemas")}</div>
                          {Object.keys(validationReview).length > 0 && (
                            <div>{tr("Revisão visual")}: {String(validationReview.score ?? "—")}/100 · {validationReview.passed === true ? tr("aprovada") : tr("revisar")}</div>
                          )}
                          {Array.isArray(asRecord(validationResult.lint).findings) && (asRecord(validationResult.lint).findings as unknown[]).slice(0, 4).map((f, i) => {
                            const finding = asRecord(f);
                            return <div key={i} className="text-amber-500">• {asString(finding.message) || asString(finding.code)} {asString(finding.fixHint) ? `→ ${asString(finding.fixHint)}` : ""}</div>;
                          })}
                        </div>
                      </div>
                    )}

                    {snapshots.length > 0 && (
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <h3 className="text-sm font-semibold">{tr("Frames capturados")}</h3>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {snapshots.map((s, i) => {
                            const art = asRecord(s.artifact);
                            const id = asString(art.id);
                            return id ? (
                              <Button key={`${id}-${i}`} size="sm" variant="outline" onClick={() => void downloadArtifact(id, asString(art.filename) || `frame-${i}.png`)}>
                                <Download className="mr-1.5 size-3.5" /> {s.timeSeconds !== null && s.timeSeconds !== undefined ? `${s.timeSeconds}s` : `frame ${i + 1}`}
                              </Button>
                            ) : null;
                          })}
                        </div>
                      </div>
                    )}

                    {exportResult && (
                      <div className="rounded-2xl border border-border bg-card p-4 text-xs">
                        <h3 className="flex items-center gap-2 text-sm font-semibold"><Download className="size-4" /> {tr("Projeto editável exportado")}</h3>
                        <div className="mt-1 text-muted-foreground">{asString(exportResult.filename)} · {Math.round((asNum(exportResult.byteSize) ?? 0) / 1024)} KB · {asString(exportResult.sha256).slice(0, 16)}…</div>
                        {asString(exportArtifact.id) && (
                          <Button size="sm" variant="outline" className="mt-2" onClick={() => void downloadArtifact(asString(exportArtifact.id), asString(exportResult.filename))}>
                            <Download className="mr-1.5 size-3.5" /> {tr("Baixar ZIP editável")}
                          </Button>
                        )}
                      </div>
                    )}
                  </section>
                </div>

                <section className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-semibold"><RotateCcw className="size-4" /> {tr("Histórico de versões e rollback")}</h3>
                    <span className="text-[11px] text-muted-foreground">{activeProject.versions.length} {tr("versões")}</span>
                  </div>
                  <div className="mt-2 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {activeProject.versions.slice(0, 12).map((v) => (
                      <div key={v.id} className={cn("rounded-xl border p-2.5 text-xs", v.version === activeProject.project.version ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10" : "border-border bg-background")}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">v{v.version}</span>
                          <span className="text-[10px] text-muted-foreground">{new Date(v.createdAt).toLocaleString()}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{asString(asRecord(v.summary).note) || asString(v.sha256).slice(0, 12)}</div>
                        {v.version !== activeProject.project.version && (
                          <Button size="sm" variant="outline" className="mt-2" onClick={() => void restoreVersion(v.version)} disabled={projectBusy}>
                            <RotateCcw className="mr-1.5 size-3.5" /> {tr("Restaurar")}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
