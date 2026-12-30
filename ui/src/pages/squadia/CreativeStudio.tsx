import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import {
  Image as KonvaImage,
  Layer as KonvaLayer,
  Line as KonvaLine,
  Path as KonvaPath,
  Rect as KonvaRect,
  Ellipse as KonvaEllipse,
  Stage as KonvaStage,
  Star as KonvaStar,
  Text as KonvaText,
  Group as KonvaGroup,
} from "react-konva";
import {
  Globe,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  Type,
  Upload,
  Video,
  Wand2,
  X,
} from "lucide-react";
import {
  creativeStudioApi,
  type CreativeAsset,
  type CreativeMemory,
  type CreativeProductionRun,
  type CreativeProductionStep,
  type CreativeRenderJob,
  type CreativeStudioDocument,
  type CreativeStudioKeyframe,
  type CreativeStudioLayer,
  type CreativeStudioProject,
  type CreativeStudioVersion,
  type CreativeVideoAnalysis,
  type CreativeVideoAnalysisDetail,
  type CreativeVisualReview,
} from "@/api/squadia";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/context/CompanyContext";
import { useSquadiaText } from "@/i18n/squadia-text";
import { cn } from "@/lib/utils";
import { HyperFramesStudio } from "./HyperFramesStudio";
import { ThreeStudio } from "./ThreeStudio";
import { LandingStudio } from "./LandingStudio";

type StudioTab = "create" | "reference" | "motion" | "three" | "landing" | "materials" | "library" | "advanced";

const FONT_OPTIONS = ["Inter", "Poppins", "DM Serif Display", "Bebas Neue", "system-ui"];
const KIND_OPTIONS = [
  { value: "ad", label: "Anúncio" },
  { value: "image", label: "Imagem" },
  { value: "banner", label: "Banner" },
  { value: "carousel", label: "Carrossel" },
  { value: "story", label: "Story" },
  { value: "video", label: "Vídeo" },
  { value: "thumbnail", label: "Thumbnail" },
];
const KEYFRAME_PROPERTIES = ["x", "y", "opacity", "rotation", "width", "height", "fontSize"];

const CREATE_FORMATS = [
  { value: "auto", label: "IA escolhe (recomendado)" },
  { value: "ad", label: "Post / anúncio quadrado (1:1)" },
  { value: "story", label: "Story vertical (9:16)" },
  { value: "banner", label: "Banner horizontal" },
  { value: "video", label: "Vídeo curto (MP4)" },
  { value: "thumbnail", label: "Thumbnail / capa" },
];

const CREATE_QUALITIES = [
  { value: "draft", label: "Rascunho rápido" },
  { value: "standard", label: "Equilibrado (recomendado)" },
  { value: "premium", label: "Premium (mais tentativas de refinamento)" },
];

const AI_IDEAS = [
  { label: "Post com oferta", prompt: "Crie um post para Instagram anunciando uma oferta especial da minha empresa, com título chamativo, benefício claro e chamada para ação.", kind: "ad" },
  { label: "Story promocional", prompt: "Crie um story vertical de promoção com destaque para a oferta e uma chamada para comprar agora.", kind: "story" },
  { label: "Banner para loja", prompt: "Crie um banner horizontal para divulgar meus produtos, com destaque para a oferta e chamada para ação.", kind: "banner" },
  { label: "Anúncio com foto do produto", prompt: "Crie um anúncio usando a foto aprovada do meu produto na biblioteca, preservando a embalagem sem redesenhar, com título claro e chamada para comprar.", kind: "ad" },
  { label: "Vídeo curto", prompt: "Crie um vídeo curto vertical de 5 segundos com uma mensagem promocional animada e chamada para ação.", kind: "video" },
  { label: "Novo sabor / lançamento", prompt: "Crie uma peça para anunciar o lançamento de um novo produto, destacando o principal diferencial e chamando o cliente para conhecer.", kind: "ad" },
];

const STAGE_LABELS: Record<string, string> = {
  briefing: "Entendendo seu pedido",
  art_direction: "Definindo direção de arte",
  reference_selection: "Selecionando sua marca, referências e memória criativa",
  orchestration: "Planejando conceito, roteiro e motores",
  asset_generation: "Criando imagens/vídeos com IA (quando disponível)",
  composition: "Montando a peça com texto, logo e produto fiéis",
  rendering: "Renderizando em alta qualidade",
  visual_review: "Revisando qualidade, contraste, textos e continuidade",
  refinement: "Refinando com base na revisão",
  delivery: "Entregando o material final",
};

const VIDEO_MODE_OPTIONS = [
  { value: "auto", label: "IA decide (recomendado)" },
  { value: "programmatic", label: "Animação programática (cenas + motion)" },
  { value: "generative", label: "Vídeo generativo por IA (requer provedor)" },
  { value: "hybrid", label: "Híbrido" },
];

const REFERENCE_UPLOAD_KINDS = [
  { value: "reference", label: "Referência geral" },
  { value: "product-photo", label: "Foto do produto" },
  { value: "logo", label: "Logo" },
  { value: "character", label: "Personagem" },
  { value: "style", label: "Estilo visual" },
  { value: "moodboard", label: "Moodboard" },
  { value: "scenery", label: "Cenário" },
];

const MEMORY_KINDS = [
  { value: "brand-identity", label: "Identidade visual" },
  { value: "product", label: "Produto/embalagem" },
  { value: "character", label: "Personagem" },
  { value: "photo-style", label: "Estilo fotográfico" },
  { value: "scene-continuity", label: "Continuidade de cenas" },
  { value: "style-reference", label: "Estilo/referência" },
];

const DIMENSION_LABELS: Record<string, string> = {
  aesthetics: "Estética",
  composition: "Composição",
  hierarchy: "Hierarquia",
  legibility: "Legibilidade",
  briefFidelity: "Fidelidade ao briefing",
  brandFidelity: "Fidelidade à marca",
  realism: "Realismo",
  generationArtifacts: "Artefatos",
  visualConsistency: "Consistência visual",
  temporalContinuity: "Continuidade temporal",
  technicalAudiovisual: "Técnico/audiovisual",
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function evalEasing(name: string | undefined, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  switch (name) {
    case "linear":
      return x;
    case "ease-in":
      return x * x;
    case "ease-out":
      return 1 - (1 - x) * (1 - x);
    case "ease-in-out":
      return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
    default:
      return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
  }
}

function evaluateLayer(layer: CreativeStudioLayer, timeMs: number): Record<string, number> {
  const base: Record<string, number> = {
    x: layer.x ?? 0,
    y: layer.y ?? 0,
    width: layer.width ?? 0,
    height: layer.height ?? 0,
    rotation: layer.rotation ?? 0,
    opacity: layer.opacity ?? 1,
    fontSize: layer.fontSize ?? 48,
  };
  const keyframes = layer.keyframes ?? [];
  const byProperty = new Map<string, CreativeStudioKeyframe[]>();
  for (const keyframe of keyframes) {
    const list = byProperty.get(keyframe.property) ?? [];
    list.push(keyframe);
    byProperty.set(keyframe.property, list);
  }
  for (const [property, list] of byProperty) {
    const sorted = [...list].sort((a, b) => a.timeMs - b.timeMs);
    if (sorted.length === 0) continue;
    if (timeMs <= sorted[0]!.timeMs) {
      if (typeof sorted[0]!.value === "number") base[property] = sorted[0]!.value as number;
      continue;
    }
    const last = sorted[sorted.length - 1]!;
    if (timeMs >= last.timeMs) {
      if (typeof last.value === "number") base[property] = last.value as number;
      continue;
    }
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const a = sorted[i]!;
      const b = sorted[i + 1]!;
      if (timeMs < a.timeMs || timeMs > b.timeMs) continue;
      if (typeof a.value === "number" && typeof b.value === "number") {
        const progress = evalEasing(b.easing, (timeMs - a.timeMs) / Math.max(1, b.timeMs - a.timeMs));
        base[property] = a.value + (b.value - a.value) * progress;
      }
      break;
    }
  }
  // Simple fade transitions for preview; full masks/effects are rendered by Skia on export.
  const start = layer.startMs ?? 0;
  const end = layer.endMs ?? Number.MAX_SAFE_INTEGER;
  if (timeMs < start || timeMs > end) base.opacity = 0;
  const transitionIn = layer.transitionIn as { type?: string; durationMs?: number } | undefined;
  const transitionOut = layer.transitionOut as { type?: string; durationMs?: number } | undefined;
  if (transitionIn && transitionIn.type === "fade" && (transitionIn.durationMs ?? 0) > 0) {
    const p = (timeMs - start) / transitionIn.durationMs!;
    if (p >= 0 && p < 1) base.opacity *= Math.max(0, Math.min(1, p));
  }
  if (transitionOut && transitionOut.type === "fade" && (transitionOut.durationMs ?? 0) > 0) {
    const p = (end - timeMs) / transitionOut.durationMs!;
    if (p >= 0 && p < 1) base.opacity *= Math.max(0, Math.min(1, p));
  }
  base.opacity = Math.max(0, Math.min(1, base.opacity));
  return base;
}

function parseGradientColors(fill: string | undefined): [string, string] | null {
  if (!fill || !/gradient\(/.test(fill)) return null;
  const matches = fill.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)/g);
  if (!matches || matches.length === 0) return null;
  let first = matches[0]!;
  let second = matches[1] ?? matches[0]!;
  if (/^#[0-9a-fA-F]{8}$/.test(first)) first = first.slice(0, 7);
  if (/^#[0-9a-fA-F]{8}$/.test(second)) second = second.slice(0, 7);
  if (/#[0-9a-fA-F]{3}$/.test(first)) first = `#${first[1]}${first[1]}${first[2]}${first[2]}${first[3]}${first[3]}`;
  if (/#[0-9a-fA-F]{3}$/.test(second)) second = `#${second[1]}${second[1]}${second[2]}${second[2]}${second[3]}${second[3]}`;
  return [first, second];
}

function useImageElement(url: string | null | undefined): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) {
      setImage(null);
      return;
    }
    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!cancelled) setImage(img);
    };
    img.onerror = () => {
      if (!cancelled) setImage(null);
    };
    img.src = url;
    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
    };
  }, [url]);
  return image;
}

function LayerImage({
  layer,
  evaluated,
  imageUrl,
  onSelect,
  onMove,
}: {
  layer: CreativeStudioLayer;
  evaluated: Record<string, number>;
  imageUrl: string | null;
  onSelect: () => void;
  onMove: (x: number, y: number) => void;
}) {
  const image = useImageElement(imageUrl);
  if (!image) {
    return (
      <KonvaRect
        x={evaluated.x! + evaluated.width! / 2}
        y={evaluated.y! + evaluated.height! / 2}
        width={evaluated.width!}
        height={evaluated.height!}
        offsetX={evaluated.width! / 2}
        offsetY={evaluated.height! / 2}
        rotation={evaluated.rotation!}
        opacity={evaluated.opacity!}
        fill="rgba(255,255,255,0.06)"
        stroke="rgba(255,255,255,0.3)"
        dash={[8, 6]}
        onClick={onSelect}
        onTap={onSelect}
        draggable
        onDragEnd={(event: KonvaEventObject<DragEvent>) => {
          const node = event.target;
          onMove(node.x() - evaluated.width! / 2, node.y() - evaluated.height! / 2);
        }}
      />
    );
  }
  const iw = image.naturalWidth || image.width || 1;
  const ih = image.naturalHeight || image.height || 1;
  const boxW = evaluated.width!;
  const boxH = evaluated.height!;
  let drawX = 0;
  let drawY = 0;
  let drawW = boxW;
  let drawH = boxH;
  let crop: { x: number; y: number; width: number; height: number } | undefined;
  if ((layer.fit ?? "cover") === "cover") {
    const scale = Math.max(boxW / iw, boxH / ih);
    const cropW = Math.min(iw, boxW / scale);
    const cropH = Math.min(ih, boxH / scale);
    crop = { x: (iw - cropW) / 2, y: (ih - cropH) / 2, width: cropW, height: cropH };
  } else if (layer.fit === "contain") {
    const scale = Math.min(boxW / iw, boxH / ih);
    drawW = iw * scale;
    drawH = ih * scale;
    drawX = (boxW - drawW) / 2;
    drawY = (boxH - drawH) / 2;
  }
  return (
    <KonvaImage
      image={image}
      x={evaluated.x! + boxW / 2 + drawX + drawW / 2}
      y={evaluated.y! + boxH / 2 + drawY + drawH / 2}
      width={drawW}
      height={drawH}
      offsetX={drawW / 2}
      offsetY={drawH / 2}
      rotation={evaluated.rotation!}
      opacity={evaluated.opacity!}
      crop={crop}
      onClick={onSelect}
      onTap={onSelect}
      draggable
      onDragEnd={(event: KonvaEventObject<DragEvent>) => {
        const node = event.target;
        onMove(node.x() - boxW / 2 - drawX - drawW / 2, node.y() - boxH / 2 - drawY - drawH / 2);
      }}
    />
  );
}

function canvasAssetIds(layers: CreativeStudioLayer[]): string[] {
  const ids = new Set<string>();
  const visit = (entries: CreativeStudioLayer[]) => {
    for (const layer of entries) {
      if (layer.source?.assetId) ids.add(layer.source.assetId);
      if (layer.children) visit(layer.children);
    }
  };
  visit(layers);
  return [...ids];
}

