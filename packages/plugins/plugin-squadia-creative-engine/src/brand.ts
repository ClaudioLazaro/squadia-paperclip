import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { CreativeError } from "./errors.js";
import { newId, nowIso, safeSegment, sanitizeFilename, type DataLayout } from "./paths.js";
import { normalizeHexColor, renderSvgToPng, sanitizeSvgMarkup } from "./svg.js";
import type { BrandFonts, BrandKit, BrandLogo, BrandPalette, CreativeDb } from "./types.js";

/**
 * Neutral fallback palette used only before a company configures its own brand
 * kit. Client materials must not inherit SquadIA's own visual identity: the
 * Art Direction Engine derives a segment-specific palette until creative_brand_set
 * stores the client's palette, fonts and logos.
 */
export const DEFAULT_BRAND_PALETTE: BrandPalette = {
  primary: "#263238",
  secondary: "#78909C",
  accent: "#C8553D",
  background: "#F7F5F0",
  surface: "#FFFFFF",
  text: "#182026",
  muted: "#5F6B73",
};
/** @deprecated Kept for compatibility with legacy SquadIA-branded fixtures. */
export const DEFAULT_SQUADIA_PALETTE: BrandPalette = {
  primary: "#5C94F2",
  secondary: "#59E4EA",
  accent: "#A36AF1",
  background: "#0B101C",
  surface: "#141D2D",
  text: "#F4F7FC",
  muted: "#A9B6CA",
  gradient: ["#59E4EA", "#5C94F2", "#A36AF1"],
};

export const DEFAULT_BRAND_FONTS: BrandFonts = {
  heading: "Inter",
  body: "Inter",
};

export function defaultBrandKit(companyId: string): BrandKit {
  const now = nowIso();
  return {
    id: `default:${companyId}`,
    companyId,
    name: "Sua Marca",
    language: "pt-BR",
    palette: { ...DEFAULT_BRAND_PALETTE },
    fonts: { ...DEFAULT_BRAND_FONTS },
    logos: [],
    guidelines: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function getBrandKit(db: CreativeDb, companyId: string): Promise<BrandKit> {
  const stored = await db.getBrandKit(companyId);
  if (!stored) return defaultBrandKit(companyId);
  return {
    ...defaultBrandKit(companyId),
    ...stored,
    palette: { ...DEFAULT_BRAND_PALETTE, ...stored.palette },
    fonts: { ...DEFAULT_BRAND_FONTS, ...stored.fonts },
    logos: Array.isArray(stored.logos) ? stored.logos : [],
  };
}

function validatePalette(input: unknown, base: BrandPalette): BrandPalette {
  if (input === undefined || input === null) return base;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new CreativeError("invalid_brand_palette", "palette deve ser um objeto de cores hex");
  }
  const record = input as Record<string, unknown>;
  const palette: BrandPalette = { ...base };
  for (const key of ["primary", "secondary", "accent", "background", "surface", "text", "muted"] as const) {
    if (record[key] === undefined) continue;
    const color = normalizeHexColor(record[key]);
    if (!color) {
      throw new CreativeError("invalid_brand_color", `Cor inválida em palette.${key}: use hexadecimal #RRGGBB`);
    }
    palette[key] = color;
  }
  if (record.gradient !== undefined) {
    if (!Array.isArray(record.gradient) || record.gradient.length < 2 || record.gradient.length > 6) {
      throw new CreativeError("invalid_brand_palette", "palette.gradient deve ser um array de 2 a 6 cores hex");
    }
    palette.gradient = record.gradient.map((entry, index) => {
      const color = normalizeHexColor(entry);
      if (!color) {
        throw new CreativeError("invalid_brand_color", `Cor inválida em palette.gradient[${index}]`);
      }
      return color;
    });
  }
  if (!palette.gradient || palette.gradient.length < 2) {
    palette.gradient = [...base.gradient ?? [palette.secondary, palette.primary, palette.accent]];
  }
  return palette;
}

function validateFonts(input: unknown, base: BrandFonts): BrandFonts {
  if (input === undefined || input === null) return base;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new CreativeError("invalid_brand_fonts", "fonts deve ser um objeto {heading, body}");
  }
  const record = input as Record<string, unknown>;
  const clean = (value: unknown, fallback: string): string => {
    if (value === undefined) return fallback;
    const text = String(value).trim();
    if (!text || text.length > 80) {
      throw new CreativeError("invalid_brand_fonts", "Fonte inválida: informe um nome de fonte com até 80 caracteres");
    }
    return text;
  };
  return {
    heading: clean(record.heading, base.heading),
    body: clean(record.body, base.body),
  };
}

interface LogoInput {
  role?: string;
  filePath?: string;
  base64?: string;
  filename?: string;
}

const LOGO_ROLES = new Set(["primary", "symbol", "monochrome", "light", "dark"]);

