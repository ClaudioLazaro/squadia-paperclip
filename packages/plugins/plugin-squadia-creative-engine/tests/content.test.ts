import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { COMPOSER_FIXTURE } from "./fixtures.js";
import { AGENT_ID, COMPANY_ID, ISSUE_ID, RUN_ID, createTestEngine, runCtx } from "./helpers.js";

describe("creative engine content production", () => {
  it("sets and returns a per-company brand kit with palette validation", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const defaults = await engine.brandGet(COMPANY_ID);
      // Client-safe neutral fallback: never applies SquadIA's own aesthetic to clients.
      expect((defaults.brand as Record<string, unknown>).name).toBe("Sua Marca");
      expect((defaults.brand as Record<string, unknown>).name).not.toBe("SquadIA");
      const saved = await engine.brandSet(COMPANY_ID, {
        name: "Clínica Sorriso",
        language: "pt-BR",
        palette: { primary: "#008080", secondary: "#33C4C4", accent: "#FFAA00", background: "#06141B", text: "#FFFFFF", muted: "#B8C7CC" },
        fonts: { heading: "Inter", body: "Inter" },
        guidelines: "Tom acolhedor e profissional.",
      });
      const brand = saved.brand as Record<string, unknown>;
      expect(brand.name).toBe("Clínica Sorriso");
      expect((brand.palette as Record<string, string>).primary).toBe("#008080");
      await expect(engine.brandSet(COMPANY_ID, { palette: { primary: "not-a-color" } })).rejects.toThrow(/Cor inválida/);
    } finally {
      await cleanup();
    }
  });

  it("generates a local branded image, attaches it to the issue and validates it", async () => {
    const { engine, host, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.generateImage(
        {
          title: "Seu sorriso novo começa aqui",
          subtitle: "Avaliação gratuita esta semana",
          cta: "Agende agora",
          eyebrow: "Odontologia estética",
          template: "ad-square",
          format: "png",
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifactId = (result.artifact as Record<string, unknown>).id as string;
      const artifact = await db.getArtifact(artifactId);
      expect(artifact).not.toBeNull();
      expect(artifact!.issueId).toBe(ISSUE_ID);
      expect(artifact!.attachmentId).toBeTruthy();
      expect(artifact!.workProductId).toBeTruthy();
      expect(host.uploads.size).toBe(1);
      const uploaded = host.uploads.get(artifact!.attachmentId!)!;
      expect(uploaded.input.createdByRunId).toBe(RUN_ID);
      expect(uploaded.input.issueId).toBe(ISSUE_ID);
      const meta = await sharp(await readFile(artifact!.filePath)).metadata();
      expect(meta.width).toBe(1080);
      expect(meta.height).toBe(1080);
      expect(meta.format).toBe("png");

      const validation = await engine.validateArtifactTool(
        {
          source: { artifactId },
          expected: { width: 1080, height: 1080, format: "png", aspectRatio: 1, brandRequired: true },
        },
        runCtx(),
      );
      expect(validation.kind).toBe("image");
      const checks = validation.checks as Array<{ id: string; status: string }>;
      expect(checks.find((c) => c.id === "image_dimensions")?.status).toBe("pass");
      expect(checks.find((c) => c.id === "not_blank")?.status).toBe("pass");
      expect(checks.find((c) => c.id === "brand_color_presence")?.status).toBe("pass");
      expect(validation.passed).toBe(true);
      const updated = await db.getArtifact(artifactId);
      expect((updated!.metadata.validation as Record<string, unknown>).passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("generates SVG and story sizes from templates and increments artifact versions", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const svgResult = await engine.generateImage(
        { title: "Promoção", subtitle: "50% off", template: "ad-story", format: "svg", filename: "promo" },
        runCtx(),
      );
      const svgArtifact = await engine.db.getArtifact(((svgResult.artifact as Record<string, unknown>).id as string));
      expect(svgArtifact!.contentType).toBe("image/svg+xml");
      const text = await readFile(svgArtifact!.filePath, "utf8");
      expect(text).toContain("<svg");
      expect(text).toContain("50% off");
      expect(text).toContain('width="1080"');
      expect(text).toContain('height="1920"');

      const second = await engine.generateImage(
        { title: "Promoção atualizada", template: "ad-story", format: "png", filename: "promo" },
        runCtx(),
      );
      const secondArtifact = await engine.db.getArtifact(((second.artifact as Record<string, unknown>).id as string));
      expect(secondArtifact!.version).toBe(2);
      expect(secondArtifact!.slug).toBe("promo");
    } finally {
      await cleanup();
    }
  });

  it("edits an attached image (crop, resize, overlay, compression) and delivers a new artifact", async () => {
    const { engine, host, db, cleanup } = await createTestEngine();
    try {
      const generated = await engine.generateImage({ title: "Base", template: "ad-square" }, runCtx());
      const attachmentId = (generated.artifact as Record<string, unknown>).attachmentId as string;
      expect(host.uploads.has(attachmentId)).toBe(true);
      const edited = await engine.editImageTool(
        {
          source: { attachmentId },
          operations: {
            resize: { width: 600, height: 600, fit: "cover" },
            grayscale: false,
            layers: [
              { type: "text", text: "Oferta limitada", x: "center", y: "bottom", offsetY: 60, fontSize: 42, color: "#FFFFFF", background: "#0B101C", opacity: 0.85 },
            ],
            format: "jpeg",
            quality: 82,
            maxBytes: 60_000,
          },
          filename: "offer-edit",
        },
        runCtx(),
      );
      expect(edited.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((edited.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("image/jpeg");
      const meta = await sharp(await readFile(artifact!.filePath)).metadata();
      expect(meta.width).toBe(600);
      expect(meta.height).toBe(600);
      expect(artifact!.byteSize).toBeLessThanOrEqual(60_000);
      expect(artifact!.attachmentId).toBeTruthy();
    } finally {
      await cleanup();
    }
  });

  it("generates a carousel with slides, PDF and validates page count", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.generateCarousel(
        {
          slides: [
            { title: "3 erros no seu anúncio", subtitle: "Deslize para ver", eyebrow: "Carrossel" },
            { title: "Erro 1: promessa vaga", subtitle: "Sem número, sem resultado" },
            { title: "Próximo passo", cta: "Fale com a SquadIA" },
          ],
          template: "carousel-instagram",
          exportPdf: true,
          filenamePrefix: "erros-anuncio",
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifacts = result.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBe(4);
      const pdf = artifacts.find((a) => a.contentType === "application/pdf")!;
      const validation = await engine.validateArtifactTool(
        { source: { artifactId: pdf.id }, expected: { pages: 3 } },
        runCtx(),
      );
      expect(validation.kind).toBe("pdf");
      expect(validation.passed).toBe(true);
      const slideArtifacts = artifacts.filter((a) => a.contentType === "image/png");
      expect(slideArtifacts.length).toBe(3);
      const meta = await sharp(await readFile(((await db.getArtifact(slideArtifacts[0]!.id as string))!).filePath)).metadata();
      expect(meta.width).toBe(1080);
      expect(meta.height).toBe(1350);
    } finally {
      await cleanup();
    }
  });

  it("creates markdown/html/pdf/docx documents with real files and validates them", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.createDocumentTool(
        {
          title: "Proposta — Projeto de Crescimento",
          subtitle: "Clínica Sorriso",
          author: "SquadIA",
          language: "pt-BR",
          kind: "proposal",
          formats: ["md", "html", "pdf", "docx"],
          sections: [
            { heading: "Contexto", body: "A clínica precisa aumentar agendamentos qualificados com previsibilidade." },
            { heading: "Escopo", bullets: ["Campanhas Meta Ads", "Criativos semanais", "Relatórios mensais"] },
            { heading: "Investimento", table: { headers: ["Item", "Mensal"], rows: [["Gestão", "R$ 2.000"], ["Mídia sugerida", "R$ 3.000"]] } },
            { heading: "Próximos passos", numbered: ["Aprovar proposta", "Kickoff em 7 dias"], callout: "Início em até 5 dias úteis após aprovação." },
          ],
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifacts = result.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBe(4);
      const byType = new Map(artifacts.map((a) => [a.contentType as string, a]));
      const pdf = await db.getArtifact(byType.get("application/pdf")!.id as string);
      const docx = await db.getArtifact(byType.get("application/vnd.openxmlformats-officedocument.wordprocessingml.document")!.id as string);
      const md = await db.getArtifact(byType.get("text/markdown")!.id as string);
      const html = await db.getArtifact(byType.get("text/html")!.id as string);
      const pdfBytes = await readFile(pdf!.filePath);
      expect(pdfBytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      const docxNames = Object.keys(unzipSync(new Uint8Array(await readFile(docx!.filePath))));
      expect(docxNames).toContain("word/document.xml");
      expect(await readFile(md!.filePath, "utf8")).toContain("# Proposta — Projeto de Crescimento");
      expect(await readFile(html!.filePath, "utf8")).toContain("Campanhas Meta Ads");

      const pdfValidation = await engine.validateArtifactTool({ source: { artifactId: pdf!.id } }, runCtx());
      expect(pdfValidation.passed).toBe(true);
      const docxValidation = await engine.validateArtifactTool({ source: { artifactId: docx!.id } }, runCtx());
      expect(docxValidation.passed).toBe(true);
      const mdValidation = await engine.validateArtifactTool(
        { source: { artifactId: md!.id }, expected: { language: "pt-BR" } },
        runCtx(),
      );
      expect(mdValidation.passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("creates presentations with pptx, pdf and png previews and validates slide count", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.createPresentationTool(
        {
          title: "Pitch SquadIA",
          subtitle: "Crescimento com inteligência operacional",
          author: "SquadIA",
          formats: ["pptx", "pdf", "png"],
          slides: [
            { title: "O problema", bullets: ["Campanhas sem consistência", "Criativos lentos", "Sem acompanhamento"] },
            { quote: "A equipe de IA que faz sua agência crescer.", author: "SquadIA" },
            { title: "Próximos passos", bullets: ["Diagnóstico gratuito", "Plano em 7 dias"] },
          ],
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifacts = result.artifacts as Array<Record<string, unknown>>;
      const pptx = artifacts.find((a) => String(a.contentType).includes("presentationml"))!;
      const pdf = artifacts.find((a) => a.contentType === "application/pdf")!;
      const pngs = artifacts.filter((a) => a.contentType === "image/png");
      expect(pptx).toBeTruthy();
      expect(pdf).toBeTruthy();
      expect(pngs.length).toBe(4);
      const pptxArtifact = await db.getArtifact(pptx.id as string);
      const names = Object.keys(unzipSync(new Uint8Array(await readFile(pptxArtifact!.filePath))));
      const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      expect(slides.length).toBe(4);
      const validation = await engine.validateArtifactTool({ source: { artifactId: pptx.id as string } }, runCtx());
      expect(validation.passed).toBe(true);
      expect((validation.metadata as Record<string, unknown>).slideCount).toBe(4);
    } finally {
      await cleanup();
    }
  });

  it("generates subtitles from a script and rejects invalid timing", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const result = await engine.generateSubtitlesTool(
        { script: "Você sabia que a maioria dos anúncios falha por falta de clareza? Nesta semana vamos mostrar o passo a passo para corrigir isso.", durationSeconds: 12, formats: ["srt", "vtt"] },
        runCtx(),
      );
      expect(result.cueCount as number).toBeGreaterThan(0);
      const artifacts = result.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBe(2);
      await expect(
        engine.generateSubtitlesTool({ cues: [{ start: 0, end: 5, text: "a" }, { start: 4, end: 8, text: "b" }] }, runCtx()),
      ).rejects.toThrow(/sobrepostos/);
    } finally {
      await cleanup();
    }
  });

  it("registers an existing file, requests approval and lists artifacts", async () => {
    const { engine, host, db, cleanup } = await createTestEngine();
    try {
      const bytes = Buffer.from("# Briefing\n\nDocumento de teste da SquadIA.\n", "utf8");
      const registered = await engine.registerArtifactTool(
        {
          source: { dataBase64: bytes.toString("base64"), filename: "briefing.md" },
          metadata: { origem: "teste" },
        },
        runCtx(),
      );
      const artifactId = (registered.artifact as Record<string, unknown>).id as string;
      expect((registered.artifact as Record<string, unknown>).attachmentId).toBeTruthy();
      expect(host.uploads.size).toBe(1);

      const approval = await engine.requestApprovalTool(
        { prompt: "Aprovar o briefing para iniciar a produção?", artifactIds: [artifactId] },
        runCtx(),
      );
      expect(approval.status).toBe("pending");
      expect(host.confirmations.length).toBe(1);
      const interaction = host.confirmations[0]!.interaction as { payload: { prompt: string; detailsMarkdown: string } };
      expect(interaction.payload.prompt).toContain("Aprovar o briefing");
      expect(interaction.payload.detailsMarkdown).toContain("briefing.md");
      const updated = await db.getArtifact(artifactId);
      expect(updated!.reviewState).toBe("pending_approval");

      const listed = await engine.listArtifacts(COMPANY_ID, { issueId: ISSUE_ID }, runCtx());
      expect((listed.artifacts as Array<Record<string, unknown>>).length).toBe(1);
    } finally {
      await cleanup();
    }
  });

  it("re-registering an existing artifact onto an issue attaches it without duplicating", async () => {
    const { engine, host, db, cleanup } = await createTestEngine();
    try {
      // Unknown run id resolves to no issue, so the artifact is stored without attachment.
      const noIssueCtx = { companyId: COMPANY_ID, agentId: AGENT_ID, runId: "99999999-9999-4999-8999-999999999999" };
      const detached = await engine.generateImage({ title: "Sem issue", template: "ad-square" }, noIssueCtx);
      const detachedArtifactId = (detached.artifact as Record<string, unknown>).id as string;
      const detachedRow = await db.getArtifact(detachedArtifactId);
      expect(detachedRow!.attachmentId).toBeNull();
      expect((detached.artifact as Record<string, unknown>).attachmentStatus).toBe("skipped_no_issue");

      const attached = await engine.registerArtifactTool(
        { artifactId: detachedArtifactId, issueId: ISSUE_ID },
        { companyId: COMPANY_ID, agentId: AGENT_ID, runId: RUN_ID },
      );
      const artifact = attached.artifact as Record<string, unknown>;
      expect(artifact.attachmentId).toBeTruthy();
      expect((artifact.attached as boolean) === true || (artifact.attachmentStatus as string) === "attached").toBe(true);
      const row = await db.getArtifact(detachedArtifactId);
      expect(row!.issueId).toBe(ISSUE_ID);
      expect(row!.attachmentId).toBeTruthy();
      expect(host.uploads.size).toBeGreaterThanOrEqual(1);
    } finally {
      await cleanup();
    }
  });

  it("fails validation on blank images and placeholder documents", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const blank = await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
      const report = await engine.validateArtifactTool(
        { source: { dataBase64: blank.toString("base64"), filename: "blank.png" }, expected: { width: 400, height: 400 } },
        runCtx(),
      );
      expect(report.passed).toBe(false);
      const checks = report.checks as Array<{ id: string; status: string }>;
      expect(checks.find((c) => c.id === "not_blank")?.status).toBe("fail");

      const placeholder = await engine.validateArtifactTool(
        { source: { dataBase64: Buffer.from("# Doc\n\nLorem ipsum {{nome}} TODO\n").toString("base64"), filename: "draft.md" } },
        runCtx(),
      );
      const pchecks = placeholder.checks as Array<{ id: string; status: string }>;
      expect(pchecks.find((c) => c.id === "placeholders")?.status).toBe("warn");
    } finally {
      await cleanup();
    }
  });

  it("uses fixture content exported for tests", () => {
    expect(COMPOSER_FIXTURE.title).toBe("SquadIA");
  });
});
