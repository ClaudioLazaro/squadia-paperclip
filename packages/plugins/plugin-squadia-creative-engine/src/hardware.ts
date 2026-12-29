import { readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BinaryName, ComponentManager, PlatformKey } from "./components.js";
import { resolvePlatformKey } from "./components.js";
import { runProcess } from "./process-runner.js";
import type { JsonObject } from "./types.js";

export interface GpuDevice {
  name: string;
  vendor: string | null;
  memoryTotalBytes: number | null;
  memoryFreeBytes: number | null;
  acceleration: string[];
  source: string;
}

export interface HardwareProfile {
  platform: string;
  arch: string;
  platformKey: PlatformKey | null;
  cpu: {
    model: string;
    cores: number;
    physicalCores: number | null;
    speedMHz: number | null;
    features: string[];
  };
  memory: {
    totalBytes: number;
    freeBytes: number;
  };
  gpu: {
    detected: boolean;
    devices: GpuDevice[];
    acceleration: string[];
  };
  accelerators: string[];
  tier: "minimal" | "standard" | "workstation" | "gpu-workstation";
  notes: string[];
}

async function readText(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

async function detectNvidia(): Promise<GpuDevice[]> {
  try {
    const result = await runProcess(
      "nvidia-smi",
      ["--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"],
      { timeoutMs: 4000, maxOutputBytes: 32 * 1024 },
    );
    if (result.exitCode !== 0) return [];
    return result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, totalMiB, freeMiB] = line.split(",").map((part) => part.trim());
        return {
          name: name || "NVIDIA GPU",
          vendor: "NVIDIA",
          memoryTotalBytes: totalMiB && Number.isFinite(Number(totalMiB)) ? Number(totalMiB) * 1024 * 1024 : null,
          memoryFreeBytes: freeMiB && Number.isFinite(Number(freeMiB)) ? Number(freeMiB) * 1024 * 1024 : null,
          acceleration: ["cuda", "nvenc"],
          source: "nvidia-smi",
        };
      });
  } catch {
    return [];
  }
}

async function detectLinuxDrm(): Promise<GpuDevice[]> {
  const devices: GpuDevice[] = [];
  const entries = await readdir("/sys/class/drm").catch(() => [] as string[]);
  for (const entry of entries) {
    if (!/^card\d+$/.test(entry)) continue;
    const base = `/sys/class/drm/${entry}/device`;
    const vendorId = (await readText(`${base}/vendor`))?.trim().toLowerCase() ?? "";
    const deviceId = (await readText(`${base}/device`))?.trim().toLowerCase() ?? "";
    const vramText = await readText(`${base}/mem_info_vram_total`);
    const vramTotal = vramText ? Number(vramText.trim()) : NaN;
    const driver = await readText(`${base}/uevent`) ?? "";
    const isNvidia = vendorId === "0x10de";
    const isAmd = vendorId === "0x1002";
    const isIntel = vendorId === "0x8086";
    if (!vendorId) continue;
    const vendor = isNvidia ? "NVIDIA" : isAmd ? "AMD" : isIntel ? "Intel" : vendorId;
    const acceleration: string[] = [];
    if (isNvidia) acceleration.push("cuda", "nvenc");
    if (isAmd) acceleration.push("rocm", "vaapi");
    if (isIntel) acceleration.push("qsv", "vaapi");
    devices.push({
      name: `${vendor} GPU (${entry}:${deviceId || "unknown"})`,
      vendor,
      memoryTotalBytes: Number.isFinite(vramTotal) && vramTotal > 0 ? vramTotal : null,
      memoryFreeBytes: null,
      acceleration,
      source: /nvidia/.test(driver) ? "linux-drm+nvidia" : "linux-drm",
    });
  }
  return devices;
}

async function detectMacGpu(): Promise<GpuDevice[]> {
  try {
    const result = await runProcess("system_profiler", ["SPDisplaysDataType", "-json"], { timeoutMs: 8000, maxOutputBytes: 512 * 1024 });
    if (result.exitCode === 0) {
      const parsed = JSON.parse(result.stdout) as { SPDisplaysDataType?: Array<Record<string, unknown>> };
      const items = parsed.SPDisplaysDataType ?? [];
      const devices = items.map((item) => ({
        name: String(item.sppci_model ?? item._name ?? "Apple GPU"),
        vendor: String(item.sppci_vendor ?? (process.arch === "arm64" ? "Apple" : "unknown")),
        memoryTotalBytes: typeof item.spdisplays_vram === "string" && /MB|GB/.test(item.spdisplays_vram)
          ? parseMemoryString(item.spdisplays_vram)
          : null,
        memoryFreeBytes: null,
        acceleration: process.arch === "arm64" ? ["metal", "mps", "videotoolbox"] : ["metal", "videotoolbox"],
        source: "system_profiler",
      }));
      if (devices.length > 0) return devices;
    }
  } catch {
    // Fall through to generic detection.
  }
  return [{
    name: process.arch === "arm64" ? "Apple Silicon GPU (Metal/MPS)" : "Intel Mac GPU (Metal)",
    vendor: process.arch === "arm64" ? "Apple" : "Intel",
    memoryTotalBytes: process.arch === "arm64" ? os.totalmem() : null,
    memoryFreeBytes: null,
    acceleration: process.arch === "arm64" ? ["metal", "mps", "videotoolbox"] : ["metal", "videotoolbox"],
    source: "platform-default",
  }];
}