async function decodeLogo(
  logo: LogoInput,
  layout: DataLayout,
  companyId: string,
): Promise<BrandLogo> {
  const role = String(logo.role ?? "primary").toLowerCase();
  if (!LOGO_ROLES.has(role)) {
    throw new CreativeError("invalid_logo_role", `role de logo inválido; use: ${[...LOGO_ROLES].join(", ")}`);
  }
  let bytes: Buffer;
  let filename = logo.filename ? sanitizeFilename(logo.filename) : `logo-${role}.png`;
  if (typeof logo.filePath === "string" && logo.filePath.trim()) {
    const resolved = path.resolve(logo.filePath.trim());
    // Brand logos may come from the bundle/assets directory configured by the user.
    const allowedRoots = [layout.root, process.env.SQUADIA_CREATIVE_BRAND_ASSETS_DIR].filter(Boolean) as string[];
    const allowed = allowedRoots.some((root) => {
      const rel = path.relative(path.resolve(root), resolved);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    });
    if (!allowed) {
      throw new CreativeError(
        "path_not_allowed",
        "Arquivos de logo devem estar no diretório de dados do Creative Engine ou em SQUADIA_CREATIVE_BRAND_ASSETS_DIR; use base64 para enviar o arquivo.",
      );
    }
    bytes = await readFile(resolved).catch(() => {
      throw new CreativeError("file_not_found", `Logo não encontrado: ${resolved}`);
    });
    filename = sanitizeFilename(path.basename(resolved));
  } else if (typeof logo.base64 === "string" && logo.base64.trim()) {
    const raw = logo.base64.trim();
    const dataUri = /^data:([^;]+);base64,(.*)$/s.exec(raw);
    const b64 = dataUri ? dataUri[2]! : raw;
    if (dataUri && logo.filename === undefined && dataUri[1]) {
      const ext = dataUri[1] === "image/svg+xml" ? ".svg" : dataUri[1] === "image/png" ? ".png" : dataUri[1] === "image/jpeg" ? ".jpg" : ".webp";
      filename = `logo-${role}${ext}`;
    }
    bytes = Buffer.from(b64, "base64");
  } else {
    throw new CreativeError("invalid_logo", "Cada logo deve informar filePath ou base64");
  }
  if (bytes.length <= 0 || bytes.length > 5 * 1024 * 1024) {
    throw new CreativeError("invalid_logo_size", "Logo deve ter entre 1 byte e 5 MB");
  }
  const ext = path.extname(filename).toLowerCase();
  const isSvg = ext === ".svg" || bytes.subarray(0, 512).toString("utf8").trimStart().startsWith("<svg");
  let contentType: string;
  let outputBytes = bytes;
  let outputFilename = filename;
  let width: number | null = null;
  let height: number | null = null;
  if (isSvg) {
    const svg = sanitizeSvgMarkup(bytes.toString("utf8"));
    outputBytes = renderSvgToPng(svg, { width: 512 });
    outputFilename = `${path.basename(filename, ext)}.png`;
    contentType = "image/png";
    const meta = await sharp(outputBytes).metadata();
    width = meta.width ?? null;
    height = meta.height ?? null;
  } else {
    try {
      const meta = await sharp(bytes).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
      const format = meta.format;
      if (format === "png") contentType = "image/png";
      else if (format === "jpeg") contentType = "image/jpeg";
      else if (format === "webp") contentType = "image/webp";
      else {
        outputBytes = await sharp(bytes).png().toBuffer();
        contentType = "image/png";
        outputFilename = `${path.basename(filename, ext)}.png`;
      }
    } catch {
      throw new CreativeError("invalid_logo", "Arquivo de logo não é uma imagem suportada");
    }
  }
  const dir = path.join(layout.brands, safeSegment(companyId, "company"));
  await mkdir(dir, { recursive: true });
  const id = newId();
  const targetName = `${role}-${id.slice(0, 8)}-${safeSegment(path.basename(outputFilename, path.extname(outputFilename)), "logo")}${path.extname(outputFilename) || ".png"}`;
  const target = path.join(dir, targetName);
  await writeFile(target, outputBytes);
  return {
    id,
    role: role as BrandLogo["role"],
    filename: path.basename(outputFilename),
    filePath: target,
    contentType,
    width,
    height,
  };
}

export async function setBrandKit(
  db: CreativeDb,
  layout: DataLayout,
  companyId: string,
  input: Record<string, unknown>,
): Promise<BrandKit> {
  const current = await getBrandKit(db, companyId);
  const name = input.name !== undefined ? String(input.name).trim() : current.name;
  if (!name || name.length > 120) {
    throw new CreativeError("invalid_brand_name", "name deve ter até 120 caracteres");
  }
  const language = input.language !== undefined
    ? String(input.language).trim().slice(0, 16) || current.language
    : current.language;
  const palette = validatePalette(input.palette, current.palette);
  const fonts = validateFonts(input.fonts, current.fonts);
  const guidelines = input.guidelines !== undefined
    ? input.guidelines === null ? null : String(input.guidelines).slice(0, 20_000)
    : current.guidelines;
  let logos = current.logos;
  const logoInputs = Array.isArray(input.logos) ? input.logos as LogoInput[] : [];
  const singleLogo = typeof input.logoBase64 === "string" || typeof input.logoFilePath === "string"
    ? [{ role: typeof input.logoRole === "string" ? input.logoRole : "primary", base64: input.logoBase64 as string | undefined, filePath: input.logoFilePath as string | undefined }]
    : [];
  const allLogoInputs = [...logoInputs, ...singleLogo].slice(0, 12);
  if (input.replaceLogos === true) logos = [];
  if (allLogoInputs.length > 0) {
    const next = [...logos];
    for (const logoInput of allLogoInputs) {
      if (!logoInput || typeof logoInput !== "object") continue;
      const decoded = await decodeLogo(logoInput, layout, companyId);
      const existingIndex = next.findIndex((entry) => entry.role === decoded.role);
      if (existingIndex >= 0) next[existingIndex] = decoded;
      else next.push(decoded);
    }
    logos = next;
  }
  const now = nowIso();
  const brand: BrandKit = {
    id: current.id.startsWith("default:") ? newId() : current.id,
    companyId,
    name,
    language,
    palette,
    fonts,
    logos,
    guidelines,
    createdAt: current.id.startsWith("default:") ? now : current.createdAt,
    updatedAt: now,
  };
  await db.upsertBrandKit(brand);
  return brand;
}
