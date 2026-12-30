import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { extractArchiveBuffer } from "./archive.js";
import { CreativeError } from "./errors.js";
import { nowIso, type DataLayout } from "./paths.js";
import { runProcess } from "./process-runner.js";
import type { ComponentStateRow, CreativeDb } from "./types.js";
import {
  HYPERFRAMES_CHROME_VERSION,
  HYPERFRAMES_CURATED_REGISTRY,
  HYPERFRAMES_GSAP_VERSION,
  HYPERFRAMES_NODE_VERSION,
  HYPERFRAMES_REGISTRY_COMMIT,
  HYPERFRAMES_VERSION,
  type HyperframesRuntime,
} from "./hyperframes.js";

export type PlatformKey =
  | "linux-x64"
  | "linux-arm64"
  | "darwin-x64"
  | "darwin-arm64"
  | "win32-x64"
  | "win32-arm64";

export type BinaryName = "ffmpeg" | "ffprobe" | "piper" | "whisper-cli" | "chromium" | "blender";

export interface ComponentFileAsset {
  name: string;
  url: string;
  sha256: string | null;
  size?: number;
}

export interface ComponentComfyRuntime {
  kind: "comfyui";
  pythonVersion?: string;
  uv: { name: string; url: string; sha256: string; size: number; archive: "tar.gz" | "zip" };
  comfy: { url: string; sha256: string; size: number; commit: string };
}

export interface ComponentReaVideoRuntime {
  kind: "reavideo";
  pythonVersion?: string;
  uv: { name: string; url: string; sha256: string; size: number; archive: "tar.gz" | "zip" };
  /** Pinned source archive for managed Python tools (e.g. ReaVideo). */
  source: { url: string; sha256: string; size: number; commit: string };
  /** Model weights prefetched/verified during component install (SHA-256 pinned). */
  models?: ComponentFileAsset[];
}

export interface ComponentHyperframesRuntime {
  kind: "hyperframes";
  node: { name: string; url: string; sha256: string; size: number; archive: "tar.gz" | "zip" };
  packages: Array<{ name: string; version: string }>;
  gsapVersion: string;
  chromeVersion: string;
  registryCommit: string;
  registryItems: Array<{ namespace: "blocks" | "components"; name: string }>;
}

export type ComponentRuntimeDownload = ComponentComfyRuntime | ComponentReaVideoRuntime | ComponentHyperframesRuntime;

export interface ComponentPlatformDownload {
  url: string;
  sha256: string | null;
  size?: number;
  archive: "zip" | "tar.gz" | "tar.xz" | "gz" | "dmg" | "files";
  /** Managed runtime installer (e.g. ComfyUI via uv + managed Python); bypasses archive extraction. */
  runtime?: ComponentRuntimeDownload;
  /** Executables expected in the extracted archive (without platform extension). */
  binaries?: string[];
  /** Multi-file components (e.g. voice model + config). */
  files?: ComponentFileAsset[];
}

export interface ComponentCatalogEntry {
  id: string;
  installer?: "comfyui" | "reavideo" | "hyperframes";
  title: string;
  description: string;
  kind: "tool" | "model" | "voice" | "runtime";
  license: string;
  licenseUrl?: string;
  homepage?: string;
  /** Essential tools auto-install transparently when needed. */
  autoInstall: boolean;
  /** Models/tools that need explicit user authorization before download. */
  requiresAuthorization: boolean;
  heavy: boolean;
  approxBytes: number;
  provides: string[];
  platforms: Partial<Record<PlatformKey, ComponentPlatformDownload>>;
}