function parseMemoryString(value: string): number | null {
  const match = /([\d.]+)\s*(MB|GB)/i.exec(value);
  if (!match) return null;
  const num = Number(match[1]);
  const unit = match[2]!.toUpperCase();
  return unit === "GB" ? num * 1024 * 1024 * 1024 : num * 1024 * 1024;
}

async function detectWindowsGpu(): Promise<GpuDevice[]> {
  try {
    const result = await runProcess(
      "powershell.exe",
      [
        "-NoProfile", "-NonInteractive", "-Command",
        "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress",
      ],
      { timeoutMs: 8000, maxOutputBytes: 128 * 1024 },
    );
    if (result.exitCode === 0 && result.stdout.trim()) {
      const parsed = JSON.parse(result.stdout) as Record<string, unknown> | Array<Record<string, unknown>>;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      return items.filter((item) => item && item.Name).map((item) => {
        const name = String(item.Name);
        const lower = name.toLowerCase();
        const acceleration: string[] = [];
        if (/nvidia/.test(lower)) acceleration.push("cuda", "nvenc");
        if (/amd|radeon/.test(lower)) acceleration.push("rocm", "amf");
        if (/intel/.test(lower)) acceleration.push("qsv");
        const ram = Number(item.AdapterRAM);
        return {
          name,
          vendor: /nvidia/.test(lower) ? "NVIDIA" : /amd|radeon/.test(lower) ? "AMD" : /intel/.test(lower) ? "Intel" : null,
          memoryTotalBytes: Number.isFinite(ram) && ram > 0 ? ram : null,
          memoryFreeBytes: null,
          acceleration,
          source: "win32-video-controller",
        };
      });
    }
  } catch {
    // Fall through.
  }
  return [];
}

async function detectCpuFeatures(): Promise<string[]> {
  if (process.platform === "linux") {
    const cpuinfo = await readText("/proc/cpuinfo");
    if (!cpuinfo) return [];
    const flags = /^flags\s*:\s*(.+)$/m.exec(cpuinfo)?.[1] ?? "";
    return flags.split(/\s+/).filter((flag) => ["avx", "avx2", "avx512f", "neon", "sse4_2", "aes"].includes(flag));
  }
  if (process.platform === "darwin" && process.arch === "arm64") return ["neon", "apple-silicon"];
  return [];
}

export async function detectHardwareProfile(env: NodeJS.ProcessEnv = process.env): Promise<HardwareProfile> {
  const cpus = os.cpus();
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  let gpuDevices: GpuDevice[] = [];
  const notes: string[] = [];
  if (process.platform === "linux") {
    gpuDevices = await detectLinuxDrm();
    const nvidia = await detectNvidia();
    if (nvidia.length > 0) gpuDevices = [...nvidia, ...gpuDevices.filter((d) => d.vendor !== "NVIDIA")];
  } else if (process.platform === "darwin") {
    gpuDevices = await detectMacGpu();
  } else if (process.platform === "win32") {
    gpuDevices = await detectWindowsGpu();
    const nvidia = await detectNvidia();
    if (nvidia.length > 0) gpuDevices = [...nvidia, ...gpuDevices.filter((d) => d.vendor !== "NVIDIA")];
  }
  const acceleration = [...new Set(gpuDevices.flatMap((device) => device.acceleration))];
  if (process.platform === "linux" && acceleration.includes("nvenc")) {
    if (!acceleration.includes("vaapi")) acceleration.push("vaapi");
  }
  if (gpuDevices.length === 0) notes.push("Nenhuma GPU dedicada foi detectada por sondas do sistema; render 3D/ComfyUI usarão CPU quando possível.");
  const cores = cpus.length;
  const gb = totalBytes / 1024 ** 3;
  const hasStrongGpu = gpuDevices.some((device) => (device.memoryTotalBytes ?? 0) >= 6 * 1024 ** 3 || /apple silicon|nvidia|radeon/i.test(device.name));
  let tier: HardwareProfile["tier"] = "minimal";
  if (hasStrongGpu && gb >= 16) tier = "gpu-workstation";
  else if (gb >= 16 && cores >= 8) tier = "workstation";
  else if (gb >= 8 && cores >= 4) tier = "standard";
  const platformKey = resolvePlatformKey();
  if (!platformKey) notes.push(`Plataforma ${process.platform}/${process.arch} sem builds gerenciados no catálogo de componentes; ferramentas de sistema ainda podem ser usadas via variáveis SQUADIA_*_PATH.`);
  return {
    platform: process.platform,
    arch: process.arch,
    platformKey,
    cpu: {
      model: cpus[0]?.model ?? "unknown",
      cores,
      physicalCores: null,
      speedMHz: cpus[0]?.speed ?? null,
      features: await detectCpuFeatures(),
    },
    memory: { totalBytes, freeBytes },
    gpu: {
      detected: gpuDevices.length > 0,
      devices: gpuDevices,
      acceleration,
    },
    accelerators: acceleration,
    tier,
    notes,
  };
}