function newLayerId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function CreativeStudio() {
  const tr = useSquadiaText();
  const { selectedCompanyId } = useCompany();
  const companyId = selectedCompanyId ?? null;
  const [tab, setTab] = useState<StudioTab>(() => {
    if (typeof window === "undefined") return "create";
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "3d" || params.get("tab") === "three") return "three";
    if (params.get("tab") === "motion") return "motion";
    if (params.get("tab") === "landing" || params.get("tab") === "landing-pages") return "landing";
    return "create";
  });
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [projects, setProjects] = useState<CreativeStudioProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState("ad");
  const [activeProject, setActiveProject] = useState<CreativeStudioProject | null>(null);
  const [document, setDocument] = useState<CreativeStudioDocument | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [renderJob, setRenderJob] = useState<CreativeRenderJob | null>(null);
  const [renderBusy, setRenderBusy] = useState(false);
  const [renderPreview, setRenderPreview] = useState<{ url: string; contentType: string; filename: string; artifactId: string } | null>(null);
  const [assets, setAssets] = useState<CreativeAsset[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetSearch, setAssetSearch] = useState("");
  const [assetKindFilter, setAssetKindFilter] = useState("");
  const [assetApprovedOnly, setAssetApprovedOnly] = useState(false);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [runs, setRuns] = useState<CreativeProductionRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [selectedRun, setSelectedRun] = useState<{ run: CreativeProductionRun; steps: CreativeProductionStep[] } | null>(null);
  const [reviews, setReviews] = useState<CreativeVisualReview[]>([]);
  const [runPreview, setRunPreview] = useState<{ url: string; contentType: string; filename: string } | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  // AI-first creation state (default experience for lay users)
  const [prompt, setPrompt] = useState("");
  const [createKind, setCreateKind] = useState("auto");
  const [createQuality, setCreateQuality] = useState<"draft" | "standard" | "premium">("standard");
  const [showCreateDetails, setShowCreateDetails] = useState(false);
  const [detailProduct, setDetailProduct] = useState("");
  const [detailOffer, setDetailOffer] = useState("");
  const [detailAudience, setDetailAudience] = useState("");
  const [detailCta, setDetailCta] = useState("");
  const [detailMandatory, setDetailMandatory] = useState("");
  const [detailPhotorealism, setDetailPhotorealism] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creationJob, setCreationJob] = useState<CreativeRenderJob | null>(null);
  const [creationRunId, setCreationRunId] = useState<string | null>(null);
  const [adjustPrompt, setAdjustPrompt] = useState("");
  const [memories, setMemories] = useState<CreativeMemory[]>([]);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [selectedReferenceIds, setSelectedReferenceIds] = useState<string[]>([]);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<string[]>([]);
  const [referenceUploadKind, setReferenceUploadKind] = useState("reference");
  const [uploadingReference, setUploadingReference] = useState(false);
  const [memoryKind, setMemoryKind] = useState("brand-identity");
  const [memoryName, setMemoryName] = useState("");
  const [savingMemory, setSavingMemory] = useState(false);
  const [createBudget, setCreateBudget] = useState("");
  const [createAuthorizeSpend, setCreateAuthorizeSpend] = useState(false);
  const [createProviderId, setCreateProviderId] = useState("");
  const [createModel, setCreateModel] = useState("");
  const [createVideoMode, setCreateVideoMode] = useState<"auto" | "programmatic" | "generative" | "hybrid">("auto");
  const [createClientId, setCreateClientId] = useState("");
  const [createCampaignId, setCreateCampaignId] = useState("");
  const [projectVersions, setProjectVersions] = useState<CreativeStudioVersion[]>([]);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [runSidecarPreviews, setRunSidecarPreviews] = useState<Array<{ url: string; filename: string; role: string }>>([]);
  // ReaVideo audiovisual reference journey
  const [videoAnalyses, setVideoAnalyses] = useState<CreativeVideoAnalysis[]>([]);
  const [videoAnalysesLoading, setVideoAnalysesLoading] = useState(false);
  const [selectedAnalysis, setSelectedAnalysis] = useState<CreativeVideoAnalysisDetail | null>(null);
  const [videoAnalysisJob, setVideoAnalysisJob] = useState<CreativeRenderJob | null>(null);
  const [videoAnalysisBusy, setVideoAnalysisBusy] = useState(false);
  const [videoUseGateway, setVideoUseGateway] = useState(false);
  const [videoQuestion, setVideoQuestion] = useState("");
  const [videoAuthorized, setVideoAuthorized] = useState(false);
  const [videoUploading, setVideoUploading] = useState(false);
  const [referenceAnalysisId, setReferenceAnalysisId] = useState<string | null>(null);
  const [videoStoryboardBusy, setVideoStoryboardBusy] = useState(false);
  const [videoCompareTargetRunId, setVideoCompareTargetRunId] = useState("");
  const [videoCompareBusy, setVideoCompareBusy] = useState(false);
  const [videoCompareResult, setVideoCompareResult] = useState<Record<string, unknown> | null>(null);
  const [analysisAssetUrls, setAnalysisAssetUrls] = useState<Record<string, string>>({});
  const [reavideoInstalled, setReavideoInstalled] = useState<boolean | null>(null);
  const [componentInstallAuthorize, setComponentInstallAuthorize] = useState(false);
  const [componentInstalling, setComponentInstalling] = useState(false);
  const stageRef = useRef<Konva.Stage | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const referenceUploadRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);
  const projectImportRef = useRef<HTMLInputElement | null>(null);
  const assetUrlsRef = useRef<Record<string, string>>({});
  assetUrlsRef.current = assetUrls;

  const showNotice = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
  }, []);

  const loadProjects = useCallback(async () => {
    if (!companyId) return;
    setProjectsLoading(true);
    try {
      const response = await creativeStudioApi.listProjects(companyId, { search: projectSearch || undefined });
      setProjects(response.projects);
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setProjectsLoading(false);
    }
  }, [companyId, projectSearch, showNotice]);

  const loadAssets = useCallback(async () => {
    if (!companyId) return;
    setAssetsLoading(true);
    try {
      const response = await creativeStudioApi.listAssets(companyId, {
        search: assetSearch || undefined,
        kind: assetKindFilter || undefined,
        approved: assetApprovedOnly ? true : undefined,
        limit: 160,
      });
      setAssets(response.assets);
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setAssetsLoading(false);
    }
  }, [companyId, assetSearch, assetKindFilter, assetApprovedOnly, showNotice]);

  const loadMemories = useCallback(async () => {
    if (!companyId) return;
    setMemoriesLoading(true);
    try {
      const response = await creativeStudioApi.listMemories(companyId, {
        clientId: createClientId.trim() || undefined,
        campaignId: createCampaignId.trim() || undefined,
        limit: 120,
      });
      setMemories(response.memories);
    } catch {
      // Creative memory table may not be migrated yet in older installations; keep UI functional.
      setMemories([]);
    } finally {
      setMemoriesLoading(false);
    }
  }, [companyId, createClientId, createCampaignId]);

  const loadRuns = useCallback(async () => {
    if (!companyId) return;
    setRunsLoading(true);
    try {
      const [runsResponse, reviewsResponse] = await Promise.all([
        creativeStudioApi.listRuns(companyId, { limit: 50 }),
        creativeStudioApi.listReviews(companyId, 20),
      ]);
      setRuns(runsResponse.runs);
      setReviews(reviewsResponse.reviews);
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setRunsLoading(false);
    }
  }, [companyId, showNotice]);

  useEffect(() => {
    if (!companyId) return;
    void loadProjects();
  }, [companyId, loadProjects]);

  useEffect(() => {
    if (!companyId || (tab !== "library" && tab !== "create")) return;
    void loadAssets();
  }, [companyId, tab, loadAssets]);

  useEffect(() => {
    if (!companyId || (tab !== "materials" && tab !== "create")) return;
    void loadRuns();
  }, [companyId, tab, loadRuns]);

  useEffect(() => {
    if (!companyId || tab !== "create") return;
    void loadMemories();
  }, [companyId, tab, loadMemories]);

  const openProject = useCallback(async (projectId: string) => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.getProject(companyId, projectId);
      const nextDoc = response.project.document;
      if (!nextDoc) {
        showNotice("err", "Projeto sem documento.");
        return;
      }
      setActiveProject(response.project);
      setDocument(nextDoc);
      setProjectVersions(response.versions ?? []);
      setSelectedLayerId(nextDoc.layers[nextDoc.layers.length - 1]?.id ?? null);
      setTimeMs(0);
      setPlaying(false);
      setDirty(false);
      setRenderJob(null);
      setRenderPreview(null);
      setNotice(null);
      setTab("advanced");
    } catch (err) {
      const message = errorMessage(err);
      showNotice("err", message);
      if (/não encontrado|not found/i.test(message)) void loadProjects();
    }
  }, [companyId, loadProjects, showNotice]);

  const loadComponents = useCallback(async () => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.listComponents(companyId);
      setReavideoInstalled(response.components.some((component) => component.componentId === "reavideo" && component.status === "installed"));
    } catch {
      setReavideoInstalled(null);
    }
  }, [companyId]);

  const loadVideoAnalyses = useCallback(async () => {
    if (!companyId) return;
    setVideoAnalysesLoading(true);
    try {
      const response = await creativeStudioApi.listVideoAnalyses(companyId, {
        clientId: createClientId.trim() || undefined,
        campaignId: createCampaignId.trim() || undefined,
      });
      setVideoAnalyses(response.analyses);
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setVideoAnalysesLoading(false);
    }
  }, [companyId, createClientId, createCampaignId, showNotice]);

  const openVideoAnalysis = useCallback(async (analysisId: string) => {
    if (!companyId) return;
    try {
      const detail = await creativeStudioApi.getVideoAnalysis(companyId, analysisId, ["video", "timeline", "sound", "camera", "analysis"]);
      setSelectedAnalysis(detail);
      setVideoCompareResult(null);
    } catch (err) {
      showNotice("err", errorMessage(err));
    }
  }, [companyId, showNotice]);

  const pollVideoJob = useCallback((jobId: string, onSuccess?: (job: CreativeRenderJob) => Promise<void> | void) => {
    const startedAt = Date.now();
    const tick = async () => {
      if (!companyId) return;
      try {
        const response = await creativeStudioApi.getJob(companyId, jobId);
        setVideoAnalysisJob(response.job);
        if (["succeeded", "failed", "canceled", "timed_out"].includes(response.job.status)) {
          setVideoAnalysisBusy(false);
          setVideoStoryboardBusy(false);
          setVideoCompareBusy(false);
          setComponentInstalling(false);
          if (response.job.status === "succeeded") {
            await onSuccess?.(response.job);
          } else {
            showNotice("err", response.job.error || tr("O processamento audiovisual falhou."));
          }
          return;
        }
      } catch (err) {
        setVideoAnalysisBusy(false);
        setVideoStoryboardBusy(false);
        setVideoCompareBusy(false);
        setComponentInstalling(false);
        showNotice("err", errorMessage(err));
        return;
      }
      if (Date.now() - startedAt < 25 * 60 * 1000) {
        window.setTimeout(() => { void tick(); }, 1500);
      } else {
        setVideoAnalysisBusy(false);
        setVideoStoryboardBusy(false);
        setVideoCompareBusy(false);
        setComponentInstalling(false);
        showNotice("err", tr("Tempo esgotado aguardando o processamento audiovisual."));
      }
    };
    void tick();
  }, [companyId, showNotice, tr]);

  const installReavideo = useCallback(async () => {
    if (!companyId || componentInstalling) return;
    if (!componentInstallAuthorize) {
      showNotice("err", tr("Autorize a instalação do componente ReaVideo (Apache-2.0; ~720 MB incluindo Python/dependências/pesos com licenças próprias) antes de continuar."));
      return;
    }
    setComponentInstalling(true);
    try {
      const response = await creativeStudioApi.installComponent(companyId, "reavideo", true, "install");
      showNotice("ok", tr("Instalando componente ReaVideo com verificação de integridade. O progresso aparece aqui."));
      pollVideoJob(response.jobId, async () => {
        await loadComponents();
        showNotice("ok", tr("Componente ReaVideo instalado. Envie um vídeo autorizado para analisar."));
      });
    } catch (err) {
      setComponentInstalling(false);
      showNotice("err", errorMessage(err));
    }
  }, [companyId, componentInstalling, componentInstallAuthorize, pollVideoJob, loadComponents, showNotice, tr]);

  const onVideoReferenceUpload = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !companyId) return;
    if (!videoAuthorized) {
      showNotice("err", tr("Confirme que tenho autorização para usar este vídeo como referência de técnicas (sem copiar conteúdo protegido)."));
      return;
    }
    if (!/^video\/(mp4|webm)$/.test(file.type)) {
      showNotice("err", tr("Formato não suportado. Envie MP4 ou WebM."));
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      showNotice("err", tr("A referência excede o limite de 20 MB."));
      return;
    }
    setVideoUploading(true);
    setVideoAnalysisBusy(true);
    setVideoCompareResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      void (async () => {
        try {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          const uploaded = await creativeStudioApi.uploadAsset(companyId, {
            kind: "reference",
            name: file.name.replace(/\.[^.]+$/, ""),
            description: "Vídeo de referência audiovisual autorizado para análise e planejamento original.",
            filename: file.name,
            contentType: file.type,
            dataBase64: dataUrl,
            approved: true,
            status: "approved",
            clientId: createClientId.trim() || undefined,
            campaignId: createCampaignId.trim() || undefined,
            tags: ["reavideo", "video-reference", "reference-authorized"],
            metadata: { mediaType: "video", referenceAuthorized: true, authorizationNote: "Autorização confirmada na UI do Estúdio Criativo" },
          });
          setAssets((current) => [uploaded.asset, ...current.filter((asset) => asset.id !== uploaded.asset.id)]);
          const response = await creativeStudioApi.createVideoAnalysis(companyId, {
            assetId: uploaded.asset.id,
            clientId: createClientId.trim() || undefined,
            campaignId: createCampaignId.trim() || undefined,
            language: "pt",
            kind: "analysis",
            useGateway: videoUseGateway,
            authorizedUse: true,
            question: videoQuestion.trim() || undefined,
            ...(createProviderId.trim() ? { providerId: createProviderId.trim() } : {}),
            ...(createModel.trim() ? { model: createModel.trim() } : {}),
            authorizeSpend: videoUseGateway && createAuthorizeSpend,
          });
          setSelectedAnalysis(null);
          showNotice("ok", tr("Análise audiovisual iniciada. O progresso aparece aqui."));
          setVideoUploading(false);
          pollVideoJob(response.jobId, async () => {
            await loadVideoAnalyses();
            await openVideoAnalysis(response.analysisId);
            showNotice("ok", tr("Análise audiovisual concluída e salva na biblioteca e memória criativa."));
          });
        } catch (err) {
          setVideoUploading(false);
          setVideoAnalysisBusy(false);
          showNotice("err", errorMessage(err));
        }
      })();
    };
    reader.onerror = () => {
      setVideoUploading(false);
      setVideoAnalysisBusy(false);
      showNotice("err", tr("Não foi possível ler o arquivo."));
    };
    reader.readAsDataURL(file);
  }, [companyId, videoAuthorized, createClientId, createCampaignId, videoUseGateway, videoQuestion, createProviderId, createModel, createAuthorizeSpend, pollVideoJob, loadVideoAnalyses, openVideoAnalysis, showNotice, tr]);

  const extractStoryboardFromAnalysis = useCallback(async () => {
    if (!companyId || !selectedAnalysis || videoStoryboardBusy) return;
    setVideoStoryboardBusy(true);
    try {
      const analysis = selectedAnalysis.analysis;
      const response = await creativeStudioApi.extractVideoStoryboard(companyId, analysis.analysisId, {
        brief: {
          objective: prompt.trim() || `Crie um vídeo original inspirado nas técnicas da referência ${analysis.sourceFilename}`,
          ...(detailProduct.trim() ? { product: detailProduct.trim() } : {}),
          ...(detailOffer.trim() ? { offer: detailOffer.trim() } : {}),
          ...(detailAudience.trim() ? { audience: detailAudience.trim() } : {}),
        },
        ...(detailCta.trim() ? { callToAction: detailCta.trim() } : {}),
        name: `Storyboard — ${analysis.sourceFilename}`.slice(0, 110),
        createProject: true,
      });
      pollVideoJob(response.jobId, async (job) => {
        const result = (job.result ?? {}) as Record<string, unknown>;
        const projectId = typeof result.projectId === "string" ? result.projectId : null;
        const storyboardId = typeof result.storyboardId === "string" ? result.storyboardId : null;
        showNotice("ok", tr("Storyboard extraído e projeto editável criado."));
        if (projectId) {
          await openProject(projectId);
        } else if (storyboardId) {
          await loadProjects();
        }
        await openVideoAnalysis(analysis.analysisId);
      });
    } catch (err) {
      setVideoStoryboardBusy(false);
      showNotice("err", errorMessage(err));
    }
  }, [companyId, selectedAnalysis, videoStoryboardBusy, prompt, detailProduct, detailOffer, detailAudience, detailCta, pollVideoJob, openProject, loadProjects, openVideoAnalysis, showNotice, tr]);

  const compareAnalysisWithRun = useCallback(async () => {
    if (!companyId || !selectedAnalysis || !videoCompareTargetRunId || videoCompareBusy) return;
    const run = runs.find((entry) => entry.id === videoCompareTargetRunId);
    const delivered = (run?.result?.delivered ?? null) as Record<string, unknown> | null;
    const artifactId = typeof delivered?.artifactId === "string" ? delivered.artifactId : null;
    if (!artifactId) {
      showNotice("err", tr("Selecione uma criação com arquivo entregue para comparar."));
      return;
    }
    setVideoCompareBusy(true);
    setVideoCompareResult(null);
    try {
      const response = await creativeStudioApi.compareVideoAnalysis(companyId, selectedAnalysis.analysis.analysisId, { targetArtifactId: artifactId });
      pollVideoJob(response.jobId, (job) => {
        const result = (job.result ?? {}) as Record<string, unknown>;
        setVideoCompareResult((result.comparison ?? null) as Record<string, unknown> | null);
        showNotice("ok", tr("Comparação audiovisual concluída."));
      });
    } catch (err) {
      setVideoCompareBusy(false);
      showNotice("err", errorMessage(err));
    }
  }, [companyId, selectedAnalysis, videoCompareTargetRunId, videoCompareBusy, runs, pollVideoJob, showNotice, tr]);

  useEffect(() => {
    if (!companyId || tab !== "reference") return;
    void loadVideoAnalyses();
    void loadComponents();
  }, [companyId, tab, loadVideoAnalyses, loadComponents]);

  useEffect(() => {
    if (!companyId || !selectedAnalysis) return;
    const analysis = selectedAnalysis.analysis;
    const assetIds = new Set<string>();
    const keyframes = Array.isArray(analysis.artifacts?.keyframeAssets) ? analysis.artifacts.keyframeAssets as Array<Record<string, unknown>> : [];
    for (const frame of keyframes) {
      if (frame.role === "first_frame" && typeof frame.assetId === "string") assetIds.add(frame.assetId);
    }
    if (typeof analysis.videoMdAssetId === "string") assetIds.add(analysis.videoMdAssetId);
    for (const assetId of assetIds) {
      if (analysisAssetUrls[assetId]) continue;
      void creativeStudioApi.fetchAssetBlob(companyId, assetId).then((blob) => {
        if (!blob.type.startsWith("image/")) return;
        const url = URL.createObjectURL(blob);
        setAnalysisAssetUrls((current) => ({ ...current, [assetId]: url }));
      }).catch(() => undefined);
    }
  }, [companyId, selectedAnalysis, analysisAssetUrls]);

  const createProject = useCallback(async () => {
    if (!companyId) return;
    const name = newName.trim() || `${tr("Novo criativo")}`;
    try {
      const response = await creativeStudioApi.createProject(companyId, { name, kind: newKind });
      setNewName("");
      await loadProjects();
      const created = response.project;
      if (created.document) {
        setActiveProject(created);
        setDocument(created.document);
        setProjectVersions([]);
        setSelectedLayerId(created.document.layers[created.document.layers.length - 1]?.id ?? null);
        setTimeMs(0);
        setDirty(false);
        setRenderJob(null);
        setRenderPreview(null);
        setTab("advanced");
      } else {
        await openProject(created.id);
      }
      showNotice("ok", tr("Projeto criado no Creative Studio."));
    } catch (err) {
      showNotice("err", errorMessage(err));
    }
  }, [companyId, newName, newKind, loadProjects, openProject, showNotice, tr]);

  const saveProject = useCallback(async () => {
    if (!companyId || !activeProject || !document) return;
    setSaving(true);
    try {
      const response = await creativeStudioApi.saveProject(companyId, activeProject.id, {
        name: document.name,
        document,
        note: "studio-ui",
      });
      setActiveProject(response.project);
      if (response.project.document) setDocument(response.project.document);
      setDirty(false);
      await loadProjects();
      try {
        const fresh = await creativeStudioApi.getProject(companyId, response.project.id);
        setProjectVersions(fresh.versions ?? []);
      } catch {
        // keep existing version history if refresh fails
      }
      showNotice("ok", tr("Projeto salvo (versão {version}).", { version: response.project.version }));
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setSaving(false);
    }
  }, [companyId, activeProject, document, loadProjects, showNotice, tr]);

  const applyDocument = useCallback((updater: (current: CreativeStudioDocument) => CreativeStudioDocument) => {
    setDocument((current) => (current ? updater(current) : current));
    setDirty(true);
  }, []);

  const updateLayer = useCallback((layerId: string, patch: Partial<CreativeStudioLayer>) => {
    applyDocument((current) => ({
      ...current,
      layers: current.layers.map((layer) => (layer.id === layerId ? { ...layer, ...patch } : layer)),
    }));
  }, [applyDocument]);

  const addLayer = useCallback((layer: Partial<CreativeStudioLayer> & { type: string }) => {
    applyDocument((current) => {
      const margin = Math.round(Math.min(current.width, current.height) * 0.08);
      const defaults: CreativeStudioLayer = {
        id: newLayerId(layer.type),
        name: layer.name ?? layer.type,
        type: layer.type,
        x: margin,
        y: margin,
        width: Math.round(current.width * 0.4),
        height: Math.round(current.height * 0.14),
        opacity: 1,
        visible: true,
        startMs: 0,
        endMs: current.durationMs,
      };
      const next = { ...defaults, ...layer, id: layer.id ?? defaults.id } as CreativeStudioLayer;
      setSelectedLayerId(next.id);
      return { ...current, layers: [...current.layers, next] };
    });
  }, [applyDocument]);

  const removeLayer = useCallback((layerId: string) => {
    applyDocument((current) => ({
      ...current,
      layers: current.layers.filter((layer) => layer.id !== layerId),
    }));
    setSelectedLayerId((current) => (current === layerId ? null : current));
  }, [applyDocument]);

  const duplicateLayer = useCallback((layerId: string) => {
    applyDocument((current) => {
      const source = current.layers.find((layer) => layer.id === layerId);
      if (!source) return current;
      const clone: CreativeStudioLayer = {
        ...JSON.parse(JSON.stringify(source)) as CreativeStudioLayer,
        id: newLayerId(source.type),
        name: `${source.name ?? source.type} cópia`,
        x: source.x + 24,
        y: source.y + 24,
      };
      setSelectedLayerId(clone.id);
      return { ...current, layers: [...current.layers, clone] };
    });
  }, [applyDocument]);

  const moveLayerOrder = useCallback((layerId: string, direction: -1 | 1) => {
    applyDocument((current) => {
      const index = current.layers.findIndex((layer) => layer.id === layerId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.layers.length) return current;
      const layers = [...current.layers];
      const [moved] = layers.splice(index, 1);
      layers.splice(target, 0, moved!);
      return { ...current, layers };
    });
  }, [applyDocument]);

  const addKeyframe = useCallback((layerId: string, property: string) => {
    applyDocument((current) => {
      const layer = current.layers.find((entry) => entry.id === layerId);
      if (!layer) return current;
      const evaluated = evaluateLayer(layer, timeMs);
      const value = property === "opacity"
        ? Number((evaluated.opacity ?? 1).toFixed(2))
        : Math.round(evaluated[property] ?? 0);
      const keyframe: CreativeStudioKeyframe = { property, timeMs: Math.round(timeMs), value, easing: "ease-in-out" };
      const existing = (layer.keyframes ?? []).filter((entry) => !(entry.property === property && Math.abs(entry.timeMs - keyframe.timeMs) < 16));
      return {
        ...current,
        layers: current.layers.map((entry) => (entry.id === layerId
          ? { ...entry, keyframes: [...existing, keyframe].sort((a, b) => a.timeMs - b.timeMs) }
          : entry)),
      };
    });
  }, [applyDocument, timeMs]);

  const removeKeyframe = useCallback((layerId: string, index: number) => {
    applyDocument((current) => ({
      ...current,
      layers: current.layers.map((layer) => (layer.id === layerId
        ? { ...layer, keyframes: (layer.keyframes ?? []).filter((_, i) => i !== index) }
        : layer)),
    }));
  }, [applyDocument]);

  // Asset blob URLs for thumbnails and canvas image layers.
  useEffect(() => {
    if (!companyId) return;
    const needed = new Set<string>(canvasAssetIds(document?.layers ?? []));
    if (tab === "library") {
      for (const asset of assets.slice(0, 80)) {
        if (/^image\//.test(asset.contentType)) needed.add(asset.id);
      }
    }
    for (const assetId of needed) {
      if (assetUrlsRef.current[assetId]) continue;
      void creativeStudioApi.fetchAssetBlob(companyId, assetId).then((blob) => {
        const url = URL.createObjectURL(blob);
        setAssetUrls((current) => ({ ...current, [assetId]: url }));
      }).catch(() => undefined);
    }
  }, [companyId, document?.layers, assets, tab]);

  useEffect(() => () => {
    for (const url of Object.values(assetUrlsRef.current)) URL.revokeObjectURL(url);
  }, []);

  // Animation playback in the live Konva preview.
  useEffect(() => {
    if (!playing || !document) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      setTimeMs((current) => (current + delta) % Math.max(1, document.durationMs));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, document]);

  // Poll render job until terminal state.
  useEffect(() => {
    if (!companyId || !renderJob || !renderBusy) return;
    if (["succeeded", "failed", "canceled", "timed_out"].includes(renderJob.status)) return;
    const timer = window.setTimeout(() => {
      void creativeStudioApi.getJob(companyId, renderJob.jobId).then(async (response) => {
        const job = response.job;
        setRenderJob(job);
        if (job.status === "succeeded") {
          setRenderBusy(false);
          const result = job.result ?? {};
          const artifact = (result.artifact ?? {}) as Record<string, unknown>;
          const artifactId = typeof artifact.id === "string" ? artifact.id : null;
          if (artifactId) {
            try {
              const blob = await creativeStudioApi.fetchArtifactBlob(companyId, artifactId);
              const url = URL.createObjectURL(blob);
              setRenderPreview((current) => {
                if (current?.url) URL.revokeObjectURL(current.url);
                return {
                  url,
                  contentType: blob.type || String(artifact.contentType ?? "image/png"),
                  filename: String(artifact.filename ?? "creative-render"),
                  artifactId,
                };
              });
              if (activeProject) {
                await creativeStudioApi.getProject(companyId, activeProject.id).then((fresh) => {
                  setActiveProject(fresh.project);
                  if (fresh.project.document) setDocument(fresh.project.document);
                }).catch(() => undefined);
              }
              showNotice("ok", tr("Render concluído e registrado no Artifact Manager."));
            } catch (err) {
              showNotice("err", errorMessage(err));
            }
          } else {
            showNotice("err", tr("Render concluiu sem artefato."));
          }
        } else if (["failed", "canceled", "timed_out"].includes(job.status)) {
          setRenderBusy(false);
          showNotice("err", job.error || tr("Render falhou."));
        }
      }).catch((err) => {
        setRenderBusy(false);
        showNotice("err", errorMessage(err));
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [companyId, renderJob, renderBusy, activeProject, showNotice, tr]);

  const requestRender = useCallback(async (options: { exportVideo?: boolean; format?: string } = {}) => {
    if (!companyId || !activeProject || !document) return;
    if (dirty) {
      await saveProject();
    }
    setRenderBusy(true);
    setRenderPreview((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });
    try {
      const response = await creativeStudioApi.renderProject(companyId, activeProject.id, {
        format: options.format ?? (options.exportVideo ? "mp4" : "png"),
        exportVideo: options.exportVideo === true,
        timeMs: Math.round(timeMs),
        scale: options.exportVideo ? undefined : 1,
        filename: options.exportVideo ? undefined : `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "creative"}-${Math.round(timeMs)}ms.png`,
      });
      setRenderJob({ jobId: response.jobId, companyId, projectId: activeProject.id, toolName: "creative_studio_render", kind: "studio.render", status: "queued", progress: 0, progressLabel: "Na fila", result: null, error: null, errorCode: null, attempts: 0, createdAt: new Date().toISOString(), startedAt: null, finishedAt: null });
      showNotice("ok", tr("Render enfileirado. O servidor local está processando."));
    } catch (err) {
      setRenderBusy(false);
      showNotice("err", errorMessage(err));
    }
  }, [companyId, activeProject, document, dirty, saveProject, timeMs, showNotice, tr]);

  const insertAssetIntoProject = useCallback((asset: CreativeAsset) => {
    if (!document) {
      showNotice("err", tr("Selecione ou crie um projeto antes de inserir um ativo."));
      return;
    }
    const isVideo = /^video\//.test(asset.contentType);
    addLayer({
      type: isVideo ? "video" : "image",
      name: asset.name,
      x: Math.round(document.width * 0.15),
      y: Math.round(document.height * 0.15),
      width: Math.round(document.width * 0.6),
      height: Math.round(document.height * 0.5),
      source: { assetId: asset.id, mediaType: isVideo ? "video" : "image" },
      fit: "contain",
      radius: 12,
      effects: { shadow: { color: "rgba(0,0,0,0.35)", blur: 24, offsetX: 0, offsetY: 10 } },
    });
    setTab("advanced");
    showNotice("ok", tr("Ativo \"{name}\" inserido no projeto.", { name: asset.name }));
  }, [document, addLayer, showNotice, tr]);

  const onImageUpload = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !document) return;
    if (!/^image\//.test(file.type)) {
      showNotice("err", tr("Selecione um arquivo de imagem (PNG, JPEG ou WebP)."));
      return;
    }
    if (file.size > 2.2 * 1024 * 1024) {
      showNotice("err", tr("Imagem inline limitada a 2,2 MB; salve na biblioteca via agente para arquivos maiores."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      addLayer({
        type: "image",
        name: file.name,
        x: Math.round(document.width * 0.15),
        y: Math.round(document.height * 0.15),
        width: Math.round(document.width * 0.6),
        height: Math.round(document.height * 0.5),
        source: { dataUrl: reader.result, filename: file.name, mediaType: "image" },
        fit: "contain",
        radius: 12,
      });
    };
    reader.readAsDataURL(file);
  }, [document, addLayer, showNotice, tr]);

  const downloadLocalPreview = useCallback(() => {
    if (!stageRef.current) return;
    const dataUrl = stageRef.current.toDataURL({ pixelRatio: 2 });
    const link = window.document.createElement("a");
    link.href = dataUrl;
    link.download = `${document?.name.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "creative"}-preview.png`;
    link.click();
  }, [document]);

  const selectedLayer = useMemo(
    () => document?.layers.find((layer) => layer.id === selectedLayerId) ?? null,
    [document, selectedLayerId],
  );

  const zoom = useMemo(() => {
    if (!document) return 1;
    return Math.min(720 / document.width, 660 / document.height, 1);
  }, [document]);

  const fontFamilyFor = useCallback((layer: CreativeStudioLayer) => {
    const family = layer.fontFamily || "Inter";
    return FONT_OPTIONS.includes(family) ? `"${family}", sans-serif` : family;
  }, []);

  const openRun = useCallback(async (runId: string) => {
    if (!companyId) return;
    try {
      const response = await creativeStudioApi.getRun(companyId, runId);
      setSelectedRun(response);
      setRunPreview((current) => {
        if (current?.url) URL.revokeObjectURL(current.url);
        return null;
      });
      const delivered = (response.run.result?.delivered ?? null) as Record<string, unknown> | null;
      const artifactId = delivered && typeof delivered.artifactId === "string" ? delivered.artifactId : null;
      if (artifactId) {
        const blob = await creativeStudioApi.fetchArtifactBlob(companyId, artifactId);
        const url = URL.createObjectURL(blob);
        setRunPreview({ url, contentType: blob.type || "image/png", filename: String(delivered?.filename ?? "delivered") });
      }
      const sidecarList = Array.isArray(delivered?.sidecars) ? delivered.sidecars as Array<Record<string, unknown>> : [];
      const sidecarPreviews: Array<{ url: string; filename: string; role: string }> = [];
      for (const sidecar of sidecarList) {
        const sidecarId = typeof sidecar.artifactId === "string" ? sidecar.artifactId : "";
        if (!sidecarId) continue;
        try {
          const sidecarBlob = await creativeStudioApi.fetchArtifactBlob(companyId, sidecarId);
          sidecarPreviews.push({
            url: URL.createObjectURL(sidecarBlob),
            filename: String(sidecar.filename ?? "legendas"),
            role: String(sidecar.role ?? "sidecar"),
          });
        } catch {
          // sidecar optional
        }
      }
      setRunSidecarPreviews((current) => {
        for (const entry of current) URL.revokeObjectURL(entry.url);
        return sidecarPreviews;
      });
    } catch (err) {
      showNotice("err", errorMessage(err));
    }
  }, [companyId, showNotice]);

  const qualityForRun = (run: CreativeProductionRun | null | undefined): "draft" | "standard" | "premium" => {
    const threshold = Number((run?.spec as Record<string, unknown> | undefined)?.threshold ?? 88);
    if (threshold <= 85) return "draft";
    if (threshold >= 91) return "premium";
    return "standard";
  };

  const startCreation = useCallback(async (adjustmentText?: string) => {
    if (!companyId || creating) return;
    const isAdjustment = typeof adjustmentText === "string" && adjustmentText.trim().length > 0;
    const text = isAdjustment ? adjustmentText.trim() : prompt.trim();
    if (text.length < 3) {
      showNotice("err", tr("Descreva em poucas palavras o que você quer criar."));
      return;
    }
    if (isAdjustment && !creationRunId) {
      showNotice("err", tr("Crie uma peça primeiro para depois pedir um ajuste à IA."));
      return;
    }
    setCreating(true);
    setSelectedRun(null);
    setRunPreview((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });
    setRunSidecarPreviews((current) => {
      for (const entry of current) URL.revokeObjectURL(entry.url);
      return [];
    });
    setCreationJob(null);
    const mandatoryList = detailMandatory.trim()
      ? detailMandatory.split(/[\n;,]+/).map((entry) => entry.trim()).filter(Boolean)
      : undefined;
    const budgetValue = Number(createBudget.replace(",", "."));
    const budgetCents = Number.isFinite(budgetValue) && budgetValue > 0 ? Math.round(budgetValue * 100) : undefined;
    const sharedOptions = {
      ...(budgetCents !== undefined ? { maxCostCents: budgetCents } : {}),
      ...(createAuthorizeSpend ? { authorizeSpend: true } : {}),
      ...(createProviderId.trim() ? { providerId: createProviderId.trim() } : {}),
      ...(createModel.trim() ? { model: createModel.trim() } : {}),
      ...(createClientId.trim() ? { clientId: createClientId.trim() } : {}),
      ...(createCampaignId.trim() ? { campaignId: createCampaignId.trim() } : {}),
    };
    const payload = isAdjustment
      ? {
          prompt: text,
          adjustmentOfRunId: creationRunId ?? undefined,
          quality: qualityForRun(selectedRun?.run),
          ...(detailProduct.trim() ? { product: detailProduct.trim() } : {}),
          ...(detailOffer.trim() ? { offer: detailOffer.trim() } : {}),
          ...(detailAudience.trim() ? { audience: detailAudience.trim() } : {}),
          ...(detailCta.trim() ? { callToAction: detailCta.trim() } : {}),
          ...(mandatoryList ? { mandatoryText: mandatoryList } : {}),
          ...(createAuthorizeSpend ? { authorizeSpend: true } : {}),
        }
      : {
          prompt: text,
          ...(createKind !== "auto" ? { kind: createKind } : {}),
          quality: createQuality,
          ...sharedOptions,
          ...(selectedReferenceIds.length > 0 ? { referenceAssetIds: selectedReferenceIds } : {}),
          ...(selectedMemoryIds.length > 0 ? { memoryIds: selectedMemoryIds } : {}),
          ...(referenceAnalysisId ? { referenceAnalysisId } : {}),
          ...(createKind === "video" && createVideoMode !== "auto" ? { videoMode: createVideoMode } : {}),
          ...(detailProduct.trim() ? { product: detailProduct.trim() } : {}),
          ...(detailOffer.trim() ? { offer: detailOffer.trim() } : {}),
          ...(detailAudience.trim() ? { audience: detailAudience.trim() } : {}),
          ...(detailCta.trim() ? { callToAction: detailCta.trim() } : {}),
          ...(mandatoryList ? { mandatoryText: mandatoryList } : {}),
          ...(detailPhotorealism ? { requiresPhotorealism: true } : {}),
        };
    try {
      const response = await creativeStudioApi.produce(companyId, payload);
      setCreationRunId(response.runId);
      setCreationJob({
        jobId: response.jobId,
        companyId,
        projectId: null,
        toolName: "creative_production_run",
        kind: "production.run",
        status: "queued",
        progress: 0,
        progressLabel: "Na fila",
        result: null,
        error: null,
        errorCode: null,
        attempts: 0,
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
      });
      if (isAdjustment) setAdjustPrompt("");
      showNotice("ok", tr("A IA está criando sua peça. O progresso aparece aqui em tempo real."));
    } catch (err) {
      setCreating(false);
      showNotice("err", errorMessage(err));
    }
  }, [companyId, creating, prompt, creationRunId, selectedRun, detailProduct, detailOffer, detailAudience, detailCta, detailMandatory, detailPhotorealism, createKind, createQuality, selectedReferenceIds, selectedMemoryIds, referenceAnalysisId, createBudget, createAuthorizeSpend, createProviderId, createModel, createVideoMode, createClientId, createCampaignId, showNotice, tr]);

  // Poll the autonomous production job and update live pipeline steps.
  useEffect(() => {
    if (!companyId || !creating || !creationJob || !creationRunId) return;
    if (["succeeded", "failed", "canceled", "timed_out"].includes(creationJob.status)) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const [jobResponse, runResponse] = await Promise.all([
            creativeStudioApi.getJob(companyId, creationJob.jobId),
            creativeStudioApi.getRun(companyId, creationRunId).catch(() => null),
          ]);
          setCreationJob(jobResponse.job);
          if (runResponse) setSelectedRun(runResponse);
          const status = jobResponse.job.status;
          if (["succeeded", "failed", "canceled", "timed_out"].includes(status)) {
            setCreating(false);
            const latest = status === "succeeded"
              ? await creativeStudioApi.getRun(companyId, creationRunId).catch(() => null)
              : null;
            await openRun(creationRunId);
            if (latest) setSelectedRun(latest);
            void loadRuns();
            void loadProjects();
            if (status === "succeeded") {
              if (latest?.run.status === "needs_revision" || latest?.run.status === "failed") {
                showNotice("err", tr("A IA revisou a peça, mas ainda há pontos para ajustar. Veja as orientações abaixo e peça um ajuste."));
              } else {
                showNotice("ok", tr("Sua criação está pronta!"));
              }
            } else {
              showNotice("err", jobResponse.job.error || tr("Não foi possível concluir a criação."));
            }
          }
        } catch (err) {
          setCreating(false);
          showNotice("err", errorMessage(err));
        }
      })();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [companyId, creating, creationJob, creationRunId, openRun, loadRuns, loadProjects, showNotice, tr]);

  if (!companyId) {
    return <div className="p-8 text-sm text-muted-foreground">{tr("Selecione uma empresa para abrir o Creative Studio.")}</div>;
  }

  const renderKonvaLayer = (layer: CreativeStudioLayer) => {
    if (layer.visible === false) return null;
    const evaluated = evaluateLayer(layer, timeMs);
    if (evaluated.opacity! <= 0.001) return null;
    const isSelected = selectedLayerId === layer.id;
    const commonSelect = {
      onClick: () => setSelectedLayerId(layer.id),
      onTap: () => setSelectedLayerId(layer.id),
      draggable: !layer.locked,
      onDragEnd: (event: KonvaEventObject<DragEvent>) => {
        const node = event.target;
        updateLayer(layer.id, {
          x: Math.round(node.x() - evaluated.width! / 2),
          y: Math.round(node.y() - evaluated.height! / 2),
        });
      },
      onTransformEnd: () => undefined,
    };
    const strokeProps = layer.stroke ? { stroke: layer.stroke, strokeWidth: layer.strokeWidth ?? 1 } : {};
    const shadow = (layer.effects as { shadow?: { color?: string; blur?: number; offsetX?: number; offsetY?: number } } | undefined)?.shadow;
    const shadowProps = shadow ? {
      shadowColor: shadow.color ?? "rgba(0,0,0,0.4)",
      shadowBlur: shadow.blur ?? 12,
      shadowOffsetX: shadow.offsetX ?? 0,
      shadowOffsetY: shadow.offsetY ?? 8,
    } : {};
    let node: ReactNode;
    switch (layer.type) {
      case "rect": {
        const gradient = parseGradientColors(layer.fill);
        node = (
          <KonvaRect
            key={layer.id}
            x={evaluated.x! + evaluated.width! / 2}
            y={evaluated.y! + evaluated.height! / 2}
            width={evaluated.width!}
            height={evaluated.height!}
            offsetX={evaluated.width! / 2}
            offsetY={evaluated.height! / 2}
            rotation={evaluated.rotation!}
            opacity={evaluated.opacity!}
            cornerRadius={layer.radius ?? 0}
            fill={gradient ? undefined : (layer.fill && layer.fill !== "transparent" ? layer.fill : undefined)}
            fillLinearGradientStartPoint={gradient ? { x: 0, y: 0 } : undefined}
            fillLinearGradientEndPoint={gradient ? { x: evaluated.width!, y: evaluated.height! } : undefined}
            fillLinearGradientColorStops={gradient ? [0, gradient[0], 1, gradient[1]] : undefined}
            {...strokeProps}
            {...shadowProps}
            {...commonSelect}
          />
        );
        break;
      }
      case "ellipse": {
        const gradient = parseGradientColors(layer.fill);
        node = (
          <KonvaEllipse
            key={layer.id}
            x={evaluated.x! + evaluated.width! / 2}
            y={evaluated.y! + evaluated.height! / 2}
            radiusX={evaluated.width! / 2}
            radiusY={evaluated.height! / 2}
            rotation={evaluated.rotation!}
            opacity={evaluated.opacity!}
            fill={gradient ? undefined : (layer.fill && layer.fill !== "transparent" ? layer.fill : undefined)}
            fillRadialGradientStartPoint={gradient ? { x: 0, y: 0 } : undefined}
            fillRadialGradientEndPoint={gradient ? { x: 0, y: 0 } : undefined}
            fillRadialGradientStartRadius={gradient ? 0 : undefined}
            fillRadialGradientEndRadius={gradient ? Math.max(evaluated.width!, evaluated.height!) / 2 : undefined}
            fillRadialGradientColorStops={gradient ? [0, gradient[0], 1, gradient[1]] : undefined}
            {...strokeProps}
            {...shadowProps}
            {...commonSelect}
            onDragEnd={(event: KonvaEventObject<DragEvent>) => {
              const next = event.target.position();
              updateLayer(layer.id, { x: Math.round(next.x - evaluated.width! / 2), y: Math.round(next.y - evaluated.height! / 2) });
            }}
          />
        );
        break;
      }
      case "line":
        node = (
          <KonvaLine
            key={layer.id}
            points={[0, 0, evaluated.width!, evaluated.height!]}
            x={evaluated.x!}
            y={evaluated.y!}
            rotation={evaluated.rotation!}
            opacity={evaluated.opacity!}
            stroke={layer.stroke ?? layer.fill ?? "#ffffff"}
            strokeWidth={layer.strokeWidth ?? 2}
            lineCap="round"
            {...commonSelect}
            onDragEnd={(event: KonvaEventObject<DragEvent>) => {
              const node = event.target;
              updateLayer(layer.id, { x: Math.round(node.x()), y: Math.round(node.y()) });
            }}
          />
        );
        break;
      case "star": {
        const outer = Math.min(evaluated.width!, evaluated.height!) / 2;
        node = (
          <KonvaStar
            key={layer.id}
            x={evaluated.x! + evaluated.width! / 2}
            y={evaluated.y! + evaluated.height! / 2}
            numPoints={layer.sides ?? 5}
            innerRadius={outer * (layer.innerRadiusRatio ?? 0.45)}
            outerRadius={outer}
            rotation={evaluated.rotation!}
            opacity={evaluated.opacity!}
            fill={layer.fill && layer.fill !== "transparent" ? layer.fill : undefined}
            {...strokeProps}
            {...shadowProps}
            {...commonSelect}
            onDragEnd={(event: KonvaEventObject<DragEvent>) => {
              const next = event.target.position();
              updateLayer(layer.id, { x: Math.round(next.x - evaluated.width! / 2), y: Math.round(next.y - evaluated.height! / 2) });
            }}
          />
        );
        break;
      }
      case "vector": {
        const first = layer.paths?.[0];
        if (!first) return null;
        const vb = layer.viewBox ?? [0, 0, evaluated.width!, evaluated.height!];
        const scale = Math.min(evaluated.width! / Math.max(1, vb[2]), evaluated.height! / Math.max(1, vb[3]));
        node = (
          <KonvaPath
            key={layer.id}
            data={first.d}
            x={evaluated.x!}
            y={evaluated.y!}
            scaleX={scale}
            scaleY={scale}
            rotation={evaluated.rotation!}
            opacity={evaluated.opacity!}
            fill={first.fill ?? layer.fill}
            stroke={first.stroke ?? layer.stroke}
            strokeWidth={first.strokeWidth ?? layer.strokeWidth}
            {...commonSelect}
            onDragEnd={(event: KonvaEventObject<DragEvent>) => {
              const node = event.target;
              updateLayer(layer.id, { x: Math.round(node.x()), y: Math.round(node.y()) });
            }}
          />
        );
        break;
      }
      case "text":
        node = (
          <KonvaText
            key={layer.id}
            x={evaluated.x! + evaluated.width! / 2}
            y={evaluated.y! + evaluated.height! / 2}
            width={evaluated.width!}
            height={evaluated.height!}
            offsetX={evaluated.width! / 2}
            offsetY={evaluated.height! / 2}
            rotation={evaluated.rotation!}
            opacity={evaluated.opacity!}
            text={layer.text ?? ""}
            fontFamily={fontFamilyFor(layer)}
            fontSize={evaluated.fontSize!}
            fontStyle={(layer.fontWeight ?? 400) >= 600 ? "bold" : "normal"}
            fill={layer.color ?? layer.fill ?? "#ffffff"}
            align={layer.align ?? "left"}
            verticalAlign={layer.verticalAlign ?? "top"}
            lineHeight={layer.lineHeight ?? 1.2}
            letterSpacing={layer.letterSpacing ?? 0}
            wrap="word"
            {...shadowProps}
            {...commonSelect}
            onDragEnd={(event: KonvaEventObject<DragEvent>) => {
              const next = event.target.position();
              updateLayer(layer.id, { x: Math.round(next.x - evaluated.width! / 2), y: Math.round(next.y - evaluated.height! / 2) });
            }}
          />
        );
        break;
      case "image":
      case "video": {
        const url = layer.source?.dataUrl
          ? layer.source.dataUrl
          : layer.source?.assetId
            ? assetUrls[layer.source.assetId] ?? null
            : null;
        node = (
          <LayerImage
            key={layer.id}
            layer={layer}
            evaluated={evaluated}
            imageUrl={url}
            onSelect={() => setSelectedLayerId(layer.id)}
            onMove={(x, y) => updateLayer(layer.id, { x: Math.round(x), y: Math.round(y) })}
          />
        );
        break;
      }
      case "group":
        node = (
          <KonvaGroup key={layer.id} x={evaluated.x!} y={evaluated.y!} opacity={evaluated.opacity!} {...commonSelect}>
            {(layer.children ?? []).map((child) => (
              <KonvaRect
                key={child.id}
                x={child.x}
                y={child.y}
                width={child.width}
                height={child.height}
                fill={child.fill}
                opacity={child.opacity ?? 1}
                rotation={child.rotation ?? 0}
              />
            ))}
          </KonvaGroup>
        );
        break;
      default:
        return null;
    }
    if (!isSelected) return node;
    return (
      <KonvaGroup key={`${layer.id}-selected`}>
        {node}
        <KonvaRect
          x={evaluated.x!}
          y={evaluated.y!}
          width={Math.max(4, evaluated.width!)}
          height={Math.max(4, evaluated.height!)}
          rotation={evaluated.rotation!}
          offsetX={0}
          offsetY={0}
          listening={false}
          stroke="#5C94F2"
          strokeWidth={2 / Math.max(zoom, 0.1)}
          dash={[8 / Math.max(zoom, 0.1), 6 / Math.max(zoom, 0.1)]}
        />
      </KonvaGroup>
    );
  };

  const onReferenceUpload = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !companyId) return;
    if (file.size > 20 * 1024 * 1024) {
      showNotice("err", tr("A referência excede o limite de 20 MB."));
      return;
    }
    if (!/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm))$/.test(file.type)) {
      showNotice("err", tr("Formato não suportado. Envie PNG, JPEG, WebP, GIF, MP4 ou WebM."));
      return;
    }
    setUploadingReference(true);
    const reader = new FileReader();
    reader.onload = () => {
      void (async () => {
        try {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          const response = await creativeStudioApi.uploadAsset(companyId, {
            kind: referenceUploadKind,
            name: file.name.replace(/\.[^.]+$/, ""),
            filename: file.name,
            contentType: file.type,
            dataBase64: dataUrl,
            approved: true,
            status: "approved",
            clientId: createClientId.trim() || undefined,
            campaignId: createCampaignId.trim() || undefined,
          });
          setAssets((current) => [response.asset, ...current.filter((asset) => asset.id !== response.asset.id)]);
          setSelectedReferenceIds((current) => [response.asset.id, ...current.filter((id) => id !== response.asset.id)]);
          showNotice("ok", tr("Referência enviada e selecionada para a criação."));
        } catch (err) {
          showNotice("err", errorMessage(err));
        } finally {
          setUploadingReference(false);
        }
      })();
    };
    reader.onerror = () => {
      setUploadingReference(false);
      showNotice("err", tr("Não foi possível ler o arquivo."));
    };
    reader.readAsDataURL(file);
  }, [companyId, referenceUploadKind, createClientId, createCampaignId, showNotice, tr]);

  const toggleReference = (assetId: string) => {
    setSelectedReferenceIds((current) => (current.includes(assetId) ? current.filter((id) => id !== assetId) : [...current, assetId]));
  };

  const toggleMemory = (memoryId: string) => {
    setSelectedMemoryIds((current) => (current.includes(memoryId) ? current.filter((id) => id !== memoryId) : [...current, memoryId]));
  };

  const saveSelectedMemory = useCallback(async () => {
    if (!companyId || savingMemory) return;
    const firstAsset = assets.find((asset) => asset.id === selectedReferenceIds[0]);
    const name = memoryName.trim() || firstAsset?.name || "";
    if (!name) {
      showNotice("err", tr("Selecione uma referência ou informe um nome para salvar na memória criativa."));
      return;
    }
    setSavingMemory(true);
    try {
      const response = await creativeStudioApi.createMemory(companyId, {
        kind: memoryKind,
        name,
        assetId: selectedReferenceIds[0],
        referenceAssetIds: selectedReferenceIds.slice(1),
        tags: ["studio-ui"],
        scope: createCampaignId.trim() ? "campaign" : createClientId.trim() ? "client" : "company",
        clientId: createClientId.trim() || undefined,
        campaignId: createCampaignId.trim() || undefined,
        content: { promptSuffix: name, notes: "Referência salva pela UI do Estúdio Criativo" },
        approved: true,
      });
      setMemories((current) => [response.memory, ...current.filter((memory) => memory.id !== response.memory.id)]);
      setSelectedMemoryIds((current) => [response.memory.id, ...current.filter((id) => id !== response.memory.id)]);
      setMemoryName("");
      showNotice("ok", tr("Referência salva na memória criativa e aplicada à criação."));
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setSavingMemory(false);
    }
  }, [companyId, savingMemory, assets, selectedReferenceIds, memoryName, memoryKind, createClientId, createCampaignId, showNotice, tr]);

  const restoreProjectVersion = useCallback(async (version: number) => {
    if (!companyId || !activeProject || restoringVersion !== null) return;
    setRestoringVersion(version);
    try {
      const response = await creativeStudioApi.restoreProject(companyId, activeProject.id, version);
      setActiveProject(response.project);
      if (response.project.document) setDocument(response.project.document);
      setDirty(false);
      await loadProjects();
      try {
        const fresh = await creativeStudioApi.getProject(companyId, response.project.id);
        setProjectVersions(fresh.versions ?? []);
      } catch {
        // keep history
      }
      showNotice("ok", tr("Versão {version} restaurada como nova versão do projeto.", { version }));
    } catch (err) {
      showNotice("err", errorMessage(err));
    } finally {
      setRestoringVersion(null);
    }
  }, [companyId, activeProject, restoringVersion, loadProjects, showNotice, tr]);

  const exportProjectJson = useCallback(() => {
    if (!activeProject || !document) return;
    const blob = new Blob([JSON.stringify(document, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    const slug = activeProject.name.toLowerCase().replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "projeto";
    link.href = url;
    link.download = `${slug}-v${activeProject.version}.studio.json`;
    link.click();
    URL.revokeObjectURL(url);
    showNotice("ok", tr("Projeto editável exportado (.json)."));
  }, [activeProject, document, showNotice, tr]);

  const onImportProjectFile = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !companyId) return;
    const reader = new FileReader();
    reader.onload = () => {
      void (async () => {
        try {
          const parsed = JSON.parse(String(reader.result)) as Record<string, unknown>;
          if (!parsed || typeof parsed !== "object" || parsed.schema !== "squadia.studio.v1") {
            throw new Error(tr("Arquivo de projeto inválido (esperado squadia.studio.v1)."));
          }
          if (activeProject) {
            const saved = await creativeStudioApi.saveProject(companyId, activeProject.id, {
              name: String(parsed.name || activeProject.name),
              document: parsed as unknown as CreativeStudioDocument,
              note: "imported-json",
            });
            setActiveProject(saved.project);
            if (saved.project.document) setDocument(saved.project.document);
          } else {
            const created = await creativeStudioApi.createProject(companyId, {
              name: String(parsed.name || "Projeto importado"),
              kind: String(parsed.kind || "ad"),
              width: Number(parsed.width) || 1080,
              height: Number(parsed.height) || 1080,
              fps: Number(parsed.fps) || 30,
              durationMs: Number(parsed.durationMs) || 1000,
              document: parsed as unknown as CreativeStudioDocument,
            });
            setActiveProject(created.project);
            if (created.project.document) setDocument(created.project.document);
          }
          setDirty(false);
          await loadProjects();
          showNotice("ok", tr("Projeto editável importado."));
        } catch (err) {
          showNotice("err", errorMessage(err));
        }
      })();
    };
    reader.readAsText(file);
  }, [activeProject, companyId, loadProjects, showNotice, tr]);

  const deleteRun = async (runId: string) => {
    if (!companyId) return;
    if (!window.confirm(tr("Excluir esta criação? Esta ação não pode ser desfeita."))) return;
    try {
      const relatedRun = selectedRun?.run.id === runId ? selectedRun.run : runs.find((run) => run.id === runId);
      const deletedProjectId = relatedRun?.projectId ?? null;
      await creativeStudioApi.deleteRun(companyId, runId);
      setRunPreview((current) => { if (current?.url) URL.revokeObjectURL(current.url); return null; });
      setSelectedRun((current) => (current?.run.id === runId ? null : current));
      setCreationRunId((current) => (current === runId ? null : current));
      setCreationJob(null);
      setCreating(false);
      if (deletedProjectId && activeProject?.id === deletedProjectId) {
        setActiveProject(null);
        setDocument(null);
        setSelectedLayerId(null);
        setDirty(false);
        setRenderJob(null);
        setRenderPreview((current) => {
          if (current?.url) URL.revokeObjectURL(current.url);
          return null;
        });
      }
      await Promise.all([loadRuns(), loadProjects()]);
      showNotice("ok", tr("Criação excluída."));
    } catch (err) {
      showNotice("err", errorMessage(err));
    }
  };

  const currentCreation = creationRunId && selectedRun?.run.id === creationRunId ? selectedRun : null;
  const creationResult = (currentCreation?.run.result ?? {}) as Record<string, unknown>;
  const creationOutcome = typeof creationResult.outcome === "string" ? creationResult.outcome : "";
  const creationDelivered = (creationResult.delivered ?? null) as Record<string, unknown> | null;
  const creationSteps = currentCreation?.steps ?? [];
  const lastAssetStep = [...creationSteps].reverse().find((step) => step.stage === "asset_generation");
  const assetStepDetails = (lastAssetStep?.details ?? {}) as Record<string, unknown>;
  const assetStepInfo = (assetStepDetails.asset ?? {}) as Record<string, unknown>;
  const providerUsed = typeof assetStepInfo.providerId === "string" ? assetStepInfo.providerId : null;
  const assetMode = typeof assetStepDetails.mode === "string" ? assetStepDetails.mode : "";
  const reviewMethods = (creationResult.methods ?? {}) as Record<string, unknown>;
  const multimodalReview = reviewMethods.multimodal === "vision";
  const unresolvedIssues = Array.isArray(creationResult.unresolvedIssues)
    ? (creationResult.unresolvedIssues as Array<Record<string, unknown>>)
    : [];
  const creationSuggestions = Array.isArray(creationResult.suggestions)
    ? (creationResult.suggestions as unknown[]).map(String)
    : [];
  const creationScore = Number(creationResult.score ?? creationResult.lastScore ?? 0);
  const creationThreshold = Number(creationResult.threshold ?? 88);
  const engineLabel = providerUsed
    ? tr("IA generativa ({provider})", { provider: providerUsed })
    : assetMode === "local_deterministic"
      ? tr("Design inteligente local (nenhum provedor de imagem conectado)")
      : tr("Composição com IA");
  const creationVideoMode = typeof creationResult.videoMode === "string" ? creationResult.videoMode : null;
  const creationStoryboard = (creationResult.storyboard ?? null) as Record<string, unknown> | null;
  const creationScenes = Array.isArray(creationStoryboard?.scenes) ? creationStoryboard.scenes as Array<Record<string, unknown>> : [];
  const lastReviewWithDimensions = [...creationSteps].reverse().find((step) => step.stage === "visual_review" && step.details && (step.details as Record<string, unknown>).dimensions);
  const creationDimensions = ((lastReviewWithDimensions?.details as Record<string, unknown> | undefined)?.dimensions ?? null) as Record<string, unknown> | null;
  const activeStage = currentCreation?.run.currentStage ?? "briefing";
  const stageOrder = Object.keys(STAGE_LABELS);
  const activeStageIndex = stageOrder.indexOf(activeStage);

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="squadia-brand-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.12em]">
            <Bot className="size-3.5" />
            {tr("CRIE DESCREVENDO O QUE PRECISA")}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">{tr("Estúdio Criativo com IA")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            {tr("Você descreve o que precisa em linguagem natural. A IA entende o pedido, define a direção de arte, usa sua marca e ativos aprovados, cria a peça, revisa a qualidade e entrega o arquivo pronto — você não precisa saber editar nem configurar nada.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={tab === "create" ? "default" : "outline"} size="sm" onClick={() => setTab("create")}>
            <Wand2 className="mr-1.5 size-4" /> {tr("Criar com IA")}
          </Button>
          <Button variant={tab === "reference" ? "default" : "outline"} size="sm" onClick={() => { setTab("reference"); void loadVideoAnalyses(); }}>
            <Film className="mr-1.5 size-4" /> {tr("Referência audiovisual")}
          </Button>
          <Button variant={tab === "materials" ? "default" : "outline"} size="sm" onClick={() => setTab("materials")}>
            <ShieldCheck className="mr-1.5 size-4" /> {tr("Minhas criações")}
          </Button>
          <Button variant={tab === "library" ? "default" : "outline"} size="sm" onClick={() => setTab("library")}>
            <ImageIcon className="mr-1.5 size-4" /> {tr("Biblioteca")}
          </Button>
          <Button variant={tab === "motion" ? "default" : "outline"} size="sm" onClick={() => setTab("motion")}>
            <Clapperboard className="mr-1.5 size-4" /> {tr("Motion HTML")}
          </Button>
          <Button variant={tab === "three" ? "default" : "outline"} size="sm" onClick={() => setTab("three")}>
            <Box className="mr-1.5 size-4" /> {tr("3D")}
          </Button>
          <Button variant={tab === "landing" ? "default" : "outline"} size="sm" onClick={() => setTab("landing")}>
            <Globe className="mr-1.5 size-4" /> {tr("Landing Pages")}
          </Button>
          <Button variant={tab === "advanced" ? "default" : "ghost"} size="sm" onClick={() => setTab("advanced")} title={tr("Editor manual opcional para designers e casos avançados")}>
            <Palette className="mr-1.5 size-4" /> {tr("Avançado")}
          </Button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={cn(
            "flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm",
            notice.kind === "ok" ? "squadia-notice-ok" : "squadia-notice-err",
          )}
        >
          <span>{notice.text}</span>
          <button type="button" aria-label={tr("Fechar aviso")} onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      )}

      {tab === "create" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[color:var(--squadia-blue)]/15 text-[color:var(--squadia-blue)]">
                  <Wand2 className="size-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">{tr("O que você quer criar?")}</h2>
                  <p className="text-sm text-muted-foreground">
                    {tr("Escreva como falaria com um designer. A IA cuida do formato, das cores, do texto, da imagem e da revisão para você.")}
                  </p>
                </div>
              </div>
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                rows={4}
                placeholder={tr("Ex.: Quero um post para Instagram anunciando 20% de desconto em bolsas femininas até domingo, com chamada para comprar agora.")}
                className="mt-4 w-full resize-y rounded-xl border border-border bg-background px-3.5 py-3 text-sm leading-relaxed outline-none focus:border-[color:var(--squadia-blue)]"
                aria-label={tr("Descreva o que você quer criar")}
              />
              {referenceAnalysisId && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--squadia-blue)]/40 bg-[color:var(--squadia-blue)]/10 px-3 py-2 text-xs">
                  <span className="font-medium">
                    {tr("Orientado pela referência audiovisual: {name}", { name: selectedAnalysis?.analysis.sourceFilename ?? referenceAnalysisId })}
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setReferenceAnalysisId(null)}>
                    {tr("Remover referência")}
                  </Button>
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">{tr("Ideias rápidas:")}</span>
                {AI_IDEAS.map((idea) => (
                  <button
                    key={idea.label}
                    type="button"
                    onClick={() => { setPrompt(idea.prompt); setCreateKind(idea.kind); }}
                    className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition hover:border-[color:var(--squadia-blue)] hover:text-foreground"
                  >
                    {tr(idea.label)}
                  </button>
                ))}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="font-medium text-muted-foreground">{tr("Formato")}</span>
                  <select value={createKind} onChange={(event) => setCreateKind(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm">
                    {CREATE_FORMATS.map((format) => <option key={format.value} value={format.value}>{tr(format.label)}</option>)}
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="font-medium text-muted-foreground">{tr("Qualidade")}</span>
                  <select value={createQuality} onChange={(event) => setCreateQuality(event.target.value as "draft" | "standard" | "premium")} className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm">
                    {CREATE_QUALITIES.map((quality) => <option key={quality.value} value={quality.value}>{tr(quality.label)}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-4 rounded-xl border border-border bg-background/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium">{tr("Referências visuais (opcional)")}</div>
                    <div className="text-[11px] text-muted-foreground">{tr("Envie fotos do produto, logo, personagem ou estilo para a IA preservar a identidade e a continuidade.")}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select value={referenceUploadKind} onChange={(event) => setReferenceUploadKind(event.target.value)} className="rounded-md border border-border bg-background px-2 py-1 text-xs" aria-label={tr("Tipo da referência")}>
                      {REFERENCE_UPLOAD_KINDS.map((kind) => <option key={kind.value} value={kind.value}>{tr(kind.label)}</option>)}
                    </select>
                    <Button size="sm" variant="outline" onClick={() => referenceUploadRef.current?.click()} disabled={uploadingReference}>
                      {uploadingReference ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Upload className="mr-1 size-3.5" />}
                      {tr("Enviar referência")}
                    </Button>
                    <input ref={referenceUploadRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" className="hidden" onChange={onReferenceUpload} />
                  </div>
                </div>
                {selectedReferenceIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedReferenceIds.map((id) => {
                      const asset = assets.find((entry) => entry.id === id);
                      return (
                        <button key={id} type="button" onClick={() => toggleReference(id)} className="inline-flex items-center gap-1 rounded-full border border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10 px-2 py-0.5 text-[11px]">
                          {asset?.name ?? id.slice(0, 8)} <X className="size-3" />
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="mt-2">
                  <div className="mb-1 text-[11px] font-medium text-muted-foreground">{tr("Ativos aprovados da biblioteca")}</div>
                  <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                    {assets.filter((asset) => asset.approved && /^(image|video)\//.test(asset.contentType)).slice(0, 18).map((asset) => {
                      const selected = selectedReferenceIds.includes(asset.id);
                      return (
                        <button key={asset.id} type="button" onClick={() => toggleReference(asset.id)} className={cn("rounded-full border px-2 py-0.5 text-[11px] transition", selected ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/15" : "border-border bg-background hover:border-[color:var(--squadia-blue)]/60")}>
                          {asset.kind === "product-photo" ? "🛍 " : asset.kind === "logo" ? "◆ " : ""}{asset.name}
                        </button>
                      );
                    })}
                    {assetsLoading && <span className="text-[11px] text-muted-foreground">{tr("Carregando ativos...")}</span>}
                    {!assetsLoading && assets.filter((asset) => asset.approved && /^(image|video)\//.test(asset.contentType)).length === 0 && (
                      <span className="text-[11px] text-muted-foreground">{tr("Nenhum ativo aprovado ainda. Envie uma referência acima.")}</span>
                    )}
                  </div>
                </div>
                <div className="mt-3 border-t border-border pt-2">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-foreground">{tr("Memória criativa (identidade, produto, personagem, estilo)")}</span>
                    {memoriesLoading && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
                  </div>
                  <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                    {memories.slice(0, 16).map((memory) => {
                      const selected = selectedMemoryIds.includes(memory.id);
                      return (
                        <button key={memory.id} type="button" onClick={() => toggleMemory(memory.id)} className={cn("rounded-full border px-2 py-0.5 text-[11px] transition", selected ? "border-emerald-500 bg-emerald-500/15" : "border-border bg-background hover:border-emerald-500/60")} title={`${memory.kind} • ${memory.scope}`}>
                          {selected ? "✓ " : ""}{memory.name}
                        </button>
                      );
                    })}
                    {!memoriesLoading && memories.length === 0 && (
                      <span className="text-[11px] text-muted-foreground">{tr("Nenhuma referência salva ainda para este escopo.")}</span>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <select value={memoryKind} onChange={(event) => setMemoryKind(event.target.value)} className="rounded-md border border-border bg-background px-2 py-1 text-xs" aria-label={tr("Tipo de memória")}>
                      {MEMORY_KINDS.map((kind) => <option key={kind.value} value={kind.value}>{tr(kind.label)}</option>)}
                    </select>
                    <input value={memoryName} onChange={(event) => setMemoryName(event.target.value)} placeholder={tr("Nome da referência (ex.: Embalagem oficial)")} className="min-w-[160px] flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs" />
                    <Button size="sm" variant="outline" onClick={() => void saveSelectedMemory()} disabled={savingMemory || selectedReferenceIds.length === 0}>
                      {savingMemory ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Save className="mr-1 size-3.5" />}
                      {tr("Salvar na memória")}
                    </Button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateDetails((current) => !current)}
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {showCreateDetails ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                {tr("Mais detalhes (opcional) — a IA já decide o resto sozinha")}
              </button>
              {showCreateDetails && (
                <div className="mt-3 space-y-3 rounded-xl border border-border bg-background/60 p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Produto ou serviço")}</span>
                      <input value={detailProduct} onChange={(event) => setDetailProduct(event.target.value)} placeholder={tr("Ex.: Clínica Vida")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Oferta (opcional)")}</span>
                      <input value={detailOffer} onChange={(event) => setDetailOffer(event.target.value)} placeholder={tr("Ex.: Avaliação gratuita")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Público (opcional)")}</span>
                      <input value={detailAudience} onChange={(event) => setDetailAudience(event.target.value)} placeholder={tr("Ex.: Adultos 30–55 anos")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Chamada para ação (opcional)")}</span>
                      <input value={detailCta} onChange={(event) => setDetailCta(event.target.value)} placeholder={tr("Ex.: Agende agora")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                  </div>
                  <label className="block text-xs">
                    <span className="text-muted-foreground">{tr("Textos obrigatórios (opcional, separe por vírgula ou linha)")}</span>
                    <input value={detailMandatory} onChange={(event) => setDetailMandatory(event.target.value)} placeholder={tr("Ex.: CRO 12345, Agende agora")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Orçamento máximo (R$, opcional)")}</span>
                      <input value={createBudget} onChange={(event) => setCreateBudget(event.target.value)} inputMode="decimal" placeholder={tr("Ex.: 5,00 (0 = sem limite)")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Provedor (opcional — vazio = automático)")}</span>
                      <input value={createProviderId} onChange={(event) => setCreateProviderId(event.target.value)} placeholder={tr("Ex.: google-veo, comfyui, openai")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Modelo (opcional — vazio = padrão do provedor)")}</span>
                      <input value={createModel} onChange={(event) => setCreateModel(event.target.value)} placeholder={tr("Ex.: veo-3.0-generate-preview")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    {createKind === "video" && (
                      <label className="block text-xs">
                        <span className="text-muted-foreground">{tr("Modo de vídeo")}</span>
                        <select value={createVideoMode} onChange={(event) => setCreateVideoMode(event.target.value as typeof createVideoMode)} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm">
                          {VIDEO_MODE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{tr(option.label)}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Cliente (opcional, isolamento de referências)")}</span>
                      <input value={createClientId} onChange={(event) => setCreateClientId(event.target.value)} placeholder={tr("ID/nome do cliente")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">{tr("Campanha (opcional, continuidade)")}</span>
                      <input value={createCampaignId} onChange={(event) => setCreateCampaignId(event.target.value)} placeholder={tr("ID/nome da campanha")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                    </label>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={createAuthorizeSpend} onChange={(event) => setCreateAuthorizeSpend(event.target.checked)} className="mt-0.5" />
                    <span>{tr("Autorizo gastos em provedores pagos dentro do orçamento acima (quando houver provedor configurado).")}</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={detailPhotorealism} onChange={(event) => setDetailPhotorealism(event.target.checked)} className="mt-0.5" />
                    <span>{tr("Preciso de aparência fotorrealista (exige provedor de imagem com IA conectado e revisão multimodal; sem isso a IA avisa em vez de entregar algo abaixo do padrão).")}</span>
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    {tr("A IA usa automaticamente sua marca e os ativos aprovados da biblioteca (fotos de produto, logos, estilos). Para uma foto específica, peça ao Diretor Criativo para salvá-la e aprová-la na Biblioteca.")}
                  </p>
                </div>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button size="lg" onClick={() => void startCreation()} disabled={creating || prompt.trim().length < 3} className="min-w-[190px]">
                  {creating ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Sparkles className="mr-2 size-4" />}
                  {creating ? tr("Criando com IA...") : tr("Criar com IA")}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {tr("Nada é publicado sem sua aprovação. Você recebe o arquivo pronto para baixar.")}
                </span>
              </div>
              <div className="mt-4 grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-4">
                {[tr("1. Entende o pedido"), tr("2. Cria e compõe"), tr("3. Revisa a qualidade"), tr("4. Entrega pronto")].map((step) => (
                  <div key={step} className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-center">{step}</div>
                ))}
              </div>
            </section>

            {(creating || currentCreation) && (
              <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
                {creating ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Loader2 className="size-4 animate-spin text-[color:var(--squadia-blue)]" />
                      <h3 className="text-sm font-semibold">{tr("A IA está criando sua peça...")}</h3>
                      <span className="ml-auto font-mono text-xs text-muted-foreground">{creationJob?.progress ?? 0}%</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {creationJob?.progressLabel || tr(STAGE_LABELS[activeStage] ?? "Preparando a criação")}
                    </p>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-[color:var(--squadia-blue)] transition-all duration-700" style={{ width: `${Math.max(4, creationJob?.progress ?? 3)}%` }} />
                    </div>
                  </div>
                ) : creationOutcome === "delivered" ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-emerald-300">{tr("Pronto! Sua criação foi aprovada e entregue.")}</h3>
                      <p className="text-xs text-muted-foreground">
                        {tr("Revisão visual: {score}/100 (mínimo {threshold}) · tentativa(s): {attempts} · {engine}", { score: creationScore, threshold: creationThreshold, attempts: currentCreation?.run.attempts ?? 1, engine: engineLabel })}
                      </p>
                      {creationVideoMode && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {creationVideoMode === "generative"
                            ? tr("Vídeo generativo por IA (clipes por cena + trilha/legendas)")
                            : tr("Animação programática multicenas (cenas, motion, transições e trilha/legendas)")}
                        </p>
                      )}
                    </div>
                  </div>
                ) : creationOutcome === "failed" || creationOutcome === "canceled" ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5">
                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-red-300">
                        {creationOutcome === "canceled" ? tr("Criação cancelada.") : tr("Não foi possível concluir a criação.")}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {String(creationResult.message ?? creationResult.reason ?? tr("Erro inesperado ao produzir a peça."))}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-amber-300">{tr("A IA revisou e ainda não aprovou esta versão.")}</h3>
                      <p className="text-xs text-muted-foreground">
                        {tr("Motivo: {reason} · revisão {score}/100 (mínimo {threshold})", { reason: String(creationResult.reason ?? "qualidade abaixo do padrão"), score: creationScore, threshold: creationThreshold })}
                      </p>
                    </div>
                  </div>
                )}

                {!creating && creationOutcome === "needs_revision" && unresolvedIssues.length > 0 && (
                  <div className="rounded-lg border border-border bg-background p-3">
                    <div className="text-xs font-medium">{tr("O que precisa melhorar")}</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-500">
                      {unresolvedIssues.slice(0, 6).map((issue, index) => <li key={index}>{String(issue.message ?? JSON.stringify(issue))}</li>)}
                    </ul>
                    {creationSuggestions.length > 0 && (
                      <p className="mt-2 text-[11px] text-muted-foreground">{tr("Sugestões da IA")}: {creationSuggestions.slice(0, 3).join(" · ")}</p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  {(creating ? stageOrder : Array.from(new Set(creationSteps.map((step) => step.stage)))).map((stage) => {
                    const stageSteps = creationSteps.filter((step) => step.stage === stage);
                    const step = stageSteps[stageSteps.length - 1];
                    const stageIdx = stageOrder.indexOf(stage);
                    const isActive = creating && stage === activeStage;
                    const pending = creating && !step && !isActive && stageIdx > activeStageIndex;
                    const skipped = creating && !step && !isActive && stageIdx < activeStageIndex;
                    if (!creating && !step) return null;
                    return (
                      <div key={stage} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs", isActive ? "border-[color:var(--squadia-blue)]/60 bg-[color:var(--squadia-blue)]/10" : "border-border bg-background/50", pending && "opacity-50")}>
                        {step?.status === "succeeded" ? <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                          : step?.status === "failed" || step?.status === "needs_revision" ? <AlertTriangle className="size-3.5 shrink-0 text-amber-400" />
                            : isActive ? <Loader2 className="size-3.5 shrink-0 animate-spin text-[color:var(--squadia-blue)]" />
                              : <span className={cn("size-2 shrink-0 rounded-full", skipped ? "bg-muted-foreground/40" : "bg-muted-foreground/25")} />}
                        <span className="min-w-0 flex-1 truncate">{tr(STAGE_LABELS[stage] ?? stage)}</span>
                        {step?.score !== null && step?.score !== undefined && <span className="font-mono text-[10px] text-muted-foreground">{step.score}/100</span>}
                        {step?.status && !isActive && <span className="text-[10px] uppercase text-muted-foreground">{step.status === "succeeded" ? tr("ok") : step.status}</span>}
                      </div>
                    );
                  })}
                </div>

                {!creating && currentCreation && creationOutcome === "delivered" && runPreview && (
                  <div className="space-y-3 rounded-xl border border-border bg-background p-3">
                    {runPreview.contentType.startsWith("video/") ? (
                      <video controls src={runPreview.url} className="max-h-[460px] w-full rounded-lg bg-black" />
                    ) : (
                      <img src={runPreview.url} alt={runPreview.filename} className="mx-auto max-h-[460px] rounded-lg object-contain" />
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      <a href={runPreview.url} download={runPreview.filename} className="inline-flex items-center gap-1.5 rounded-md bg-[color:var(--squadia-blue)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90">
                        <Download className="size-3.5" /> {tr("Baixar arquivo final")}
                      </a>
                      <span className="text-[11px] text-muted-foreground">{runPreview.filename}</span>
                      <span className="text-[11px] text-muted-foreground">·</span>
                      <span className="text-[11px] text-muted-foreground">
                        {multimodalReview ? tr("Revisão multimodal ativa") : tr("Revisão automática determinística + direção de arte")}
                      </span>
                    </div>
                    {runSidecarPreviews.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {runSidecarPreviews.map((sidecar) => (
                          <a key={`${sidecar.role}-${sidecar.url}`} href={sidecar.url} download={sidecar.filename} className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] hover:border-[color:var(--squadia-blue)]">
                            <Download className="size-3" /> {sidecar.filename}
                          </a>
                        ))}
                      </div>
                    )}
                    {creationDimensions && (
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(creationDimensions).filter(([, value]) => typeof value === "number").slice(0, 10).map(([key, value]) => (
                          <span key={key} className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] text-muted-foreground">
                            {tr(DIMENSION_LABELS[key] ?? key)}: <strong className="text-foreground">{Math.round(Number(value))}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                    {assetMode === "local_deterministic" && (
                      <p className="text-[11px] text-muted-foreground">
                        {tr("Dica: para fotos fotorrealistas geradas por IA, conecte um provedor de imagem em Conexões. Sem ele, a IA cria a peça com design inteligente local e seus ativos aprovados.")}
                      </p>
                    )}
                  </div>
                )}

                {!creating && creationScenes.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-border bg-background p-3">
                    <div className="flex items-center gap-1.5 text-xs font-medium"><Clapperboard className="size-3.5" /> {tr("Cenas do vídeo (timeline editável)")}</div>
                    <div className="space-y-1.5">
                      {creationScenes.map((scene, index) => {
                        const onScreen = (scene.onScreen ?? {}) as Record<string, unknown>;
                        const title = String(onScreen.title ?? scene.title ?? `Cena ${index + 1}`);
                        const duration = Number(scene.durationSeconds ?? 0);
                        return (
                          <div key={String(scene.id ?? index)} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs">
                            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[color:var(--squadia-blue)]/15 font-mono text-[10px] font-semibold text-[color:var(--squadia-blue)]">{index + 1}</span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium">{title}</div>
                              <div className="text-[10px] text-muted-foreground">
                                {duration.toFixed(1)}s · {String(scene.transition ?? "fade")} · motion {String(scene.motion ?? "fade")}
                                {scene.camera ? ` · ${String(scene.camera)}` : ""}
                              </div>
                            </div>
                            <Button size="sm" variant="outline" disabled={creating || !creationRunId} onClick={() => void startCreation(`Regenere a cena ${index + 1} mantendo as demais cenas e o restante igual`)}>
                              <RefreshCw className="mr-1 size-3" /> {tr("Regenerar cena")}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {tr("Peça ajustes em linguagem natural (ex.: “altere a headline da cena 1”, “regenere a cena 2”, “troque a narração”) — as cenas não solicitadas são preservadas.")}
                    </p>
                  </div>
                )}

                {creationRunId && !creating && (
                  <div className="space-y-2 rounded-xl border border-border bg-background p-3">
                    <div className="text-xs font-medium">{tr("Quer mudar algo? Peça à IA em linguagem natural")}</div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        value={adjustPrompt}
                        onChange={(event) => setAdjustPrompt(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "Enter" && adjustPrompt.trim().length >= 3) void startCreation(adjustPrompt); }}
                        placeholder={tr("Ex.: deixe o título maior, destaque o desconto e use um tom mais alegre")}
                        className="min-w-[200px] flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                      />
                      <Button size="sm" onClick={() => void startCreation(adjustPrompt)} disabled={adjustPrompt.trim().length < 3}>
                        <Wand2 className="mr-1.5 size-3.5" /> {tr("Pedir ajuste à IA")}
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" onClick={() => void deleteRun(creationRunId)} className="text-[11px] text-muted-foreground hover:text-red-400">
                        {tr("Excluir esta criação")}
                      </button>
                      {(creationOutcome === "failed" || creationOutcome === "canceled") && (
                        <Button size="sm" variant="outline" onClick={() => void startCreation("Tente novamente mantendo o mesmo pedido original.")} disabled={creating}>
                          <RefreshCw className="mr-1.5 size-3.5" /> {tr("Tentar novamente com IA")}
                        </Button>
                      )}
                      {creationOutcome !== "delivered" && creationOutcome !== "failed" && creationOutcome !== "canceled" && (
                        <button
                          type="button"
                          onClick={() => setAdjustPrompt(creationSuggestions.length > 0 ? `Incorpore as correções sugeridas pela revisão: ${creationSuggestions.slice(0, 3).join("; ")}` : "Aumente o contraste e a legibilidade e deixe o texto principal mais claro.")}
                          className="text-[11px] text-[color:var(--squadia-blue)] hover:underline"
                        >
                          {tr("Usar sugestões da revisão automática")}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>

          <aside className="space-y-4">
            <section className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Bot className="size-4" /> {tr("Como a IA trabalha")}</h3>
              </div>
              <ul className="mt-2 space-y-2 text-xs text-muted-foreground">
                <li>{tr("Entende seu pedido e define direção de arte, tipografia, cores e formato.")}</li>
                <li>{tr("Usa sua marca e os ativos aprovados da biblioteca para manter a identidade.")}</li>
                <li>{tr("Escreve e posiciona textos/CTA, preservando produto e logo sem redesenhar.")}</li>
                <li>{tr("Renderiza o arquivo real, revisa qualidade/contraste/textos e só entrega se passar.")}</li>
                <li>{tr("Você pode pedir ajustes conversando, sem editar camadas manualmente.")}</li>
              </ul>
            </section>
            <section className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{tr("Últimas criações")}</h3>
                <button type="button" onClick={() => void loadRuns()} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                  <RefreshCw className={cn("size-3.5", runsLoading && "animate-spin")} /> {tr("Atualizar")}
                </button>
              </div>
              <div className="mt-2 space-y-1.5">
                {runs.slice(0, 5).map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => { setCreationRunId(run.id); void openRun(run.id); }}
                    className={cn("w-full rounded-lg border px-2.5 py-2 text-left text-xs transition", selectedRun?.run.id === run.id ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10" : "border-border bg-background hover:border-[color:var(--squadia-blue)]/60")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{run.name}</span>
                      <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase", run.status === "succeeded" ? "bg-emerald-500/15 text-emerald-400" : run.status === "needs_revision" ? "bg-amber-500/15 text-amber-500" : run.status === "failed" ? "bg-red-500/15 text-red-400" : "bg-muted text-muted-foreground")}>
                        {run.status === "succeeded" ? tr("pronto") : run.status === "needs_revision" ? tr("ajustar") : run.status}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">{new Date(run.createdAt).toLocaleString()}</div>
                  </button>
                ))}
                {runs.length === 0 && !runsLoading && (
                  <p className="text-xs text-muted-foreground">{tr("Nenhuma criação ainda. Descreva acima o que precisa e clique em Criar com IA.")}</p>
                )}
              </div>
              {runs.length > 0 && (
                <button type="button" onClick={() => setTab("materials")} className="mt-2 text-[11px] text-[color:var(--squadia-blue)] hover:underline">
                  {tr("Ver todas as criações")}
                </button>
              )}
            </section>
          </aside>
        </div>
      )}

      {tab === "advanced" && (
        <div className="grid gap-4 lg:grid-cols-[270px_minmax(0,1fr)_300px]">
          <div className="rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground lg:col-span-3">
            {tr("Editor avançado (opcional): use para ajustes finos de designers ou casos muito específicos. Para o dia a dia, descreva o que precisa na aba Criar com IA — a produção é autônoma.")}
          </div>
          {/* Projects column */}
          <aside className="space-y-3 rounded-xl border border-border bg-card p-3">
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Novo projeto")}</label>
              <input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder={tr("Nome do criativo")}
                className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              />
              <div className="flex gap-2">
                <select value={newKind} onChange={(event) => setNewKind(event.target.value)} className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm">
                  {KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{tr(option.label)}</option>
                  ))}
                </select>
                <Button size="sm" onClick={() => void createProject()}>
                  <Plus className="mr-1 size-3.5" /> {tr("Criar")}
                </Button>
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <input
                value={projectSearch}
                onChange={(event) => setProjectSearch(event.target.value)}
                placeholder={tr("Buscar projetos")}
                className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-2 text-sm"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{tr("{count} projetos", { count: projects.length })}</span>
              <button type="button" onClick={() => void loadProjects()} className="inline-flex items-center gap-1 hover:text-foreground">
                <RefreshCw className={cn("size-3.5", projectsLoading && "animate-spin")} /> {tr("Atualizar")}
              </button>
            </div>
            <div className="max-h-[560px] space-y-1.5 overflow-y-auto pr-1">
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => void openProject(project.id)}
                  className={cn(
                    "w-full rounded-lg border px-2.5 py-2 text-left text-sm transition",
                    activeProject?.id === project.id
                      ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10"
                      : "border-border bg-background hover:border-[color:var(--squadia-blue)]/60",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{project.name}</span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">{project.kind}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span>{project.width}×{project.height}</span>
                    <span>v{project.version}</span>
                    <span>{project.status}</span>
                  </div>
                </button>
              ))}
              {projects.length === 0 && !projectsLoading && (
                <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  {tr("Nenhum projeto ainda. Crie um acima ou peça ao Diretor Criativo para produzir uma peça.")}
                </p>
              )}
            </div>
          </aside>

          {/* Canvas column */}
          <section className="min-w-0 space-y-3">
            {activeProject && document ? (
              <>
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2.5">
                  <input
                    value={document.name}
                    onChange={(event) => applyDocument((current) => ({ ...current, name: event.target.value }))}
                    className="min-w-[160px] flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm font-medium"
                  />
                  <Button size="sm" onClick={() => void saveProject()} disabled={saving || !dirty}>
                    {saving ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Save className="mr-1 size-3.5" />}
                    {tr("Salvar")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void requestRender({ format: "png" })} disabled={renderBusy}>
                    {renderBusy ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Download className="mr-1 size-3.5" />}
                    {tr("Renderizar PNG")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void requestRender({ exportVideo: true, format: "mp4" })} disabled={renderBusy}>
                    <Video className="mr-1 size-3.5" /> {tr("Exportar vídeo")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={downloadLocalPreview} title={tr("Baixar PNG da prévia local (Konva)")}>
                    <Download className="mr-1 size-3.5" /> {tr("Prévia")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={exportProjectJson} title={tr("Exportar projeto editável (.json)")}>
                    <Download className="mr-1 size-3.5" /> {tr("Exportar projeto")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => projectImportRef.current?.click()} title={tr("Importar projeto editável (.json)")}>
                    <Upload className="mr-1 size-3.5" /> {tr("Importar projeto")}
                  </Button>
                  <input ref={projectImportRef} type="file" accept="application/json,.json" className="hidden" onChange={onImportProjectFile} />
                  <Button size="sm" variant="ghost" onClick={() => void creativeStudioApi.duplicateProject(companyId, activeProject.id).then((r) => { setActiveProject(r.project); if (r.project.document) setDocument(r.project.document); setDirty(false); void loadProjects(); showNotice("ok", tr("Projeto duplicado.")); }).catch((err) => showNotice("err", errorMessage(err)))} title={tr("Duplicar projeto")}>
                    <Copy className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title={tr("Arquivar projeto")}
                    onClick={() => void creativeStudioApi.deleteProject(companyId, activeProject.id, true).then(() => {
                      setActiveProject(null);
                      setDocument(null);
                      void loadProjects();
                      showNotice("ok", tr("Projeto arquivado."));
                    }).catch((err) => showNotice("err", errorMessage(err)))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2">
                  <span className="text-xs font-semibold text-muted-foreground">{tr("Adicionar")}</span>
                  <Button size="sm" variant="outline" onClick={() => addLayer({ type: "text", name: "Texto", text: tr("Novo texto"), fontFamily: "Poppins", fontSize: Math.round(document.width * 0.06), fontWeight: 700, color: "#FFFFFF", align: "left", width: Math.round(document.width * 0.6), height: Math.round(document.height * 0.12), x: Math.round(document.width * 0.1), y: Math.round(document.height * 0.2) })}>
                    <Type className="mr-1 size-3.5" /> {tr("Texto")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => addLayer({ type: "rect", name: "Retângulo", fill: "#5C94F2", radius: 16, x: Math.round(document.width * 0.1), y: Math.round(document.height * 0.1), width: Math.round(document.width * 0.35), height: Math.round(document.height * 0.12) })}>
                    <Square className="mr-1 size-3.5" /> {tr("Forma")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => addLayer({ type: "ellipse", name: "Elipse", fill: "#59E4EA", x: Math.round(document.width * 0.55), y: Math.round(document.height * 0.55), width: Math.round(document.width * 0.25), height: Math.round(document.width * 0.25) })}>
                    <Sparkles className="mr-1 size-3.5" /> {tr("Elipse")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => addLayer({ type: "star", name: "Selo", fill: "#F59E0B", sides: 6, x: Math.round(document.width * 0.65), y: Math.round(document.height * 0.1), width: Math.round(document.width * 0.16), height: Math.round(document.width * 0.16) })}>
                    <Star className="mr-1 size-3.5" /> {tr("Selo")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="mr-1 size-3.5" /> {tr("Imagem")}
                  </Button>
                  <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onImageUpload} />
                  {dirty && <span className="ml-auto text-xs font-medium text-amber-500">{tr("Alterações não salvas")}</span>}
                </div>

                <div className="flex justify-center overflow-auto rounded-xl border border-border bg-[#0a0f18] p-4">
                  <div className="shadow-2xl">
                    <KonvaStage ref={stageRef} width={Math.round(document.width * zoom)} height={Math.round(document.height * zoom)} scaleX={zoom} scaleY={zoom}>
                      <KonvaLayer>
                        <KonvaRect x={0} y={0} width={document.width} height={document.height} fill={parseGradientColors(document.background)?.[0] ?? document.background ?? "#0B101C"} listening={false} />
                        {document.layers.map(renderKonvaLayer)}
                      </KonvaLayer>
                    </KonvaStage>
                  </div>
                </div>

                {(() => {
                  const storyboardMeta = (document.metadata?.storyboard ?? null) as Record<string, unknown> | null;
                  const scenes = Array.isArray(storyboardMeta?.scenes) ? storyboardMeta.scenes as Array<Record<string, unknown>> : [];
                  if (scenes.length === 0) return null;
                  return (
                    <div className="rounded-xl border border-border bg-card p-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold"><Clapperboard className="size-3.5" /> {tr("Timeline audiovisual (cenas do storyboard)")}</div>
                      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                        {scenes.map((scene, index) => {
                          const onScreen = (scene.onScreen ?? {}) as Record<string, unknown>;
                          return (
                            <div key={String(scene.id ?? index)} className="min-w-[170px] rounded-lg border border-border bg-background px-2.5 py-2 text-[11px]">
                              <div className="font-mono text-[10px] text-muted-foreground">Cena {index + 1} · {Number(scene.durationSeconds ?? 0).toFixed(1)}s</div>
                              <div className="mt-0.5 truncate font-medium">{String(onScreen.title ?? scene.title ?? "")}</div>
                              <div className="text-[10px] text-muted-foreground">{String(scene.transition ?? "fade")} · {String(scene.motion ?? "fade")}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Timeline */}
                <div className="space-y-2 rounded-xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => setPlaying((current) => !current)}>
                      {playing ? <Pause className="mr-1 size-3.5" /> : <Play className="mr-1 size-3.5" />}
                      {playing ? tr("Pausar") : tr("Reproduzir")}
                    </Button>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(100, document.durationMs)}
                      step={16}
                      value={Math.min(timeMs, document.durationMs)}
                      onChange={(event) => { setPlaying(false); setTimeMs(Number(event.target.value)); }}
                      className="min-w-[160px] flex-1"
                      aria-label={tr("Linha do tempo")}
                    />
                    <span className="w-28 text-right font-mono text-xs text-muted-foreground">{Math.round(timeMs)} / {document.durationMs} ms</span>
                    <label className="flex items-center gap-1 text-xs text-muted-foreground">
                      {tr("Duração")}
                      <input
                        type="number"
                        min={100}
                        step={100}
                        value={document.durationMs}
                        onChange={(event) => applyDocument((current) => ({ ...current, durationMs: Math.max(100, Number(event.target.value) || 100) }))}
                        className="w-20 rounded border border-border bg-background px-1.5 py-1 text-xs"
                      />
                      ms
                    </label>
                    {document.kind === "video" && (
                      <label className="flex items-center gap-1 text-xs text-muted-foreground">
                        FPS
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={document.fps}
                          onChange={(event) => applyDocument((current) => ({ ...current, fps: Math.max(1, Math.min(60, Number(event.target.value) || 30)) }))}
                          className="w-16 rounded border border-border bg-background px-1.5 py-1 text-xs"
                        />
                      </label>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Layers className="size-3.5" /> {tr("Camadas")}:</span>
                    {document.layers.map((layer) => (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => setSelectedLayerId(layer.id)}
                        className={cn(
                          "rounded-full border px-2 py-0.5",
                          selectedLayerId === layer.id ? "border-[color:var(--squadia-blue)] text-foreground" : "border-border",
                        )}
                      >
                        {layer.name || layer.type}
                      </button>
                    ))}
                  </div>
                </div>

                {renderJob && (
                  <div className="space-y-2 rounded-xl border border-border bg-card p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{tr("Render no servidor")}:</span>
                      <span className="rounded bg-muted px-2 py-0.5 text-xs">{renderJob.status}</span>
                      <span className="text-xs text-muted-foreground">{renderJob.progress}% {renderJob.progressLabel ?? ""}</span>
                      {renderBusy && <Loader2 className="size-3.5 animate-spin" />}
                      {renderJob.error && <span className="text-xs text-red-400">{renderJob.error}</span>}
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-[color:var(--squadia-blue)] transition-all" style={{ width: `${Math.max(3, renderJob.progress)}%` }} />
                    </div>
                    {renderPreview && (
                      <div className="space-y-2">
                        {renderPreview.contentType.startsWith("video/") ? (
                          <video controls src={renderPreview.url} className="max-h-[420px] w-full rounded-lg bg-black" />
                        ) : (
                          <img src={renderPreview.url} alt={renderPreview.filename} className="max-h-[420px] rounded-lg border border-border object-contain" />
                        )}
                        <div className="flex items-center gap-2 text-xs">
                          <a href={renderPreview.url} download={renderPreview.filename} className="inline-flex items-center gap-1 text-[color:var(--squadia-blue)] hover:underline">
                            <Download className="size-3.5" /> {tr("Baixar {filename}", { filename: renderPreview.filename })}
                          </a>
                          <span className="text-muted-foreground">{tr("Registrado no Artifact Manager (artefato {id})", { id: renderPreview.artifactId.slice(0, 8) })}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card p-8 text-center">
                <Clapperboard className="size-10 text-muted-foreground" />
                <h2 className="text-lg font-semibold">{tr("Selecione um projeto ou crie um novo")}</h2>
                <p className="max-w-md text-sm text-muted-foreground">
                  {tr("O editor renderiza em tempo real com Konva e exporta pelo motor Skia/FFmpeg do Creative Engine no servidor local, mantendo o projeto editável e versionado.")}
                </p>
              </div>
            )}
          </section>

          {/* Inspector column */}
          <aside className="space-y-3 rounded-xl border border-border bg-card p-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Propriedades")}</h3>
              {selectedLayer && document ? (
                <div className="mt-2 space-y-2 text-xs">
                  <label className="block">
                    <span className="text-muted-foreground">{tr("Nome")}</span>
                    <input value={selectedLayer.name ?? ""} onChange={(event) => updateLayer(selectedLayer.id, { name: event.target.value })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["x", "y", "width", "height", "rotation", "opacity"] as const).map((prop) => (
                      <label key={prop} className="block">
                        <span className="text-muted-foreground">{prop}{prop === "opacity" ? " (0–1)" : ""}</span>
                        <input
                          type="number"
                          step={prop === "opacity" ? 0.05 : 1}
                          min={prop === "opacity" ? 0 : undefined}
                          max={prop === "opacity" ? 1 : undefined}
                          value={Number((selectedLayer[prop] as number | undefined) ?? (prop === "opacity" ? 1 : 0))}
                          onChange={(event) => updateLayer(selectedLayer.id, { [prop]: prop === "opacity" ? Math.max(0, Math.min(1, Number(event.target.value))) : Number(event.target.value) })}
                          className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                    ))}
                  </div>
                  {selectedLayer.type !== "text" && selectedLayer.type !== "image" && selectedLayer.type !== "video" && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-muted-foreground">{tr("Preenchimento")}</span>
                        <input value={selectedLayer.fill ?? ""} onChange={(event) => updateLayer(selectedLayer.id, { fill: event.target.value })} placeholder="#5C94F2" className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                      </label>
                      <label className="block">
                        <span className="text-muted-foreground">{tr("Raio")}</span>
                        <input type="number" value={selectedLayer.radius ?? 0} onChange={(event) => updateLayer(selectedLayer.id, { radius: Number(event.target.value) })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                      </label>
                    </div>
                  )}
                  {selectedLayer.type === "text" && (
                    <>
                      <label className="block">
                        <span className="text-muted-foreground">{tr("Texto")}</span>
                        <textarea value={selectedLayer.text ?? ""} rows={3} onChange={(event) => updateLayer(selectedLayer.id, { text: event.target.value })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-muted-foreground">{tr("Fonte")}</span>
                          <select value={selectedLayer.fontFamily ?? "Inter"} onChange={(event) => updateLayer(selectedLayer.id, { fontFamily: event.target.value })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm">
                            {FONT_OPTIONS.map((font) => <option key={font} value={font}>{font}</option>)}
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-muted-foreground">{tr("Corpo")}</span>
                          <input type="number" value={selectedLayer.fontSize ?? 48} onChange={(event) => updateLayer(selectedLayer.id, { fontSize: Math.max(4, Number(event.target.value)) })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                        </label>
                        <label className="block">
                          <span className="text-muted-foreground">{tr("Peso")}</span>
                          <select value={selectedLayer.fontWeight ?? 400} onChange={(event) => updateLayer(selectedLayer.id, { fontWeight: Number(event.target.value) })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm">
                            {[400, 600, 700, 800].map((weight) => <option key={weight} value={weight}>{weight}</option>)}
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-muted-foreground">{tr("Cor")}</span>
                          <input value={selectedLayer.color ?? "#ffffff"} onChange={(event) => updateLayer(selectedLayer.id, { color: event.target.value })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                        </label>
                        <label className="block">
                          <span className="text-muted-foreground">{tr("Alinhamento")}</span>
                          <select value={selectedLayer.align ?? "left"} onChange={(event) => updateLayer(selectedLayer.id, { align: event.target.value as CreativeStudioLayer["align"] })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm">
                            <option value="left">{tr("Esquerda")}</option>
                            <option value="center">{tr("Centro")}</option>
                            <option value="right">{tr("Direita")}</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-muted-foreground">{tr("Vertical")}</span>
                          <select value={selectedLayer.verticalAlign ?? "top"} onChange={(event) => updateLayer(selectedLayer.id, { verticalAlign: event.target.value as CreativeStudioLayer["verticalAlign"] })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm">
                            <option value="top">{tr("Topo")}</option>
                            <option value="middle">{tr("Meio")}</option>
                            <option value="bottom">{tr("Base")}</option>
                          </select>
                        </label>
                      </div>
                    </>
                  )}
                  {(selectedLayer.type === "image" || selectedLayer.type === "video") && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-muted-foreground">Fit</span>
                        <select value={selectedLayer.fit ?? "cover"} onChange={(event) => updateLayer(selectedLayer.id, { fit: event.target.value as CreativeStudioLayer["fit"] })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm">
                          <option value="cover">cover</option>
                          <option value="contain">contain</option>
                          <option value="fill">fill</option>
                          <option value="none">none</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-muted-foreground">{tr("Início (ms)")}</span>
                        <input type="number" value={selectedLayer.startMs ?? 0} onChange={(event) => updateLayer(selectedLayer.id, { startMs: Math.max(0, Number(event.target.value)) })} className="mt-0.5 w-full rounded border border-border bg-background px-2 py-1 text-sm" />
                      </label>
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground">{tr("Keyframes")}</span>
                    <div className="mt-1 flex gap-1">
                      <select id="studio-keyframe-property" className="min-w-0 flex-1 rounded border border-border bg-background px-1.5 py-1 text-xs" defaultValue="x">
                        {KEYFRAME_PROPERTIES.map((property) => <option key={property} value={property}>{property}</option>)}
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const select = window.document.getElementById("studio-keyframe-property") as HTMLSelectElement | null;
                          addKeyframe(selectedLayer.id, select?.value ?? "x");
                        }}
                      >
                        <Plus className="mr-1 size-3" /> {tr("No tempo")}
                      </Button>
                    </div>
                    <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto">
                      {(selectedLayer.keyframes ?? []).map((keyframe, index) => (
                        <div key={`${keyframe.property}-${keyframe.timeMs}-${index}`} className="flex items-center justify-between rounded bg-muted/50 px-1.5 py-1">
                          <span className="font-mono text-[10px]">{keyframe.property} = {String(keyframe.value)} @ {keyframe.timeMs}ms</span>
                          <button type="button" onClick={() => removeKeyframe(selectedLayer.id, index)} aria-label={tr("Remover keyframe")} className="text-muted-foreground hover:text-red-400">
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                      {(selectedLayer.keyframes ?? []).length === 0 && <p className="text-[11px] text-muted-foreground">{tr("Sem keyframes: mova o tempo e adicione um.")}</p>}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">{tr("Clique em uma camada no canvas ou na lista para editar.")}</p>
              )}
            </div>
            {document && (
              <div className="border-t border-border pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Camadas")}</h3>
                <div className="mt-2 space-y-1">
                  {[...document.layers].reverse().map((layer) => (
                    <div key={layer.id} className={cn("flex items-center gap-1 rounded border px-1.5 py-1 text-xs", selectedLayerId === layer.id ? "border-[color:var(--squadia-blue)]" : "border-border")}>
                      <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setSelectedLayerId(layer.id)}>
                        {layer.name || layer.type}
                      </button>
                      <button type="button" title={tr("Visibilidade")} onClick={() => updateLayer(layer.id, { visible: layer.visible === false })} className={cn("rounded px-1", layer.visible === false ? "text-muted-foreground" : "text-foreground")}>
                        {layer.visible === false ? "○" : "●"}
                      </button>
                      <button type="button" title={tr("Subir")} onClick={() => moveLayerOrder(layer.id, 1)}><ArrowUp className="size-3" /></button>
                      <button type="button" title={tr("Descer")} onClick={() => moveLayerOrder(layer.id, -1)}><ArrowDown className="size-3" /></button>
                      <button type="button" title={tr("Duplicar")} onClick={() => duplicateLayer(layer.id)}><Copy className="size-3" /></button>
                      <button type="button" title={tr("Remover")} onClick={() => removeLayer(layer.id)}><Trash2 className="size-3 text-red-400" /></button>
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                  <span>{tr("Dimensões")}: {document.width}×{document.height}</span>
                  <span>{tr("FPS")}: {document.fps}</span>
                  <span>{tr("Tipo")}: {document.kind}</span>
                  <span>{tr("Versão")}: v{activeProject?.version ?? 1}</span>
                </div>
                {activeProject && (
                  <div className="mt-3 border-t border-border pt-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Histórico de versões")}</h3>
                    <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                      {projectVersions.length === 0 && <p className="text-[11px] text-muted-foreground">{tr("Salve o projeto para criar versões.")}</p>}
                      {projectVersions.map((version) => (
                        <div key={`${version.id}-${version.version}`} className="flex items-center gap-1.5 rounded border border-border px-1.5 py-1 text-[11px]">
                          <div className="min-w-0 flex-1">
                            <span className="font-mono font-medium">v{version.version}</span>
                            <span className="ml-1 text-muted-foreground">{new Date(version.createdAt).toLocaleString()}</span>
                            {version.summary?.note !== undefined && <div className="truncate text-[10px] text-muted-foreground">{String(version.summary.note)}</div>}
                          </div>
                          {version.version !== activeProject.version && (
                            <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" disabled={restoringVersion !== null} onClick={() => void restoreProjectVersion(version.version)}>
                              {restoringVersion === version.version ? <Loader2 className="size-3 animate-spin" /> : tr("Restaurar")}
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {tab === "library" && (
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <input
                value={assetSearch}
                onChange={(event) => setAssetSearch(event.target.value)}
                placeholder={tr("Buscar ativos (nome, descrição)")}
                className="w-full rounded-md border border-border bg-background py-1.5 pl-9 pr-3 text-sm"
              />
            </div>
            <input
              value={assetKindFilter}
              onChange={(event) => setAssetKindFilter(event.target.value)}
              placeholder={tr("Tipo (ex.: product-photo)")}
              className="w-48 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            />
            <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <input type="checkbox" checked={assetApprovedOnly} onChange={(event) => setAssetApprovedOnly(event.target.checked)} />
              {tr("Somente aprovados")}
            </label>
            <Button size="sm" variant="outline" onClick={() => void loadAssets()} disabled={assetsLoading}>
              <RefreshCw className={cn("mr-1 size-3.5", assetsLoading && "animate-spin")} /> {tr("Atualizar")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{tr("{count} ativos na biblioteca da empresa", { count: assets.length })}</span>
            <span>{tr("Ativos aprovados são usados automaticamente pelo pipeline como referências; rascunhos exigem aprovação.")}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {assets.map((asset) => (
              <div key={asset.id} className="flex flex-col overflow-hidden rounded-xl border border-border bg-background">
                <div className="flex h-40 items-center justify-center overflow-hidden bg-[#0a0f18]">
                  {/^image\//.test(asset.contentType) && assetUrls[asset.id] ? (
                    <img src={assetUrls[asset.id]} alt={asset.name} className="h-full w-full object-contain" />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-muted-foreground">
                      <ImageIcon className="size-7" />
                      <span className="text-[10px] uppercase">{asset.kind}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-sm font-medium">{asset.name}</span>
                    <span className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                      asset.approved ? "bg-emerald-500/15 text-emerald-400" : asset.status === "archived" ? "bg-muted text-muted-foreground" : "bg-amber-500/15 text-amber-500",
                    )}>
                      {asset.approved ? tr("aprovado") : asset.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    <span className="rounded bg-muted px-1.5 py-0.5">{asset.kind}</span>
                    <span>v{asset.version}</span>
                    {asset.width && asset.height && <span>{asset.width}×{asset.height}</span>}
                    <span>{tr("licença")}: {String(asset.license.type ?? "n/d")}</span>
                  </div>
                  {asset.description && <p className="line-clamp-2 text-[11px] text-muted-foreground">{asset.description}</p>}
                  <p className="truncate text-[10px] text-muted-foreground" title={JSON.stringify(asset.provenance)}>
                    {tr("proveniência")}: {String(asset.provenance.source ?? "n/d")}{asset.provenance.providerId ? ` · ${String(asset.provenance.providerId)}` : ""}{asset.provenance.studioProjectId ? " · studio" : ""}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => insertAssetIntoProject(asset)}>
                      <Plus className="mr-1 size-3" /> {tr("Inserir")}
                    </Button>
                    {!asset.approved && asset.status !== "archived" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        onClick={() => void creativeStudioApi.updateAsset(companyId, asset.id, { action: "approve" }).then(() => { void loadAssets(); showNotice("ok", tr("Ativo aprovado para uso oficial.")); }).catch((err) => showNotice("err", errorMessage(err)))}
                      >
                        <Check className="mr-1 size-3" /> {tr("Aprovar")}
                      </Button>
                    )}
                    {asset.status !== "archived" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => void creativeStudioApi.updateAsset(companyId, asset.id, { action: "archive" }).then(() => { void loadAssets(); showNotice("ok", tr("Ativo arquivado.")); }).catch((err) => showNotice("err", errorMessage(err)))}
                      >
                        {tr("Arquivar")}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {assets.length === 0 && !assetsLoading && (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              {tr("Nenhum ativo encontrado. Peça ao Diretor Criativo para salvar referências, fotos de produto, logos ou templates na biblioteca.")}
            </p>
          )}
        </div>
      )}

      {tab === "reference" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-4">
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[color:var(--squadia-blue)]/15 text-[color:var(--squadia-blue)]">
                  <Film className="size-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">{tr("Analisar vídeo de referência")}</h2>
                  <p className="text-sm text-muted-foreground">
                    {tr("A análise local roda no computador (ReaVideo/ONNX). A IA multimodal é opcional e usa os provedores já configurados no Creative Engine.")}
                  </p>
                </div>
              </div>
              <label className="mt-4 flex items-start gap-2 text-xs">
                <input type="checkbox" checked={videoAuthorized} onChange={(event) => setVideoAuthorized(event.target.checked)} className="mt-0.5" />
                <span>{tr("Confirmo que tenho autorização para usar este vídeo como referência de técnicas (sem copiar conteúdo protegido).")}</span>
              </label>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs sm:col-span-2">
                  <span className="text-muted-foreground">{tr("Pergunta ou foco da análise (opcional)")}</span>
                  <input value={videoQuestion} onChange={(event) => setVideoQuestion(event.target.value)} placeholder={tr("Ex.: Como o vídeo prende atenção e quais técnicas de câmera usa?")} className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm" />
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={videoUseGateway} onChange={(event) => setVideoUseGateway(event.target.checked)} />
                  <span>{tr("Analisar com IA multimodal (Provider Gateway)")}</span>
                </label>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <input ref={videoUploadRef} type="file" accept="video/mp4,video/webm" className="hidden" onChange={onVideoReferenceUpload} />
                  <Button size="sm" onClick={() => videoUploadRef.current?.click()} disabled={videoUploading || videoAnalysisBusy}>
                    {videoUploading || videoAnalysisBusy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Upload className="mr-1.5 size-3.5" />}
                    {videoUploading || videoAnalysisBusy ? tr("Enviando e analisando vídeo de referência...") : tr("Enviar vídeo de referência")}
                  </Button>
                </div>
              </div>
              {videoAnalysisBusy && videoAnalysisJob && (
                <div className="mt-3 rounded-lg border border-border bg-background px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span>{videoAnalysisJob.progressLabel ?? tr("Análise audiovisual iniciada. O progresso aparece aqui.")}</span>
                    <span className="font-semibold">{videoAnalysisJob.progress}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-[color:var(--squadia-blue)] transition-all" style={{ width: `${Math.max(4, Math.min(100, videoAnalysisJob.progress))}%` }} />
                  </div>
                </div>
              )}
            </section>
            {reavideoInstalled === false && (
              <section className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">{tr("Componente ReaVideo não instalado")}</div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {tr("A instalação automática baixa ReaVideo em commit fixo (Apache-2.0), Python 3.12 gerenciado, dependências pinadas e pesos ONNX verificados por SHA-256. São cerca de 720 MB; a análise local depois funciona offline.")}
                    </p>
                    <label className="mt-2 flex items-start gap-2 text-xs">
                      <input type="checkbox" checked={componentInstallAuthorize} onChange={(event) => setComponentInstallAuthorize(event.target.checked)} className="mt-0.5" />
                      <span>{tr("Autorizo a instalação do componente ReaVideo e li que pesos/dependências têm licenças próprias (BandIt CC BY-SA 4.0, UVR, OpenCV, MediaPipe, RapidOCR).")}</span>
                    </label>
                  </div>
                  <Button size="sm" onClick={() => void installReavideo()} disabled={componentInstalling || !componentInstallAuthorize}>
                    {componentInstalling ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Download className="mr-1.5 size-3.5" />}
                    {componentInstalling ? tr("Instalando componente ReaVideo...") : tr("Instalar ReaVideo")}
                  </Button>
                </div>
              </section>
            )}

            {selectedAnalysis ? (
              <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{tr("Análise audiovisual")}</h2>
                    <p className="text-sm text-muted-foreground">
                      {selectedAnalysis.analysis.sourceFilename}
                      {selectedAnalysis.analysis.durationMs ? ` · ${(selectedAnalysis.analysis.durationMs / 1000).toFixed(1)}s` : ""}
                      {selectedAnalysis.analysis.width ? ` · ${selectedAnalysis.analysis.width}×${selectedAnalysis.analysis.height}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", selectedAnalysis.analysis.status === "succeeded" ? "bg-emerald-500/15 text-emerald-500" : selectedAnalysis.analysis.status === "failed" ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-500")}>
                      {selectedAnalysis.analysis.status}
                    </span>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px]">
                      {selectedAnalysis.analysis.semantic?.status === "available" ? tr("Análise multimodal") : tr("Multimodal não aplicado")}
                    </span>
                  </div>
                </div>
                {selectedAnalysis.analysis.error && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">{selectedAnalysis.analysis.error}</p>
                )}
                <div className="rounded-xl border border-border bg-background p-3 text-sm">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Veredito")}</div>
                  <div className="mt-1 font-medium">{selectedAnalysis.analysis.verdict?.summary ?? String(selectedAnalysis.analysis.summary?.verdict ?? "—")}</div>
                  {selectedAnalysis.analysis.verdict?.confidence !== null && selectedAnalysis.analysis.verdict?.confidence !== undefined && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {tr("Confiança")}: {Math.round(Number(selectedAnalysis.analysis.verdict.confidence) * 100)}% · {tr("Cenas")}: {(selectedAnalysis.analysis.shots ?? []).length}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      const analysis = selectedAnalysis.analysis;
                      setReferenceAnalysisId(analysis.analysisId);
                      setCreateKind("video");
                      setPrompt((current) => current.trim() || `Crie um vídeo original inspirado nas técnicas audiovisuais da referência "${analysis.sourceFilename}", seguindo o briefing e a identidade da marca, sem copiar conteúdo protegido.`);
                      setTab("create");
                    }}
                  >
                    <Sparkles className="mr-1.5 size-3.5" /> {tr("Criar vídeo original a partir desta análise")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void extractStoryboardFromAnalysis()} disabled={videoStoryboardBusy}>
                    {videoStoryboardBusy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Layers className="mr-1.5 size-3.5" />}
                    {tr("Extrair storyboard editável")}
                  </Button>
                </div>
                <div className="grid gap-3 xl:grid-cols-2">
                  {(selectedAnalysis.analysis.shots ?? []).map((shot) => {
                    const keyframeAssets = Array.isArray(selectedAnalysis.analysis.artifacts?.keyframeAssets) ? selectedAnalysis.analysis.artifacts.keyframeAssets as Array<Record<string, unknown>> : [];
                    const firstFrame = keyframeAssets.find((entry) => entry.shotIndex === shot.index && entry.role === "first_frame");
                    const imageUrl = typeof firstFrame?.assetId === "string" ? analysisAssetUrls[firstFrame.assetId] : undefined;
                    return (
                      <div key={shot.id} className="rounded-xl border border-border bg-background p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-semibold">#{shot.index} · {shot.startSeconds.toFixed(2)}–{shot.endSeconds.toFixed(2)}s</div>
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">
                            {shot.productionMethod?.evidenceType === "observed" ? tr("Observado") : tr("Inferido")} · {Math.round(Number(shot.productionMethod?.confidence ?? 0) * 100)}%
                          </span>
                        </div>
                        {imageUrl && <img src={imageUrl} alt={`Cena ${shot.index}`} className="mt-2 max-h-56 w-full rounded-lg object-contain" />}
                        <div className="mt-2 text-xs">
                          <div><span className="text-muted-foreground">{tr("Método provável")}:</span> {shot.productionMethod?.label ?? "—"}</div>
                          {shot.description && <div className="mt-1 text-muted-foreground">{shot.description}</div>}
                          <div className="mt-1"><span className="text-muted-foreground">{tr("Câmera")}:</span> {shot.camera?.movement ?? shot.camera?.shotSize ?? "—"} · <span className="text-muted-foreground">{tr("Iluminação")}:</span> {shot.lighting?.summary ?? shot.lighting?.direction ?? "—"}</div>
                          {shot.onScreenText && shot.onScreenText.length > 0 && (
                            <div className="mt-1 text-muted-foreground">{shot.onScreenText.slice(0, 4).join(" · ")}</div>
                          )}
                          {shot.prompts?.imagePrompt && (
                            <div className="mt-2 rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground">{shot.prompts.imagePrompt}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {((selectedAnalysis.analysis.evidence ?? []).length > 0 || (selectedAnalysis.analysis.inferences ?? []).length > 0) && (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-border bg-background p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Evidências observadas")}</div>
                      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                        {(selectedAnalysis.analysis.evidence ?? []).filter((item) => item.kind !== "inferred").slice(0, 8).map((item, index) => (
                          <li key={index}>[{item.source}] {item.text}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-border bg-background p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Inferências")}</div>
                      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                        {(selectedAnalysis.analysis.inferences ?? []).slice(0, 8).map((item, index) => (
                          <li key={index}>{item.text}{item.confidence !== null && item.confidence !== undefined ? ` · ${Math.round(Number(item.confidence) * 100)}%` : ""}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
                {Array.isArray(selectedAnalysis.analysis.creativeGuidance?.productionTechniques) && (selectedAnalysis.analysis.creativeGuidance?.productionTechniques as unknown[]).length > 0 && (
                  <div className="rounded-xl border border-border bg-background p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Técnicas de produção")}</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(selectedAnalysis.analysis.creativeGuidance?.productionTechniques as unknown[]).slice(0, 14).map((entry, index) => (
                        <span key={index} className="rounded-full border border-border px-2 py-0.5 text-[11px]">{String(entry)}</span>
                      ))}
                    </div>
                  </div>
                )}
                {selectedAnalysis.videoMd?.video && (
                  <div className="rounded-xl border border-border bg-background p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Prévia do VIDEO.md")}</div>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap text-[11px] leading-relaxed text-muted-foreground">{selectedAnalysis.videoMd.video.slice(0, 6000)}</pre>
                  </div>
                )}
                {(selectedAnalysis.analysis.limitations ?? []).length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                    <div className="font-semibold">{tr("Limitações da análise")}</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
                      {(selectedAnalysis.analysis.limitations ?? []).slice(0, 6).map((item, index) => <li key={index}>{item}</li>)}
                    </ul>
                  </div>
                )}
                <div className="rounded-xl border border-border bg-background p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Comparar com uma criação")}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select value={videoCompareTargetRunId} onChange={(event) => setVideoCompareTargetRunId(event.target.value)} className="rounded-md border border-border bg-background px-2 py-1.5 text-xs">
                      <option value="">{tr("Selecione uma criação entregue")}</option>
                      {runs.filter((run) => typeof ((run.result?.delivered ?? {}) as Record<string, unknown>).artifactId === "string").map((run) => (
                        <option key={run.id} value={run.id}>{run.name}</option>
                      ))}
                    </select>
                    <Button size="sm" variant="outline" onClick={() => void compareAnalysisWithRun()} disabled={videoCompareBusy || !videoCompareTargetRunId}>
                      {videoCompareBusy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 size-3.5" />}
                      {videoCompareBusy ? tr("Comparando estruturas audiovisuais...") : tr("Comparar")}
                    </Button>
                  </div>
                  {videoCompareResult && (
                    <div className="mt-3 rounded-lg border border-border bg-card p-3 text-xs">
                      <div className="font-semibold">{tr("Comparação audiovisual")}: {String(videoCompareResult.score ?? "—")}/100</div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {Object.entries((videoCompareResult.dimensions ?? {}) as Record<string, unknown>).map(([key, value]) => (
                          <span key={key} className="rounded-full border border-border px-2 py-0.5">{key}: {String(value)}%</span>
                        ))}
                      </div>
                      {Array.isArray(videoCompareResult.suggestions) && (videoCompareResult.suggestions as unknown[]).length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
                          {(videoCompareResult.suggestions as unknown[]).slice(0, 5).map((item, index) => <li key={index}>{String(item)}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                {tr("Nenhuma análise ainda. Envie um vídeo autorizado para extrair cenas, keyframes, câmera, áudio e VIDEO.md.")}
              </p>
            )}
          </div>
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">{tr("Análises recentes")}</h2>
              <Button size="sm" variant="outline" onClick={() => void loadVideoAnalyses()} disabled={videoAnalysesLoading}>
                <RefreshCw className={cn("mr-1 size-3.5", videoAnalysesLoading && "animate-spin")} /> {tr("Atualizar")}
              </Button>
            </div>
            <div className="max-h-[620px] space-y-2 overflow-y-auto">
              {videoAnalyses.map((analysis) => (
                <button
                  key={analysis.analysisId}
                  type="button"
                  onClick={() => void openVideoAnalysis(analysis.analysisId)}
                  className={cn("w-full rounded-lg border p-2.5 text-left text-sm transition", selectedAnalysis?.analysis.analysisId === analysis.analysisId ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10" : "border-border bg-background hover:border-[color:var(--squadia-blue)]/60")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{analysis.sourceFilename}</span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase", analysis.status === "succeeded" ? "bg-emerald-500/15 text-emerald-500" : analysis.status === "failed" ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-500")}>{analysis.status}</span>
                  </div>
                  <div className="mt-1 truncate text-xs text-muted-foreground">{analysis.verdict?.summary ?? analysis.sourceFilename}</div>
                  {referenceAnalysisId === analysis.analysisId && <div className="mt-1 text-[10px] font-semibold text-[color:var(--squadia-blue)]">{tr("Selecionada para novo vídeo")}</div>}
                </button>
              ))}
              {videoAnalyses.length === 0 && !videoAnalysesLoading && (
                <p className="p-4 text-center text-xs text-muted-foreground">{tr("Nenhuma análise ainda.")}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "materials" && (
        <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">{tr("Minhas criações")}</h2>
              <Button size="sm" variant="outline" onClick={() => void loadRuns()} disabled={runsLoading}>
                <RefreshCw className={cn("mr-1 size-3.5", runsLoading && "animate-spin")} /> {tr("Atualizar")}
              </Button>
            </div>
            <div className="max-h-[520px] space-y-2 overflow-y-auto">
              {runs.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => void openRun(run.id)}
                  className={cn(
                    "w-full rounded-lg border p-2.5 text-left text-sm transition",
                    selectedRun?.run.id === run.id ? "border-[color:var(--squadia-blue)] bg-[color:var(--squadia-blue)]/10" : "border-border bg-background hover:border-[color:var(--squadia-blue)]/60",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{run.name}</span>
                    <span className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                      run.status === "succeeded" ? "bg-emerald-500/15 text-emerald-400" : run.status === "needs_revision" ? "bg-amber-500/15 text-amber-500" : run.status === "failed" ? "bg-red-500/15 text-red-400" : "bg-muted text-muted-foreground",
                    )}>
                      {run.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>{tr("tentativas")}: {run.attempts}/{run.maxAttempts}</span>
                    <span>{tr("custo")}: {run.costCents}c</span>
                    {run.currentStage && <span>{tr("etapa")}: {run.currentStage}</span>}
                  </div>
                </button>
              ))}
              {runs.length === 0 && !runsLoading && (
                <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                  {tr("Nenhuma criação ainda. Vá em Criar com IA, descreva o que precisa e a produção acontece automaticamente.")}
                </p>
              )}
            </div>
            <div className="border-t border-border pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Revisões visuais recentes")}</h3>
              <div className="mt-2 max-h-52 space-y-1.5 overflow-y-auto text-xs">
                {reviews.map((review) => (
                  <div key={review.id} className="flex items-center justify-between rounded border border-border bg-background px-2 py-1.5">
                    <span>{new Date(review.createdAt).toLocaleString()}</span>
                    <span className={cn("font-semibold", review.passed ? "text-emerald-400" : "text-amber-500")}>{review.score}/{review.threshold} {review.passed ? tr("aprovado") : tr("revisar")}</span>
                  </div>
                ))}
                {reviews.length === 0 && <p className="text-muted-foreground">{tr("Nenhuma revisão registrada.")}</p>}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            {selectedRun ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold">{selectedRun.run.name}</h2>
                    <p className="text-xs text-muted-foreground">{tr("Execução {id}", { id: selectedRun.run.id.slice(0, 8) })} · {tr("status")}: {selectedRun.run.status} · {tr("tentativas")}: {selectedRun.run.attempts}/{selectedRun.run.maxAttempts} · {tr("custo")}: {selectedRun.run.costCents}c</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-muted px-2.5 py-1 text-xs">{selectedRun.run.currentStage ?? "—"}</span>
                    <Button size="sm" variant="ghost" onClick={() => void deleteRun(selectedRun.run.id)} title={tr("Excluir criação")}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
                {runPreview && (
                  <div className="space-y-2 rounded-lg border border-border bg-background p-3">
                    <div className="text-xs font-medium">{tr("Material entregue")}</div>
                    {runPreview.contentType.startsWith("video/") ? (
                      <video controls src={runPreview.url} className="max-h-[420px] w-full rounded bg-black" />
                    ) : (
                      <img src={runPreview.url} alt={runPreview.filename} className="max-h-[420px] rounded object-contain" />
                    )}
                    <a href={runPreview.url} download={runPreview.filename} className="inline-flex items-center gap-1 text-xs text-[color:var(--squadia-blue)] hover:underline">
                      <Download className="size-3.5" /> {runPreview.filename}
                    </a>
                  </div>
                )}
                {selectedRun.run.result && (
                  <div className="rounded-lg border border-border bg-background p-3 text-xs">
                    <div className="font-medium">{tr("Resultado do pipeline")}</div>
                    <div className="mt-1 flex flex-wrap gap-3 text-muted-foreground">
                      <span>{tr("desfecho")}: {String(selectedRun.run.result.outcome ?? "—")}</span>
                      <span>{tr("score")}: {String(selectedRun.run.result.score ?? selectedRun.run.result.lastScore ?? "—")}</span>
                      <span>{tr("limite")}: {String(selectedRun.run.result.threshold ?? "—")}</span>
                      {selectedRun.run.result.reason ? <span>{tr("motivo")}: {String(selectedRun.run.result.reason)}</span> : null}
                    </div>
                    {Array.isArray(selectedRun.run.result.unresolvedIssues) && selectedRun.run.result.unresolvedIssues.length > 0 && (
                      <ul className="mt-2 list-disc space-y-0.5 pl-4 text-amber-500">
                        {(selectedRun.run.result.unresolvedIssues as Array<{ message?: string }>).map((issue, index) => (
                          <li key={index}>{issue.message ?? JSON.stringify(issue)}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Etapas")}</h3>
                  <div className="space-y-1.5">
                    {selectedRun.steps.map((step) => (
                      <div key={step.id} className="rounded-lg border border-border bg-background p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium">
                            <span className="mr-1 text-muted-foreground">#{step.attempt}</span>
                            {step.stage}
                          </span>
                          <div className="flex items-center gap-2">
                            {step.score !== null && <span className="font-mono">{tr("score")} {step.score}</span>}
                            <span className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                              step.status === "succeeded" ? "bg-emerald-500/15 text-emerald-400" : step.status === "needs_revision" ? "bg-amber-500/15 text-amber-500" : step.status === "failed" ? "bg-red-500/15 text-red-400" : "bg-muted text-muted-foreground",
                            )}>
                              {step.status}
                            </span>
                          </div>
                        </div>
                        {step.stage === "visual_review" && step.details && (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {tr("métodos")}: {JSON.stringify(step.details.methods ?? {})} · {tr("falhas críticas")}: {Array.isArray(step.details.criticalFailures) ? step.details.criticalFailures.length : 0}
                          </p>
                        )}
                        {step.stage === "refinement" && Array.isArray(step.details.suggestions) && (step.details.suggestions as unknown[]).length > 0 && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{(step.details.suggestions as string[]).slice(0, 3).join(" · ")}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-[300px] flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                <ShieldCheck className="size-8" />
                <p>{tr("Selecione uma execução para ver etapas, scores de revisão visual, falhas críticas e o material entregue.")}</p>
              </div>
            )}
          </div>
        </div>
      )}
      {tab === "motion" && (
        <HyperFramesStudio
          companyId={companyId}
          clientId={createClientId.trim() || undefined}
          campaignId={createCampaignId.trim() || undefined}
          referenceAnalysisId={referenceAnalysisId}
        />
      )}
      {tab === "three" && (
        <ThreeStudio
          companyId={companyId}
          clientId={createClientId.trim() || undefined}
          campaignId={createCampaignId.trim() || undefined}
          referenceAnalysisId={referenceAnalysisId}
          initialProjectId={typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("project") : null}
        />
      )}
      {tab === "landing" && (
        <LandingStudio
          companyId={companyId}
          clientId={createClientId.trim() || undefined}
          campaignId={createCampaignId.trim() || undefined}
          referenceAnalysisId={referenceAnalysisId}
          initialProjectId={typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("project") : null}
        />
      )}
    </div>
  );
}