const REA_COMMIT = "fc2879f92e7392311aa312bbba2fe5c1a7c30362";
const REA_SOURCE = {
  url: `https://codeload.github.com/JuneYaooo/rea-video/zip/${REA_COMMIT}`,
  sha256: "f7dceb1dbf1457b9c14530a9cbcf814123dade9ca587b4c5c6687aa6912e6214",
  size: 75394951,
  commit: REA_COMMIT,
};
const REA_UV: Record<PlatformKey, { name: string; url: string; sha256: string; size: number; archive: "tar.gz" | "zip" }> = {
  "linux-x64": { name: "uv-linux-x64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-unknown-linux-gnu.tar.gz", sha256: "5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9", size: 17300110, archive: "tar.gz" },
  "linux-arm64": { name: "uv-linux-arm64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-unknown-linux-gnu.tar.gz", sha256: "8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef", size: 16372297, archive: "tar.gz" },
  "win32-x64": { name: "uv-windows-x64.zip", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip", sha256: "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f", size: 15809813, archive: "zip" },
  "win32-arm64": { name: "uv-windows-arm64.zip", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-pc-windows-msvc.zip", sha256: "8499027486706f43a068b484e8ff22cc2eafe84d9207da46de848832544ff404", size: 16033577, archive: "zip" },
  "darwin-arm64": { name: "uv-macos-arm64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-apple-darwin.tar.gz", sha256: "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1", size: 14761448, archive: "tar.gz" },
  "darwin-x64": { name: "uv-macos-x64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-apple-darwin.tar.gz", sha256: "07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45", size: 17705571, archive: "tar.gz" },
};
/** Pinned Python dependencies for ReaVideo (tested with Python 3.12); avoids opencv GUI/headless conflict. */
export const REAVIDEO_PINNED_PACKAGES = [
  "numpy==2.6.0",
  "opencv-python-headless==4.14.0.94",
  "pillow==13.0.0",
  "pyyaml==6.0.5",
  "videomd==1.2.0",
  "onnxruntime==1.32.0; sys_platform != 'darwin'",
  "onnxruntime==1.23.2; sys_platform == 'darwin'",
  "rapidocr-onnxruntime==1.4.4",
] as const;
const REA_MODELS: ComponentFileAsset[] = [
  { name: "UVR-MDX-NET-Inst_HQ_3.onnx", url: "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Inst_HQ_3.onnx", sha256: "317554b07fe1ea5279a77f2b1520a41ea4b93432560c4ffd08792c30fddf9adc", size: 66759214 },
  { name: "bandit-v2-multi.onnx", url: "https://github.com/xuankhanh/MediaDownloader/releases/download/separator-models-v1/bandit-v2-multi.onnx", sha256: "319b6293f007e27b43026953ef80d88bb000cf52bbc5ffc382683c97445171e4", size: 149188142 },
  { name: "face_detection_yunet_2023mar.onnx", url: "https://github.com/opencv/opencv_zoo/raw/f12e12798e8314f7c074a6656816c048dcc95b7a/models/face_detection_yunet/face_detection_yunet_2023mar.onnx", sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4", size: 232589 },
  { name: "face_landmarker.task", url: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff", size: 3758596 },
  { name: "en_PP-OCRv4_rec_mobile.onnx", url: "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv4/rec/en_PP-OCRv4_rec_mobile.onnx", sha256: "e8770c967605983d1570cdf5352041dfb68fa0c21664f49f47b155abd3e0e318", size: 7653044 },
];

const HYPERFRAMES_NODE_BASE = `https://nodejs.org/dist/v${HYPERFRAMES_NODE_VERSION}`;
const HYPERFRAMES_NODE_ARCHIVES: Record<PlatformKey, { name: string; url: string; sha256: string; size: number; archive: "tar.gz" | "zip" }> = {
  "linux-x64": { name: `node-v${HYPERFRAMES_NODE_VERSION}-linux-x64.tar.gz`, url: `${HYPERFRAMES_NODE_BASE}/node-v${HYPERFRAMES_NODE_VERSION}-linux-x64.tar.gz`, sha256: "d36e56998220085782c0ca965f9d51b7726335aed2f5fc7321c6c0ad233aa96d", size: 54907188, archive: "tar.gz" },
  "linux-arm64": { name: `node-v${HYPERFRAMES_NODE_VERSION}-linux-arm64.tar.gz`, url: `${HYPERFRAMES_NODE_BASE}/node-v${HYPERFRAMES_NODE_VERSION}-linux-arm64.tar.gz`, sha256: "d32817b937219b8f131a28546035183d79e7fd17a86e38ccb8772901a7cd9009", size: 54279408, archive: "tar.gz" },
  "win32-x64": { name: `node-v${HYPERFRAMES_NODE_VERSION}-win-x64.zip`, url: `${HYPERFRAMES_NODE_BASE}/node-v${HYPERFRAMES_NODE_VERSION}-win-x64.zip`, sha256: "ea3fad0e67a991d8477d8c01344b56e69c676ccb733f065b22436994b1253f86", size: 35424607, archive: "zip" },
  "win32-arm64": { name: `node-v${HYPERFRAMES_NODE_VERSION}-win-arm64.zip`, url: `${HYPERFRAMES_NODE_BASE}/node-v${HYPERFRAMES_NODE_VERSION}-win-arm64.zip`, sha256: "e4a7336010d58ff35b53d9dd5869095c56089c70913cf22508cf8183593e56b2", size: 31297287, archive: "zip" },
  "darwin-x64": { name: `node-v${HYPERFRAMES_NODE_VERSION}-darwin-x64.tar.gz`, url: `${HYPERFRAMES_NODE_BASE}/node-v${HYPERFRAMES_NODE_VERSION}-darwin-x64.tar.gz`, sha256: "3cfed4795cd97277559763c5f56e711852d2cc2420bda1cea30c8aa9ac77ce0c", size: 49444015, archive: "tar.gz" },
  "darwin-arm64": { name: `node-v${HYPERFRAMES_NODE_VERSION}-darwin-arm64.tar.gz`, url: `${HYPERFRAMES_NODE_BASE}/node-v${HYPERFRAMES_NODE_VERSION}-darwin-arm64.tar.gz`, sha256: "c59006db713c770d6ec63ae16cb3edc11f49ee093b5c415d667bb4f436c6526d", size: 47739366, archive: "tar.gz" },
};
/** Exact npm packages installed into the managed HyperFrames runtime (pinned public interfaces). */
export const HYPERFRAMES_PACKAGES: Array<{ name: string; version: string }> = [
  { name: "hyperframes", version: HYPERFRAMES_VERSION },
  { name: "@hyperframes/sdk", version: HYPERFRAMES_VERSION },
  { name: "@hyperframes/player", version: HYPERFRAMES_VERSION },
  { name: "@hyperframes/producer", version: HYPERFRAMES_VERSION },
  { name: "@hyperframes/engine", version: HYPERFRAMES_VERSION },
  { name: "gsap", version: HYPERFRAMES_GSAP_VERSION },
];

const BTBN_TAG = "autobuild-2026-12-28-13-27";
const btbn = (asset: string) =>
  `https://github.com/BtbN/FFmpeg-Builds/releases/download/${BTBN_TAG}/${asset}`;
const MGRAPH = "https://github.com/mt-mograph/ffmpeg-lgpl/releases/download/8.1.2";
const PIPER = "https://github.com/rhasspy/piper/releases/download/2023.11.14-2";
const WHISPER = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907";
const HF_WHISPER = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
const HF_VOICES = "https://huggingface.co/rhasspy/piper-voices/resolve/main";

export const COMPONENT_CATALOG: readonly ComponentCatalogEntry[] = [
  {
    id: "ffmpeg",
    title: "FFmpeg + FFprobe (LGPL)",
    description:
      "Kit essencial de vídeo/áudio: composição, corte, conversão, legendas, mixagem e análise técnica. Builds LGPL estáticos (sem codecs GPL).",
    kind: "tool",
    license: "LGPL-2.1-or-later (FFmpeg; build LGPL sem componentes GPL)",
    licenseUrl: "https://ffmpeg.org/legal.html",
    homepage: "https://ffmpeg.org/",
    autoInstall: true,
    requiresAuthorization: false,
    heavy: true,
    approxBytes: 60_000_000,
    provides: ["ffmpeg", "ffprobe"],
    platforms: {
      "linux-x64": {
        url: btbn("ffmpeg-n9.1-68-g08fe207199-linux64-lgpl-9.1.tar.xz"),
        sha256: "fd617ee60a54e88b8d235fb1dc7413a951c345ba9fee60e70ca47630f82c2149",
        size: 58944136,
        archive: "tar.xz",
        binaries: ["ffmpeg", "ffprobe"],
      },
      "linux-arm64": {
        url: btbn("ffmpeg-n9.1-68-g08fe207199-linuxarm64-lgpl-9.1.tar.xz"),
        sha256: "41e054b4f86830613ec92522bc4ab908e1fb29ba2e93b814179dfd18d76ec64c",
        size: 50782064,
        archive: "tar.xz",
        binaries: ["ffmpeg", "ffprobe"],
      },
      "win32-x64": {
        url: btbn("ffmpeg-n9.1-68-g08fe207199-win64-lgpl-9.1.zip"),
        sha256: "c766841f00e529090d7df16136edc762b4a641d43724598f132679facb36d435",
        size: 178870369,
        archive: "zip",
        binaries: ["ffmpeg", "ffprobe"],
      },
      "win32-arm64": {
        url: btbn("ffmpeg-n9.1-68-g08fe207199-winarm64-lgpl-9.1.zip"),
        sha256: "4c3df5a896e4790e171079b1c8d19239bb449509038c41d1cc3661130dbc4633",
        size: 125584203,
        archive: "zip",
        binaries: ["ffmpeg", "ffprobe"],
      },
      "darwin-arm64": {
        url: `${MGRAPH}/ffmpeg-darwin-arm64.gz`,
        sha256: "0c6dd6d1d0197048be12263ad34afc7f99464ea18679abca7aa111a94107b3c4",
        size: 10388158,
        archive: "gz",
        binaries: ["ffmpeg"],
      },
      "darwin-x64": {
        url: `${MGRAPH}/ffmpeg-darwin-x64.gz`,
        sha256: "6e03487ac953e64a39d9372fbfa883cbdf756be14dd88aeb85a37b6562e25196",
        size: 11212881,
        archive: "gz",
        binaries: ["ffmpeg"],
      },
    },
  },
  {
    id: "piper",
    title: "Piper TTS (local)",
    description:
      "Síntese de voz offline (rhasspy/piper). Requer um modelo de voz Piper instalado (ex.: pt-BR Faber medium).",
    kind: "tool",
    license: "MIT",
    licenseUrl: "https://github.com/rhasspy/piper/blob/master/LICENSE.md",
    homepage: "https://github.com/rhasspy/piper",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 26_000_000,
    provides: ["piper"],
    platforms: {
      "linux-x64": {
        url: `${PIPER}/piper_linux_x86_64.tar.gz`,
        sha256: "a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992",
        size: 26460462,
        archive: "tar.gz",
        binaries: ["piper"],
      },
      "linux-arm64": {
        url: `${PIPER}/piper_linux_aarch64.tar.gz`,
        sha256: "fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb",
        size: 26004717,
        archive: "tar.gz",
        binaries: ["piper"],
      },
      "darwin-arm64": {
        url: `${PIPER}/piper_macos_aarch64.tar.gz`,
        sha256: "6b1eb03b3735946cb35216e063e7eebcc33a6bbf5dd96ec0217959bf1cdcb0cc",
        size: 19146957,
        archive: "tar.gz",
        binaries: ["piper"],
      },
      "darwin-x64": {
        url: `${PIPER}/piper_macos_x64.tar.gz`,
        sha256: "ced85c0a3df13945b1e623b878a48fdc2854d5c485b4b67f62857cf551deaf8b",
        size: 19146927,
        archive: "tar.gz",
        binaries: ["piper"],
      },
      "win32-x64": {
        url: `${PIPER}/piper_windows_amd64.zip`,
        sha256: "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea",
        size: 22477236,
        archive: "zip",
        binaries: ["piper"],
      },
    },
  },
  {
    id: "whisper",
    title: "whisper.cpp (local)",
    description:
      "Transcrição local de áudio com whisper.cpp. Requer um modelo ggml (tiny/base) instalado.",
    kind: "tool",
    license: "MIT",
    licenseUrl: "https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE",
    homepage: "https://github.com/ggml-org/whisper.cpp",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 10_000_000,
    provides: ["whisper-cli"],
    platforms: {
      "linux-x64": {
        url: `${WHISPER}/whisper-bin-ubuntu-x64.tar.gz`,
        sha256: "a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd",
        size: 10413708,
        archive: "tar.gz",
        binaries: ["whisper-cli"],
      },
      "linux-arm64": {
        url: `${WHISPER}/whisper-bin-ubuntu-arm64.tar.gz`,
        sha256: "da2e86ac058e1db0281167355428665b82c0d92e4506d186a3894bec55ceefef",
        size: 4623550,
        archive: "tar.gz",
        binaries: ["whisper-cli"],
      },
      "win32-x64": {
        url: `${WHISPER}/whisper-bin-x64.zip`,
        sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
        size: 9168428,
        archive: "zip",
        binaries: ["whisper-cli"],
      },
      "win32-arm64": {
        url: `${WHISPER}/whisper-bin-win-cpu-arm64.zip`,
        sha256: "4e522946827dcbc517d3cd7ee8d6cfe760e8143076924ac8513622694aa3ccfd",
        size: 4379517,
        archive: "zip",
        binaries: ["whisper-cli"],
      },
    },
  },
  {
    id: "whisper-model-tiny",
    title: "Whisper ggml tiny (modelo)",
    description: "Modelo multilíngue leve (~74 MB) para transcrição local whisper.cpp.",
    kind: "model",
    license: "MIT (OpenAI Whisper / ggml-org)",
    homepage: "https://huggingface.co/ggerganov/whisper.cpp",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 77_691_713,
    provides: ["whisper-model"],
    platforms: {
      "linux-x64": { url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713, archive: "files", files: [{ name: "ggml-tiny.bin", url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713 }] },
      "linux-arm64": { url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713, archive: "files", files: [{ name: "ggml-tiny.bin", url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713 }] },
      "darwin-x64": { url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713, archive: "files", files: [{ name: "ggml-tiny.bin", url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713 }] },
      "darwin-arm64": { url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713, archive: "files", files: [{ name: "ggml-tiny.bin", url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713 }] },
      "win32-x64": { url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713, archive: "files", files: [{ name: "ggml-tiny.bin", url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713 }] },
      "win32-arm64": { url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713, archive: "files", files: [{ name: "ggml-tiny.bin", url: `${HF_WHISPER}/ggml-tiny.bin`, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", size: 77691713 }] },
    },
  },
  {
    id: "whisper-model-base",
    title: "Whisper ggml base (modelo)",
    description: "Modelo multilíngue base (~141 MB), mais preciso que o tiny.",
    kind: "model",
    license: "MIT (OpenAI Whisper / ggml-org)",
    homepage: "https://huggingface.co/ggerganov/whisper.cpp",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 147_951_465,
    provides: ["whisper-model"],
    platforms: Object.fromEntries(
      (["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64", "win32-arm64"] as PlatformKey[]).map(
        (platform) => [
          platform,
          {
            url: `${HF_WHISPER}/ggml-base.bin`,
            sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
            size: 147951465,
            archive: "files" as const,
            files: [
              {
                name: "ggml-base.bin",
                url: `${HF_WHISPER}/ggml-base.bin`,
                sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
                size: 147951465,
              },
            ],
          },
        ],
      ),
    ),
  },
  ...(
    [
      {
        id: "piper-voice-pt-br-faber-medium",
        title: "Voz Piper pt-BR Faber (medium)",
        language: "pt-BR",
        base: "pt/pt_BR/faber/medium/pt_BR-faber-medium",
        onnxSha: "75e913eb463db0b6ac7ddf68d3e4c9ac19ace36dc3b710a81039b448352b8ffc",
        onnxSize: 63221984,
        jsonSha: "6b6801319e5a70aa4d75c63343515f55d1cd671ecd1ac511586bc16216812261",
        jsonSize: 6257,
      },
      {
        id: "piper-voice-en-us-lessac-medium",
        title: "Voz Piper en-US Lessac (medium)",
        language: "en-US",
        base: "en/en_US/lessac/medium/en_US-lessac-medium",
        onnxSha: "5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f",
        onnxSize: 63201294,
        jsonSha: "efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0",
        jsonSize: 4885,
      },
      {
        id: "piper-voice-es-es-davefx-medium",
        title: "Voz Piper es-ES Davefx (medium)",
        language: "es-ES",
        base: "es/es_ES/davefx/medium/es_ES-davefx-medium",
        onnxSha: "d2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07",
        onnxSize: 63221984,
        jsonSha: "7d82d069eccca0f87963bd23c33166fe1ef6d24a6b231543931bfe692397f256",
        jsonSize: 6175,
      },
    ] as const
  ).map((voice): ComponentCatalogEntry => {
    const files = [
      { name: `${path.posix.basename(voice.base)}.onnx`, url: `${HF_VOICES}/${voice.base}.onnx`, sha256: voice.onnxSha, size: voice.onnxSize },
      { name: `${path.posix.basename(voice.base)}.onnx.json`, url: `${HF_VOICES}/${voice.base}.onnx.json`, sha256: voice.jsonSha, size: voice.jsonSize },
    ];
    return {
      id: voice.id,
      title: voice.title,
      description: `Modelo de voz Piper (${voice.language}) para narração local offline.`,
      kind: "voice",
      license: "MIT (rhasspy/piper-voices)",
      homepage: "https://huggingface.co/rhasspy/piper-voices",
      autoInstall: false,
      requiresAuthorization: true,
      heavy: true,
      approxBytes: voice.onnxSize + voice.jsonSize,
      provides: ["piper-voice"],
      platforms: Object.fromEntries(
        (["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64", "win32-arm64"] as PlatformKey[]).map(
          (platform) => [platform, { url: files[0]!.url, sha256: voice.onnxSha, size: voice.onnxSize, archive: "files" as const, files }],
        ),
      ),
    };
  }),
  {
    id: "blender",
    title: "Blender (headless 3D)",
    description:
      "Renderização 3D headless via Python API do Blender (scene graph estruturado, PBR, câmeras, animação, export .blend/GLB). Build oficial LTS 4.2.9 com verificação SHA-256; requer autorização explícita pelo tamanho.",
    kind: "runtime",
    license: "GPL-3.0-or-later (Blender); assets gerados pertencem ao usuário",
    licenseUrl: "https://www.blender.org/about/license/",
    homepage: "https://www.blender.org/",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 386_972_284,
    provides: ["blender"],
    platforms: {
      "linux-x64": {
        url: "https://download.blender.org/release/Blender4.2/blender-4.2.9-linux-x64.tar.xz",
        sha256: "dfbc127a7d28f9c2175b23bf9d6701b2855f31eedfb391f9a6e60adb24572846",
        size: 355259956,
        archive: "tar.xz",
        binaries: ["blender"],
      },
      "win32-x64": {
        url: "https://download.blender.org/release/Blender4.2/blender-4.2.9-windows-x64.zip",
        sha256: "223cd22afc5cab3f8cb43006574f1c962ff9bb9e07418c3f4f2542b7c34899cb",
        size: 386972284,
        archive: "zip",
        binaries: ["blender"],
      },
      "darwin-arm64": {
        url: "https://download.blender.org/release/Blender4.2/blender-4.2.9-macos-arm64.dmg",
        sha256: "955e17301e635610918b24b71c3f4f0f3fc7c60fcfa202656249360747bf48e5",
        size: 308353193,
        archive: "dmg",
        binaries: ["blender"],
      },
      "darwin-x64": {
        url: "https://download.blender.org/release/Blender4.2/blender-4.2.9-macos-x64.dmg",
        sha256: "306c90f5cd3189658ea5de7aff5237691d77ed23e31398a1736134aea5e7ee1b",
        size: 335331545,
        archive: "dmg",
        binaries: ["blender"],
      },
    },
  },
  {
    id: "comfyui",
    title: "ComfyUI local gerenciado (runtime Python isolado)",
    description:
      "Instala runtime local do ComfyUI sem Python/Node/Docker manuais: baixa uv (Astral) e o código do ComfyUI em commit fixo com SHA-256, cria ambiente Python gerenciado e instala dependências com verificação do gerenciador de pacotes. Requer autorização explícita pelo tamanho. Modelos/checkpoints são baixados à parte pelo usuário (licenças próprias).",
    kind: "runtime",
    installer: "comfyui",
    license: "GPL-3.0-only (ComfyUI); dependências Python e modelos têm licenças próprias",
    licenseUrl: "https://github.com/comfyanonymous/ComfyUI/blob/master/LICENSE",
    homepage: "https://www.comfy.org/",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 2_500_000_000,
    provides: ["comfyui"],
    platforms: {
      "linux-x64": {
        url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a",
        sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7",
        size: 14149390,
        archive: "zip",
        binaries: ["comfyui"],
        runtime: {
          kind: "comfyui",
          pythonVersion: "3.12",
          uv: { name: "uv-linux-x64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-unknown-linux-gnu.tar.gz", sha256: "5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9", size: 17300110, archive: "tar.gz" },
          comfy: { url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a", sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7", size: 14149390, commit: "b4856d12a93d5521c5722d80b903a47550947e9a" },
        },
      },
      "linux-arm64": {
        url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a",
        sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7",
        size: 14149390,
        archive: "zip",
        binaries: ["comfyui"],
        runtime: {
          kind: "comfyui",
          pythonVersion: "3.12",
          uv: { name: "uv-linux-arm64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-unknown-linux-gnu.tar.gz", sha256: "8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef", size: 16372297, archive: "tar.gz" },
          comfy: { url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a", sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7", size: 14149390, commit: "b4856d12a93d5521c5722d80b903a47550947e9a" },
        },
      },
      "win32-x64": {
        url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a",
        sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7",
        size: 14149390,
        archive: "zip",
        binaries: ["comfyui"],
        runtime: {
          kind: "comfyui",
          pythonVersion: "3.12",
          uv: { name: "uv-windows-x64.zip", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip", sha256: "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f", size: 15809813, archive: "zip" },
          comfy: { url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a", sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7", size: 14149390, commit: "b4856d12a93d5521c5722d80b903a47550947e9a" },
        },
      },
      "win32-arm64": {
        url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a",
        sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7",
        size: 14149390,
        archive: "zip",
        binaries: ["comfyui"],
        runtime: {
          kind: "comfyui",
          pythonVersion: "3.12",
          uv: { name: "uv-windows-arm64.zip", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-pc-windows-msvc.zip", sha256: "8499027486706f43a068b484e8ff22cc2eafe84d9207da46de848832544ff404", size: 16033577, archive: "zip" },
          comfy: { url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a", sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7", size: 14149390, commit: "b4856d12a93d5521c5722d80b903a47550947e9a" },
        },
      },
      "darwin-arm64": {
        url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a",
        sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7",
        size: 14149390,
        archive: "zip",
        binaries: ["comfyui"],
        runtime: {
          kind: "comfyui",
          pythonVersion: "3.12",
          uv: { name: "uv-macos-arm64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-apple-darwin.tar.gz", sha256: "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1", size: 14761448, archive: "tar.gz" },
          comfy: { url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a", sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7", size: 14149390, commit: "b4856d12a93d5521c5722d80b903a47550947e9a" },
        },
      },
      "darwin-x64": {
        url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a",
        sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7",
        size: 14149390,
        archive: "zip",
        binaries: ["comfyui"],
        runtime: {
          kind: "comfyui",
          pythonVersion: "3.12",
          uv: { name: "uv-macos-x64.tar.gz", url: "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-apple-darwin.tar.gz", sha256: "07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45", size: 17705571, archive: "tar.gz" },
          comfy: { url: "https://codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a", sha256: "f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7", size: 14149390, commit: "b4856d12a93d5521c5722d80b903a47550947e9a" },
        },
      },
    },
  },
  {
    id: "reavideo",
    title: "ReaVideo (inteligência audiovisual local)",
    description:
      "Componente opcional gerenciado: instala ReaVideo em commit fixo (Apache-2.0) com Python 3.12 via uv, dependências pinadas (numpy, OpenCV Headless, Pillow, PyYAML, videomd, ONNX Runtime, RapidOCR) e pesos auxiliares verificados por SHA-256 (separação vocal/música/efeitos, rostos e OCR EN). Gera breakdown por cena, keyframes, áudio separado e pacote VIDEO.md; modelos de visão/LLM são usados pelo Provider Gateway, nunca por configuração paralela.",
    kind: "runtime",
    installer: "reavideo",
    license: "Apache-2.0 (ReaVideo); dependências e pesos têm licenças próprias (BandIt CC BY-SA 4.0; modelos UVR/OpenCV/MediaPipe/RapidOCR conforme upstream)",
    licenseUrl: "https://github.com/JuneYaooo/rea-video/blob/main/LICENSE",
    homepage: "https://github.com/JuneYaooo/rea-video",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 720_000_000,
    provides: ["reavideo"],
    platforms: Object.fromEntries((Object.keys(REA_UV) as PlatformKey[]).map((platform) => [platform, {
      url: REA_SOURCE.url,
      sha256: REA_SOURCE.sha256,
      size: REA_SOURCE.size,
      archive: "zip" as const,
      binaries: ["reavideo"],
      runtime: {
        kind: "reavideo" as const,
        pythonVersion: "3.12",
        uv: REA_UV[platform],
        source: REA_SOURCE,
        models: REA_MODELS,
      },
    }])) as Partial<Record<PlatformKey, ComponentPlatformDownload>>,
  },
  {
    id: "hyperframes",
    title: "HyperFrames (motion design e composição HTML/GSAP)",
    description:
      "Componente opcional gerenciado: Node.js 22.19.0 fixo, CLI/pacotes HyperFrames 0.10.82 (@hyperframes/sdk, player, producer, engine), GSAP 3.15.0 local e Chromium headless-shell 158.0.8127.107. Renderiza composições HTML/CSS/JS/GSAP originais com Chromium headless + FFmpeg existente; execução isolada, offline (rede bloqueada por padrão) e telemetria desabilitada.",
    kind: "runtime",
    installer: "hyperframes",
    license: "Apache-2.0 (HyperFrames); Node.js MIT; Chromium BSD-style; GSAP Standard no-charge license; dependências npm mantêm suas licenças",
    licenseUrl: "https://github.com/heygen-com/hyperframes/blob/main/LICENSE",
    homepage: "https://github.com/heygen-com/hyperframes",
    autoInstall: false,
    requiresAuthorization: true,
    heavy: true,
    approxBytes: 650_000_000,
    provides: ["hyperframes", "node-hyperframes", "chromium-headless-shell", "gsap"],
    platforms: Object.fromEntries((Object.keys(HYPERFRAMES_NODE_ARCHIVES) as PlatformKey[]).filter((platform) => (["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64"] as string[]).includes(platform)).map((platform) => [platform, {
      url: HYPERFRAMES_NODE_ARCHIVES[platform].url,
      sha256: HYPERFRAMES_NODE_ARCHIVES[platform].sha256,
      size: HYPERFRAMES_NODE_ARCHIVES[platform].size,
      archive: HYPERFRAMES_NODE_ARCHIVES[platform].archive,
      binaries: ["node"],
      runtime: {
        kind: "hyperframes" as const,
        node: HYPERFRAMES_NODE_ARCHIVES[platform],
        packages: HYPERFRAMES_PACKAGES,
        gsapVersion: HYPERFRAMES_GSAP_VERSION,
        chromeVersion: HYPERFRAMES_CHROME_VERSION,
        registryCommit: HYPERFRAMES_REGISTRY_COMMIT,
        registryItems: HYPERFRAMES_CURATED_REGISTRY,
      },
    }])) as Partial<Record<PlatformKey, ComponentPlatformDownload>>,
  },
];

const CATALOG_BY_ID = new Map(COMPONENT_CATALOG.map((entry) => [entry.id, entry]));

export function getCatalogEntry(id: string): ComponentCatalogEntry | null {
  return CATALOG_BY_ID.get(id) ?? null;
}

export function resolvePlatformKey(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): PlatformKey | null {
  const cpu = arch === "x64" || arch === "arm64" ? arch : null;
  if (!cpu) return null;
  if (platform === "linux" || platform === "darwin") return `${platform}-${cpu}` as PlatformKey;
  if (platform === "win32") return `win32-${cpu}` as PlatformKey;
  return null;
}

const BINARY_ENV: Record<BinaryName, string> = {
  ffmpeg: "SQUADIA_FFMPEG_PATH",
  ffprobe: "SQUADIA_FFPROBE_PATH",
  piper: "SQUADIA_PIPER_PATH",
  "whisper-cli": "SQUADIA_WHISPER_PATH",
  chromium: "SQUADIA_CHROMIUM_PATH",
  blender: "SQUADIA_BLENDER_PATH",
};

const SYSTEM_BINARY_NAMES: Record<BinaryName, string[]> = {
  ffmpeg: ["ffmpeg"],
  ffprobe: ["ffprobe"],
  piper: ["piper"],
  "whisper-cli": ["whisper-cli", "whisper"],
  chromium: ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"],
  blender: ["blender", "Blender"],
};

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch {
    return false;
  }
}

export async function findOnPath(names: string[], env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const dirs = (env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32"
    ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean).map((e) => e.toLowerCase())
    : [""];
  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const candidate = path.join(dir, process.platform === "win32" && !name.toLowerCase().endsWith(ext)
          ? `${name}${ext}`
          : name);
        if (await isExecutableFile(candidate)) return candidate;
      }
    }
  }
  return null;
}

async function walkForBinaries(root: string, names: string[], depth = 0): Promise<Record<string, string>> {
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const found: Record<string, string> = {};
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  async function walk(dir: string, level: number): Promise<void> {
    if (level > 5) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, level + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      const normalized = lower.endsWith(".exe") ? lower.slice(0, -4) : lower;
      if (wanted.has(normalized)) {
        const key = normalized;
        if (!found[key] || exeSuffix) found[key] = full;
      } else if (wanted.has(lower)) {
        found[lower] = full;
      }
    }
  }
  await walk(root, depth);
  return found;
}

export interface ResolveBinaryResult {
  name: BinaryName;
  path: string;
  source: "env" | "managed" | "system";
  componentId?: string;
  version?: string;
}

export interface InstallProgress {
  phase: "authorize" | "download" | "verify" | "extract" | "finalize";
  percent: number;
  message: string;
}

export interface ComponentManagerOptions {
  layout: DataLayout;
  db?: CreativeDb;
  env?: NodeJS.ProcessEnv;
  platform?: PlatformKey | null;
  fetchImpl?: typeof fetch;
  logger?: { info?: (m: string) => void; warn?: (m: string) => void };
  /** Tests only: permit plain HTTP for loopback URLs. */
  allowLoopbackHttp?: boolean;
  /** Disable transparent downloads (tests/offline). */
  autoInstallEssential?: boolean;
  /** Override catalog entries (tests). */
  catalog?: readonly ComponentCatalogEntry[];
}

export class ComponentManager {
  readonly layout: DataLayout;
  private readonly db?: CreativeDb;
  private readonly env: NodeJS.ProcessEnv;
  private readonly platformKey: PlatformKey | null;
  private readonly fetchImpl: typeof fetch;
  private readonly logger?: { info?: (m: string) => void; warn?: (m: string) => void };
  private readonly allowLoopbackHttp: boolean;
  private readonly autoInstallEssential: boolean;
  private readonly catalog: readonly ComponentCatalogEntry[];
  private readonly memoryStates = new Map<string, ComponentStateRow>();
  private readonly installing = new Map<string, Promise<ComponentStateRow>>();

  constructor(options: ComponentManagerOptions) {
    this.layout = options.layout;
    this.db = options.db;
    this.env = options.env ?? process.env;
    this.platformKey = options.platform === undefined
      ? resolvePlatformKey()
      : options.platform;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger;
    this.allowLoopbackHttp = options.allowLoopbackHttp ?? false;
    this.autoInstallEssential = options.autoInstallEssential ?? true;
    this.catalog = options.catalog ?? COMPONENT_CATALOG;
  }

  private entryFor(componentId: string): ComponentCatalogEntry | null {
    return this.catalog.find((entry) => entry.id === componentId) ?? null;
  }

  get platform(): PlatformKey | null {
    return this.platformKey;
  }

  private async getState(componentId: string): Promise<ComponentStateRow | null> {
    if (this.db) {
      try {
        return await this.db.getComponent(componentId);
      } catch (err) {
        this.logger?.warn?.(`Falha ao ler componente ${componentId} do banco: ${String(err)}`);
      }
    }
    return this.memoryStates.get(componentId) ?? null;
  }

  private async saveState(row: ComponentStateRow): Promise<void> {
    if (this.db) {
      try {
        await this.db.upsertComponent(row);
        return;
      } catch (err) {
        this.logger?.warn?.(`Falha ao salvar componente ${row.componentId} no banco: ${String(err)}`);
      }
    }
    this.memoryStates.set(row.componentId, row);
  }

  private async stateBinariesValid(row: ComponentStateRow): Promise<Record<string, string> | null> {
    const binaries = (row.metadata?.binaries ?? {}) as Record<string, string>;
    if (Object.keys(binaries).length === 0) return null;
    for (const filePath of Object.values(binaries)) {
      if (typeof filePath !== "string" || !(await isExecutableFile(filePath))) return null;
    }
    return binaries;
  }

  async resolveBinary(name: BinaryName): Promise<ResolveBinaryResult | null> {
    const envPath = this.env[BINARY_ENV[name]]?.trim();
    if (envPath && (await isExecutableFile(envPath))) {
      return { name, path: path.resolve(envPath), source: "env" };
    }
    const componentId = name === "ffmpeg" || name === "ffprobe" ? "ffmpeg" : name === "piper" ? "piper" : name === "whisper-cli" ? "whisper" : name === "blender" ? "blender" : null;
    if (componentId) {
      const state = await this.getState(componentId);
      if (state && state.status === "installed") {
        const binaries = await this.stateBinariesValid(state);
        if (binaries) {
          const binary = binaries[name] ?? binaries[name.toLowerCase()] ?? binaries[name.replace("-cli", "")];
          if (binary) {
            return { name, path: binary, source: "managed", componentId, version: state.version };
          }
        }
      }
    }
    if (name === "blender" && process.platform === "darwin") {
      const macCandidate = "/Applications/Blender.app/Contents/MacOS/Blender";
      if (await isExecutableFile(macCandidate)) return { name, path: macCandidate, source: "system" };
    }
    if (name === "chromium" || name === "whisper-cli" || name === "piper" || name === "blender") {
      const fromPath = await findOnPath(SYSTEM_BINARY_NAMES[name], this.env);
      if (fromPath) return { name, path: fromPath, source: "system" };
      return null;
    }
    const fromPath = await findOnPath(SYSTEM_BINARY_NAMES[name], this.env);
    if (fromPath) return { name, path: fromPath, source: "system" };
    return null;
  }

  async ensureBinary(
    name: BinaryName,
    options: {
      signal?: AbortSignal;
      onProgress?: (progress: InstallProgress) => void;
      allowDownload?: boolean;
      fetchImpl?: typeof fetch;
    } = {},
  ): Promise<ResolveBinaryResult> {
    const existing = await this.resolveBinary(name);
    if (existing) return existing;
    const essential = name === "ffmpeg" || name === "ffprobe";
    if (essential && this.autoInstallEssential && options.allowDownload !== false) {
      await this.installComponent("ffmpeg", {
        authorize: false,
        signal: options.signal,
        onProgress: options.onProgress,
        fetchImpl: options.fetchImpl,
      });
      const installed = await this.resolveBinary(name);
      if (installed) return installed;
    }
    if (name === "ffprobe" && this.platformKey?.startsWith("darwin")) {
      throw new CreativeError(
        "ffprobe_unavailable",
        "FFprobe não está disponível neste build LGPL do macOS; a sonda de mídia usará o fallback via FFmpeg.",
        { fallback: "ffmpeg" },
      );
    }
    const componentId = name === "ffmpeg" || name === "ffprobe"
      ? "ffmpeg"
      : name === "piper"
        ? "piper"
        : name === "whisper-cli"
          ? "whisper"
          : name === "blender"
            ? "blender"
            : null;
    throw new CreativeError(
      "component_required",
      `Ferramenta "${name}" não encontrada.${componentId ? ` Instale o componente "${componentId}" com creative_components_install.` : ""}`,
      { binary: name, componentId, requiresAuthorization: true },
    );
  }

  listCatalog(): Array<{
    entry: ComponentCatalogEntry;
    platformSupported: boolean;
    download: ComponentPlatformDownload | null;
    approxBytes: number;
    installed: ComponentStateRow | null;
    installedForPlatform: boolean;
  }> {
    return this.catalog.map((entry) => {
      const download = this.platformKey ? entry.platforms[this.platformKey] ?? null : null;
      return {
        entry,
        platformSupported: Boolean(download),
        download,
        approxBytes: download?.archive === "files"
          ? (download.files ?? []).reduce((sum, f) => sum + (f.size ?? 0), 0) || entry.approxBytes
          : download?.runtime ? entry.approxBytes : download?.size ?? entry.approxBytes,
        installed: null,
        installedForPlatform: false,
      };
    });
  }

  async status(): Promise<
    Array<{
      id: string;
      title: string;
      description: string;
      kind: ComponentCatalogEntry["kind"];
      license: string;
      licenseUrl?: string;
      homepage?: string;
      autoInstall: boolean;
      requiresAuthorization: boolean;
      heavy: boolean;
      approxBytes: number;
      platform: PlatformKey | null;
      platformSupported: boolean;
      installed: boolean;
      status: "installed" | "not_installed" | "unsupported_platform" | "broken";
      version: string | null;
      installPath: string | null;
      sha256: string | null;
      installedAt: string | null;
      binaries: Record<string, string>;
      downloadUrl: string | null;
    }>
  > {
    const result = [];
    for (const entry of this.catalog) {
      const download = this.platformKey ? entry.platforms[this.platformKey] ?? null : null;
      const state = await this.getState(entry.id);
      let status: "installed" | "not_installed" | "unsupported_platform" | "broken" = "not_installed";
      let binaries: Record<string, string> = {};
      if (!download) status = "unsupported_platform";
      else if (state && state.status === "installed") {
        const valid = await this.stateBinariesValid(state);
        if (valid) {
          status = "installed";
          binaries = valid;
        } else if (download.archive === "files") {
          const files = (state.metadata?.files ?? {}) as Record<string, string>;
          const ok = Object.values(files).every((f) => typeof f === "string");
          if (ok && Object.keys(files).length > 0) {
            let allExist = true;
            for (const f of Object.values(files)) {
              if (!(await isExecutableFile(f))) allExist = false;
            }
            status = allExist ? "installed" : "broken";
            binaries = files;
          } else status = "broken";
        } else status = "broken";
      }
      result.push({
        id: entry.id,
        title: entry.title,
        description: entry.description,
        kind: entry.kind,
        license: entry.license,
        licenseUrl: entry.licenseUrl,
        homepage: entry.homepage,
        autoInstall: entry.autoInstall,
        requiresAuthorization: entry.requiresAuthorization,
        heavy: entry.heavy,
        approxBytes: download?.archive === "files"
          ? (download.files ?? []).reduce((sum, f) => sum + (f.size ?? 0), 0) || entry.approxBytes
          : download?.runtime ? entry.approxBytes : download?.size ?? entry.approxBytes,
        platform: this.platformKey,
        platformSupported: Boolean(download),
        installed: status === "installed",
        status,
        version: status === "installed" ? state?.version ?? null : state?.version ?? null,
        installPath: status === "installed" ? state?.installPath ?? null : null,
        sha256: state?.sha256 ?? null,
        installedAt: status === "installed" ? state?.installedAt ?? null : null,
        binaries,
        downloadUrl: download?.url ?? null,
      });
    }
    return result;
  }

  async installComponent(
    componentId: string,
    options: {
      authorize?: boolean;
      signal?: AbortSignal;
      onProgress?: (progress: InstallProgress) => void;
      fetchImpl?: typeof fetch;
    } = {},
  ): Promise<{ installed: boolean; componentId: string; version: string; installPath: string; alreadyInstalled: boolean; status: ComponentStateRow }> {
    const entry = this.entryFor(componentId);
    if (!entry) {
      throw new CreativeError("component_unknown", `Componente desconhecido: ${componentId}`, {
        available: this.catalog.map((c) => c.id),
      });
    }
    if (!this.platformKey || !entry.platforms[this.platformKey]) {
      throw new CreativeError(
        "component_unsupported_platform",
        `O componente ${componentId} não tem build para a plataforma ${this.platformKey ?? "desconhecida"}.`,
        { componentId, platform: this.platformKey },
      );
    }
    const existing = await this.getState(componentId);
    if (existing && existing.status === "installed") {
      let valid = false;
      if (existing.metadata?.files) {
        const files = Object.values(existing.metadata.files as Record<string, string>);
        valid = files.length > 0 && files.every((f) => typeof f === "string");
        for (const f of files) {
          if (!valid) break;
          const info = await stat(f).catch(() => null);
          if (!info || !info.isFile()) valid = false;
        }
      } else {
        valid = Boolean(await this.stateBinariesValid(existing));
      }
      if (valid) {
        return {
          installed: true,
          componentId,
          version: existing.version,
          installPath: existing.installPath,
          alreadyInstalled: true,
          status: existing,
        };
      }
    }
    const inflight = this.installing.get(componentId);
    if (inflight) {
      const row = await inflight;
      return { installed: true, componentId, version: row.version, installPath: row.installPath, alreadyInstalled:false, status: row };
    }
    const download = entry.platforms[this.platformKey];
    if (!download) {
      throw new CreativeError("component_unsupported_platform", `O componente ${componentId} não tem build para a plataforma ${this.platformKey}`, { componentId, platform: this.platformKey });
    }
    if (entry.requiresAuthorization && options.authorize !== true) {
      throw new CreativeError(
        "authorization_required",
        `O download de "${entry.title}" (${entry.approxBytes} bytes, licença ${entry.license}) exige autorização explícita do usuário. Chame novamente com authorize=true após confirmar com o usuário.`,
        {
          componentId,
          title: entry.title,
          license: entry.license,
          licenseUrl: entry.licenseUrl ?? null,
          approxBytes: entry.approxBytes,
          platform: this.platformKey,
        },
      );
    }
    if (componentId === "hyperframes") {
      const adopted = await this.adoptExistingHyperframes(entry, download);
      if (adopted) {
        return {
          installed: true,
          componentId,
          version: adopted.version,
          installPath: adopted.installPath,
          alreadyInstalled: true,
          status: adopted,
        };
      }
    }
    const task = this.performInstall(entry, download, options).finally(() => {
      this.installing.delete(componentId);
    });
    this.installing.set(componentId, task);
    const row = await task;
    return { installed: true, componentId, version: row.version, installPath: row.installPath, alreadyInstalled: false, status: row };
  }

  /**
   * Adopts a verified runtime directory that is already on disk (for example,
   * preserved across a Master Reset where component files are kept but the
   * plugin database state is recreated). Avoids re-downloading ~650 MB when
   * every required binary/package is present and matches the catalog version.
   */
  private async adoptExistingHyperframes(
    entry: ComponentCatalogEntry,
    download: ComponentPlatformDownload,
  ): Promise<ComponentStateRow | null> {
    const runtime = download.runtime;
    if (!runtime || runtime.kind !== "hyperframes") return null;
    const base = path.join(this.layout.components, "hyperframes");
    const expectedVersion = download.sha256 ? download.sha256.slice(0, 12) : null;
    const dirs = await readdir(base, { withFileTypes: true }).catch(() => []);
    const candidates: string[] = [];
    if (expectedVersion) {
      const expectedDir = path.join(base, expectedVersion);
      if (dirs.some((d) => d.isDirectory() && d.name === expectedVersion)) candidates.push(expectedDir);
    }
    for (const dir of dirs.filter((d) => d.isDirectory() && d.name !== ".staging" && d.name !== expectedVersion).sort((a, b) => b.name.localeCompare(a.name))) {
      candidates.push(path.join(base, dir.name));
    }
    for (const runtimeDir of candidates) {
      const nodeDir = path.join(runtimeDir, "node");
      const nodeBinaries = await walkForBinaries(nodeDir, ["node"]);
      const nodePath = nodeBinaries.node ?? "";
      if (!nodePath || !(await isExecutableFile(nodePath))) continue;
      const npmPath = path.join(path.dirname(nodePath), process.platform === "win32" ? "npm.cmd" : "npm");
      const nodeModules = path.join(runtimeDir, "node_modules");
      const cliPath = path.join(nodeModules, "hyperframes", "bin", "hyperframes.mjs");
      const sdkEntry = path.join(nodeModules, "@hyperframes", "sdk", "dist", "index.js");
      const playerEntry = path.join(nodeModules, "@hyperframes", "player", "dist", "hyperframes-player.js");
      const gsapPath = path.join(nodeModules, "gsap", "dist", "gsap.min.js");
      const browserBinaries = await walkForBinaries(path.join(runtimeDir, "browser"), ["chrome-headless-shell"]);
      const chromePath = browserBinaries["chrome-headless-shell"] ?? "";
      const required = [cliPath, sdkEntry, playerEntry, gsapPath, chromePath];
      let valid = true;
      for (const file of required) {
        if (!file || !(await isExecutableFile(file))) { valid = false; break; }
      }
      if (!valid) continue;
      const packageVersions: Record<string, string> = {};
      let packagesOk = true;
      for (const pkg of runtime.packages) {
        const info = await readFile(path.join(nodeModules, ...pkg.name.split("/"), "package.json"), "utf8").then((t) => JSON.parse(t as string) as { version?: string }).catch(() => null);
        if (!info || info.version !== pkg.version) { packagesOk = false; break; }
        packageVersions[pkg.name] = pkg.version;
      }
      if (!packagesOk) continue;
      const registryDir = path.join(runtimeDir, "registry");
      const registryCommit = runtime.registryCommit;
      const row: ComponentStateRow = {
        componentId: entry.id,
        version: expectedVersion ?? path.basename(runtimeDir),
        installPath: runtimeDir,
        installSource: `adopted-existing:${download.url}`,
        sha256: download.sha256 ?? null,
        license: entry.license,
        status: "installed",
        metadata: {
          runtime: "hyperframes",
          adoptedExisting: true,
          hyperframesVersion: HYPERFRAMES_VERSION,
          nodeVersion: HYPERFRAMES_NODE_VERSION,
          nodePath,
          npmPath,
          cliPath,
          sdkEntry,
          playerEntry,
          gsapPath,
          gsapVersion: runtime.gsapVersion,
          chromePath,
          chromeVersion: runtime.chromeVersion,
          registryDir,
          registryCommit,
          registryItems: [],
          packageVersions,
          packages: runtime.packages,
          note: "Runtime HyperFrames preservado em disco e readotado sem novo download (arquivos verificados contra o catálogo).",
          license: entry.license,
          licenseUrl: entry.licenseUrl ?? null,
          title: entry.title,
          kind: entry.kind,
          platform: this.platformKey,
        },
        installedAt: nowIso(),
        updatedAt: nowIso(),
      };
      await this.saveState(row);
      return row;
    }
    return null;
  }

  private async performInstall(
    entry: ComponentCatalogEntry,
    download: ComponentPlatformDownload,
    options: {
      signal?: AbortSignal;
      onProgress?: (progress: InstallProgress) => void;
      fetchImpl?: typeof fetch;
    },
  ): Promise<ComponentStateRow> {
    const version = download.sha256 ? download.sha256.slice(0, 12) : `v-${Date.now()}`;
    const finalDir = path.join(this.layout.components, entry.id, version);
    const stagingDir = path.join(this.layout.components, ".staging", `${entry.id}-${version}-${process.pid}`);
    const tmpDir = path.join(this.layout.tmp, `${entry.id}-${version}-${process.pid}`);
    await mkdir(stagingDir, { recursive: true });
    await mkdir(tmpDir, { recursive: true });
    const fetchImpl = options.fetchImpl ?? this.fetchImpl;
    const progress = (phase: InstallProgress["phase"], percent: number, message: string) =>
      options.onProgress?.({ phase, percent, message });

    try {
      const metadata: Record<string, unknown> = {};
      let binaries: Record<string, string> = {};
      const filesMap: Record<string, string> = {};
      let primarySha = download.sha256 ?? null;

      if (download.runtime?.kind === "comfyui") {
        const runtimeResult = await this.installComfyUiRuntime(entry, download.runtime, stagingDir, tmpDir, fetchImpl, options.signal);
        binaries = runtimeResult.binaries;
        Object.assign(metadata, runtimeResult.metadata);
        primarySha = download.sha256 ?? null;
      } else if (download.runtime?.kind === "reavideo") {
        const runtimeResult = await this.installReaVideoRuntime(entry, download.runtime, stagingDir, tmpDir, fetchImpl, options.signal, options.onProgress);
        binaries = runtimeResult.binaries;
        Object.assign(metadata, runtimeResult.metadata);
        primarySha = download.sha256 ?? null;
      } else if (download.runtime?.kind === "hyperframes") {
        const runtimeResult = await this.installHyperframesRuntime(entry, download.runtime, stagingDir, tmpDir, fetchImpl, options.signal, options.onProgress);
        binaries = runtimeResult.binaries;
        Object.assign(metadata, runtimeResult.metadata);
        primarySha = download.sha256 ?? null;
      } else if (download.archive === "files") {
        const files = download.files ?? [];
        if (files.length === 0) throw new CreativeError("component_catalog_invalid", "Componente sem arquivos definidos");
        let completedBytes = 0;
        const totalBytes = files.reduce((sum, f) => sum + (f.size ?? 0), 0) || 1;
        for (const file of files) {
          const target = path.join(stagingDir, file.name);
          await this.downloadUrl(
            fetchImpl,
            file.url,
            target,
            {
              expectedSha256: file.sha256,
              expectedSize: file.size,
              signal: options.signal,
              onProgress: (bytes) => {
                const percent = Math.min(99, Math.round(((completedBytes + bytes) / totalBytes) * 100));
                progress("download", percent, `Baixando ${entry.id} (${file.name})`);
              },
            },
          );
          completedBytes += file.size ?? 0;
          filesMap[file.name] = target;
        }
        primarySha = files[0]?.sha256 ?? null;
      } else {
        const archivePath = path.join(tmpDir, path.basename(new URL(download.url).pathname) || "download.bin");
        await this.downloadUrl(fetchImpl, download.url, archivePath, {
          expectedSha256: download.sha256,
          expectedSize: download.size,
          signal: options.signal,
          onProgress: (bytes) => {
            const percent = download.size ? Math.min(99, Math.round((bytes / download.size) * 100)) : 0;
            progress("download", percent, `Baixando ${entry.id}`);
          },
        });
        primarySha = download.sha256 ?? null;
        progress("extract", 0, `Extraindo ${entry.id}`);
        if (download.archive === "tar.xz") {
          await this.extractTarXz(archivePath, stagingDir, options.signal);
        } else if (download.archive === "dmg") {
          await this.extractDmg(archivePath, stagingDir, options.signal);
        } else {
          const buffer = await import("node:fs/promises").then((fs) => fs.readFile(archivePath));
          await extractArchiveBuffer(buffer, path.basename(archivePath), stagingDir);
        }
        const expectedBinaries = download.binaries ?? [];
        const located = await walkForBinaries(stagingDir, expectedBinaries);
        for (const [name, foundPath] of Object.entries(located)) {
          binaries[name] = foundPath;
        }
        for (const expected of expectedBinaries) {
          if (!binaries[expected]) {
            throw new CreativeError(
              "component_archive_invalid",
              `Binário esperado "${expected}" não encontrado no arquivo de ${entry.id}`,
              { componentId: entry.id, expected: expectedBinaries, found: Object.keys(located) },
            );
          }
        }
        await import("node:fs/promises").then((fs) => fs.rm(archivePath, { force: true }));
      }

      progress("finalize", 90, `Finalizando instalação de ${entry.id}`);
      await mkdir(path.dirname(finalDir), { recursive: true });
      await rm(finalDir, { recursive: true, force: true });
      await rename(stagingDir, finalDir).catch(async () => {
        // Cross-device fallback: copy then remove staging.
        const fs = await import("node:fs/promises");
        await fs.cp(stagingDir, finalDir, { recursive: true });
        await fs.rm(stagingDir, { recursive: true, force: true });
      });

      // Managed Python runtimes (uv venv) contain absolute symlinks/shebangs/pyvenv.cfg
      // pointing into the staging directory; rewrite them after the atomic rename.
      await this.relocateRuntimePaths(finalDir, stagingDir);

      if (download.archive !== "files") {
        // Rebase binary paths onto the final directory.
        const rebased: Record<string, string> = {};
        for (const [name, oldPath] of Object.entries(binaries)) {
          const rel = path.relative(stagingDir, oldPath);
          const finalBinary = path.join(finalDir, rel);
          if (process.platform !== "win32") await chmod(finalBinary, 0o755).catch(() => undefined);
          rebased[name] = finalBinary;
        }
        binaries = rebased;
        metadata.binaries = binaries;
        for (const key of ["launcher", "pythonPath", "modelsDir", "homeDir", "nodePath", "npmPath", "cliPath", "sdkEntry", "playerEntry", "gsapPath", "chromePath", "registryDir"] as const) {
          const value = metadata[key];
          if (typeof value === "string" && (value === stagingDir || value.startsWith(`${stagingDir}${path.sep}`))) {
            metadata[key] = path.join(finalDir, path.relative(stagingDir, value));
          }
        }
      } else {
        const rebasedFiles: Record<string, string> = {};
        for (const [name, oldPath] of Object.entries(filesMap)) {
          const rel = path.relative(stagingDir, oldPath);
          rebasedFiles[name] = path.join(finalDir, rel);
        }
        metadata.files = rebasedFiles;
        metadata.binaries = {};
      }

      const row: ComponentStateRow = {
        componentId: entry.id,
        version,
        installPath: finalDir,
        installSource: download.url,
        sha256: primarySha,
        license: entry.license,
        status: "installed",
        metadata: {
          ...metadata,
          title: entry.title,
          kind: entry.kind,
          platform: this.platformKey,
          licenseUrl: entry.licenseUrl ?? null,
        },
        installedAt: nowIso(),
        updatedAt: nowIso(),
      };
      await this.saveState(row);
      progress("finalize", 100, `${entry.id} instalado`);
      return row;
    } catch (err) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
  }

  private async relocateRuntimePaths(finalDir: string, stagingDir: string): Promise<void> {
    const fs = await import("node:fs/promises");
    const roots = [path.join(finalDir, "venv"), path.join(finalDir, "python")];
    if (!(await stat(roots[0]!).then((entry) => entry.isDirectory()).catch(() => false))) return;
    const rewrite = (value: string): string => {
      if (value === stagingDir) return finalDir;
      if (value.startsWith(`${stagingDir}${path.sep}`)) return path.join(finalDir, path.relative(stagingDir, value));
      return value;
    };
    const walk = async (dir: string, depth = 0): Promise<void> => {
      if (depth > 8) return;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) {
          const target = await fs.readlink(full).catch(() => null);
          if (!target || !path.isAbsolute(target)) continue;
          const fixed = rewrite(target);
          if (fixed !== target) {
            const mode = await fs.lstat(full).then((info) => info.mode).catch(() => 0o777);
            await fs.unlink(full).catch(() => undefined);
            await fs.symlink(fixed, full).catch(() => undefined);
            if (process.platform !== "win32" && mode) await chmod(full, mode & 0o777).catch(() => undefined);
          }
        } else if (entry.isDirectory()) {
          await walk(full, depth + 1);
        } else if (entry.isFile()) {
          const info = await fs.stat(full).catch(() => null);
          if (!info || info.size > 1024 * 1024) continue;
          const text = await fs.readFile(full, "utf8").catch(() => null);
          if (!text || !text.includes(stagingDir)) continue;
          const mode = info.mode & 0o777;
          await fs.writeFile(full, text.split(stagingDir).join(finalDir), "utf8");
          if (process.platform !== "win32" && mode) await chmod(full, mode).catch(() => undefined);
        }
      }
    };
    for (const root of roots) {
      if (await stat(root).then((entry) => entry.isDirectory()).catch(() => false)) await walk(root);
    }
  }

  private async extractTarXz(archivePath: string, destDir: string, signal?: AbortSignal): Promise<void> {
    const result = await runProcess("tar", ["-xJf", archivePath, "-C", destDir], {
      timeoutMs: 180_000,
      signal,
      cwd: path.dirname(archivePath),
    });
    if (result.exitCode !== 0) {
      throw new CreativeError(
        "component_extract_failed",
        `Falha ao extrair tar.xz com tar: ${result.stderr.trim().slice(-400)}`,
        { archive: path.basename(archivePath) },
      );
    }
  }

  private async installReaVideoRuntime(
    entry: ComponentCatalogEntry,
    runtime: ComponentReaVideoRuntime,
    stagingDir: string,
    tmpDir: string,
    fetchImpl: typeof fetch,
    signal?: AbortSignal,
    onProgress?: (progress: InstallProgress) => void,
  ): Promise<{ binaries: Record<string, string>; metadata: Record<string, unknown> }> {
    const source = runtime.source;
    if (!source) throw new CreativeError("component_catalog_invalid", "Runtime ReaVideo sem fonte definida.");
    const fs = await import("node:fs/promises");
    const progress = (phase: InstallProgress["phase"], percent: number, message: string) => onProgress?.({ phase, percent, message });
    const toolsDir = path.join(stagingDir, "tools");
    await fs.mkdir(toolsDir, { recursive: true });

    progress("download", 3, "Baixando uv gerenciado");
    const uvArchive = path.join(tmpDir, runtime.uv.name);
    await this.downloadUrl(fetchImpl, runtime.uv.url, uvArchive, { expectedSha256: runtime.uv.sha256, expectedSize: runtime.uv.size, signal });
    progress("extract", 8, "Extraindo uv");
    await extractArchiveBuffer(await fs.readFile(uvArchive), runtime.uv.name, toolsDir);
    const uvBinary = (await walkForBinaries(toolsDir, ["uv"])).uv;
    if (!uvBinary) throw new CreativeError("component_archive_invalid", "Binário uv não encontrado no pacote baixado.");
    if (process.platform !== "win32") await chmod(uvBinary, 0o755).catch(() => undefined);
    await fs.rm(uvArchive, { force: true }).catch(() => undefined);

    progress("download", 12, "Baixando ReaVideo (commit fixo)");
    const sourceArchive = path.join(tmpDir, "reavideo-source.zip");
    await this.downloadUrl(fetchImpl, source.url, sourceArchive, { expectedSha256: source.sha256, expectedSize: source.size, signal });
    progress("extract", 22, "Extraindo ReaVideo");
    const extractDir = path.join(stagingDir, "source-extract");
    await fs.mkdir(extractDir, { recursive: true });
    await extractArchiveBuffer(await fs.readFile(sourceArchive), "reavideo-source.zip", extractDir);
    await fs.rm(sourceArchive, { force: true }).catch(() => undefined);
    const findProject = async (dir: string, depth = 0): Promise<string | null> => {
      if (depth > 3) return null;
      const hasPyproject = await fs.readFile(path.join(dir, "pyproject.toml"), "utf8").then((text) => /name\s*=\s*["']rea-video["']/.test(text)).catch(() => false);
      if (hasPyproject) return dir;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const child of entries) {
        if (!child.isDirectory()) continue;
        const found = await findProject(path.join(dir, child.name), depth + 1);
        if (found) return found;
      }
      return null;
    };
    const projectRoot = await findProject(extractDir);
    if (!projectRoot) throw new CreativeError("component_archive_invalid", "pyproject.toml do ReaVideo não encontrado no arquivo baixado.");
    const reaDest = path.join(stagingDir, "rea-video");
    await fs.rename(projectRoot, reaDest).catch(async () => {
      await fs.cp(projectRoot, reaDest, { recursive: true });
    });
    await fs.rm(extractDir, { recursive: true, force: true }).catch(() => undefined);

    const uvEnv = {
      UV_CACHE_DIR: path.join(tmpDir, "uv-cache"),
      UV_PYTHON_INSTALL_DIR: path.join(stagingDir, "python"),
      UV_PYTHON_DOWNLOADS: "automatic",
      UV_NO_CONFIG: "1",
      UV_LINK_MODE: "copy",
    };
    const venvDir = path.join(stagingDir, "venv");
    progress("extract", 28, "Criando ambiente Python 3.12 gerenciado");
    const venvResult = await runProcess(uvBinary, ["venv", venvDir, "--python", runtime.pythonVersion ?? "3.12"], {
      cwd: stagingDir,
      env: uvEnv,
      timeoutMs: 10 * 60_000,
      signal,
      maxOutputBytes: 256 * 1024,
    });
    if (venvResult.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao criar ambiente Python do ReaVideo: ${(venvResult.stderr || venvResult.stdout).slice(-400)}`);
    }
    const pythonBinary = process.platform === "win32"
      ? path.join(venvDir, "Scripts", "python.exe")
      : path.join(venvDir, "bin", "python");
    if (!(await stat(pythonBinary).then((s) => s.isFile()).catch(() => false))) {
      throw new CreativeError("component_install_failed", "Python do ambiente virtual do ReaVideo não foi criado pelo uv.");
    }
    progress("extract", 36, "Instalando dependências Python pinadas do ReaVideo");
    const installDeps = await runProcess(uvBinary, ["pip", "install", "--python", pythonBinary, ...REAVIDEO_PINNED_PACKAGES], {
      cwd: stagingDir,
      env: uvEnv,
      timeoutMs: 20 * 60_000,
      signal,
      maxOutputBytes: 512 * 1024,
    });
    if (installDeps.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao instalar dependências do ReaVideo: ${(installDeps.stderr || installDeps.stdout).slice(-500)}`);
    }
    progress("extract", 52, "Instalando pacote ReaVideo (--no-deps)");
    const installPkg = await runProcess(uvBinary, ["pip", "install", "--python", pythonBinary, "--no-deps", reaDest], {
      cwd: stagingDir,
      env: uvEnv,
      timeoutMs: 10 * 60_000,
      signal,
      maxOutputBytes: 512 * 1024,
    });
    if (installPkg.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao instalar ReaVideo: ${(installPkg.stderr || installPkg.stdout).slice(-500)}`);
    }
    // rapidocr brings the GUI opencv-python build; keep a single headless cv2 installation.
    await runProcess(uvBinary, ["pip", "uninstall", "--python", pythonBinary, "opencv-python"], {
      cwd: stagingDir, env: uvEnv, timeoutMs: 60_000, signal, maxOutputBytes: 128 * 1024,
    }).catch(() => undefined);
    const reinstallHeadless = await runProcess(uvBinary, ["pip", "install", "--python", pythonBinary, "--force-reinstall", "--no-deps", "opencv-python-headless==4.14.0.94"], {
      cwd: stagingDir, env: uvEnv, timeoutMs: 5 * 60_000, signal, maxOutputBytes: 256 * 1024,
    });
    if (reinstallHeadless.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao fixar OpenCV Headless do ReaVideo: ${(reinstallHeadless.stderr || reinstallHeadless.stdout).slice(-400)}`);
    }
    const modelsDir = path.join(stagingDir, "models");
    await fs.mkdir(modelsDir, { recursive: true });
    const models = runtime.models ?? [];
    const totalModels = models.reduce((sum, model) => sum + (model.size ?? 0), 0) || 1;
    let completedModels = 0;
    for (const model of models) {
      const target = path.join(modelsDir, model.name);
      await this.downloadUrl(fetchImpl, model.url, target, {
        expectedSha256: model.sha256,
        expectedSize: model.size,
        signal,
        onProgress: (bytes) => {
          const percent = 55 + Math.min(38, Math.round(((completedModels + bytes) / totalModels) * 38));
          progress("download", percent, `Baixando modelo ReaVideo (${model.name})`);
        },
      });
      completedModels += model.size ?? 0;
    }
    const homeDir = path.join(stagingDir, "home");
    await fs.mkdir(homeDir, { recursive: true });
    const launcher = path.join(stagingDir, process.platform === "win32" ? "reavideo.cmd" : "reavideo");
    if (process.platform === "win32") {
      await fs.writeFile(launcher, `@echo off\r\nsetlocal\r\nset "DIR=%~dp0"\r\nif not defined REA_VIDEO_MODELS set "REA_VIDEO_MODELS=%DIR%models"\r\nif not defined REA_VIDEO_HOME set "REA_VIDEO_HOME=%DIR%home"\r\n"%DIR%venv\\Scripts\\python.exe" -m rea_video %*\r\n`, "utf8");
    } else {
      await fs.writeFile(launcher, `#!/bin/sh\nDIR="$(cd "$(dirname "$0")" && pwd)"\nexport REA_VIDEO_MODELS="\${REA_VIDEO_MODELS:-$DIR/models}"\nexport REA_VIDEO_HOME="\${REA_VIDEO_HOME:-$DIR/home}"\nmkdir -p "$REA_VIDEO_MODELS" "$REA_VIDEO_HOME" 2>/dev/null || true\nexec "$DIR/venv/bin/python" -m rea_video "$@"\n`, "utf8");
      await chmod(launcher, 0o755).catch(() => undefined);
    }
    progress("finalize", 96, "Finalizando componente ReaVideo");
    return {
      binaries: { reavideo: launcher },
      metadata: {
        runtime: "reavideo",
        sourceCommit: source.commit,
        pythonVersion: runtime.pythonVersion ?? "3.12",
        pythonPath: pythonBinary,
        launcher,
        modelsDir,
        models: models.map((model) => ({ name: model.name, sha256: model.sha256, size: model.size ?? null })),
        pinnedPackages: [...REAVIDEO_PINNED_PACKAGES],
        note: "ReaVideo roda localmente (determinístico/ONNX). Análises multimodais usam o Provider Gateway do Creative Engine, sem configuração paralela de provedores.",
        license: entry.license,
        licenseUrl: entry.licenseUrl ?? null,
      },
    };
  }

  private async installHyperframesRuntime(
    entry: ComponentCatalogEntry,
    runtime: ComponentHyperframesRuntime,
    stagingDir: string,
    tmpDir: string,
    fetchImpl: typeof fetch,
    signal?: AbortSignal,
    onProgress?: (progress: InstallProgress) => void,
  ): Promise<{ binaries: Record<string, string>; metadata: Record<string, unknown> }> {
    const fs = await import("node:fs/promises");
    const progress = (phase: InstallProgress["phase"], percent: number, message: string) => onProgress?.({ phase, percent, message });
    const nodeDir = path.join(stagingDir, "node");
    await fs.mkdir(nodeDir, { recursive: true });

    progress("download", 3, `Baixando Node.js ${HYPERFRAMES_NODE_VERSION} gerenciado`);
    const archivePath = path.join(tmpDir, runtime.node.name);
    await this.downloadUrl(fetchImpl, runtime.node.url, archivePath, {
      expectedSha256: runtime.node.sha256,
      expectedSize: runtime.node.size,
      signal,
      onProgress: (bytes) => progress("download", Math.min(18, 3 + Math.round((bytes / Math.max(1, runtime.node.size)) * 15)), `Baixando Node.js ${HYPERFRAMES_NODE_VERSION}`),
    });
    progress("extract", 20, "Extraindo Node.js gerenciado");
    if (runtime.node.archive === "tar.gz") {
      const tarResult = await runProcess("tar", ["-xzf", archivePath, "-C", nodeDir], {
        cwd: nodeDir,
        timeoutMs: 5 * 60_000,
        signal,
        maxOutputBytes: 128 * 1024,
      });
      if (tarResult.exitCode !== 0) {
        throw new CreativeError("component_install_failed", `Falha ao extrair Node.js (tar): ${(tarResult.stderr || tarResult.stdout).slice(-400)}`);
      }
    } else {
      await extractArchiveBuffer(await fs.readFile(archivePath), runtime.node.name, nodeDir);
    }
    await fs.rm(archivePath, { force: true }).catch(() => undefined);
    const nodeLocated = (await walkForBinaries(nodeDir, ["node"])).node;
    if (!nodeLocated) throw new CreativeError("component_archive_invalid", "Binário node não encontrado no pacote Node.js baixado.");
    if (process.platform !== "win32") await chmod(nodeLocated, 0o755).catch(() => undefined);
    const nodeRoot = path.dirname(nodeLocated);
    const findNpmCli = async (dir: string, depth = 0): Promise<string | null> => {
      if (depth > 7) return null;
      const direct = await fs.stat(path.join(dir, "npm-cli.js")).then((s) => s.isFile()).catch(() => false);
      if (direct) return path.join(dir, "npm-cli.js");
      for (const sub of ["lib", "node_modules", "npm", "bin"]) {
        const found = await findNpmCli(path.join(dir, sub), depth + 1).catch(() => null);
        if (found) return found;
      }
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const child of entries) {
        if (!child.isDirectory()) continue;
        if (["include", "share", "doc", "man"].includes(child.name)) continue;
        const found = await findNpmCli(path.join(dir, child.name), depth + 1).catch(() => null);
        if (found) return found;
      }
      return null;
    };
    const npmCli = await findNpmCli(nodeDir);
    if (!npmCli) throw new CreativeError("component_archive_invalid", "npm-cli.js não encontrado no pacote Node.js gerenciado.");
    const npmCommand = path.join(nodeRoot, process.platform === "win32" ? "npm.cmd" : "npm");

    const runtimeDir = stagingDir;
    const packageJson = {
      name: "squadia-hyperframes-runtime",
      private: true,
      version: "1.0.0",
      description: "Managed HyperFrames runtime pinned by SquadIA Creative Engine",
      dependencies: Object.fromEntries(runtime.packages.map((p) => [p.name, p.version])),
    };
    await fs.writeFile(path.join(runtimeDir, "package.json"), JSON.stringify(packageJson, null, 2), "utf8");
    const npmEnv = {
      PATH: `${path.dirname(nodeLocated)}${path.delimiter}${process.env.PATH ?? ""}`,
      HOME: path.join(stagingDir, "home"),
      npm_config_cache: path.join(tmpDir, "npm-cache"),
      npm_config_update_notifier: "false",
      npm_config_fund: "false",
      npm_config_audit: "false",
      PUPPETEER_SKIP_DOWNLOAD: "true",
      PUPPETEER_SKIP_CHROMIUM_DOWNLOAD: "true",
      HYPERFRAMES_NO_TELEMETRY: "1",
      HYPERFRAMES_NO_UPDATE_CHECK: "1",
      DO_NOT_TRACK: "1",
    };
    await fs.mkdir(npmEnv.HOME, { recursive: true }).catch(() => undefined);
    progress("extract", 28, `Instalando pacotes HyperFrames ${HYPERFRAMES_VERSION} pinados (npm)`);
    const npmInstall = await runProcess(nodeLocated, [npmCli, "install", "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error"], {
      cwd: runtimeDir,
      env: npmEnv,
      timeoutMs: 15 * 60_000,
      signal,
      maxOutputBytes: 512 * 1024,
      onStderr: () => undefined,
    });
    if (npmInstall.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao instalar pacotes HyperFrames: ${(npmInstall.stderr || npmInstall.stdout).slice(-500)}`);
    }
    const nodeModules = path.join(runtimeDir, "node_modules");
    const packageVersions: Record<string, string> = {};
    for (const pkg of runtime.packages) {
      const installedPath = path.join(nodeModules, ...pkg.name.split("/"), "package.json");
      const info = await fs.readFile(installedPath, "utf8").then((t) => JSON.parse(t) as { version?: string }).catch(() => null);
      if (!info || info.version !== pkg.version) {
        throw new CreativeError("component_install_failed", `Pacote ${pkg.name}@${pkg.version} não foi instalado na versão esperada (encontrado: ${info?.version ?? "ausente"}).`);
      }
      packageVersions[pkg.name] = pkg.version;
    }
    const cliPath = path.join(nodeModules, "hyperframes", "bin", "hyperframes.mjs");
    const sdkEntry = path.join(nodeModules, "@hyperframes", "sdk", "dist", "index.js");
    const playerEntry = path.join(nodeModules, "@hyperframes", "player", "dist", "hyperframes-player.js");
    const gsapPath = path.join(nodeModules, "gsap", "dist", "gsap.min.js");
    for (const required of [cliPath, sdkEntry, playerEntry, gsapPath]) {
      if (!(await fs.stat(required).then((st) => st.isFile()).catch(() => false))) {
        throw new CreativeError("component_install_failed", `Arquivo obrigatório do runtime HyperFrames ausente: ${path.relative(runtimeDir, required)}`);
      }
    }
    const lockPath = path.join(runtimeDir, "package-lock.json");
    const lockSha256 = await fs.readFile(lockPath).then((b) => createHash("sha256").update(b).digest("hex")).catch(() => null);

    progress("download", 55, `Baixando Chromium headless-shell ${HYPERFRAMES_CHROME_VERSION}`);
    const browserRoot = path.join(stagingDir, "browser");
    await fs.mkdir(browserRoot, { recursive: true });
    const browsersCli = path.join(nodeModules, "@puppeteer", "browsers", "lib", "main-cli.js");
    if (!(await fs.stat(browsersCli).then((st) => st.isFile()).catch(() => false))) {
      throw new CreativeError("component_install_failed", "CLI @puppeteer/browsers não encontrado no runtime HyperFrames.");
    }
    const browserInstall = await runProcess(nodeLocated, [browsersCli, "install", `chrome-headless-shell@${runtime.chromeVersion}`, "--path", browserRoot], {
      cwd: runtimeDir,
      env: { ...npmEnv, PUPPETEER_SKIP_DOWNLOAD: "false" },
      timeoutMs: 15 * 60_000,
      signal,
      maxOutputBytes: 256 * 1024,
      onStderr: (chunk) => {
        const m = chunk.match(/(\d{1,3})%/);
        if (m) progress("download", Math.min(82, 55 + Math.round(Number(m[1]) * 0.27)), `Baixando Chromium headless-shell ${HYPERFRAMES_CHROME_VERSION}`);
      },
    });
    if (browserInstall.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao baixar Chromium headless-shell: ${(browserInstall.stderr || browserInstall.stdout).slice(-500)}`);
    }
    const chromeLocated = await (async () => {
      const wanted = new Set(["chrome-headless-shell", "headless_shell"]);
      const walk = async (dir: string, depth = 0): Promise<string | null> => {
        if (depth > 6) return null;
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            const found = await walk(full, depth + 1);
            if (found) return found;
          } else if (entry.isFile()) {
            const lower = entry.name.toLowerCase();
            const normalized = lower.endsWith(".exe") ? lower.slice(0, -4) : lower;
            if (wanted.has(normalized)) return full;
          }
        }
        return null;
      };
      return walk(browserRoot);
    })();
    if (!chromeLocated) throw new CreativeError("component_install_failed", "Binário chrome-headless-shell não encontrado após download.");
    if (process.platform !== "win32") await chmod(chromeLocated, 0o755).catch(() => undefined);
    const chromeVersionCheck = await runProcess(chromeLocated, ["--version"], { cwd: runtimeDir, env: npmEnv, timeoutMs: 30_000, signal }).catch(() => null);
    const chromeBinarySha256 = await new Promise<string | null>((resolve) => {
      const hash = createHash("sha256");
      const stream = createReadStream(chromeLocated);
      stream.on("data", (chunk: string | Buffer) => { hash.update(typeof chunk === "string" ? Buffer.from(chunk) : chunk); });
      stream.on("end", () => resolve(hash.digest("hex")));
      stream.on("error", () => resolve(null));
    });

    progress("extract", 86, "Baixando itens selecionados do HyperFrames Registry (commit fixo)");
    const registryDir = path.join(stagingDir, "registry");
    await fs.mkdir(registryDir, { recursive: true });
    const registryFetched: Array<{ name: string; namespace: string; type: string; files: string[] }> = [];
    for (const item of runtime.registryItems ?? []) {
      const base = `https://raw.githubusercontent.com/heygen-com/hyperframes/${runtime.registryCommit}/registry/${item.namespace}/${item.name}`;
      const targetDir = path.join(registryDir, item.namespace, item.name);
      try {
        const metaRes = await fetchImpl(`${base}/registry-item.json`, { signal });
        if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status}`);
        const metaText = await metaRes.text();
        if (metaText.length > 512 * 1024) throw new Error("registry-item.json muito grande");
        const meta = JSON.parse(metaText) as { type?: string; files?: Array<{ path?: string }> };
        const files = (meta.files ?? []).map((f) => String(f.path ?? "")).filter((rel) => rel && !rel.includes("..") && !rel.startsWith("/"));
        await fs.mkdir(targetDir, { recursive: true });
        await fs.writeFile(path.join(targetDir, "registry-item.json"), metaText, "utf8");
        for (const rel of files) {
          const res = await fetchImpl(`${base}/${rel}`, { signal });
          if (!res.ok) throw new Error(`HTTP ${res.status} em ${rel}`);
          const text = await res.text();
          if (text.length > 2_500_000) throw new Error(`${rel} muito grande`);
          const outPath = path.join(targetDir, rel);
          await fs.mkdir(path.dirname(outPath), { recursive: true });
          await fs.writeFile(outPath, text, "utf8");
        }
        registryFetched.push({ name: item.name, namespace: item.namespace, type: meta.type ?? "unknown", files });
      } catch (err) {
        this.logger?.warn?.(`Item do HyperFrames Registry ${item.name} não pôde ser baixado: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    progress("finalize", 96, "Finalizando componente HyperFrames");
    return {
      binaries: { node: nodeLocated },
      metadata: {
        runtime: "hyperframes",
        hyperframesVersion: HYPERFRAMES_VERSION,
        nodeVersion: HYPERFRAMES_NODE_VERSION,
        nodePath: nodeLocated,
        npmPath: npmCommand,
        cliPath,
        sdkEntry,
        playerEntry,
        gsapPath,
        gsapVersion: runtime.gsapVersion,
        chromePath: chromeLocated,
        chromeVersion: runtime.chromeVersion,
        chromeBinarySha256,
        chromeReportedVersion: chromeVersionCheck?.stdout?.trim().slice(0, 120) ?? null,
        registryDir,
        registryCommit: runtime.registryCommit,
        registryItems: registryFetched,
        packageVersions,
        packageLockSha256: lockSha256,
        packages: runtime.packages,
        note: "Runtime HyperFrames isolado (Node.js/Chromium/FFmpeg gerenciados). Render local com rede restrita por padrão, telemetria desabilitada e credenciais fora do ambiente de execução.",
        license: entry.license,
        licenseUrl: entry.licenseUrl ?? null,
      },
    };
  }

  async resolveHyperframes(): Promise<HyperframesRuntime | null> {
    const state = await this.getState("hyperframes");
    if (!state || state.status !== "installed") return null;
    const m = (state.metadata ?? {}) as Record<string, unknown>;
    const nodePath = typeof m.nodePath === "string" ? m.nodePath : "";
    const npmPath = typeof m.npmPath === "string" ? m.npmPath : "";
    const cliPath = typeof m.cliPath === "string" ? m.cliPath : "";
    const sdkEntry = typeof m.sdkEntry === "string" ? m.sdkEntry : "";
    const playerEntry = typeof m.playerEntry === "string" ? m.playerEntry : "";
    const gsapPath = typeof m.gsapPath === "string" ? m.gsapPath : "";
    const chromePath = typeof m.chromePath === "string" ? m.chromePath : "";
    const registryDir = typeof m.registryDir === "string" ? m.registryDir : "";
    for (const file of [nodePath, cliPath, sdkEntry, gsapPath, chromePath]) {
      if (!file || !(await isExecutableFile(file))) return null;
    }
    if (!(await isExecutableFile(playerEntry))) return null;
    return {
      nodePath,
      npmPath,
      cliPath,
      sdkEntry,
      playerEntry,
      gsapPath,
      chromePath,
      registryDir,
      installPath: state.installPath,
      version: state.version,
      sourceCommit: typeof m.registryCommit === "string" ? m.registryCommit : HYPERFRAMES_REGISTRY_COMMIT,
      packageVersions: (m.packageVersions && typeof m.packageVersions === "object" ? m.packageVersions : {}) as Record<string, string>,
    };
  }

  async resolveReaVideo(): Promise<{
    launcherPath: string;
    pythonPath: string;
    installPath: string;
    version: string;
    modelsDir: string;
    sourceCommit: string | null;
  } | null> {
    const state = await this.getState("reavideo");
    if (!state || state.status !== "installed") return null;
    const binaries = (state.metadata?.binaries ?? {}) as Record<string, string>;
    const launcherPath = binaries.reavideo;
    if (!launcherPath || !(await isExecutableFile(launcherPath))) return null;
    const pythonPath = process.platform === "win32"
      ? path.join(state.installPath, "venv", "Scripts", "python.exe")
      : path.join(state.installPath, "venv", "bin", "python");
    if (!(await isExecutableFile(pythonPath))) return null;
    return {
      launcherPath,
      pythonPath,
      installPath: state.installPath,
      version: state.version,
      modelsDir: path.join(state.installPath, "models"),
      sourceCommit: typeof state.metadata?.sourceCommit === "string" ? state.metadata.sourceCommit : null,
    };
  }

  async uninstallComponent(componentId: string): Promise<{ uninstalled: boolean; componentId: string; removedPath: string | null }> {
    const state = await this.getState(componentId);
    if (state?.installPath) {
      await rm(state.installPath, { recursive: true, force: true }).catch(() => undefined);
    }
    if (this.db) {
      try {
        await this.db.removeComponent(componentId);
        return { uninstalled: true, componentId, removedPath: state?.installPath ?? null };
      } catch (err) {
        this.logger?.warn?.(`Falha ao remover estado do componente ${componentId}: ${String(err)}`);
      }
    }
    this.memoryStates.delete(componentId);
    return { uninstalled: true, componentId, removedPath: state?.installPath ?? null };
  }

  private async installComfyUiRuntime(
    entry: ComponentCatalogEntry,
    runtime: ComponentComfyRuntime,
    stagingDir: string,
    tmpDir: string,
    fetchImpl: typeof fetch,
    signal?: AbortSignal,
  ): Promise<{ binaries: Record<string, string>; metadata: Record<string, unknown> }> {
    const comfy = runtime.comfy;
    const fs = await import("node:fs/promises");
    const toolsDir = path.join(stagingDir, "tools");
    await fs.mkdir(toolsDir, { recursive: true });
    const progress = (phase: InstallProgress["phase"], percent: number, message: string) => {
      void phase;
      void percent;
      void message;
    };
    progress("download", 5, "Baixando uv");
    const uvArchive = path.join(tmpDir, runtime.uv.name);
    await this.downloadUrl(fetchImpl, runtime.uv.url, uvArchive, { expectedSha256: runtime.uv.sha256, expectedSize: runtime.uv.size, signal });
    progress("extract", 12, "Extraindo uv");
    await extractArchiveBuffer(await fs.readFile(uvArchive), runtime.uv.name, toolsDir);
    const uvLocated = await walkForBinaries(toolsDir, ["uv"]);
    const uvBinary = uvLocated.uv;
    if (!uvBinary) throw new CreativeError("component_archive_invalid", "Binário uv não encontrado no pacote baixado.");
    if (process.platform !== "win32") await chmod(uvBinary, 0o755).catch(() => undefined);
    await fs.rm(uvArchive, { force: true }).catch(() => undefined);

    progress("download", 18, "Baixando ComfyUI (commit fixo)");
    const comfyArchive = path.join(tmpDir, "comfyui.zip");
    await this.downloadUrl(fetchImpl, comfy.url, comfyArchive, { expectedSha256: comfy.sha256, expectedSize: comfy.size, signal });
    progress("extract", 25, "Extraindo ComfyUI");
    const extractDir = path.join(stagingDir, "comfyui-extract");
    await fs.mkdir(extractDir, { recursive: true });
    await extractArchiveBuffer(await fs.readFile(comfyArchive), "comfyui.zip", extractDir);
    await fs.rm(comfyArchive, { force: true }).catch(() => undefined);
    const findMain = async (dir: string, depth = 0): Promise<string | null> => {
      if (depth > 3) return null;
      if (await fs.stat(path.join(dir, "main.py")).then((s) => s.isFile()).catch(() => false)) return dir;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const child of entries) {
        if (!child.isDirectory()) continue;
        const found = await findMain(path.join(dir, child.name), depth + 1);
        if (found) return found;
      }
      return null;
    };
    const comfyRoot = await findMain(extractDir);
    if (!comfyRoot) throw new CreativeError("component_archive_invalid", "main.py do ComfyUI não encontrado no arquivo baixado.");
    const comfyDest = path.join(stagingDir, "ComfyUI");
    await fs.rename(comfyRoot, comfyDest).catch(async () => {
      await fs.cp(comfyRoot, comfyDest, { recursive: true });
    });
    await fs.rm(extractDir, { recursive: true, force: true }).catch(() => undefined);

    const uvEnv = {
      UV_CACHE_DIR: path.join(tmpDir, "uv-cache"),
      UV_PYTHON_INSTALL_DIR: path.join(stagingDir, "python"),
      UV_PYTHON_DOWNLOADS: "automatic",
      UV_NO_CONFIG: "1",
      UV_LINK_MODE: "copy",
    };
    const venvDir = path.join(stagingDir, "venv");
    progress("extract", 32, "Criando ambiente Python gerenciado");
    const venvResult = await runProcess(uvBinary, ["venv", venvDir, "--python", runtime.pythonVersion ?? "3.12"], {
      cwd: stagingDir,
      env: uvEnv,
      timeoutMs: 10 * 60_000,
      signal,
      maxOutputBytes: 256 * 1024,
    });
    if (venvResult.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao criar ambiente Python do ComfyUI: ${(venvResult.stderr || venvResult.stdout).slice(-400)}`);
    }
    const pythonBinary = process.platform === "win32"
      ? path.join(venvDir, "Scripts", "python.exe")
      : path.join(venvDir, "bin", "python");
    if (!(await stat(pythonBinary).then((s) => s.isFile()).catch(() => false))) {
      throw new CreativeError("component_install_failed", "Python do ambiente virtual não foi criado pelo uv.");
    }
    progress("extract", 40, "Instalando dependências Python do ComfyUI (torch etc.)");
    const requirements = path.join(comfyDest, "requirements.txt");
    const installResult = await runProcess(
      uvBinary,
      ["pip", "install", "--python", pythonBinary, "--index-strategy", "unsafe-best-match", "--extra-index-url", "https://download.pytorch.org/whl/cpu", "-r", requirements],
      {
        cwd: comfyDest,
        env: uvEnv,
        timeoutMs: 35 * 60_000,
        signal,
        maxOutputBytes: 512 * 1024,
      },
    );
    if (installResult.exitCode !== 0) {
      throw new CreativeError("component_install_failed", `Falha ao instalar dependências do ComfyUI: ${(installResult.stderr || installResult.stdout).slice(-500)}`);
    }
    const launcher = path.join(stagingDir, process.platform === "win32" ? "start-comfyui.bat" : "start-comfyui.sh");
    if (process.platform === "win32") {
      await fs.writeFile(
        launcher,
        `@echo off\r\ncd /d "%~dp0ComfyUI"\r\n"%~dp0venv\\Scripts\\python.exe" main.py --listen 127.0.0.1 --port %COMFYUI_PORT% %*\r\n`,
        "utf8",
      );
    } else {
      await fs.writeFile(
        launcher,
        `#!/bin/sh\ncd "$(dirname "$0")/ComfyUI" || exit 1\nexec "$(dirname "$0")/venv/bin/python" main.py --listen 127.0.0.1 --port "\${COMFYUI_PORT:-8188}" "$@"\n`,
        "utf8",
      );
      await chmod(launcher, 0o755).catch(() => undefined);
    }
    void entry;
    return {
      binaries: { comfyui: launcher },
      metadata: {
        runtime: "comfyui",
        comfyCommit: comfy.commit,
        pythonVersion: runtime.pythonVersion ?? "3.12",
        launcher,
        note: "Runtime ComfyUI local sem Python/Node/Docker manuais. Modelos/checkpoints devem ser baixados pelo usuário respeitando licenças.",
      },
    };
  }

  async resolveManagedComfyUi(): Promise<{ launcherPath: string; installPath: string; version: string } | null> {
    const state = await this.getState("comfyui");
    if (!state || state.status !== "installed") return null;
    const binaries = (state.metadata?.binaries ?? {}) as Record<string, string>;
    const launcher = binaries.comfyui;
    if (!launcher || !(await isExecutableFile(launcher))) return null;
    return { launcherPath: launcher, installPath: state.installPath, version: state.version };
  }

  private async extractDmg(archivePath: string, destDir: string, signal?: AbortSignal): Promise<void> {
    if (process.platform !== "darwin") {
      throw new CreativeError("component_extract_failed", "Arquivos .dmg só podem ser extraídos no macOS.");
    }
    const mountPoint = path.join(path.dirname(archivePath), `mnt-${process.pid}-${Date.now()}`);
    await mkdir(mountPoint, { recursive: true });
    const attach = await runProcess("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", mountPoint, archivePath], {
      timeoutMs: 120_000,
      signal,
      cwd: path.dirname(archivePath),
    });
    if (attach.exitCode !== 0) {
      await rm(mountPoint, { recursive: true, force: true }).catch(() => undefined);
      throw new CreativeError("component_extract_failed", `Falha ao montar DMG: ${attach.stderr.trim().slice(-400)}`);
    }
    try {
      const entries = await readdir(mountPoint);
      for (const entry of entries) {
        if (!entry.toLowerCase().endsWith(".app")) continue;
        const { cp } = await import("node:fs/promises");
        await cp(path.join(mountPoint, entry), path.join(destDir, entry), { recursive: true, verbatimSymlinks: true });
      }
    } finally {
      await runProcess("hdiutil", ["detach", mountPoint, "-quiet"], { timeoutMs: 60_000, cwd: path.dirname(archivePath) }).catch(() => undefined);
      await rm(mountPoint, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private assertUrlAllowed(rawUrl: string): URL {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new CreativeError("invalid_download_url", `URL de download inválida: ${rawUrl}`);
    }
    const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1";
    if (url.protocol === "https:") return url;
    if (url.protocol === "http:" && loopback && this.allowLoopbackHttp) return url;
    throw new CreativeError(
      "insecure_download_url",
      "Downloads de componentes exigem HTTPS.",
      { host: url.hostname },
    );
  }

  private async downloadUrl(
    fetchImpl: typeof fetch,
    rawUrl: string,
    destPath: string,
    options: {
      expectedSha256: string | null;
      expectedSize?: number;
      signal?: AbortSignal;
      onProgress?: (bytesDownloaded: number) => void;
    },
  ): Promise<{ bytes: number; sha256: string }> {
    const url = this.assertUrlAllowed(rawUrl);
    await mkdir(path.dirname(destPath), { recursive: true });
    const response = await fetchImpl(url.toString(), {
      signal: options.signal,
      redirect: "follow",
      headers: { "user-agent": "SquadIA-Creative-Engine/0.1" },
    });
    if (!response.ok) {
      throw new CreativeError(
        "component_download_failed",
        `Download de componente falhou (HTTP ${response.status}).`,
        { url: url.toString(), status: response.status },
      );
    }
    const maxBytes = (options.expectedSize ?? 300_000_000) + 10 * 1024 * 1024;
    const hash = createHash("sha256");
    let bytes = 0;
    const writer = createWriteStream(destPath);
    const body = response.body;
    if (!body) {
      const arrayBuffer = Buffer.from(await response.arrayBuffer());
      writer.write(arrayBuffer);
      writer.end();
      hash.update(arrayBuffer);
      bytes = arrayBuffer.length;
    } else {
      const nodeStream = Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]);
      try {
        for await (const chunk of nodeStream) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bytes += buf.length;
          if (bytes > maxBytes) {
            nodeStream.destroy();
            throw new CreativeError("component_download_too_large", "Download excedeu o tamanho máximo permitido");
          }
          hash.update(buf);
          if (!writer.write(buf)) {
            await new Promise<void>((resolve) => writer.once("drain", resolve));
          }
          options.onProgress?.(bytes);
        }
      } finally {
        writer.end();
        await new Promise<void>((resolve, reject) => {
          writer.once("finish", resolve);
          writer.once("error", reject);
        });
      }
    }
    const sha256 = hash.digest("hex");
    if (options.expectedSize !== undefined && bytes !== options.expectedSize) {
      await rm(destPath, { force: true }).catch(() => undefined);
      throw new CreativeError(
        "integrity_check_failed",
        `Tamanho do download não confere: esperado ${options.expectedSize} bytes, recebido ${bytes}.`,
        { expectedSize: options.expectedSize, received: bytes },
      );
    }
    if (options.expectedSha256 && sha256 !== options.expectedSha256.toLowerCase()) {
      await rm(destPath, { force: true }).catch(() => undefined);
      throw new CreativeError(
        "integrity_check_failed",
        "SHA-256 do componente baixado não confere com o catálogo. Download descartado.",
        { expectedSha256: options.expectedSha256, received: sha256 },
      );
    }
    return { bytes, sha256 };
  }
}

/** Run `<binary> -version` / `--version` with a short timeout to report tool versions. */
export async function probeBinaryVersion(binaryPath: string, args: string[] = ["-version"]): Promise<string | null> {
  try {
    const result = await runProcess(binaryPath, args, { timeoutMs: 5000, maxOutputBytes: 16 * 1024 });
    const text = `${result.stdout}\n${result.stderr}`.trim();
    const first = text.split(/\r?\n/).find((line) => line.trim().length > 0);
    return first ? first.trim().slice(0, 160) : null;
  } catch {
    return null;
  }
}

export function streamToFile(target: string, source: Readable): Promise<void> {
  return pipeline(source, createWriteStream(target));
}

export { open as openFileHandle };
