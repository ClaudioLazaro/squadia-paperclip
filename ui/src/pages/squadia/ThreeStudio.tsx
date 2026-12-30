import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Camera,
  CheckCircle2,
  Download,
  Film,
  History,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Palette,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { creativeStudioApi, type CreativeRenderJob, type CreativeStudioProject, type CreativeStudioVersion } from "@/api/squadia";
import { useSquadiaText } from "@/i18n/squadia-text";
import { cn } from "@/lib/utils";

type ThreeDoc = {
  schema?: string;
  name?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationSeconds?: number;
  seed?: number;
  template?: string;
  palette?: Record<string, string>;
  background?: string;
  environment?: Record<string, unknown>;
  render?: Record<string, unknown>;
  materials?: Record<string, Record<string, unknown>>;
  objects?: Array<Record<string, unknown>>;
  lights?: Array<Record<string, unknown>>;
  camera?: { fov?: number; position?: number[]; target?: number[] };
  effects?: Array<Record<string, unknown>>;
  animations?: Array<Record<string, unknown>>;
  overlay?: Array<Record<string, unknown>>;
  assets?: Array<Record<string, unknown>>;
  sourceHash?: string | null;
};
type ThreeAssetMap = Record<string, { base64: string; contentType: string }>;
type ThreeProjectData = {
  projectId: string;
  companyId: string;
  name: string;
  version: number;
  scene3d: ThreeDoc;
  assets: ThreeAssetMap;
  warnings: string[];
  previewUrl: string;
  editorUrl: string;
  runtimeUrl: string;
};
type ThreeController = {
  ready?: boolean;
  duration: number;
  time: number;
  warnings?: string[];
  seek: (time: number) => number;
  play?: () => void;
  pause?: () => void;
  isPlaying?: () => boolean;
  setTime?: (time: number) => void;
  dispose: () => void;
  resize: (width: number, height: number) => void;
  raycast: (x: number, y: number) => string | null;
  select: (id: string) => string | null;
  clearSelection: () => void;
  getStats?: () => Record<string, unknown>;
};
type ThreeRuntimeGlobal = {
  mountViewport: (
    container: HTMLElement,
    sceneDoc: ThreeDoc,
    assets: ThreeAssetMap,
    options?: Record<string, unknown>,
  ) => Promise<ThreeController>;
};
type ProjectDetailPayload = {
  project: CreativeStudioProject & { document?: Record<string, unknown> };
  versions?: CreativeStudioVersion[];
};