export interface CapabilityReportInput {
  hardware: HardwareProfile;
  binaries: Partial<Record<BinaryName, { available: boolean; source?: string; version?: string | null }>>;
  components: Array<{ id: string; installed: boolean; platformSupported: boolean }>;
  externalProvidersEnabled: boolean;
  configuredProviderTypes: string[];
  studioRenderer: "skia";
  otio: boolean;
}

export interface CapabilityMatrixEntry {
  capability: string;
  available: boolean | "partial" | "configured";
  engines: string[];
  reason: string | null;
  fallback?: string | null;
}

export function buildCapabilityReport(input: CapabilityReportInput): JsonObject {
  const hw = input.hardware;
  const blenderAvailable = Boolean(input.binaries.blender?.available);
  const ffmpegAvailable = Boolean(input.binaries.ffmpeg?.available);
  const comfyuiBinary = input.components.find((component) => component.id === "comfyui");
  const comfyConfigured = input.externalProvidersEnabled && input.configuredProviderTypes.includes("comfyui");
  const comfyAvailable = Boolean(comfyuiBinary?.installed) || comfyConfigured;
  const gpuDetected = hw.gpu.detected;
  const entries: CapabilityMatrixEntry[] = [
    {
      capability: "layered_studio_image_render",
      available: true,
      engines: ["Skia Canvas (@napi-rs/canvas)", "Konva (UI preview)"],
      reason: null,
    },
    {
      capability: "studio_vector_text_masks_keyframes",
      available: true,
      engines: ["Skia Canvas", "bundled OFL fonts"],
      reason: null,
    },
    {
      capability: "video_encode_and_mux",
      available: ffmpegAvailable ? true : "configured",
      engines: ["FFmpeg"],
      reason: ffmpegAvailable ? null : "FFmpeg será instalado automaticamente (componente essencial) ou pode ser apontado via SQUADIA_FFMPEG_PATH.",
    },
    {
      capability: "otio_timeline_interchange",
      available: true,
      engines: ["OpenTimelineIO JSON (implementação nativa TS)"],
      reason: null,
    },
    {
      capability: "blender_headless_3d",
      available: blenderAvailable ? true : "configured",
      engines: ["Blender 4.2 LTS headless"],
      reason: blenderAvailable ? null : `Blender não instalado; instale com creative_components_install (${hw.platformKey ?? "plataforma sem build"}).`,
      fallback: "Gráficos 2D determinísticos com Skia/FFmpeg.",
    },
    {
      capability: "comfyui_local_generation",
      available: comfyAvailable ? true : "configured",
      engines: ["ComfyUI"],
      reason: comfyAvailable ? null : "Configure um provedor ComfyUI (URL/workflow) em providers ou aponte para uma instalação local.",
      fallback: "Provedores externos configurados (OpenAI/Google/fal/Replicate/Runway) ou composição local com referências aprovadas.",
    },
    {
      capability: "gpu_accelerated_3d_or_diffusion",
      available: gpuDetected ? true : "partial",
      engines: hw.gpu.devices.map((device) => device.name),
      reason: gpuDetected ? null : "GPU não detectada; Blender/ComfyUI usarão CPU (mais lento) ou fallback externo autorizado.",
      fallback: "CPU (Blender Cycles/EEVEE conforme build) e provedores externos.",
    },
    {
      capability: "external_multimodal_providers",
      available: input.externalProvidersEnabled && input.configuredProviderTypes.length > 0,
      engines: input.configuredProviderTypes,
      reason: input.externalProvidersEnabled
        ? input.configuredProviderTypes.length > 0 ? null : "Nenhum provedor externo configurado."
        : "externalProvidersEnabled está desativado.",
      fallback: "Motores locais: Studio/Skia, FFmpeg, Blender (se instalado), assets aprovados da biblioteca.",
    },
  ];
  const unavailable = entries.filter((entry) => entry.available === false || entry.available === "configured" && entry.reason !== null)
    .map((entry) => ({ capability: entry.capability, reason: entry.reason, fallback: entry.fallback ?? null }));
  return {
    hardware: hw as unknown as JsonObject,
    capabilities: entries as unknown as JsonObject[],
    unavailable: unavailable as unknown as JsonObject[],
    recommendedStrategy: hw.tier === "gpu-workstation"
      ? "Aceleração local disponível: prefira Studio/Skia + Blender/ComfyUI local; use provedores externos para fotorrealismo quando aprovado."
      : hw.tier === "workstation"
        ? "Boa capacidade CPU/memória: Studio/Skia + FFmpeg local; Blender em cenas leves; ComfyUI local sem GPU tende a ser lento — avalie provedor externo autorizado."
        : "Hardware modesto: use Studio/Skia e assets aprovados; para vídeo/3D pesado prefira provedores externos autorizados ou Blender em cenas simples.",
  };
}