const TEMPLATE_OPTIONS = [
  { value: "logo", label: "Logo 3D animado", idea: "Logo 3D animado da marca com anéis metálicos, partículas e brilho cinematográfico." },
  { value: "product", label: "Produto 360°", idea: "Produto 3D girando 360 graus em pedestal premium com iluminação de estúdio." },
  { value: "commercial", label: "Comercial cinematográfico", idea: "Comercial cinematográfico do produto com câmera em movimento, luz volumétrica e partículas." },
  { value: "packaging", label: "Embalagem / packaging", idea: "Mockup 3D de embalagem premium preservando logo, cores e identidade da marca." },
  { value: "environment", label: "Ambiente 3D", idea: "Ambiente 3D imersivo com portal luminoso, colunas, névoa e câmera em órbita." },
  { value: "data", label: "Infográfico 3D", idea: "Infográfico 3D animado com barras crescendo e destaque de indicadores." },
  { value: "abstract", label: "Abstrato / VFX", idea: "Cena abstrata com shader GLSL animado, partículas e pós-processamento neon." },
];
const LIGHTING_PRESETS = ["studio", "product", "cinematic", "soft", "dramatic", "rim", "neon", "outdoor", "golden"];
const EFFECT_PRESETS = ["clean", "product", "cinematic", "film", "neon", "soft", "none"];
const ENV_PRESETS = ["studio", "dark", "light", "neon"];
const KINDS = [
  { value: "video", label: "Vídeo 16:9 (1920×1080)" },
  { value: "ad", label: "Anúncio 1:1 (1080×1080)" },
  { value: "story", label: "Vertical 9:16 (1080×1920)" },
];
const RUNTIME_SCRIPT_ID = "squadia-three-runtime-script";
const FONT_LINK_ID = "squadia-three-fonts-css";

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function asNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
function asVec3(v: unknown, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(v) || v.length < 3) return fallback;
  return [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0];
}
function sourceUrl(base: string): string {
  const token = (() => {
    try { return window.localStorage.getItem("squadia_session_token") || window.sessionStorage.getItem("squadia_session_token") || ""; } catch { return ""; }
  })();
  if (!token) return base;
  return `${base}${base.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}

function loadThreeRuntime(): Promise<ThreeRuntimeGlobal> {
  const existingGlobal = (window as unknown as { SquadiaThree?: ThreeRuntimeGlobal }).SquadiaThree;
  if (existingGlobal) return Promise.resolve(existingGlobal);
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(RUNTIME_SCRIPT_ID) as HTMLScriptElement | null;
    const finish = () => {
      const runtime = (window as unknown as { SquadiaThree?: ThreeRuntimeGlobal }).SquadiaThree;
      if (runtime) resolve(runtime);
      else reject(new Error("Runtime Three.js local não inicializou."));
    };
    if (existing) {
      existing.addEventListener("load", finish, { once: true });
      existing.addEventListener("error", () => reject(new Error("Falha ao carregar o runtime Three.js local.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = RUNTIME_SCRIPT_ID;
    script.src = "/three/squadia-three-runtime.min.js";
    script.onload = finish;
    script.onerror = () => reject(new Error("Falha ao carregar o runtime Three.js local (/three/squadia-three-runtime.min.js)."));
    document.head.appendChild(script);
  });
}

export function ThreeStudio({ companyId, clientId, campaignId, referenceAnalysisId, initialProjectId }: {
  companyId: string | null;
  clientId?: string;
  campaignId?: string;
  referenceAnalysisId?: string | null;
  initialProjectId?: string | null;
}) {
  const tr = useSquadiaText();
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [projects, setProjects] = useState<CreativeStudioProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string>("");
  const [projectData, setProjectData] = useState<ThreeProjectData | null>(null);
  const [projectDetail, setProjectDetail] = useState<ProjectDetailPayload | null>(null);
  const [loadingProject, setLoadingProject] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [job, setJob] = useState<CreativeRenderJob | null>(null);

  const [prompt, setPrompt] = useState("");
  const [template, setTemplate] = useState("product");
  const [motion, setMotion] = useState("cinematic");
  const [kind, setKind] = useState("video");
  const [durationSeconds, setDurationSeconds] = useState("8");

  const [editInstruction, setEditInstruction] = useState("");
  const [selectedObjectId, setSelectedObjectId] = useState("");
  const [selectedMaterialId, setSelectedMaterialId] = useState("");
  const [matColor, setMatColor] = useState("#e8c477");
  const [matMetalness, setMatMetalness] = useState("0.9");
  const [matRoughness, setMatRoughness] = useState("0.22");
  const [posX, setPosX] = useState("0");
  const [posY, setPosY] = useState("1.3");
  const [posZ, setPosZ] = useState("0");
  const [scaleValue, setScaleValue] = useState("1");
  const [envBackground, setEnvBackground] = useState("#0b101c");

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(8);
  const [runtimeError, setRuntimeError] = useState("");

  const [renderMode, setRenderMode] = useState<"video" | "still">("video");
  const [renderFormat, setRenderFormat] = useState("mp4");
  const [renderQuality, setRenderQuality] = useState("standard");
  const [renderWidth, setRenderWidth] = useState("");
  const [renderHeight, setRenderHeight] = useState("");
  const [renderBenchmark, setRenderBenchmark] = useState(false);
  const [renderResult, setRenderResult] = useState<Record<string, unknown> | null>(null);
  const [validationResult, setValidationResult] = useState<Record<string, unknown> | null>(null);
  const [exportFormat, setExportFormat] = useState("zip");
  const [exportResult, setExportResult] = useState<Record<string, unknown> | null>(null);
  const [previewFrames, setPreviewFrames] = useState<Array<{ timeSeconds: number | null; artifact: Record<string, unknown> }>>([]);
  const [mediaPreview, setMediaPreview] = useState<{ url: string; kind: "video" | "image"; label: string } | null>(null);
  const [downloadingArtifactId, setDownloadingArtifactId] = useState("");
  const [restoreVersion, setRestoreVersion] = useState("");
  const [importingModel, setImportingModel] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ThreeController | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const mediaPreviewRef = useRef<{ url: string; kind: "video" | "image"; label: string } | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const showNotice = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 8000);
  }, []);

  const setMedia = useCallback((next: { url: string; kind: "video" | "image"; label: string } | null) => {
    if (mediaPreviewRef.current?.url && mediaPreviewRef.current.url !== next?.url) {
      URL.revokeObjectURL(mediaPreviewRef.current.url);
    }
    mediaPreviewRef.current = next;
    setMediaPreview(next);
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    if (mediaPreviewRef.current?.url) URL.revokeObjectURL(mediaPreviewRef.current.url);
  }, []);

  useEffect(() => {
    let active = true;
    void loadThreeRuntime().then(() => { if (active) setRuntimeReady(true); }).catch((err) => {
      if (active) setRuntimeError(err instanceof Error ? err.message : String(err));
    });
    if (!document.getElementById(FONT_LINK_ID)) {
      const link = document.createElement("link");
      link.id = FONT_LINK_ID;
      link.rel = "stylesheet";
      link.href = "/three/fonts/three-fonts.css";
      document.head.appendChild(link);
    }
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
          if (response.job.status === "succeeded") await onDone(response.job);
          else showNotice("err", response.job.error || tr("O processamento 3D falhou."));
          return;
        }
      } catch (err) {
        setProjectBusy(false);
        setBusyLabel("");
        showNotice("err", err instanceof Error ? err.message : String(err));
        return;
      }
      if (Date.now() - startedAt < 30 * 60 * 1000) window.setTimeout(() => { void tick(); }, 1500);
      else { setProjectBusy(false); setBusyLabel(""); showNotice("err", tr("Tempo esgotado aguardando o processamento 3D.")); }
    };
    void tick();
  }, [companyId, showNotice, tr]);

  const loadProject = useCallback(async (projectId: string, options?: { preserveResults?: boolean; preserveSelection?: boolean }) => {
    if (!companyId || !projectId) return;
    setLoadingProject(true);
    try {
      const [docResponse, detail] = await Promise.all([
        creativeStudioApi.getThreeProjectDocument(companyId, projectId),
        creativeStudioApi.getProject(companyId, projectId) as unknown as Promise<ProjectDetailPayload>,
      ]);
      setActiveProjectId(projectId);
      setProjectData(docResponse as unknown as ThreeProjectData);
      setProjectDetail(detail);
      const scene = docResponse.scene3d as ThreeDoc;
      setDuration(Number(scene.durationSeconds) || 8);
      setCurrentTime(0);
      setRuntimeError("");
      setEnvBackground(asString(asRecord(scene.environment).background) || asString(scene.background) || "#0b101c");
      if (!options?.preserveSelection) {
        setSelectedObjectId("");
        setSelectedMaterialId("");
        controllerRef.current?.clearSelection?.();
      }
      if (!options?.preserveResults) {
        setRenderResult(null);
        setValidationResult(null);
        setExportResult(null);
        setPreviewFrames([]);
      }
      try { window.history.replaceState(null, "", `/studio?project=${encodeURIComponent(projectId)}&tab=3d`); } catch { /* ignore */ }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingProject(false);
    }
  }, [companyId, showNotice, tr]);

  const loadProjects = useCallback(async () => {
    if (!companyId) return;
    setProjectsLoading(true);
    try {
      const response = await creativeStudioApi.listProjects(companyId, { kind: "video", limit: 60 });
      const found: CreativeStudioProject[] = [];
      for (const project of response.projects) {
        try {
          const detail = await creativeStudioApi.getProject(companyId, project.id) as unknown as ProjectDetailPayload;
          const metadata = asRecord(asRecord(detail.project.document).metadata);
          const three = asRecord(metadata.three);
          if (asRecord(three.scene3d).schema === "squadia.3d.scene.v1") found.push(project);
        } catch { /* skip non-three project */ }
      }
      setProjects(found);
    } catch { /* best effort */ } finally { setProjectsLoading(false); }
  }, [companyId]);

  useEffect(() => { void loadProjects(); }, [loadProjects]);
  useEffect(() => {
    const fromUrl = initialProjectId || new URLSearchParams(window.location.search).get("project");
    if (fromUrl) void loadProject(fromUrl);
    else if (projects.length > 0 && !activeProjectId) {
      // Do not auto-open; the user picks a project or creates a new scene.
    }
  }, [activeProjectId, initialProjectId, loadProject, projects.length]);

  // Mount the real Three.js interactive viewport (local runtime, WebGL2, OrbitControls).
  useEffect(() => {
    if (!runtimeReady || !projectData || !viewportRef.current) return;
    const container = viewportRef.current;
    const scene = projectData.scene3d;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    const onPointerDown = (event: PointerEvent) => { pointerStartRef.current = { x: event.clientX, y: event.clientY }; };
    const onPointerUp = (event: PointerEvent) => {
      const start = pointerStartRef.current;
      pointerStartRef.current = null;
      if (!start) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
      const controller = controllerRef.current;
      const canvas = container.querySelector("canvas");
      if (!controller || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      try {
        const hit = controller.raycast(ndcX, ndcY);
        setSelectedObjectId(hit || "");
        if (hit) controller.select(hit); else controller.clearSelection();
      } catch { /* selection best effort */ }
    };
    const boot = async () => {
      try {
        setRuntimeError("");
        container.innerHTML = "";
        const runtime = await loadThreeRuntime();
        if (cancelled) return;
        const controller = await runtime.mountViewport(container, scene, projectData.assets, {
          width: Number(scene.width) || 1920,
          height: Number(scene.height) || 1080,
          onTime: (t: number) => setCurrentTime(t),
          onContextLost: () => setRuntimeError(tr("Contexto WebGL2 perdido; aguardando restauração automática...")),
          onContextRestored: () => setRuntimeError(""),
        });
        if (cancelled) { controller.dispose(); return; }
        controllerRef.current = controller;
        setDuration(controller.duration || Number(scene.durationSeconds) || 8);
        setCurrentTime(0);
        setPlaying(false);
        if (Array.isArray(controller.warnings) && controller.warnings.length > 0) {
          showNotice("err", `${tr("Avisos do runtime 3D:")} ${controller.warnings.slice(0, 3).join(" · ")}`);
        }
        const fit = () => {
          if (!viewportRef.current) return;
          const width = viewportRef.current.clientWidth;
          const height = viewportRef.current.clientHeight;
          if (width > 31 && height > 31) {
            const scale = Math.min(2, window.devicePixelRatio || 1);
            try { controller.resize(Math.round(width * scale), Math.round(height * scale)); } catch { /* ignore */ }
          }
        };
        observer = new ResizeObserver(() => fit());
        observer.observe(container);
        window.setTimeout(fit, 60);
      } catch (err) {
        if (!cancelled) setRuntimeError(err instanceof Error ? err.message : String(err));
      }
    };
    container.addEventListener("pointerdown", onPointerDown, true);
    container.addEventListener("pointerup", onPointerUp, true);
    void boot();
    return () => {
      cancelled = true;
      container.removeEventListener("pointerdown", onPointerDown, true);
      container.removeEventListener("pointerup", onPointerUp, true);
      if (observer) observer.disconnect();
      if (controllerRef.current) {
        try { controllerRef.current.dispose(); } catch { /* ignore */ }
        controllerRef.current = null;
      }
      container.innerHTML = "";
    };
  }, [projectData, runtimeReady, showNotice, tr]);

  const selectedObject = useMemo(() => {
    if (!projectData || !selectedObjectId) return null;
    return (projectData.scene3d.objects ?? []).find((o) => asString(o.id) === selectedObjectId) ?? null;
  }, [projectData, selectedObjectId]);
  const selectedMaterial = useMemo(() => {
    if (!projectData) return null;
    const id = selectedMaterialId || (selectedObject ? asString(selectedObject.materialId) : "");
    if (!id) return null;
    return asRecord((projectData.scene3d.materials ?? {})[id]);
  }, [projectData, selectedMaterialId, selectedObject]);

  useEffect(() => {
    if (!selectedObject) return;
    const pos = asVec3(selectedObject.position, [0, 0, 0]);
    setPosX(String(pos[0])); setPosY(String(pos[1])); setPosZ(String(pos[2]));
    const scale = Array.isArray(selectedObject.scale) ? Number(selectedObject.scale[0]) || 1 : Number(selectedObject.scale) || 1;
    setScaleValue(String(scale));
    const materialId = asString(selectedObject.materialId);
    setSelectedMaterialId(materialId);
    const material = asRecord((projectData?.scene3d.materials ?? {})[materialId]);
    if (asString(material.color)) setMatColor(asString(material.color));
    if (asNumber(material.metalness) !== undefined) setMatMetalness(String(material.metalness));
    if (asNumber(material.roughness) !== undefined) setMatRoughness(String(material.roughness));
  }, [projectData, selectedObject]);

  const createScene = useCallback(async () => {
    if (!companyId || projectBusy) return;
    if (!prompt.trim()) { showNotice("err", tr("Descreva em linguagem natural a cena 3D que você quer criar.")); return; }
    try {
      const response = await creativeStudioApi.threeCreate(companyId, {
        prompt: prompt.trim(),
        template,
        motion,
        kind,
        durationSeconds: Math.max(1, Math.min(60, Number(durationSeconds) || 8)),
        ...(clientId ? { clientId } : {}),
        ...(campaignId ? { campaignId } : {}),
        ...(referenceAnalysisId ? { referenceAnalysisId } : {}),
      });
      showNotice("ok", tr("Criação 3D enviada para a fila."));
      pollJob(response.jobId, tr("Gerando cena 3D e composição HyperFrames"), async (finished) => {
        const result = asRecord(finished.result);
        const projectId = asString(result.projectId);
        await loadProjects();
        if (projectId) await loadProject(projectId);
        showNotice("ok", tr("Cena 3D criada e versionada no Creative Studio."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    }
  }, [campaignId, clientId, companyId, durationSeconds, kind, loadProject, loadProjects, motion, pollJob, projectBusy, prompt, referenceAnalysisId, showNotice, template, tr]);

  const applyInstruction = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy) return;
    const instruction = editInstruction.trim();
    if (!instruction) { showNotice("err", tr("Descreva o ajuste que você quer na cena 3D.")); return; }
    void creativeStudioApi.threeEdit(companyId, activeProjectId, { instruction }).then((response) => {
      pollJob(response.jobId, tr("Aplicando ajuste 3D com IA"), async (finished) => {
        const result = asRecord(finished.result);
        setEditInstruction("");
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        await loadProjects();
        const warnings = Array.isArray(result.warnings) ? result.warnings.length : 0;
        showNotice(warnings > 0 ? "err" : "ok", warnings > 0 ? tr("Ajuste aplicado com avisos: {n}", { n: warnings }) : tr("Ajuste aplicado incrementalmente e nova versão criada."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, editInstruction, loadProject, loadProjects, pollJob, projectBusy, showNotice, tr]);

  const applyLighting = useCallback((preset: string) => {
    if (!companyId || !activeProjectId || projectBusy) return;
    void creativeStudioApi.threeLighting(companyId, activeProjectId, { preset }).then((response) => {
      pollJob(response.jobId, tr("Atualizando iluminação 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Iluminação atualizada: {preset}", { preset }));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, pollJob, projectBusy, showNotice, tr]);

  const applyEffects = useCallback((preset: string) => {
    if (!companyId || !activeProjectId || projectBusy) return;
    void creativeStudioApi.threeEffects(companyId, activeProjectId, { preset }).then((response) => {
      pollJob(response.jobId, tr("Atualizando efeitos 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Efeitos atualizados: {preset}", { preset }));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, pollJob, projectBusy, showNotice, tr]);

  const applyEnvironmentPreset = useCallback((preset: string) => {
    if (!companyId || !activeProjectId || projectBusy) return;
    void creativeStudioApi.threeEnvironment(companyId, activeProjectId, { preset }).then((response) => {
      pollJob(response.jobId, tr("Atualizando ambiente 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Ambiente atualizado: {preset}", { preset }));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, pollJob, projectBusy, showNotice, tr]);

  const applyBackground = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy) return;
    const color = envBackground.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) { showNotice("err", tr("Informe uma cor hexadecimal (#rrggbb).")); return; }
    void creativeStudioApi.threeEnvironment(companyId, activeProjectId, { environment: { type: "gradient", background: color } }).then((response) => {
      pollJob(response.jobId, tr("Atualizando fundo 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Fundo atualizado."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, envBackground, loadProject, pollJob, projectBusy, showNotice, tr]);

  const applyMaterial = useCallback(() => {
    if (!companyId || !activeProjectId || !projectData || projectBusy) return;
    const materialId = selectedMaterialId || (selectedObject ? asString(selectedObject.materialId) : "");
    if (!materialId && !selectedObjectId) { showNotice("err", tr("Selecione um objeto ou material na cena para editar.")); return; }
    const payload: Record<string, unknown> = {
      ...(selectedObject ? { objectId: asString(selectedObject.id) } : materialId ? { materialId } : {}),
      material: {
        color: matColor,
        metalness: Math.max(0, Math.min(1, Number(matMetalness) || 0)),
        roughness: Math.max(0, Math.min(1, Number(matRoughness) || 0.3)),
      },
    };
    void creativeStudioApi.threeMaterial(companyId, activeProjectId, payload).then((response) => {
      pollJob(response.jobId, tr("Aplicando material 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Material aplicado e nova versão criada."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, matColor, matMetalness, matRoughness, pollJob, projectBusy, projectData, selectedMaterialId, selectedObject, selectedObjectId, showNotice, tr]);

  const applyTransform = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy || !selectedObject) return;
    const position = [Number(posX) || 0, Number(posY) || 0, Number(posZ) || 0];
    const scale = Math.max(0.01, Math.min(50, Number(scaleValue) || 1));
    void creativeStudioApi.threeEdit(companyId, activeProjectId, {
      operations: [{ type: "update_object", objectId: asString(selectedObject.id), patch: { position, scale } }],
    }).then((response) => {
      pollJob(response.jobId, tr("Movendo objeto 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Objeto atualizado."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, posX, posY, posZ, pollJob, projectBusy, scaleValue, selectedObject, showNotice, tr]);

  const animateCamera = useCallback((mode: "in" | "out" | "orbit") => {
    if (!companyId || !activeProjectId || !projectData || projectBusy) return;
    const camera = projectData.scene3d.camera ?? {};
    const from = asVec3(camera.position, [5.6, 3.4, 9.2]);
    const target = asVec3(camera.target, [0, 1.4, 0]);
    let to = from;
    if (mode === "in") to = [target[0] + (from[0] - target[0]) * 0.68, target[1] + (from[1] - target[1]) * 0.8, target[2] + (from[2] - target[2]) * 0.68];
    else if (mode === "out") to = [target[0] + (from[0] - target[0]) * 1.32, target[1] + (from[1] - target[1]) * 1.15, target[2] + (from[2] - target[2]) * 1.32];
    else {
      const radius = Math.hypot(from[0] - target[0], from[2] - target[2]);
      to = [target[0] - radius, from[1], target[2]];
    }
    const payload = mode === "orbit"
      ? { from: [target[0] + Math.hypot(from[0] - target[0], from[2] - target[2]), from[1], target[2]], to, fromTarget: target, toTarget: target, duration: Number(projectData.scene3d.durationSeconds) || 8, easing: "easeInOut" }
      : { from, to, fromTarget: target, toTarget: target, duration: Number(projectData.scene3d.durationSeconds) || 8, easing: mode === "in" ? "easeOut" : "easeInOut" };
    void creativeStudioApi.threeCamera(companyId, activeProjectId, payload).then((response) => {
      pollJob(response.jobId, tr("Animando câmera 3D"), async () => {
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", tr("Câmera atualizada."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, pollJob, projectBusy, projectData, showNotice, tr]);

  const openArtifactMedia = useCallback(async (artifactId: string, fallbackKind: "video" | "image", label: string) => {
    if (!companyId || !artifactId) return;
    try {
      const blob = await creativeStudioApi.fetchArtifactBlob(companyId, artifactId);
      const kind = blob.type.startsWith("video/") ? "video" : blob.type.startsWith("image/") ? "image" : fallbackKind;
      setMedia({ url: URL.createObjectURL(blob), kind, label });
    } catch (err) { showNotice("err", err instanceof Error ? err.message : String(err)); }
  }, [companyId, setMedia, showNotice]);

  const runPreview = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy) return;
    void creativeStudioApi.threePreview(companyId, activeProjectId, { frames: 3 }).then((response) => {
      pollJob(response.jobId, tr("Capturando frames reais em WebGL2"), async (finished) => {
        const result = asRecord(finished.result);
        const frames = Array.isArray(result.frames) ? result.frames as Array<Record<string, unknown>> : [];
        setPreviewFrames(frames.map((f) => ({ timeSeconds: asNumber(f.timeSeconds) ?? null, artifact: asRecord(f.artifact) })));
        const first = frames[0] ? asRecord(asRecord(frames[0]).artifact) : {};
        if (asString(first.id)) void openArtifactMedia(asString(first.id), "image", tr("Frame de prévia 3D"));
        showNotice("ok", tr("Prévia 3D capturada e registrada em Artefatos."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, openArtifactMedia, pollJob, projectBusy, showNotice, tr]);

  const runRender = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy) return;
    const mode = renderMode;
    const format = mode === "video" ? (["mp4", "webm", "mov", "gif"].includes(renderFormat) ? renderFormat : "mp4") : (["png", "webp", "jpg"].includes(renderFormat) ? renderFormat : "png");
    const payload: Record<string, unknown> = {
      mode, format, saveToLibrary: true, checkPreviewConsistency: true, benchmark: renderBenchmark,
      ...(mode === "video" ? { quality: renderQuality } : {}),
      ...(renderWidth.trim() ? { width: Number(renderWidth) } : {}),
      ...(renderHeight.trim() ? { height: Number(renderHeight) } : {}),
    };
    void creativeStudioApi.threeRender(companyId, activeProjectId, payload).then((response) => {
      pollJob(response.jobId, mode === "video" ? tr("Renderizando vídeo 3D (Chromium WebGL2 + FFmpeg)") : tr("Renderizando still 3D de alta resolução"), async (finished) => {
        const result = asRecord(finished.result);
        setRenderResult(result);
        const artifact = asRecord(result.artifact);
        const artifactId = asString(artifact.id);
        if (artifactId) await openArtifactMedia(artifactId, mode === "video" ? "video" : "image", asString(result.filename) || tr("Render 3D"));
        await loadProject(activeProjectId, { preserveSelection: true, preserveResults: true });
        showNotice("ok", mode === "video" ? tr("Vídeo 3D renderizado e registrado em Artefatos.") : tr("Imagem 3D de alta resolução registrada em Artefatos."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, loadProject, openArtifactMedia, pollJob, projectBusy, renderBenchmark, renderFormat, renderMode, renderQuality, renderHeight, renderWidth, showNotice, tr]);

  const runValidate = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy) return;
    void creativeStudioApi.threeValidate(companyId, activeProjectId, { visualReview: true, benchmark: true, checkPreviewConsistency: true }).then((response) => {
      pollJob(response.jobId, tr("Validando segurança, lint/check, visual e benchmark"), async (finished) => {
        const result = asRecord(finished.result);
        setValidationResult(result);
        const ok = result.ok === true;
        showNotice(ok ? "ok" : "err", ok ? tr("Validação 3D aprovada.") : tr("Validação 3D encontrou problemas; veja o relatório."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, pollJob, projectBusy, showNotice, tr]);

  const runExport = useCallback(() => {
    if (!companyId || !activeProjectId || projectBusy) return;
    void creativeStudioApi.threeExport(companyId, activeProjectId, { format: exportFormat }).then((response) => {
      pollJob(response.jobId, tr("Exportando projeto 3D"), async (finished) => {
        setExportResult(asRecord(finished.result));
        showNotice("ok", tr("Exportação 3D concluída e registrada em Artefatos."));
      });
    }).catch((err) => showNotice("err", err instanceof Error ? err.message : String(err)));
  }, [activeProjectId, companyId, exportFormat, pollJob, projectBusy, showNotice, tr]);

  const restoreProjectVersion = useCallback(async () => {
    if (!companyId || !activeProjectId || !restoreVersion || projectBusy) return;
    try {
      await creativeStudioApi.restoreProject(companyId, activeProjectId, Number(restoreVersion));
      await loadProject(activeProjectId);
      showNotice("ok", tr("Versão {v} restaurada.", { v: restoreVersion }));
    } catch (err) { showNotice("err", err instanceof Error ? err.message : String(err)); }
  }, [activeProjectId, companyId, loadProject, projectBusy, restoreVersion, showNotice, tr]);

  const onModelFile = useCallback(async (file: File | null) => {
    if (!file || !companyId || projectBusy) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) { showNotice("err", tr("Envie um arquivo .glb ou .gltf com buffers/imagens embutidos.")); return; }
    if (file.size > 6 * 1024 * 1024) { showNotice("err", tr("Modelo muito grande para importação pelo navegador (máx. 6 MB).")); return; }
    setImportingModel(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      const dataBase64 = btoa(binary);
      const response = await creativeStudioApi.threeModelImport(companyId, {
        ...(activeProjectId ? { projectId: activeProjectId } : {}),
        source: { dataBase64, filename: file.name },
        name: file.name.replace(/\.(glb|gltf)$/i, ""),
        spin: true,
      });
      pollJob(response.jobId, tr("Importando modelo GLB/glTF e validando"), async (finished) => {
        const result = asRecord(finished.result);
        const projectId = asString(result.projectId) || activeProjectId;
        await loadProjects();
        if (projectId) await loadProject(projectId);
        showNotice("ok", tr("Modelo importado e adicionado à cena 3D."));
      });
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : String(err));
    } finally {
      setImportingModel(false);
    }
  }, [activeProjectId, companyId, loadProject, loadProjects, pollJob, projectBusy, showNotice, tr]);

  const downloadArtifact = useCallback(async (artifactId: string, filename?: string) => {
    if (!companyId || !artifactId) return;
    setDownloadingArtifactId(artifactId);
    try {
      const blob = await creativeStudioApi.fetchArtifactBlob(companyId, artifactId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename || "three-artifact";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) { showNotice("err", err instanceof Error ? err.message : String(err)); }
    finally { setDownloadingArtifactId(""); }
  }, [companyId, showNotice, tr]);

  const togglePlay = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (playing) { controller.pause?.(); setPlaying(false); }
    else { controller.play?.(); setPlaying(true); }
  }, [playing]);

  const seekTo = useCallback((t: number) => {
    const controller = controllerRef.current;
    setCurrentTime(t);
    if (!controller) return;
    controller.pause?.();
    setPlaying(false);
    if (controller.setTime) controller.setTime(t); else controller.seek(t);
  }, []);

  useEffect(() => {
    if (renderMode === "video" && !["mp4", "webm", "mov", "gif"].includes(renderFormat)) setRenderFormat("mp4");
    if (renderMode === "still" && !["png", "webp", "jpg"].includes(renderFormat)) setRenderFormat("png");
  }, [renderFormat, renderMode]);

  const versions = useMemo(() => {
    const list = projectDetail?.versions;
    return Array.isArray(list) ? list : [];
  }, [projectDetail]);

  const projectOptions = useMemo(() => {
    const merged = [...projects];
    if (projectData && !merged.some((p) => p.id === projectData.projectId)) {
      merged.unshift({ id: projectData.projectId, name: projectData.name } as CreativeStudioProject);
    }
    return merged;
  }, [projectData, projects]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[color:var(--squadia-blue)]/15 text-[color:var(--squadia-blue)]">
              <Box className="size-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">{tr("3D em tempo real com IA")}</h2>
              <p className="max-w-3xl text-sm text-muted-foreground">
                {tr("Descreva a cena 3D que você precisa. A IA cria produtos, logos, embalagens e ambientes em Three.js (WebGL2), integra à composição HyperFrames e gera vídeo ou imagem de alta resolução — com viewport interativo, ajustes por linguagem natural e histórico de versões.")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeProjectId}
              onChange={(event) => { if (event.target.value) void loadProject(event.target.value); }}
              className="max-w-[260px] rounded-lg border border-border bg-background px-2.5 py-2 text-sm"
              aria-label={tr("Projetos 3D")}
            >
              <option value="">{tr("Selecionar cena 3D...")}</option>
              {projectOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <Button variant="outline" size="sm" onClick={() => void loadProjects()} disabled={projectsLoading}>
              {projectsLoading ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <RefreshCw className="mr-1 size-3.5" />}
              {tr("Atualizar")}
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div>
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              placeholder={tr("Ex.: Crie um mockup 3D de embalagem premium do café da marca com giro de 360°, iluminação de estúdio e chamada \"Peça agora\".")}
              className="w-full resize-y rounded-xl border border-border bg-background px-3.5 py-3 text-sm leading-relaxed outline-none focus:border-[color:var(--squadia-blue)]"
              aria-label={tr("Descreva a cena 3D")}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEMPLATE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => { setTemplate(option.value); if (!prompt.trim()) setPrompt(option.idea); }}
                  className={cn("rounded-full border px-2.5 py-1 text-[11px] transition", template === option.value ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/15" : "border-border bg-background text-muted-foreground hover:border-[color:var(--squadia-blue)]/60")}
                >
                  {tr(option.label)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs">
                <span className="font-medium text-muted-foreground">{tr("Formato")}</span>
                <select value={kind} onChange={(event) => setKind(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs">
                  {KINDS.map((k) => <option key={k.value} value={k.value}>{tr(k.label)}</option>)}
                </select>
              </label>
              <label className="block text-xs">
                <span className="font-medium text-muted-foreground">{tr("Duração (s)")}</span>
                <input value={durationSeconds} onChange={(event) => setDurationSeconds(event.target.value)} inputMode="decimal" className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs">
                <span className="font-medium text-muted-foreground">{tr("Movimento")}</span>
                <select value={motion} onChange={(event) => setMotion(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs">
                  <option value="cinematic">{tr("Cinematográfico")}</option>
                  <option value="dynamic">{tr("Dinâmico")}</option>
                  <option value="calm">{tr("Calmo")}</option>
                  <option value="corporate">{tr("Corporativo")}</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="font-medium text-muted-foreground">{tr("Modelo 3D (.glb)")}</span>
                <Button variant="outline" size="sm" className="mt-1 w-full justify-center" onClick={() => document.getElementById("sq3d-model-input")?.click()} disabled={projectBusy || importingModel}>
                  {importingModel ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Upload className="mr-1 size-3.5" />}
                  {tr("Importar GLB")}
                </Button>
                <input id="sq3d-model-input" type="file" accept=".glb,.gltf" className="hidden" onChange={(event) => { void onModelFile(event.target.files?.[0] ?? null); event.currentTarget.value = ""; }} />
              </label>
            </div>
            <Button onClick={() => void createScene()} disabled={projectBusy || !prompt.trim()} className="w-full">
              {projectBusy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Sparkles className="mr-1.5 size-4" />}
              {tr("Criar cena 3D com IA")}
            </Button>
          </div>
        </div>
      </section>

      {notice && (
        <div role="status" className={cn("flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm", notice.kind === "ok" ? "squadia-notice-ok" : "squadia-notice-err")}>
          <span>{notice.text}</span>
          <button type="button" aria-label={tr("Fechar aviso")} onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100"><X className="size-4" /></button>
        </div>
      )}

      {(projectBusy || busyLabel) && (
        <div className="flex items-center gap-2 rounded-xl border border-[color:var(--squadia-blue)]/40 bg-[color:var(--squadia-blue)]/10 px-3 py-2 text-xs">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{busyLabel || tr("Processando...")}{job?.progress ? ` · ${Math.round(job.progress)}%` : ""}</span>
        </div>
      )}

      {runtimeError && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{runtimeError}</div>
      )}

      {!projectData && (
        <section className="rounded-2xl border border-dashed border-border bg-card/60 p-6 text-sm text-muted-foreground">
          <div className="flex items-center gap-2 font-medium text-foreground"><Wand2 className="size-4" /> {tr("Nenhuma cena 3D aberta ainda")}</div>
          <p className="mt-2 max-w-2xl">{tr("Crie uma nova cena 3D descrevendo o que precisa acima ou selecione um projeto existente. Você também pode importar um modelo GLB produzido no Blender.")}</p>
          {loadingProject && <div className="mt-2 flex items-center gap-2 text-xs"><Loader2 className="size-3.5 animate-spin" /> {tr("Carregando cena 3D...")}</div>}
        </section>
      )}

      {projectData && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-4">
            <section className="rounded-2xl border border-border bg-card p-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{projectData.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {tr("v{v} · {w}×{h} @ {fps} fps · {d}s · esquema squadia.3d.scene.v1", { v: projectData.version, w: Number(projectData.scene3d.width) || 0, h: Number(projectData.scene3d.height) || 0, fps: Number(projectData.scene3d.fps) || 0, d: Number(projectData.scene3d.durationSeconds) || 0 })}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="sm" onClick={togglePlay} disabled={!runtimeReady}>
                    {playing ? <Pause className="mr-1 size-3.5" /> : <Play className="mr-1 size-3.5" />} {playing ? tr("Pausar") : tr("Reproduzir")}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => seekTo(0)} disabled={!runtimeReady}><RefreshCw className="mr-1 size-3.5" /> {tr("Início")}</Button>
                  <Button variant="outline" size="sm" onClick={() => { setSelectedObjectId(""); controllerRef.current?.clearSelection?.(); }} disabled={!runtimeReady}>{tr("Limpar seleção")}</Button>
                </div>
              </div>
              <div
                className="relative w-full overflow-hidden rounded-xl border border-border bg-black"
                style={{ aspectRatio: `${Number(projectData.scene3d.width) || 16} / ${Number(projectData.scene3d.height) || 9}`, maxHeight: 560 }}
              >
                <div ref={viewportRef} className="absolute inset-0" data-squadia-three-viewport="1" />
                {!runtimeReady && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-white/70"><Loader2 className="mr-2 size-4 animate-spin" /> {tr("Carregando runtime Three.js local...")}</div>}
              </div>
              <div className="mt-2 flex items-center gap-2 px-1">
                <span className="w-12 text-right font-mono text-[11px] text-muted-foreground">{currentTime.toFixed(2)}s</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, duration)}
                  step={0.01}
                  value={Math.min(currentTime, duration)}
                  onChange={(event) => seekTo(Number(event.target.value))}
                  className="h-1.5 flex-1 accent-[color:var(--squadia-blue)]"
                  aria-label={tr("Linha do tempo 3D")}
                />
                <span className="w-12 font-mono text-[11px] text-muted-foreground">{duration.toFixed(2)}s</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
                <span className="rounded-full border border-border px-2 py-0.5">{tr("Arraste para orbitar · roda para zoom · clique para selecionar")}</span>
                <span className="rounded-full border border-border px-2 py-0.5">{tr("Three.js local · WebGL2 · sem CDN")}</span>
                {selectedObjectId && <span className="rounded-full border border-[color:var(--squadia-blue)]/50 bg-[color:var(--squadia-blue)]/10 px-2 py-0.5 text-foreground">{tr("Selecionado: {id}", { id: selectedObjectId })}</span>}
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-[color:var(--squadia-blue)]" /> {tr("Ajustar com IA")}</div>
              <p className="mt-1 text-xs text-muted-foreground">{tr("Descreva o ajuste como falaria com um diretor de arte: \"deixe o material dourado e metálico\", \"iluminação cinematográfica\", \"fundo #102030\", \"gire 360 graus\", \"título \"Edição especial\"\".")}</p>
              <div className="mt-2 flex gap-2">
                <input
                  value={editInstruction}
                  onChange={(event) => setEditInstruction(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") applyInstruction(); }}
                  placeholder={tr("Ex.: deixe a embalagem com acabamento fosco e iluminação de estúdio")}
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-[color:var(--squadia-blue)]"
                />
                <Button onClick={applyInstruction} disabled={projectBusy || !editInstruction.trim()}><Wand2 className="mr-1 size-4" /> {tr("Aplicar")}</Button>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground"><Lightbulb className="size-3.5" /> {tr("Iluminação")}</div>
                  <div className="flex flex-wrap gap-1">
                    {LIGHTING_PRESETS.map((preset) => (
                      <button key={preset} type="button" onClick={() => applyLighting(preset)} disabled={projectBusy} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]">{tr(preset)}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground"><Sparkles className="size-3.5" /> {tr("Efeitos")}</div>
                  <div className="flex flex-wrap gap-1">
                    {EFFECT_PRESETS.map((preset) => (
                      <button key={preset} type="button" onClick={() => applyEffects(preset)} disabled={projectBusy} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]">{tr(preset)}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground"><Palette className="size-3.5" /> {tr("Ambiente")}</div>
                  <div className="flex flex-wrap items-center gap-1">
                    {ENV_PRESETS.map((preset) => (
                      <button key={preset} type="button" onClick={() => applyEnvironmentPreset(preset)} disabled={projectBusy} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]">{tr(preset)}</button>
                    ))}
                    <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(envBackground) ? envBackground : "#0b101c"} onChange={(event) => setEnvBackground(event.target.value)} className="h-6 w-7 cursor-pointer rounded border border-border bg-transparent" aria-label={tr("Cor de fundo")} />
                    <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={applyBackground} disabled={projectBusy}>{tr("Aplicar cor")}</Button>
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground"><Camera className="size-3.5" /> {tr("Câmera")}</div>
                  <div className="flex flex-wrap gap-1">
                    <button type="button" onClick={() => animateCamera("in")} disabled={projectBusy} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]">{tr("Aproximar")}</button>
                    <button type="button" onClick={() => animateCamera("out")} disabled={projectBusy} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]">{tr("Afastar")}</button>
                    <button type="button" onClick={() => animateCamera("orbit")} disabled={projectBusy} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]">{tr("Órbita 180°")}</button>
                  </div>
                </div>
              </div>
            </section>

            <details className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <summary className="cursor-pointer text-sm font-semibold">{tr("Ajustes avançados (objeto, material, versões)")}</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-background/50 p-3">
                  <div className="text-xs font-medium">{tr("Objeto selecionado")}</div>
                  {selectedObject ? (
                    <div className="mt-2 space-y-2 text-xs">
                      <div className="font-mono text-[11px] text-muted-foreground">{asString(selectedObject.id)} · {asString(selectedObject.type)} · {asString(selectedObject.materialId)}</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <label>{tr("X")}<input value={posX} onChange={(e) => setPosX(e.target.value)} className="mt-0.5 w-full rounded border border-border bg-background px-1.5 py-1" /></label>
                        <label>{tr("Y")}<input value={posY} onChange={(e) => setPosY(e.target.value)} className="mt-0.5 w-full rounded border border-border bg-background px-1.5 py-1" /></label>
                        <label>{tr("Z")}<input value={posZ} onChange={(e) => setPosZ(e.target.value)} className="mt-0.5 w-full rounded border border-border bg-background px-1.5 py-1" /></label>
                      </div>
                      <label className="block">{tr("Escala")}<input value={scaleValue} onChange={(e) => setScaleValue(e.target.value)} className="mt-0.5 w-full rounded border border-border bg-background px-1.5 py-1" /></label>
                      <Button size="sm" variant="outline" onClick={applyTransform} disabled={projectBusy}>{tr("Aplicar posição/escala")}</Button>
                    </div>
                  ) : <div className="mt-2 text-[11px] text-muted-foreground">{tr("Clique em um objeto no viewport para selecionar.")}</div>}
                </div>
                <div className="rounded-xl border border-border bg-background/50 p-3">
                  <div className="text-xs font-medium">{tr("Material")}</div>
                  <div className="mt-2 space-y-2 text-xs">
                    <select value={selectedMaterialId} onChange={(event) => setSelectedMaterialId(event.target.value)} className="w-full rounded border border-border bg-background px-1.5 py-1 text-[11px]">
                      <option value="">{tr("Selecione um material...")}</option>
                      {Object.keys(projectData.scene3d.materials ?? {}).map((id) => <option key={id} value={id}>{id}</option>)}
                    </select>
                    <div className="grid grid-cols-3 gap-1.5">
                      <label>{tr("Cor")}<input type="color" value={/^#[0-9a-fA-F]{6}$/.test(matColor) ? matColor : "#e8c477"} onChange={(e) => setMatColor(e.target.value)} className="mt-0.5 h-7 w-full rounded border border-border bg-transparent" /></label>
                      <label>{tr("Metal")}<input value={matMetalness} onChange={(e) => setMatMetalness(e.target.value)} className="mt-0.5 w-full rounded border border-border bg-background px-1.5 py-1" /></label>
                      <label>{tr("Rugos.")}<input value={matRoughness} onChange={(e) => setMatRoughness(e.target.value)} className="mt-0.5 w-full rounded border border-border bg-background px-1.5 py-1" /></label>
                    </div>
                    <Button size="sm" variant="outline" onClick={applyMaterial} disabled={projectBusy}>{tr("Aplicar material")}</Button>
                    {selectedMaterial && <div className="text-[10px] text-muted-foreground">{tr("Atual: {color} · metal {m} · rugos. {r}", { color: asString(selectedMaterial.color) || "-", m: String(selectedMaterial.metalness ?? "-"), r: String(selectedMaterial.roughness ?? "-") })}</div>}
                  </div>
                </div>
              </div>
              <div className="mt-3 rounded-xl border border-border bg-background/50 p-3">
                <div className="flex items-center gap-1 text-xs font-medium"><History className="size-3.5" /> {tr("Histórico de versões")}</div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <select value={restoreVersion} onChange={(event) => setRestoreVersion(event.target.value)} className="rounded border border-border bg-background px-2 py-1 text-xs">
                    <option value="">{tr("Selecionar versão...")}</option>
                    {versions.map((v) => <option key={v.version} value={String(v.version)}>{tr("v{v}", { v: v.version })} · {v.createdAt?.slice(0, 19).replace("T", " ") ?? ""}</option>)}
                  </select>
                  <Button size="sm" variant="outline" onClick={() => void restoreProjectVersion()} disabled={!restoreVersion || projectBusy}>{tr("Restaurar versão")}</Button>
                  <span className="text-[11px] text-muted-foreground">{tr("Cada ajuste cria uma versão; restaurar volta ao estado anterior e cria nova versão.")}</span>
                </div>
              </div>
            </details>
          </div>

          <div className="space-y-4">
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold"><Film className="size-4 text-[color:var(--squadia-blue)]" /> {tr("Gerar vídeo ou imagem")}</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <label className="block">
                  <span className="font-medium text-muted-foreground">{tr("Tipo")}</span>
                  <select value={renderMode} onChange={(event) => setRenderMode(event.target.value as "video" | "still")} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2">
                    <option value="video">{tr("Vídeo")}</option>
                    <option value="still">{tr("Imagem alta resolução")}</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-medium text-muted-foreground">{tr("Formato")}</span>
                  <select value={renderFormat} onChange={(event) => setRenderFormat(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2">
                    {(renderMode === "video" ? ["mp4", "webm", "mov", "gif"] : ["png", "webp", "jpg"]).map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
                  </select>
                </label>
                {renderMode === "video" ? (
                  <label className="block">
                    <span className="font-medium text-muted-foreground">{tr("Qualidade")}</span>
                    <select value={renderQuality} onChange={(event) => setRenderQuality(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2">
                      {["draft", "standard", "high", "delivery", "looks"].map((q) => <option key={q} value={q}>{tr(q)}</option>)}
                    </select>
                  </label>
                ) : (
                  <div className="grid grid-cols-2 gap-1">
                    <label className="block">
                      <span className="font-medium text-muted-foreground">{tr("Largura")}</span>
                      <input value={renderWidth} onChange={(e) => setRenderWidth(e.target.value)} placeholder="4096" className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2" />
                    </label>
                    <label className="block">
                      <span className="font-medium text-muted-foreground">{tr("Altura")}</span>
                      <input value={renderHeight} onChange={(e) => setRenderHeight(e.target.value)} placeholder="auto" className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2" />
                    </label>
                  </div>
                )}
                <label className="flex items-center gap-2 pt-5 text-[11px]">
                  <input type="checkbox" checked={renderBenchmark} onChange={(event) => setRenderBenchmark(event.target.checked)} />
                  {tr("Benchmark CPU/GPU/memória")}
                </label>
              </div>
              <Button className="mt-3 w-full" onClick={runRender} disabled={projectBusy}>
                {projectBusy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : renderMode === "video" ? <Film className="mr-1.5 size-4" /> : <ImageIcon className="mr-1.5 size-4" />}
                {renderMode === "video" ? tr("Renderizar vídeo 3D") : tr("Gerar imagem 3D alta resolução")}
              </Button>
              <div className="mt-2 flex gap-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={runPreview} disabled={projectBusy}><ImageIcon className="mr-1 size-3.5" /> {tr("Frames de prévia")}</Button>
                <Button variant="outline" size="sm" className="flex-1" onClick={runValidate} disabled={projectBusy}><ShieldCheck className="mr-1 size-3.5" /> {tr("Validar")}</Button>
              </div>
              {mediaPreview && (
                <div className="mt-3">
                  <div className="mb-1 truncate text-[11px] font-medium text-muted-foreground">{mediaPreview.label}</div>
                  {mediaPreview.kind === "video" ? (
                    <video src={mediaPreview.url} controls className="w-full rounded-xl border border-border bg-black" />
                  ) : (
                    <img src={mediaPreview.url} alt={mediaPreview.label} className="w-full rounded-xl border border-border bg-black object-contain" />
                  )}
                </div>
              )}
              {previewFrames.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {previewFrames.map((frame, index) => {
                    const id = asString(frame.artifact.id);
                    return (
                      <button key={`${id}-${index}`} type="button" onClick={() => id && void openArtifactMedia(id, "image", tr("Frame 3D em {t}s", { t: frame.timeSeconds ?? "?" }))} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] hover:border-[color:var(--squadia-blue)]" disabled={!id}>
                        {tr("Frame {t}s", { t: frame.timeSeconds ?? "?" })}
                      </button>
                    );
                  })}
                </div>
              )}
              {renderResult && (
                <div className="mt-3 space-y-1 rounded-xl border border-border bg-background/50 p-2.5 text-[11px]">
                  {asString(renderResult.filename) && <div className="truncate font-medium">{asString(renderResult.filename)}</div>}
                  <div className="flex flex-wrap gap-2 text-muted-foreground">
                    {asNumber(renderResult.width) && asNumber(renderResult.height) && <span>{asNumber(renderResult.width)}×{asNumber(renderResult.height)}</span>}
                    {asNumber(renderResult.byteSize) && <span>{(Number(renderResult.byteSize) / (1024 * 1024)).toFixed(2)} MB</span>}
                    {asNumber(renderResult.renderMs) && <span>{tr("render {s}s", { s: (Number(renderResult.renderMs) / 1000).toFixed(1) })}</span>}
                  </div>
                  {(() => {
                    const pc = asRecord(renderResult.previewConsistency);
                    return pc.similarityPct !== undefined ? (
                      <div className={cn("flex items-center gap-1", pc.passed === false ? "text-amber-600" : "text-emerald-600")}>
                        <CheckCircle2 className="size-3.5" /> {tr("Preview × render: {pct}% de similaridade", { pct: String(pc.similarityPct) })}
                      </div>
                    ) : null;
                  })()}
                  {(() => {
                    const bm = asRecord(renderResult.benchmark);
                    const gpu = asRecord(bm.gpu).renderer;
                    return gpu ? <div className="text-muted-foreground">{tr("GPU:")} {String(gpu).slice(0, 80)}</div> : null;
                  })()}
                  {asString(asRecord(renderResult.artifact).id) && (
                    <Button size="sm" variant="outline" className="mt-1" onClick={() => void downloadArtifact(asString(asRecord(renderResult.artifact).id), asString(renderResult.filename))} disabled={downloadingArtifactId === asString(asRecord(renderResult.artifact).id)}>
                      {downloadingArtifactId === asString(asRecord(renderResult.artifact).id) ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Download className="mr-1 size-3.5" />} {tr("Baixar arquivo")}
                    </Button>
                  )}
                </div>
              )}
              {validationResult && (
                <div className="mt-3 rounded-xl border border-border bg-background/50 p-2.5 text-[11px]">
                  <div className={cn("font-medium", validationResult.ok === true ? "text-emerald-600" : "text-amber-600")}>{validationResult.ok === true ? tr("Validação aprovada") : tr("Validação com pendências")}</div>
                  {(() => {
                    const bm = asRecord(validationResult.benchmark);
                    const ft = asRecord(bm.frameTiming);
                    return ft.avgFrameMs !== undefined ? (
                      <div className="mt-1 text-muted-foreground">{tr("Frame médio {ms} ms · {fps} fps efetivos · {gpu}", { ms: String(ft.avgFrameMs), fps: String(ft.effectiveFps ?? "-"), gpu: String(asRecord(bm.gpu).renderer ?? "-").slice(0, 56) })}</div>
                    ) : null;
                  })()}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold"><Download className="size-4 text-[color:var(--squadia-blue)]" /> {tr("Exportar projeto")}</div>
              <div className="mt-2 flex gap-2">
                <select value={exportFormat} onChange={(event) => setExportFormat(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-2 text-xs">
                  <option value="zip">{tr("ZIP editável (HTML + scene3d + runtime + assets)")}</option>
                  <option value="glb">{tr("GLB (GLTFExporter)")}</option>
                  <option value="html">{tr("HTML autocontido")}</option>
                  <option value="json">{tr("Cena JSON (squadia.3d.scene.v1)")}</option>
                </select>
                <Button variant="outline" size="sm" onClick={runExport} disabled={projectBusy}>{tr("Exportar")}</Button>
              </div>
              {exportResult && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/50 p-2 text-[11px]">
                  <span className="truncate">{asString(exportResult.filename)}</span>
                  {asString(asRecord(exportResult.artifact).id) && (
                    <Button size="sm" variant="outline" onClick={() => void downloadArtifact(asString(asRecord(exportResult.artifact).id), asString(exportResult.filename))} disabled={downloadingArtifactId === asString(asRecord(exportResult.artifact).id)}>
                      {downloadingArtifactId === asString(asRecord(exportResult.artifact).id) ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Download className="mr-1 size-3.5" />} {tr("Baixar")}
                    </Button>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {projectData && versions.length > 0 && restoreVersion && (
        <div className="text-[11px] text-muted-foreground">{tr("Versão selecionada para restauração: v{v}", { v: restoreVersion })}</div>
      )}
    </div>
  );
}
