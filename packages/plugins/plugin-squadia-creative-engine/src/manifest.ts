import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";
import { PLUGIN_ID, PLUGIN_VERSION, TOOLS } from "./constants.js";

const sourceSchema = {
  type: "object",
  description: "Origem do arquivo: attachmentId (anexo da issue), artifactId (artefato Creative Engine), filePath (permitido) ou dataBase64.",
  properties: {
    attachmentId: { type: "string" },
    artifactId: { type: "string" },
    filePath: { type: "string" },
    dataBase64: { type: "string" },
    filename: { type: "string" },
  },
};

const commonOutputProps = {
  issueId: { type: "string", description: "Issue de destino dos artefatos. Se omitido, resolve pela run atual." },
  filename: { type: "string", description: "Nome do arquivo de saída." },
  waitMs: { type: "number", description: "Tempo máximo (ms) para aguardar o job nesta chamada. Se expirar, retorna jobId para creative_job_wait." },
};

const manifest: PaperclipPluginManifestV1 = {
  id: PLUGIN_ID,
  apiVersion: 1,
  version: PLUGIN_VERSION,
  displayName: "SquadIA Creative Engine",
  description:
    "Creative Studio & Advanced Media Engine: estúdio em camadas (Skia/Konva) com keyframes, máscaras, transições, vetores, tipografia e OTIO; biblioteca de ativos versionada com proveniência/licenças; gateway multimodal (OpenAI, Google, fal, Replicate, Runway, ComfyUI, Canva, Penpot); Blender headless estruturado; pipeline com revisão visual real e entrega no Artifact Manager.",
  author: "SquadIA",
  categories: ["automation"],
  capabilities: [
    "agent.tools.register",
    "companies.read",
    "issues.read",
    "issues.create",
    "issue.attachments.read",
    "issue.attachments.write",
    "issue.interactions.create",
    "database.namespace.read",
    "database.namespace.write",
    "database.namespace.migrate",
    "secrets.read-ref",
    "activity.log.write",
  ],
  entrypoints: {
    worker: "./dist/worker.js",
  },
  database: {
    namespaceSlug: "squadia_creative",
    migrationsDir: "migrations",
    coreReadTables: ["companies", "projects", "issues", "agents", "heartbeat_runs"],
  },
  instanceConfigSchema: {
    type: "object",
    properties: {
      dataDir: { type: "string", title: "Diretório de dados", description: "Diretório absoluto para componentes, jobs e artefatos (padrão: app data do SquadIA)." },
      concurrency: { type: "number", title: "Concorrência de jobs", minimum: 1, maximum: 8 },
      externalProvidersEnabled: {
        type: "boolean",
        title: "Habilitar provedores externos",
        description: "Necessário para usar provedores opcionais/multimodais (OpenAI, Gemini/Nano Banana/Veo, fal.ai, Replicate, Runway, ComfyUI, Canva, Penpot). O padrão é local-first.",
      },
      allowPaidProviders: { type: "boolean", title: "Permitir provedores pagos" },
      maxExternalCallsPerJob: { type: "number", title: "Máximo de chamadas externas por job", minimum: 1, maximum: 50 },
      maxCostCentsPerJob: { type: "number", title: "Custo máximo por job (centavos)", minimum: 0 },
      openaiBaseUrl: { type: "string", title: "Base URL OpenAI-compatível" },
      openaiApiKey: { type: "string", format: "secret-ref", title: "Segredo da API OpenAI-compatível" },
      openaiImageModel: { type: "string", title: "Modelo de imagem" },
      openaiTextModel: { type: "string", title: "Modelo de texto/planejamento criativo", description: "Modelo de texto OpenAI-compatível para planejamento criativo (conceito, direção de arte, copy, storyboard). Sem ele, o orquestrador usa planejamento determinístico por regras." },
      openaiTtsModel: { type: "string", title: "Modelo de TTS" },
      openaiTtsVoice: { type: "string", title: "Voz de TTS" },
      openaiSttModel: { type: "string", title: "Modelo de transcrição" },
      openaiVisionModel: { type: "string", title: "Modelo multimodal (revisão visual)", description: "Modelo com visão para revisão de qualidade (ex.: gpt-4o-mini). Sem provedor multimodal a revisão usa apenas verificações determinísticas." },
      comfyuiUrl: { type: "string", title: "URL do ComfyUI" },
      comfyuiApiKey: { type: "string", format: "secret-ref", title: "Segredo do ComfyUI (opcional)" },
      comfyuiWorkflow: { type: "object", title: "Workflow ComfyUI (opcional)" },
      comfyuiCheckpoint: { type: "string", title: "Checkpoint padrão ComfyUI" },
      providers: {
        type: "array",
        title: "Provedores externos adicionais",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            kind: { type: "string", enum: ["image", "video", "tts", "stt", "vision", "text", "design", "multimodal"] },
            type: { type: "string", enum: ["openai", "comfyui", "gemini", "google", "fal", "replicate", "runway", "canva", "penpot"] },
            baseUrl: { type: "string" },
            secretRef: { type: "string", format: "secret-ref" },
            secretRefSecondary: { type: "string", format: "secret-ref" },
            model: { type: "string" },
            models: { type: "object", title: "Modelo por operação", description: "Mapa operação → modelo (ex.: text_to_image, image_to_image, text_to_video, image_to_video, text_generation).", additionalProperties: { type: "string" } },
            fallbackProviderIds: { type: "array", title: "Fallback de provedores", items: { type: "string" }, description: "IDs de provedores alternativos tentados em erro transitório, na ordem." },
            voice: { type: "string" },
            workflow: { type: "object" },
            checkpoint: { type: "string" },
            enabled: { type: "boolean" },
            costPerCallCents: { type: "number" },
            timeoutMs: { type: "number" },
            capabilities: { type: "array", items: { type: "string" } },
            formats: { type: "array", items: { type: "string" } },
            limits: { type: "object" },
            pricingNote: { type: "string" },
            extra: { type: "object" },
          },
          required: ["id", "kind"],
        },
      },
    },
  },
  tools: [
    {
      name: TOOLS.systemInfo,
      displayName: "Creative: informações do sistema",
      description:
        "Detecta SO/arquitetura/CPU/GPU/memória, aceleração por hardware, binários (FFmpeg, Piper, whisper.cpp, Chromium), componentes/modelos instalados, licenças e provedores configurados. Use antes de produções pesadas para escolher estratégia e verificar o que falta instalar.",
      parametersSchema: { type: "object", properties: {} },
    },
    {
      name: TOOLS.componentsStatus,
      displayName: "Creative: status de componentes",
      description:
        "Lista componentes e modelos do catálogo (FFmpeg/FFprobe LGPL, Piper, vozes, whisper.cpp, modelos ggml) com status de instalação, plataforma suportada, tamanho e licença.",
      parametersSchema: { type: "object", properties: {} },
    },
    {
      name: TOOLS.componentsInstall,
      displayName: "Creative: instalar componente",
      description:
        "Baixa e instala um componente do catálogo com verificação SHA-256. FFmpeg é essencial e instala automaticamente quando necessário; Piper, whisper.cpp e modelos/vozes exigem authorize=true após confirmar com o usuário (tamanho/licença). Downloads longos retornam jobId; use creative_job_wait.",
      parametersSchema: {
        type: "object",
        properties: {
          componentId: { type: "string", description: "ID do componente (ex.: ffmpeg, piper, whisper, whisper-model-tiny, piper-voice-pt-br-faber-medium)." },
          authorize: { type: "boolean", description: "Confirmação explícita do usuário para baixar componentes/modelos que exigem autorização." },
          waitMs: commonOutputProps.waitMs,
        },
        required: ["componentId"],
      },
    },
    {
      name: TOOLS.brandGet,
      displayName: "Creative: obter brand kit",
      description: "Retorna o brand kit da empresa (paleta, fontes, logos, diretrizes, idioma). Cria um padrão SquadIA quando ainda não configurado.",
      parametersSchema: { type: "object", properties: {} },
    },
    {
      name: TOOLS.brandSet,
      displayName: "Creative: salvar brand kit",
      description:
        "Atualiza o brand kit da empresa: nome, idioma, cores hex (palette), fontes, diretrizes e logos (base64 ou filePath em diretório autorizado). Use antes de gerar peças para manter consistência de marca.",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          language: { type: "string" },
          palette: {
            type: "object",
            properties: {
              primary: { type: "string" }, secondary: { type: "string" }, accent: { type: "string" },
              background: { type: "string" }, surface: { type: "string" }, text: { type: "string" }, muted: { type: "string" },
              gradient: { type: "array", items: { type: "string" } },
            },
          },
          fonts: { type: "object", properties: { heading: { type: "string" }, body: { type: "string" } } },
          guidelines: { type: "string" },
          logos: {
            type: "array",
            items: {
              type: "object",
              properties: {
                role: { type: "string", enum: ["primary", "symbol", "monochrome", "light", "dark"] },
                base64: { type: "string" },
                filePath: { type: "string" },
                filename: { type: "string" },
              },
            },
          },
          logoBase64: { type: "string" },
          logoFilePath: { type: "string" },
          logoRole: { type: "string" },
          replaceLogos: { type: "boolean" },
        },
      },
    },
    {
      name: TOOLS.templateList,
      displayName: "Creative: listar templates",
      description: "Lista templates visuais reutilizáveis (embutidos + da empresa) como PONTOS DE PARTIDA para imagens, carrosséis, vídeo, documentos e apresentações — não como limites criativos; combine com creative_art_direction e scene graph para direção sob medida do cliente.",
      parametersSchema: { type: "object", properties: {} },
    },
    {
      name: TOOLS.templateSave,
      displayName: "Creative: salvar template",
      description: "Cria/atualiza um template parametrizado da empresa (slug, nome, tipo, spec com dimensões/layout/cores). Use creative_template_list para ver exemplos.",
      parametersSchema: {
        type: "object",
        properties: {
          slug: { type: "string" },
          name: { type: "string" },
          kind: { type: "string", enum: ["image", "carousel", "video", "story", "document", "presentation"] },
          description: { type: "string" },
          spec: { type: "object" },
        },
        required: ["slug", "name", "kind"],
      },
    },
    {
      name: TOOLS.generateImage,
      displayName: "Creative: gerar imagem",
      description:
        "Gera imagem final (anúncio, banner, capa). Com provider=local (padrão): quando informar artDirectionId/brief/segment/engine=scene-graph, compõe pelo pipeline profissional 2.0 (Art Direction + Scene Graph, fontes embarcadas, auditoria de layout); sem esses campos usa o compositor legado de templates como ponto de partida. Com provedor externo (ComfyUI/OpenAI-compatível) usa geração de imagem. Para qualidade estética completa prefira creative_scene_save + creative_scene_render + creative_visual_review. Sempre entrega arquivo real anexado/registrado no Artifact Manager.",
      parametersSchema: {
        type: "object",
        properties: {
          provider: { type: "string", description: "local (padrão), comfyui, openai ou id configurado." },
          prompt: { type: "string" },
          negativePrompt: { type: "string" },
          title: { type: "string" },
          subtitle: { type: "string" },
          body: { type: "string" },
          eyebrow: { type: "string" },
          badge: { type: "string" },
          cta: { type: "string" },
          footer: { type: "string" },
          template: { type: "string", description: "Slug do template (ex.: ad-square, ad-story, ad-landscape)." },
          width: { type: "number" },
          height: { type: "number" },
          format: { type: "string", enum: ["png", "jpeg", "webp", "svg"] },
          quality: { type: "number" },
          backgroundImage: sourceSchema,
          logoRole: { type: "string" },
          seed: { type: "string" },
          slug: { type: "string" },
          engine: { type: "string", enum: ["legacy", "scene-graph"] },
          artDirectionId: { type: "string" },
          brief: { type: ["object", "string"] },
          segment: { type: "string" },
          aspect: { type: "string" },
          authorizeSpend: { type: "boolean", description: "Confirmação de gasto para provedores pagos." },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.editImage,
      displayName: "Creative: editar imagem",
      description:
        "Edita uma imagem existente (anexo/artefato/arquivo): crop, resize, rotate, flip/flop, grayscale, blur, sharpen, modulate, trim, compressão por maxBytes e camadas de texto/imagem/logo da marca. Entrega novo artefato versionado.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema,
          attachmentId: { type: "string" },
          artifactId: { type: "string" },
          filePath: { type: "string" },
          operations: {
            type: "object",
            properties: {
              crop: { type: "object", properties: { left: { type: "number" }, top: { type: "number" }, width: { type: "number" }, height: { type: "number" } } },
              resize: { type: "object", properties: { width: { type: "number" }, height: { type: "number" }, fit: { type: "string" }, withoutEnlargement: { type: "boolean" } } },
              rotate: { type: "number" }, flip: { type: "boolean" }, flop: { type: "boolean" },
              grayscale: { type: "boolean" }, blur: { type: "number" }, sharpen: { type: "boolean" }, normalize: { type: "boolean" },
              trim: { type: "boolean" }, format: { type: "string" }, quality: { type: "number" }, maxBytes: { type: "number" },
              maxWidth: { type: "number" }, maxHeight: { type: "number" }, background: { type: "string" },
              modulate: { type: "object", properties: { brightness: { type: "number" }, saturation: { type: "number" }, hue: { type: "number" }, lightness: { type: "number" } } },
              layers: { type: "array", items: { type: "object" } },
            },
          },
          layers: { type: "array", items: { type: "object" } },
          format: { type: "string" },
          quality: { type: "number" },
          maxBytes: { type: "number" },
          slug: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.generateCarousel,
      displayName: "Creative: gerar carrossel",
      description:
        "Gera slides de carrossel (Instagram/LinkedIn) consistentes com o brand kit/template, um arquivo real por slide e opcionalmente PDF. Cada slide é anexado e versionado no Artifact Manager.",
      parametersSchema: {
        type: "object",
        properties: {
          slides: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" }, subtitle: { type: "string" }, body: { type: "string" },
                eyebrow: { type: "string" }, badge: { type: "string" }, cta: { type: "string" },
                footer: { type: "string" }, backgroundImage: sourceSchema,
              },
            },
          },
          template: { type: "string", description: "Padrão: carousel-instagram." },
          width: { type: "number" }, height: { type: "number" },
          format: { type: "string", enum: ["png", "jpeg", "webp", "svg"] },
          quality: { type: "number" }, exportPdf: { type: "boolean" },
          filenamePrefix: { type: "string" },
          ...commonOutputProps,
        },
        required: ["slides"],
      },
    },
    {
      name: TOOLS.composeVideo,
      displayName: "Creative: compor vídeo",
      description:
        "Monta um vídeo real (MP4/WebM) a partir de cenas (imagens existentes ou geradas com brand kit), com transições, Ken Burns, narração/música com ducking e legendas gravadas ou SRT/VTT. Usa FFmpeg local com aceleração por hardware quando disponível e fallback CPU. Entrega vídeo + legendas como artefatos.",
      parametersSchema: {
        type: "object",
        properties: {
          scenes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                image: sourceSchema,
                title: { type: "string" }, subtitle: { type: "string" }, body: { type: "string" },
                eyebrow: { type: "string" }, badge: { type: "string" }, cta: { type: "string" }, footer: { type: "string" },
                backgroundImagePath: { type: "string" },
                durationSeconds: { type: "number" },
                transition: { type: "string", enum: ["fade", "none"] },
                kenBurns: { type: "object", properties: { enabled: { type: "boolean" }, zoom: { type: "number" } } },
              },
            },
          },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" },
          format: { type: "string", enum: ["mp4", "webm"] },
          videoCodec: { type: "string", enum: ["auto", "h264", "hevc", "vp9", "av1"] },
          quality: { type: "string", enum: ["draft", "standard", "high"] },
          hardwareAcceleration: { type: "string", enum: ["auto", "none"] },
          template: { type: "string" },
          audio: {
            type: "object",
            properties: {
              voice: sourceSchema, music: sourceSchema, musicVolume: { type: "number" }, ducking: { type: "boolean" },
              fadeInSeconds: { type: "number" }, fadeOutSeconds: { type: "number" }, normalize: { type: "boolean" },
            },
          },
          subtitles: {
            type: "object",
            properties: {
              cues: { type: "array", items: { type: "object", properties: { start: { type: "number" }, end: { type: "number" }, text: { type: "string" } } } },
              srt: { type: "string" }, script: { type: "string" }, language: { type: "string" },
              burnIn: { type: "boolean" }, fontName: { type: "string" }, fontSize: { type: "number" },
            },
          },
          timeoutSeconds: { type: "number" },
          ...commonOutputProps,
        },
        required: ["scenes"],
      },
    },
    {
      name: TOOLS.generateMotionGraphics,
      displayName: "Creative: motion graphics",
      description:
        "Gera animação real (MP4/WebM/GIF) quadro a quadro com SVG+Resvg+FFmpeg: título, subtítulo, CTA, estilo (fade, slide-up, zoom, typewriter, reveal, pulse, slide-left), brand kit, áudio opcional. Ideal para vinhetas, chamadas, lower-thirds e anúncios animados.",
      parametersSchema: {
        type: "object",
        properties: {
          title: { type: "string" }, subtitle: { type: "string" }, cta: { type: "string" }, eyebrow: { type: "string" },
          style: { type: "string", enum: ["fade", "slide-up", "zoom", "typewriter", "reveal", "pulse", "slide-left"] },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationSeconds: { type: "number" },
          format: { type: "string", enum: ["mp4", "webm", "gif"] },
          videoCodec: { type: "string" }, quality: { type: "string", enum: ["draft", "standard", "high"] },
          hardwareAcceleration: { type: "string", enum: ["auto", "none"] },
          template: { type: "string" }, logoText: { type: "string" }, audio: sourceSchema,
          timeoutSeconds: { type: "number" },
          ...commonOutputProps,
        },
        required: ["title"],
      },
    },
    {
      name: TOOLS.generateVoiceover,
      displayName: "Creative: narração (voz)",
      description:
        "Gera narração em áudio real: local com Piper TTS (requer componentes piper + voz, instalados com authorizeDownloads=true após confirmação do usuário) ou provedor TTS externo configurado. Entrega MP3/WAV anexado.",
      parametersSchema: {
        type: "object",
        properties: {
          text: { type: "string" }, language: { type: "string" }, voiceId: { type: "string" }, voice: { type: "string" },
          provider: { type: "string", description: "local (padrão), piper ou provedor externo configurado." },
          format: { type: "string", enum: ["mp3", "wav"] }, speed: { type: "number" },
          authorizeDownloads: { type: "boolean", description: "Autoriza baixar Piper/voz/modelos conforme necessário." },
          authorizeSpend: { type: "boolean" },
          timeoutSeconds: { type: "number" },
          ...commonOutputProps,
        },
        required: ["text"],
      },
    },
    {
      name: TOOLS.transcribeAudio,
      displayName: "Creative: transcrever áudio",
      description:
        "Transcreve áudio/vídeo em texto com timestamps: whisper.cpp local (requer autorização para baixar binário/modelo ggml) ou provedor STT externo configurado. Gera transcrição .txt e, quando há segmentos, .srt/.vtt.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, attachmentId: { type: "string" }, artifactId: { type: "string" }, filePath: { type: "string" },
          provider: { type: "string", description: "local (padrão), whisper ou provedor externo configurado." },
          language: { type: "string" }, model: { type: "string", description: "tiny (padrão) ou base." },
          authorizeDownloads: { type: "boolean" }, authorizeSpend: { type: "boolean" },
          timeoutSeconds: { type: "number" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.generateSubtitles,
      displayName: "Creative: gerar legendas SRT/VTT",
      description:
        "Gera arquivos de legenda reais (SRT e/ou VTT) a partir de roteiro (com timing estimado ou duração alvo), cues com tempos ou SRT existente. Valida tempos e não permite sobreposição.",
      parametersSchema: {
        type: "object",
        properties: {
          script: { type: "string" },
          cues: { type: "array", items: { type: "object", properties: { start: { type: "number" }, end: { type: "number" }, text: { type: "string" } } } },
          srt: { type: "string" },
          durationSeconds: { type: "number" }, charsPerSecond: { type: "number" }, maxCharsPerCue: { type: "number" },
          formats: { type: "array", items: { type: "string", enum: ["srt", "vtt"] } },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.mixAudio,
      displayName: "Creative: mixar áudio",
      description:
        "Mixagem real com FFmpeg: várias trilhas (voz, música, SFX) com volume, delay, loop, corte, fades, normalização e duração alvo. Saída MP3/WAV/M4A/OGG anexada.",
      parametersSchema: {
        type: "object",
        properties: {
          tracks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                source: sourceSchema, volume: { type: "number" }, startMs: { type: "number" }, delayMs: { type: "number" },
                loop: { type: "boolean" }, trimStartSeconds: { type: "number" }, trimEndSeconds: { type: "number" },
                fadeInSeconds: { type: "number" }, fadeOutSeconds: { type: "number" },
              },
            },
          },
          outputFormat: { type: "string", enum: ["mp3", "wav", "m4a", "ogg"] },
          totalDurationSeconds: { type: "number" }, normalize: { type: "boolean" },
          timeoutSeconds: { type: "number" },
          ...commonOutputProps,
        },
        required: ["tracks"],
      },
    },
    {
      name: TOOLS.createDocument,
      displayName: "Creative: criar documento",
      description:
        "Cria documento real (proposta, relatório, briefing, manual, plano) a partir de seções estruturadas ou markdown, com brand kit, capa, títulos, listas, tabelas e rodapé. Exporta MD, HTML, PDF e/ou DOCX e entrega cada formato como artefato.",
      parametersSchema: {
        type: "object",
        properties: {
          title: { type: "string" }, subtitle: { type: "string" }, kind: { type: "string" },
          language: { type: "string" }, author: { type: "string" }, date: { type: "string" },
          markdown: { type: "string" },
          sections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                heading: { type: "string" }, level: { type: "number" }, body: { type: "string" },
                bullets: { type: "array", items: { type: "string" } },
                numbered: { type: "array", items: { type: "string" } },
                table: { type: "object", properties: { headers: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: { type: "string" } } } } },
                callout: { type: "string" }, pageBreakBefore: { type: "boolean" },
              },
            },
          },
          template: { type: "string" }, formats: { type: "array", items: { type: "string", enum: ["md", "html", "pdf", "docx"] } },
          includeCover: { type: "boolean" }, footerText: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.createPresentation,
      displayName: "Creative: criar apresentação",
      description:
        "Cria apresentação real em PPTX (PowerPoint/Google Slides) com capa, slides de bullets/imagem/quote/seção, notas do orador e identidade visual; opcionalmente gera PDF e PNGs de preview. Entrega arquivos como artefatos.",
      parametersSchema: {
        type: "object",
        properties: {
          title: { type: "string" }, subtitle: { type: "string" }, author: { type: "string" }, date: { type: "string" },
          slides: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" }, subtitle: { type: "string" }, bullets: { type: "array", items: { type: "string" } },
                notes: { type: "string" }, quote: { type: "string" }, author: { type: "string" },
                image: sourceSchema, layout: { type: "string", enum: ["title", "bullets", "image-right", "image-background", "quote", "section", "closing"] },
              },
            },
          },
          formats: { type: "array", items: { type: "string", enum: ["pptx", "pdf", "png"] } },
          template: { type: "string" },
          ...commonOutputProps,
        },
        required: ["title", "slides"],
      },
    },
    {
      name: TOOLS.render,
      displayName: "Creative: renderizar SVG/HTML",
      description:
        "Renderiza SVG (com segurança, via Resvg) ou HTML (via Chromium headless isolado, sem JS/rede) para PNG/JPEG/WebP/PDF. Para PDFs de documentos prefira creative_create_document; para HTML sem Chromium disponível retorna erro acionável.",
      parametersSchema: {
        type: "object",
        properties: {
          svg: { type: "string" }, html: { type: "string" }, source: sourceSchema,
          format: { type: "string", enum: ["png", "jpeg", "webp", "pdf"] },
          width: { type: "number" }, height: { type: "number" }, scale: { type: "number" }, quality: { type: "number" },
          background: { type: "string" }, fullPage: { type: "boolean" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.convertFile,
      displayName: "Creative: converter/comprimir arquivo",
      description:
        "Converte, redimensiona e comprime imagens, áudios e vídeos (ex.: PNG→WebP, MOV→MP4, WAV→MP3, MP4→GIF, extrair frame) com controle de qualidade, maxBytes, bitrate, fps, corte e resolução. Entrega artefato com tamanho antes/depois.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, attachmentId: { type: "string" }, artifactId: { type: "string" }, filePath: { type: "string" },
          targetFormat: { type: "string", enum: ["png", "jpeg", "webp", "gif", "mp3", "wav", "m4a", "ogg", "mp4", "webm"] },
          width: { type: "number" }, height: { type: "number" }, fit: { type: "string", enum: ["cover", "contain", "fill", "inside"] },
          quality: { type: "number" }, maxBytes: { type: "number" }, bitrateKbps: { type: "number" }, audioBitrateKbps: { type: "number" },
          videoCodec: { type: "string", enum: ["auto", "h264", "hevc", "vp9", "av1"] },
          fps: { type: "number" }, startSeconds: { type: "number" }, durationSeconds: { type: "number" },
          sampleRate: { type: "number" }, channels: { type: "number" }, keepAudio: { type: "boolean" },
          timeoutSeconds: { type: "number" },
          ...commonOutputProps,
        },
        required: ["targetFormat"],
      },
    },
    {
      name: TOOLS.validateArtifact,
      displayName: "Creative: validar artefato",
      description:
        "Validação TÉCNICA e de checagens visuais básicas (não é avaliação estética): dimensões, formato, proporção, duração, codecs, FPS, páginas, tamanho, estrutura DOCX/PPTX/PDF, legendas, idioma, placeholders, imagem em branco, presença de cores da marca, contraste e frame não vazio. Para qualidade estética use creative_visual_review (rubrica 0–100, OCR/multimodal quando disponível).",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, attachmentId: { type: "string" }, artifactId: { type: "string" }, filePath: { type: "string" },
          expected: {
            type: "object",
            properties: {
              width: { type: "number" }, height: { type: "number" }, minWidth: { type: "number" }, maxWidth: { type: "number" },
              aspectRatio: { type: "number" }, durationSeconds: { type: "number" }, minDurationSeconds: { type: "number" },
              maxDurationSeconds: { type: "number" }, format: { type: "string" }, videoCodec: { type: "string" },
              audioCodec: { type: "string" }, fps: { type: "number" }, maxBytes: { type: "number" }, minBytes: { type: "number" },
              language: { type: "string" }, pages: { type: "number" }, minCues: { type: "number" },
              brandRequired: { type: "boolean" }, audioRequired: { type: "boolean" }, noPlaceholders: { type: "boolean" },
            },
          },
        },
      },
    },
    {
      name: TOOLS.registerArtifact,
      displayName: "Creative: registrar/anexar artefato",
      description:
        "Registra um arquivo real como artefato versionado no Artifact Manager e anexa à issue (upload validado pelo Paperclip, com work product automático). Use para arquivos gerados fora das ferramentas Creative ou para anexar um artefato existente a uma issue.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, attachmentId: { type: "string" }, artifactId: { type: "string" }, filePath: { type: "string" }, dataBase64: { type: "string" },
          contentType: { type: "string" }, slug: { type: "string" },
          attach: { type: "boolean" }, reviewState: { type: "string" }, metadata: { type: "object" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.requestApproval,
      displayName: "Creative: solicitar aprovação",
      description:
        "Cria um cartão de confirmação (request_confirmation) na issue para o usuário aprovar artefatos finais ou autorizar etapa/publicação, marcando os artefatos como pending_approval. Nunca publique nem gaste sem aprovação explícita.",
      parametersSchema: {
        type: "object",
        properties: {
          prompt: { type: "string" }, title: { type: "string" }, detailsMarkdown: { type: "string" },
          artifactIds: { type: "array", items: { type: "string" } },
          acceptLabel: { type: "string" }, rejectLabel: { type: "string" },
          issueId: { type: "string" },
        },
        required: ["prompt"],
      },
    },
    {
      name: TOOLS.listArtifacts,
      displayName: "Creative: listar artefatos",
      description: "Lista artefatos Creative Engine da empresa/issue com versão, anexo, work product, estado de revisão e metadados de validação.",
      parametersSchema: {
        type: "object",
        properties: {
          issueId: { type: "string" }, artifactIds: { type: "array", items: { type: "string" } }, limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.jobStatus,
      displayName: "Creative: status do job",
      description: "Consulta status, progresso, erro e resultado de um job persistente (com eventos opcionais).",
      parametersSchema: {
        type: "object",
        properties: { jobId: { type: "string" }, includeEvents: { type: "boolean" } },
        required: ["jobId"],
      },
    },
    {
      name: TOOLS.jobWait,
      displayName: "Creative: aguardar job",
      description: "Aguarda a conclusão de um job persistente (até ~26s por chamada) e retorna resultado/artefatos ou status corrente. Repita se ainda estiver em execução.",
      parametersSchema: {
        type: "object",
        properties: { jobId: { type: "string" }, timeoutMs: { type: "number" } },
        required: ["jobId"],
      },
    },
    {
      name: TOOLS.jobCancel,
      displayName: "Creative: cancelar job",
      description: "Solicita cancelamento de um job (processos FFmpeg/Piper são encerrados; jobs na fila são cancelados imediatamente).",
      parametersSchema: {
        type: "object",
        properties: { jobId: { type: "string" } },
        required: ["jobId"],
      },
    },
    {
      name: TOOLS.jobsList,
      displayName: "Creative: listar jobs",
      description: "Lista jobs persistentes da empresa (opcionalmente por issue e status) para acompanhamento e recuperação.",
      parametersSchema: {
        type: "object",
        properties: {
          issueId: { type: "string" },
          statuses: { type: "array", items: { type: "string", enum: ["queued", "running", "succeeded", "failed", "canceled", "timed_out"] } },
          limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.artDirection,
      displayName: "Creative: direção de arte",
      description:
        "Gera um plano de direção de arte profissional para o briefing e segmento do cliente: conceito criativo, linguagem visual, moodboard descritivo, direção de fotografia/iluminação, composição e hierarquia, tipografia (fontes embarcadas), paleta (do brand kit do cliente ou derivada do segmento — nunca aplica a estética da SquadIA a clientes), prompts de assets e direção de motion. Salva o plano para rastreabilidade e uso por cenas/assets.",
      parametersSchema: {
        type: "object",
        properties: {
          brief: { type: ["object", "string"], description: "Briefing estruturado (objective, product, offer, audience, channel, format, keywords, mandatoryElements, forbiddenElements, references) ou texto livre." },
          segment: { type: "string", description: "Segmento (ex.: health, food, tech, retail, beauty, realestate, education, fitness, legal, finance, industry, tourism, pets, services) ou nome em português." },
          format: { type: "string", description: "Formato/canal (ex.: 1:1, 4:5, 9:16, 16:9, banner)." },
          channel: { type: "string" },
          seed: { type: "string" },
          name: { type: "string" },
          save: { type: "boolean" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.artDirectionGet,
      displayName: "Creative: obter direção de arte",
      description: "Recupera um plano de direção de arte salvo por artDirectionId ou o mais recente da empresa/issue.",
      parametersSchema: { type: "object", properties: { artDirectionId: { type: "string" }, issueId: { type: "string" }, limit: { type: "number" } } },
    },
    {
      name: TOOLS.sceneSave,
      displayName: "Creative: salvar cena em camadas (Scene Graph)",
      description:
        "Cria/versiona uma composição visual estruturada (schema squadia.scene.v1): camadas text/image/shape/vector/group/frame com posição, rotação, escala, opacidade, sombra, máscara/clip, grid/auto-layout, tipografia com medição real, autoFit e auditoria de overflow/sobreposição/corte/contraste. Informe scene (camadas editáveis) OU content (title/subtitle/body/cta/backgroundImage) + artDirectionId para gerar uma composição inicial de alta qualidade a partir da direção de arte. Salva nova versão e devolve sceneId + layoutAudit.",
      parametersSchema: {
        type: "object",
        properties: {
          sceneId: { type: "string", description: "Cena existente para criar nova versão." },
          scene: { type: "object", description: "Documento squadia.scene.v1 com width, height, background, layers." },
          artDirectionId: { type: "string" },
          content: { type: "object", description: "Campos para composição inicial: title, subtitle, body, eyebrow, badge, cta, footer, backgroundImage (source), slideIndex, slideTotal." },
          title: { type: "string" }, subtitle: { type: "string" }, body: { type: "string" }, eyebrow: { type: "string" }, badge: { type: "string" }, cta: { type: "string" }, footer: { type: "string" },
          backgroundImage: sourceSchema,
          width: { type: "number" }, height: { type: "number" }, aspect: { type: "string" },
          name: { type: "string" }, sceneKey: { type: "string" },
          brief: { type: ["object", "string"] }, segment: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.sceneGet,
      displayName: "Creative: obter cena",
      description: "Retorna uma cena estruturada (camadas) e sua auditoria de layout por sceneId ou pela mais recente da issue/sceneKey.",
      parametersSchema: { type: "object", properties: { sceneId: { type: "string" }, issueId: { type: "string" }, sceneKey: { type: "string" } } },
    },
    {
      name: TOOLS.sceneList,
      displayName: "Creative: listar cenas",
      description: "Lista cenas versionadas da empresa (imagens e storyboards de vídeo) com versão, dimensões, artDirectionId e status de layout.",
      parametersSchema: { type: "object", properties: { issueId: { type: "string" }, sceneKey: { type: "string" }, kind: { type: "string" }, limit: { type: "number" } } },
    },
    {
      name: TOOLS.sceneAdapt,
      displayName: "Creative: adaptar cena a outro formato",
      description:
        "Adaptação inteligente da cena para outra proporção (1:1, 4:5, 9:16, 16:9, 1.91:1, 3:4) ou dimensões: respeita âncoras/constraints, reflow de stacks, reescala tipográfica e autoFit, salva nova versão e retorna a auditoria de layout.",
      parametersSchema: {
        type: "object",
        properties: { sceneId: { type: "string" }, aspect: { type: "string" }, width: { type: "number" }, height: { type: "number" } },
        required: ["sceneId"],
      },
    },
    {
      name: TOOLS.sceneRender,
      displayName: "Creative: renderizar cena",
      description:
        "Renderiza uma cena (sceneId ou scene inline) em PNG/JPEG/WebP/SVG com fontes licenciadas embarcadas, registra artefato versionado no Artifact Manager e, por padrão (review=true), executa a Revisão Visual (rubrica 0–100, limiar 85, sem falhas críticas) com evidências, causas e sugestões. Bloqueia renderização com erros críticos de layout salvo allowLayoutErrors=true.",
      parametersSchema: {
        type: "object",
        properties: {
          sceneId: { type: "string" }, scene: { type: "object" },
          format: { type: "string", enum: ["png", "jpeg", "webp", "svg"] }, quality: { type: "number" },
          review: { type: "boolean", description: "Executa Revisão Visual após renderizar (padrão true)." },
          threshold: { type: "number" }, allowLayoutErrors: { type: "boolean" },
          expectedText: { type: "array", items: { type: "string" } }, mandatoryElements: { type: "array", items: { type: "string" } },
          forbiddenElements: { type: "array", items: { type: "string" } },
          brief: { type: ["object", "string"] },
          artDirectionId: { type: "string" }, visionProvider: { type: "string" }, authorizeSpend: { type: "boolean" },
          slug: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.generateAsset,
      displayName: "Creative: gerar asset isolado",
      description:
        "Media Generation Engine: gera um ASSET isolado (fotografia/cena/fundo/ilustração), separado da composição final — sem texto, logo ou layout. Usa provedor externo configurado (OpenAI-compatível ou ComfyUI local/remoto), aceitando imagens reais do produto como referência para preservar características; provider=local gera fundo/padrão procedural gráfico (não fotorrealista). O asset é registrado no Artifact Manager para uso como camada de imagem em creative_scene_save/render.",
      parametersSchema: {
        type: "object",
        properties: {
          provider: { type: "string", description: "local (procedural) ou id do provedor configurado (openai/comfyui/...)." },
          purpose: { type: "string", enum: ["hero", "background", "pattern", "texture", "backdrop", "product", "illustration", "supporting"] },
          prompt: { type: "string" }, subject: { type: "string" }, product: { type: "string" }, offer: { type: "string" }, audience: { type: "string" },
          channel: { type: "string" }, aspect: { type: "string" }, negativePrompt: { type: "string" },
          artDirectionId: { type: "string" }, brief: { type: ["object", "string"] }, segment: { type: "string" }, tone: { type: "string" },
          width: { type: "number" }, height: { type: "number" }, format: { type: "string", enum: ["png", "jpeg", "webp"] }, quality: { type: "number" },
          productImages: { type: "array", items: sourceSchema, description: "Fotos reais do produto para preservar características." },
          referenceImages: { type: "array", items: sourceSchema, description: "Referências visuais (moodboard/produto)." },
          preserveProduct: { type: "boolean" }, procedural: { type: "boolean" },
          authorizeSpend: { type: "boolean" },
          slug: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.editAsset,
      displayName: "Creative: editar asset",
      description:
        "Edita um asset isolado: remove-background (local em fundo uniforme; provedor com IA para fundos complexos), replace-background (cor/gradiente/imagem ou provedor), inpaint (provedor + máscara + prompt), outpaint (extensão local ou provedor) e upscale (local Lanczos3; generativo quando suportado pelo provedor). Registra novo artefato versionado.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, attachmentId: { type: "string" }, artifactId: { type: "string" }, filePath: { type: "string" },
          operation: { type: "string", enum: ["remove-background", "replace-background", "inpaint", "outpaint", "upscale"] },
          provider: { type: "string" }, prompt: { type: "string" },
          mask: sourceSchema, width: { type: "number" }, height: { type: "number" },
          background: {
            type: "object",
            properties: { mode: { type: "string", enum: ["solid", "gradient", "image"] }, color: { type: "string" }, colors: { type: "array", items: { type: "string" } }, image: sourceSchema },
          },
          backgroundImage: sourceSchema, color: { type: "string" }, tolerance: { type: "number" },
          factor: { type: "number" }, sharpen: { type: "boolean" }, margins: { type: "object" },
          top: { type: "number" }, right: { type: "number" }, bottom: { type: "number" }, left: { type: "number" },
          blurFill: { type: "boolean" },
          format: { type: "string", enum: ["png", "jpeg", "webp"] }, quality: { type: "number" },
          authorizeSpend: { type: "boolean" }, slug: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.visualReview,
      displayName: "Creative: revisão de qualidade visual",
      description:
        "Visual Quality Engine: analisa o artefato RENDERIZADO (imagem/SVG/vídeo) e pontua 0–100: composição 25, elementos visuais 20, tipografia 15, marca 15, briefing 15, técnico 10. Aprovação em 85/100 sem falhas críticas (texto cortado/sobreposto/ilegível, imagem em branco, texto/elemento obrigatório ausente, distorção). Usa verificações determinísticas + scene graph, OCR e modelo multimodal somente quando um provedor de visão estiver configurado (declarado em methods). Retorna evidências, causas, sugestões de refinamento e persiste a revisão.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, attachmentId: { type: "string" }, artifactId: { type: "string" }, filePath: { type: "string" },
          sceneId: { type: "string" }, artDirectionId: { type: "string" },
          brief: { type: ["object", "string"] },
          expectedText: { type: "array", items: { type: "string" } }, forbiddenText: { type: "array", items: { type: "string" } },
          mandatoryElements: { type: "array", items: { type: "string" } }, forbiddenElements: { type: "array", items: { type: "string" } },
          expectedWidth: { type: "number" }, expectedHeight: { type: "number" }, expectedAspectRatio: { type: "number" },
          threshold: { type: "number" }, visionProvider: { type: "string" }, authorizeSpend: { type: "boolean" },
          format: { type: "string" }, segment: { type: "string" },
        },
      },
    },
    {
      name: TOOLS.videoStoryboard,
      displayName: "Creative: storyboard de vídeo",
      description:
        "Monta um storyboard cinematográfico estruturado (squadia.storyboard.v1) a partir de roteiro/briefing e direção de arte: beats (hook, contexto, solução, prova, CTA), textos em tela, narração sincronizada, durações, plano de câmera/enquadramento, transições, motion e legendas. Salva como timeline versionada para creative_render_video_timeline.",
      parametersSchema: {
        type: "object",
        properties: {
          artDirectionId: { type: "string" }, brief: { type: ["object", "string"] },
          title: { type: "string" }, subtitle: { type: "string" }, cta: { type: "string" }, eyebrow: { type: "string" },
          script: { type: "string" }, narrationScript: { type: "string" }, scenes: { type: "array", items: { type: "object" } },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, aspect: { type: "string" },
          subtitles: { type: "boolean" }, voiceVolume: { type: "number" }, musicVolume: { type: "number" },
          name: { type: "string" }, sceneKey: { type: "string" }, save: { type: "boolean" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.renderVideoTimeline,
      displayName: "Creative: renderizar vídeo em timeline",
      description:
        "Renderiza o storyboard/timeline em MP4/WebM usando o Scene Graph por frame (composição multicamadas, keyframes/easing, transições, motion), sincroniza narração/trilha (mix com ducking leve) e legendas (queimadas quando há cues + filtro subtitles, e sidecars SRT/VTT), registra artefatos e executa revisão visual de frames representativos (review=true por padrão). Informe storyboardId (salvo) ou storyboard inline ou briefing para gerar storyboard.",
      parametersSchema: {
        type: "object",
        properties: {
          storyboardId: { type: "string" }, storyboard: { type: "object" },
          artDirectionId: { type: "string" }, brief: { type: ["object", "string"] }, script: { type: "string" }, narrationScript: { type: "string" },
          title: { type: "string" }, subtitle: { type: "string" }, cta: { type: "string" }, eyebrow: { type: "string" },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, aspect: { type: "string" },
          format: { type: "string", enum: ["mp4", "webm"] }, quality: { type: "string", enum: ["draft", "standard", "high"] },
          videoCodec: { type: "string", enum: ["auto", "h264", "hevc", "vp9", "av1"] }, hardwareAcceleration: { type: "string", enum: ["auto", "none"] },
          narration: sourceSchema, voiceover: sourceSchema, music: sourceSchema, musicSource: sourceSchema,
          subtitles: { type: "boolean" }, review: { type: "boolean" }, threshold: { type: "number" },
          expectedText: { type: "array", items: { type: "string" } }, forbiddenText: { type: "array", items: { type: "string" } },
          visionProvider: { type: "string" }, authorizeSpend: { type: "boolean" },
          slug: { type: "string" },
          ...commonOutputProps,
        },
      },
    },
    {
      name: TOOLS.studioProjectCreate,
      displayName: "Studio: criar projeto criativo",
      description:
        "Cria um projeto editável/versionado do Creative Studio (imagem, banner, anúncio, carrossel, vídeo, story ou thumbnail) com documento em camadas (squadia.studio.v1), template inicial com brand kit ou documento/camadas fornecidos. Agentes manipulam o projeto por ferramentas estruturadas, sem depender de GUI.",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" }, kind: { type: "string", enum: ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"] },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationMs: { type: "number" },
          background: { type: "string" }, layers: { type: "array", items: { type: "object" } },
          tracks: { type: "array", items: { type: "object" } }, audio: { type: "array", items: { type: "object" } },
          markers: { type: "array", items: { type: "object" } },
          document: { type: "object", description: "Documento completo squadia.studio.v1 (opcional)." },
          palette: { type: "object" }, clientId: { type: "string" }, campaignId: { type: "string" }, status: { type: "string" },
        },
      },
    },
    {
      name: TOOLS.studioProjectGet,
      displayName: "Studio: obter projeto criativo",
      description: "Retorna projeto do Creative Studio (documento em camadas, dimensões, fps, duração, versão e histórico de versões com hash/sumário).",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, includeDocument: { type: "boolean" }, includeVersions: { type: "boolean" },
          includeVersionDocuments: { type: "boolean" }, versionLimit: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.studioProjectList,
      displayName: "Studio: listar projetos criativos",
      description: "Lista projetos do Creative Studio da empresa com filtros por cliente, campanha, tipo, status e busca por nome, incluindo sumário de camadas/textos/keyframes.",
      parametersSchema: {
        type: "object",
        properties: {
          clientId: { type: "string" }, campaignId: { type: "string" }, kind: { type: "string" },
          status: { type: "string" }, search: { type: "string" }, limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.studioProjectSave,
      displayName: "Studio: salvar projeto criativo",
      description:
        "Atualiza documento/camadas/tracks/áudio/marcadores do projeto (validação de schema, limites e cores), incrementa versão e cria snapshot versionado. Use para edições completas ou parciais; para operações por camada prefira creative_studio_layer_edit.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, document: { type: "object" }, name: { type: "string" }, kind: { type: "string" },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationMs: { type: "number" },
          background: { type: "string" }, layers: { type: "array", items: { type: "object" } },
          tracks: { type: "array", items: { type: "object" } }, audio: { type: "array", items: { type: "object" } },
          markers: { type: "array", items: { type: "object" } },
          clientId: { type: "string" }, campaignId: { type: "string" }, status: { type: "string" },
          snapshot: { type: "boolean" }, note: { type: "string" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.studioProjectDelete,
      displayName: "Studio: excluir/arquivar projeto",
      description: "Remove permanentemente um projeto do Creative Studio e suas versões (ou arquiva com archive=true preservando histórico).",
      parametersSchema: {
        type: "object",
        properties: { projectId: { type: "string" }, archive: { type: "boolean" } },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.studioLayerEdit,
      displayName: "Studio: editar camada (estruturado)",
      description:
        "Manipula camadas do projeto por ação estruturada: add (rect, ellipse, line, polygon, star, text, image, video, vector, group, audio), update (posição, tipografia, preenchimento, gradiente, efeitos, máscara, source, crop, fit, keyframes), remove, duplicate ou reorder. Suporta keyframe dedicado (patch.keyframe) e remoção por índice (removeKeyframe).",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          action: { type: "string", enum: ["add", "update", "remove", "duplicate", "reorder"] },
          layerId: { type: "string" }, parentId: { type: "string" },
          layer: { type: "object", description: "Definição da camada (add) ou patch (update)." },
          patch: { type: "object", description: "Atualização parcial da camada (update)." },
          keyframe: { type: "object", description: "Keyframe {property,timeMs,value,easing} para adicionar/atualizar." },
          removeKeyframe: { type: "number" }, index: { type: "number" },
        },
        required: ["projectId", "action"],
      },
    },
    {
      name: TOOLS.studioRender,
      displayName: "Studio: renderizar imagem ou vídeo",
      description:
        "Renderiza o projeto com Skia (@napi-rs/canvas) ou exporta vídeo via FFmpeg (frames reais + áudio): formatos PNG/JPEG/WebP ou MP4/WebM/MOV, scale/width/height, timeMs, qualidade, fps/duração/CRF. Resolve ativos da biblioteca/artefatos/anexos/arquivos autorizados, registra artefato no Artifact Manager e salva na biblioteca (saveToLibrary). Retorna missingAssets/missingFonts para QA.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, timeMs: { type: "number" },
          format: { type: "string", description: "png, jpeg, webp, mp4, webm ou mov." },
          quality: { type: "number" }, scale: { type: "number" }, width: { type: "number" }, height: { type: "number" },
          transparent: { type: "boolean" },
          exportVideo: { type: "boolean" }, output: { type: "string" }, mediaFormat: { type: "string", enum: ["mp4", "webm", "mov"] },
          fps: { type: "number" }, durationMs: { type: "number" }, crf: { type: "number" }, preset: { type: "string" },
          filename: { type: "string" }, slug: { type: "string" }, saveToLibrary: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.studioOtioExport,
      displayName: "Studio: exportar OpenTimelineIO",
      description: "Converte o projeto em JSON OpenTimelineIO (Timeline.1, Stack/Track/Clip/Gap/ExternalReference/Transition) com metadata squadia_studio para round-trip fiel. Opcionalmente registra o arquivo .otio no Artifact Manager (registerArtifact=true).",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, registerArtifact: { type: "boolean" }, filename: { type: "string" }, issueId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.studioOtioImport,
      displayName: "Studio: importar OpenTimelineIO",
      description: "Importa timeline OpenTimelineIO (objeto OTIO_SCHEMA=Timeline.1 ou arquivo .otio via source/attachmentId/artifactId/filePath/dataBase64) e cria projeto Creative Studio editável (camadas, clipes, gaps, transições, áudio e markers). URLs remotas não são baixadas implicitamente.",
      parametersSchema: {
        type: "object",
        properties: {
          otio: { type: "object" }, source: sourceSchema,
          name: { type: "string" }, kind: { type: "string" }, width: { type: "number" }, height: { type: "number" },
          fps: { type: "number" }, durationMs: { type: "number" }, background: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, registerProject: { type: "boolean" },
        },
      },
    },
    {
      name: TOOLS.studioVersion,
      displayName: "Studio: versões do projeto",
      description: "Lista versões salvas (hash/sumário), cria snapshot manual ou restaura uma versão anterior como nova versão corrente sem perder histórico.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, action: { type: "string", enum: ["list", "snapshot", "restore"] },
          version: { type: "number" }, note: { type: "string" }, limit: { type: "number" },
        },
        required: ["projectId", "action"],
      },
    },
    {
      name: TOOLS.assetLibrarySave,
      displayName: "Biblioteca: salvar ativo criativo",
      description:
        "Salva um ativo persistente na Creative Asset Library segregado por empresa/cliente/campanha, com tipo (brand-kit, product-photo, character, moodboard, style, 3d-model, texture, material, font, logo, icon, graphic, template, editable-project, prompt, mask, composition-reference, reference etc.), tags, proveniência, licença, hash SHA-256 e versão. Aceita source (anexo/artefato/arquivo autorizado/dataBase64), bytesBase64, textContent (prompts/workflows) ou copyOfAssetId.",
      parametersSchema: {
        type: "object",
        properties: {
          kind: { type: "string" }, name: { type: "string" }, description: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          clientId: { type: "string" }, campaignId: { type: "string" },
          status: { type: "string", enum: ["draft", "approved", "archived"] }, approved: { type: "boolean" },
          source: sourceSchema, bytesBase64: { type: "string" }, textContent: { type: "string" },
          copyOfAssetId: { type: "string" }, filename: { type: "string" }, contentType: { type: "string" },
          metadata: { type: "object" }, provenance: { type: "object" }, license: { type: "object" },
        },
        required: ["kind", "name"],
      },
    },
    {
      name: TOOLS.assetLibraryList,
      displayName: "Biblioteca: listar/buscar ativos",
      description: "Lista e filtra ativos da empresa por cliente, campanha, tipos, status, tags, aprovação e busca textual. Ativos aprovados (approved=true) devem ser reutilizados para continuidade visual; draft/archived não são usados automaticamente.",
      parametersSchema: {
        type: "object",
        properties: {
          clientId: { type: "string" }, campaignId: { type: "string" },
          kinds: { type: "array", items: { type: "string" } }, kind: { type: "string" },
          statuses: { type: "array", items: { type: "string" } }, status: { type: "string" },
          tags: { type: "array", items: { type: "string" } }, approved: { type: "boolean" },
          search: { type: "string" }, limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.assetLibraryGet,
      displayName: "Biblioteca: obter ativo",
      description: "Retorna metadados completos do ativo (proveniência, licença, hash, dimensões, versão) e histórico de versões.",
      parametersSchema: {
        type: "object",
        properties: { assetId: { type: "string" } },
        required: ["assetId"],
      },
    },
    {
      name: TOOLS.assetLibraryUpdate,
      displayName: "Biblioteca: atualizar/aprovar/versionar ativo",
      description:
        "Atualiza metadados/tags/licença/proveniência/cliente/campanha, aprova (action=approve) para uso oficial, arquiva (action=archive) ou cria nova versão (action=new_version) com novo arquivo mantendo histórico. Aprovação humana recomendada antes de reutilizar material gerado por IA.",
      parametersSchema: {
        type: "object",
        properties: {
          assetId: { type: "string" }, action: { type: "string", enum: ["update", "approve", "archive", "new_version"] },
          name: { type: "string" }, description: { type: "string" }, tags: { type: "array", items: { type: "string" } },
          status: { type: "string" }, approved: { type: "boolean" }, kind: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" },
          metadata: { type: "object" }, provenance: { type: "object" }, license: { type: "object" },
          source: sourceSchema, bytesBase64: { type: "string" }, filename: { type: "string" }, contentType: { type: "string" },
        },
        required: ["assetId", "action"],
      },
    },
    {
      name: TOOLS.providerCapabilities,
      displayName: "Provedores: capacidades multimodais",
      description:
        "Retorna catálogo de adaptadores multimodais (OpenAI, Google Gemini/Nano Banana/Veo, fal.ai, Replicate, Runway, ComfyUI, Canva Connect, Penpot) e provedores configurados com disponibilidade, operações suportadas (text_to_image, image_to_image, image_to_video, text_to_video, video_to_video, inpainting, outpainting, upscaling, segmentation, design_list, design_export), formatos, limites, custos, suporte a referência visual, licenças e políticas de gasto.",
      parametersSchema: { type: "object", properties: {} },
    },
    {
      name: TOOLS.mediaGenerate,
      displayName: "Provedores: executar operação multimodal",
      description:
        "Executa uma operação multimodal estruturada em provedor configurado (text_to_image, image_to_image, image_to_video, text_to_video, video_to_video, inpainting, outpainting, upscaling, segmentation), com imagens/máscara/vídeo de entrada, prompt, dimensões, duração, seed, modelo e orçamento. Respeita externalProvidersEnabled, allowPaidProviders, maxExternalCallsPerJob, maxCostCentsPerJob e authorizeSpend; salva resultado no Artifact Manager e na biblioteca com proveniência e licença (draft).",
      parametersSchema: {
        type: "object",
        properties: {
          operation: { type: "string", enum: ["text_to_image", "image_to_image", "image_to_video", "text_to_video", "video_to_video", "inpainting", "outpainting", "upscaling", "segmentation"] },
          providerId: { type: "string" }, prompt: { type: "string" }, negativePrompt: { type: "string" },
          width: { type: "number" }, height: { type: "number" }, durationSeconds: { type: "number" }, seed: { type: "number" },
          model: { type: "string" }, format: { type: "string" }, aspectRatio: { type: "string" },
          inputImages: { type: "array", items: sourceSchema }, inputImage: sourceSchema, inputVideo: sourceSchema, mask: sourceSchema,
          extra: { type: "object" }, name: { type: "string" }, filename: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, authorizeSpend: { type: "boolean" },
          saveToLibrary: { type: "boolean" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["operation"],
      },
    },
    {
      name: TOOLS.designBridge,
      displayName: "Provedores: ponte de design Canva/Penpot",
      description:
        "Integra Canva Connect API e Penpot: lista designs/arquivos acessíveis (design_list) e exporta templates/artes (design_export) para o Artifact Manager e biblioteca de ativos, com metadados de origem. Requer provedor configurado com credencial/OAuth do usuário.",
      parametersSchema: {
        type: "object",
        properties: {
          operation: { type: "string", enum: ["design_list", "design_export", "list", "export"] },
          providerId: { type: "string" }, designId: { type: "string" }, format: { type: "string" },
          extra: { type: "object" }, filename: { type: "string" }, name: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, saveToLibrary: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["operation"],
      },
    },
    {
      name: TOOLS.blenderRender,
      displayName: "Blender: renderizar cena 3D headless",
      description:
        "Renderiza cena 3D estruturada (squadia.blender.scene.v1) no Blender headless via Python API isolada: primitivas/malhas, importação GLB/glTF/OBJ/FBX/STL, materiais PBR com texturas, luzes, câmera/enquadramento, animação por keyframes, Cycles/EEVEE Next/Workbench. Renderiza still (PNG/JPEG/WebP) ou animação (frames + encode MP4 via FFmpeg), registra artefato e salva na biblioteca. Requer componente Blender instalado sob autorização. Sem acesso livre ao SO: apenas spec JSON e assets copiados para workspace isolado.",
      parametersSchema: {
        type: "object",
        properties: {
          scene: { type: "object", description: "Cena estruturada squadia.blender.scene.v1 (name, engine, device, resolution, samples, camera, world, objects, lights, animation, render)." },
          operation: { type: "string", enum: ["still", "animation"] },
          outputFormat: { type: "string", description: "still: png/jpeg/webp; animation: mp4." },
          fps: { type: "number" }, filename: { type: "string" }, name: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, saveToLibrary: { type: "boolean" },
          timeoutSeconds: { type: "number" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["scene"],
      },
    },
    {
      name: TOOLS.blenderExport,
      displayName: "Blender: exportar cena/asset 3D",
      description:
        "Constrói a cena estruturada no Blender headless e exporta .blend, GLB, glTF, OBJ, FBX ou STL em workspace isolado, registrando artefato e ativo 3D na biblioteca com proveniência e licença. Também pode renderizar cena completa antes de exportar quando aplicável.",
      parametersSchema: {
        type: "object",
        properties: {
          scene: { type: "object" }, format: { type: "string", enum: ["blend", "glb", "gltf", "obj", "fbx", "stl"] },
          filename: { type: "string" }, name: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, saveToLibrary: { type: "boolean" },
          timeoutSeconds: { type: "number" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["scene"],
      },
    },
    {
      name: TOOLS.productionRun,
      displayName: "Produção: executar pipeline de qualidade",
      description:
        "Executa pipeline profissional obrigatório: briefing → direção de arte → seleção de referências aprovadas → geração de ativo (quando autorizada) → composição determinística (texto/logo/produto fiéis) → renderização real (Skia) → revisão visual no arquivo renderizado (OCR/determinística/multimodal) → refinamento com limites de tentativas/custo/tempo → entrega no Artifact Manager. Nunca aprova só por validade técnica: exige score ≥ threshold, zero falhas críticas e revisão multimodal quando fotorrealismo for exigido. Sem provedor/autorização faz fallback local determinístico, mas não entrega se o gate de qualidade não passar (status needs_revision).",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" }, brief: { type: "object", description: "Briefing: objective, product, offer, audience, channel, format, segment, tone, mood, headline, body, callToAction, keywords, mandatoryElements, forbiddenElements, mandatoryText, forbiddenText, requiresPhotorealism." },
          spec: { type: "object", description: "Especificação: kind, width, height, threshold, maxAttempts, timeoutMs, maxCostCents, clientId, campaignId, providerId, allowLocalFallback, authorizeSpend, requireVisionReview." },
          issueId: { type: "string" }, projectId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["brief"],
      },
    },
    {
      name: TOOLS.productionGet,
      displayName: "Produção: consultar execução",
      description: "Retorna execução do pipeline de produção com todas as etapas registradas (status, score, tentativa, detalhes), revisões visuais, artefato entregue e motivo de bloqueio/refinamento.",
      parametersSchema: {
        type: "object",
        properties: { runId: { type: "string" } },
        required: ["runId"],
      },
    },
    {
      name: TOOLS.productionList,
      displayName: "Produção: listar execuções",
      description: "Lista execuções do pipeline de produção da empresa com status, etapa atual, tentativas, custo, score e artefato entregue.",
      parametersSchema: {
        type: "object",
        properties: { issueId: { type: "string" }, status: { type: "string" }, limit: { type: "number" } },
      },
    },
    {
      name: TOOLS.recommendEngine,
      displayName: "Creative: recomendar motor/estratégia",
      description:
        "Recomenda motores e ferramentas conforme objetivo, qualidade, hardware detectado (CPU/GPU/VRAM/memória), referências visuais, orçamento e complexidade: Studio local, Blender headless, ComfyUI/provedores externos (imagem/vídeo/edição/design) e combinações com composição determinística para produto/logo/texto exatos. Retorna disponibilidade, requisitos, custo estimado e próximos passos.",
      parametersSchema: {
        type: "object",
        properties: {
          goal: { type: "string" }, task: { type: "string" }, objective: { type: "string" },
          quality: { type: "string", enum: ["draft", "standard", "high", "premium", "photoreal"] },
          preserveProduct: { type: "boolean" }, preserveLogo: { type: "boolean" },
          references: { type: "array", items: { type: "string" } }, referenceAssetIds: { type: "array", items: { type: "string" } },
          budgetCents: { type: "number" }, allowPaid: { type: "boolean" },
        },
      },
    },
    {
      name: TOOLS.orchestrate,
      displayName: "Orquestração: planejar produção criativa",
      description:
        "Creative Orchestration Engine: interpreta briefing em linguagem natural e produz plano estruturado squadia.creative-plan.v1 com conceito, direção de arte, fotografia/cinematografia, copy, storyboard multicenas, decomposição de tarefas, seleção dinâmica de motor/operação (Skia, FFmpeg, Blender, ComfyUI, provedores externos), orçamento estimado, riscos e critérios de revisão. Usa LLM de planejamento quando configurado/autorizado e fallback determinístico honesto. Com execute=true também executa o pipeline de produção com o plano.",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          brief: { type: "object", description: "Briefing criativo (objective obrigatório, product, offer, audience, channel, format, segment, tone, mood, headline, body, callToAction, mandatoryText, forbiddenText, references, script, narrationScript, requiresPhotorealism)." },
          spec: { type: "object", description: "Especificação: kind, width, height, fps, durationMs, quality (draft/standard/high/premium), videoMode (auto/generative/programmatic/hybrid), threshold, maxAttempts, timeoutMs, maxCostCents, clientId, campaignId, providerId, allowLocalFallback, authorizeSpend." },
          execute: { type: "boolean", description: "Executa creative_production_run com o plano após orquestrar." },
          persist: { type: "boolean" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["brief"],
      },
    },
    {
      name: TOOLS.memorySave,
      displayName: "Memória criativa: salvar referência persistente",
      description:
        "Salva referência visual persistente (identidade visual, logo, tipografia, personagem, produto/embalagem, cenário, estilo fotográfico, paleta, continuidade de cenas, campanha ou estilo) com conteúdo estruturado (promptSuffix, styleTokens, lighting, camera, seed, palette etc.) e ativos aprovados. Escopo company/client/campaign; isolamento rígido por cliente/campanha e compartilhamento apenas explícito via sharedWith (client:<id>/campaign:<id>).",
      parametersSchema: {
        type: "object",
        properties: {
          kind: { type: "string", description: "brand-identity|logo|typography|character|product|packaging|scenery|photo-style|palette|scene-continuity|campaign|style-reference|negative|other" },
          name: { type: "string" }, description: { type: "string" }, tags: { type: "array", items: { type: "string" } },
          scope: { type: "string", enum: ["company", "client", "campaign"] },
          clientId: { type: "string" }, campaignId: { type: "string" },
          sharedWith: { type: "array", items: { type: "string" } },
          assetId: { type: "string", description: "Ativo principal da biblioteca (opcional)." },
          referenceAssetIds: { type: "array", items: { type: "string" }, description: "Ativos de referência adicionais." },
          content: { type: "object", description: "Conteúdo estruturado: promptSuffix, styleTokens, keywords, lighting, camera, seed, model, parameters, palette, fonts, notes." },
          shareExistingAsset: { type: "boolean", description: "Autorização explícita para referenciar ativo de outro cliente." },
          approved: { type: "boolean" },
        },
        required: ["kind", "name"],
      },
    },
    {
      name: TOOLS.memoryList,
      displayName: "Memória criativa: listar referências visíveis",
      description: "Lista referências persistentes visíveis no escopo informado (company/client/campaign). Referências de outros clientes/campanhas nunca são retornadas sem compartilhamento explícito.",
      parametersSchema: {
        type: "object",
        properties: {
          clientId: { type: "string" }, campaignId: { type: "string" },
          kind: { type: "string" }, kinds: { type: "array", items: { type: "string" } },
          tags: { type: "array", items: { type: "string" } }, includeArchived: { type: "boolean" }, limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.memoryGet,
      displayName: "Memória criativa: obter referência",
      description: "Retorna uma referência persistente da memória criativa respeitando isolamento por cliente/campanha (inclui conteúdo estruturado, ativos e metadados).",
      parametersSchema: {
        type: "object",
        properties: { memoryId: { type: "string" }, id: { type: "string" }, clientId: { type: "string" }, campaignId: { type: "string" } },
      },
    },
    {
      name: TOOLS.memoryUpdate,
      displayName: "Memória criativa: atualizar referência",
      description: "Atualiza metadados, escopo, compartilhamento explícito, ativos ou conteúdo de uma referência persistente da memória criativa, mantendo isolamento e validação de ativos da empresa.",
      parametersSchema: {
        type: "object",
        properties: {
          memoryId: { type: "string" }, id: { type: "string" },
          name: { type: "string" }, description: { type: "string" }, kind: { type: "string" }, scope: { type: "string", enum: ["company", "client", "campaign"] },
          tags: { type: "array", items: { type: "string" } }, sharedWith: { type: "array", items: { type: "string" } },
          assetId: { type: "string" }, referenceAssetIds: { type: "array", items: { type: "string" } },
          content: { type: "object" }, status: { type: "string", enum: ["active", "archived"] }, approved: { type: "boolean" },
        },
      },
    },
    {
      name: TOOLS.incrementalEdit,
      displayName: "Edição incremental: ajustar preservando camadas aprovadas",
      description:
        "Aplica ajustes incrementais em uma criação existente (run/project/artifact) preservando elementos não envolvidos: alterar headline/body/CTA, substituir produto/logo por assetId, mudar fundo, corrigir iluminação, regenerar cena específica, alterar narração, adaptar formato (1:1/9:16/16:9/1080x1920) ou aplicar estilo. Gera nova versão do projeto com lineage de artefato derivado, renderiza, revisa e entrega somente se aprovado; pós-processa por linguagem natural (LLM quando configurado/autorizado, parser determinístico como fallback).",
      parametersSchema: {
        type: "object",
        properties: {
          runId: { type: "string" }, sourceRunId: { type: "string" }, projectId: { type: "string" }, artifactId: { type: "string" },
          instruction: { type: "string", description: "Pedido de ajuste em linguagem natural (ex.: alterar apenas a headline para \"X\", trocar produto pelo assetId..., regenerar cena 2, adaptar para 9:16)." },
          prompt: { type: "string" }, objective: { type: "string" }, adjustment: { type: "string" },
          operations: { type: "array", items: { type: "object" }, description: "Operações estruturadas opcionais (set_headline, set_body, set_cta, set_text, update_layer, replace_layer_source, remove_layer, add_layer, set_background, adjust_lighting, regenerate_background, regenerate_scene, replace_narration, adapt_format, apply_style)." },
          brief: { type: "object" }, spec: { type: "object", description: "Sobrescritas de especificação (quality, threshold, maxAttempts, maxCostCents, authorizeSpend, videoMode, providerId, model etc.)." },
          name: { type: "string" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
      },
    },
    {
      name: TOOLS.providerUsage,
      displayName: "Governança: consumo de provedores",
      description: "Observabilidade de consumo dos provedores externos/locais: chamadas por provedor/modelo/operação/status, custo em centavos, falhas e filtros por job/provider/status/período. Base para controle orçamentário e auditoria BYOK.",
      parametersSchema: {
        type: "object",
        properties: {
          jobId: { type: "string" }, providerId: { type: "string" }, status: { type: "string" },
          since: { type: "string", description: "ISO date/time mínimo" }, limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.videoAnalyze,
      displayName: "ReaVideo: analisar referência audiovisual (VIDEO.md)",
      description:
        "Analisa um vídeo de referência com o componente gerenciado ReaVideo (local/offline): decomposição por cenas, keyframes, enquadramento/câmera/iluminação, ritmo/transições, legendas/packaging, separação de voz/música/efeitos, técnicas de produção, evidências vs inferências com confiança e pacote VIDEO.md/breakdown.json/report. Persiste na biblioteca e memória criativa com isolamento empresa/cliente/campanha. Opcionalmente enriquece com modelo multimodal via Provider Gateway (useGateway=true; respeita BYOK, capacidades, orçamento e authorizeSpend) e aplica a revisão no breakdown/VIDEO.md. Use action=get/query/sections com analysisId para consultar seletivamente sem reprocessar.",
      parametersSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["analyze", "get", "query", "sections"], description: "analyze (padrão) executa; get/query/sections retornam conhecimento persistido seletivamente." },
          analysisId: { type: "string" }, source: sourceSchema, assetId: { type: "string", description: "Ativo de vídeo da biblioteca." },
          clientId: { type: "string" }, campaignId: { type: "string" },
          language: { type: "string", enum: ["en", "zh", "pt"], description: "Idioma do relatório/conhecimento (pt usa en no ReaVideo e tradução dos campos SquadIA)." },
          useGateway: { type: "boolean", description: "Habilita enriquecimento multimodal via Provider Gateway (requer provedor configurado/autorização de gasto)." },
          providerId: { type: "string" }, model: { type: "string" }, authorizeSpend: { type: "boolean" },
          authorizedUse: { type: "boolean", description: "Confirma que o usuário tem autorização para analisar o vídeo de referência (obrigatório para origem bruta)." },
          question: { type: "string", description: "Pergunta em linguagem natural para orientar o enriquecimento multimodal ou a consulta seletiva." },
          sections: { type: "array", items: { type: "string" }, description: "Seções VIDEO.md para consulta seletiva: video, timeline, content, cast, sound, rhythm, packaging, remake, shots, look, moments." },
          options: { type: "object", description: "Opções ReaVideo: ocr, ocrLang, packaging, stems, moments, force, maxImages, includeRaw." },
          force: { type: "boolean" }, approved: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.videoDecompose,
      displayName: "ReaVideo: decompor vídeo em cenas e keyframes",
      description:
        "Executa a decomposição determinística local do ReaVideo (sem VLM obrigatório): cortes/cenas, durações, transições, keyframes, packaging/OCR, áudio separado e breakdown.json/VIDEO.md. Reutiliza análise em cache para o mesmo vídeo/escopo. Retorna cenas, keyframes, evidências medidas e limitações explícitas; para análise semântica completa use creative_video_analyze.",
      parametersSchema: {
        type: "object",
        properties: {
          analysisId: { type: "string" }, source: sourceSchema, assetId: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, language: { type: "string", enum: ["en", "zh"] },
          authorizedUse: { type: "boolean" }, options: { type: "object" }, force: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.storyboardExtract,
      displayName: "ReaVideo: extrair storyboard editável",
      description:
        "Extrai um storyboard estruturado squadia.storyboard.v1 a partir da análise ReaVideo (análise por cenas, ritmo, câmera, iluminação e transições), com copy ORIGINAL do briefing (nunca copia textos/personagens/marcas da referência). Persiste cena/timeline no Creative Studio (projeto editável + OTIO) e retorna storyboard, storyboardId, projectId, OTIO e ativos.",
      parametersSchema: {
        type: "object",
        properties: {
          analysisId: { type: "string" }, source: sourceSchema, assetId: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, authorizedUse: { type: "boolean" },
          brief: { type: "object", description: "Briefing original (objective, product, headline, body, callToAction, offer, audience)." },
          headline: { type: "string" }, body: { type: "string" }, callToAction: { type: "string" },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationSeconds: { type: "number" },
          maxScenes: { type: "number" }, createProject: { type: "boolean" }, name: { type: "string" },
          options: { type: "object" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.cameraAnalyze,
      displayName: "ReaVideo: analisar câmera, fotografia e composição",
      description:
        "Analisa câmera/enquadramento/iluminação/composição por cena a partir do ReaVideo (medições + revisão multimodal quando houver), separando evidência observada de inferência e registrando fonte/confiança. Retorna recomendações de reprodução técnica e persiste relatório de câmera como artefato/ativo.",
      parametersSchema: {
        type: "object",
        properties: {
          analysisId: { type: "string" }, source: sourceSchema, assetId: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, authorizedUse: { type: "boolean" },
          options: { type: "object" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.audioSeparate,
      displayName: "ReaVideo: separar voz, música e efeitos",
      description:
        "Separa o áudio do vídeo em stems reais (original, vocals, music, effects) com ReaVideo/ONNX local (UVR MDX-Net + BandIt v2), persiste cada stem como ativo/artefato de áudio com proveniência e retorna métricas de níveis/BPM/fala/música/efeitos. Reutiliza stems já gerados na análise quando disponíveis.",
      parametersSchema: {
        type: "object",
        properties: {
          analysisId: { type: "string" }, source: sourceSchema, assetId: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, authorizedUse: { type: "boolean" },
          options: { type: "object" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.videoReferenceImport,
      displayName: "ReaVideo: importar referência audiovisual autorizada",
      description:
        "Importa um vídeo de referência para a biblioteca criativa e memória (escopo empresa/cliente/campanha), validando autorização de uso, direitos/licença e metadados técnicos. Registra proveniência, SHA-256, duração/dimensões e política de não cópia; retorna ativo e memória video-reference para uso em análises/planejamentos isolados.",
      parametersSchema: {
        type: "object",
        properties: {
          source: sourceSchema, assetId: { type: "string" }, filename: { type: "string" },
          name: { type: "string" }, description: { type: "string" }, tags: { type: "array", items: { type: "string" } },
          clientId: { type: "string" }, campaignId: { type: "string" }, scope: { type: "string", enum: ["company", "client", "campaign"] },
          authorizedUse: { type: "boolean", description: "Atesta autorização para usar o vídeo como referência; obrigatório." },
          rightsHolder: { type: "string" }, authorizationNote: { type: "string" },
          license: { type: "object", description: "Licença/termos: type, holder, url, restrictions, commercialUse, attributionRequired." },
          approved: { type: "boolean" },
        },
        required: ["authorizedUse"],
      },
    },
    {
      name: TOOLS.videoPlan,
      displayName: "ReaVideo: planejar produção original orientada pela referência",
      description:
        "Transforma uma análise ReaVideo em plano de produção ORIGINAL squadia.creative-plan.v1: entende estrutura/técnicas da referência, adapta ritmo/câmera/transições/áudio ao briefing e marca do cliente, gera storyboard e prompts originais por cena, seleciona motores (Skia/FFmpeg/Blender/ComfyUI/gateway) e respeita direitos autorais. Com execute=true dispara o pipeline de produção usando a análise como referência (referenceAnalysisId) sem copiar conteúdo protegido.",
      parametersSchema: {
        type: "object",
        properties: {
          analysisId: { type: "string", description: "Análise ReaVideo que orienta o planejamento." },
          name: { type: "string" }, brief: { type: "object", description: "Briefing original (objective obrigatório, product, offer, audience, headline, body, callToAction...)." },
          spec: { type: "object", description: "Especificação de produção (kind=video, width, height, fps, durationMs, quality, videoMode, clientId, campaignId, referenceAnalysisId etc.)." },
          execute: { type: "boolean", description: "Executa creative_production_run com o plano e referenceAnalysisId." },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["analysisId"],
      },
    },
    {
      name: TOOLS.videoCompare,
      displayName: "ReaVideo: comparar referência e resultado criativo",
      description:
        "Compara estrutura/ritmo/câmera/transições/áudio/overlays/estilo entre a referência e um vídeo produzido (análises ReaVideo), com métricas determinísticas, evidências, sugestões de refinamento e aviso de propriedade intelectual. Aceita analysisIds ou origens de vídeo (analisa em cache quando necessário) e persiste relatório de comparação.",
      parametersSchema: {
        type: "object",
        properties: {
          referenceAnalysisId: { type: "string" }, referenceSource: sourceSchema, referenceAssetId: { type: "string" },
          targetAnalysisId: { type: "string" }, targetSource: sourceSchema, targetAssetId: { type: "string" }, targetArtifactId: { type: "string" },
          clientId: { type: "string" }, campaignId: { type: "string" }, authorizedUse: { type: "boolean" },
          question: { type: "string" }, options: { type: "object" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.hyperframesCreate,
      displayName: "HyperFrames: criar composição audiovisual programática",
      description:
        "Cria uma composição audiovisual original em HTML/CSS/JS/GSAP com HyperFrames a partir de briefing/scenes estruturados ou HTML autoral, preservando fonte editável versionada no Creative Studio (schema squadia.hyperframes.v1). Suporta motion graphics, anúncio, institucional, produto, explicativo, animação tipográfica, legendas dinâmicas, gráficos/dados, 3D via CSS/WebGL e composições multicenas com transições; injeta componentes do Registry instalados; usa marca/ativos aprovados e orientação de técnicas do ReaVideo (referenceAnalysisId) sem copiar conteúdo protegido. Requer componente hyperframes autorizado.",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          prompt: { type: "string", description: "Pedido em linguagem natural (opcional; usado como objective do briefing)." },
          brief: { type: "object", description: "Briefing criativo: objective, product, offer, audience, headline, body, callToAction, mandatoryText, captions, steps, data, metrics, brandName...", additionalProperties: true },
          scenes: { type: "array", items: { type: "object" }, description: "Cenas estruturadas (type title/statement/feature/product/metric/chart/captions/cta/outro/quote, title, body, bullets, captions, data, metrics, duration, transition, motion, html/css/js autorais)." },
          template: { type: "string", description: "Estilo guia: ad, institutional, product, explainer, data, kinetic, vertical, motion." },
          style: { type: "string" }, motion: { type: "string", enum: ["calm", "dynamic", "cinematic", "playful", "corporate"] },
          kind: { type: "string", enum: ["video", "story", "ad", "banner", "thumbnail"] },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationSeconds: { type: "number" },
          palette: { type: "object" }, fonts: { type: "object" },
          referenceAssetIds: { type: "array", items: { type: "string" } },
          assets: { type: "array", items: { type: "object" }, description: "Ativos da biblioteca com assetId, path (assets/...), role (product|logo|hero|media)." },
          components: { type: "array", items: { type: "string" }, description: "Componentes do Registry instalados (ex.: grain-overlay) ou blocos a montar." },
          files: { type: "object", additionalProperties: { type: "string" }, description: "Fontes autorais adicionais (caminho relativo → texto)." },
          html: { type: "string", description: "index.html autoral completo (substitui o gerador; sujeito ao sandbox de segurança)." },
          variables: { type: "object" },
          referenceAnalysisId: { type: "string", description: "Análise ReaVideo autorizada para orientar ritmo/câmera/luz/transições como técnica." },
          clientId: { type: "string" }, campaignId: { type: "string" }, nameProject: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
      },
    },
    {
      name: TOOLS.hyperframesEdit,
      displayName: "HyperFrames: editar composição incrementalmente",
      description:
        "Edita uma composição HyperFrames existente (projeto squadia.hyperframes.v1) por instrução em linguagem natural ou operações estruturadas (set_text, set_style, set_timing, set_attribute, set_variable, set_background, set_transition, replace_asset, add_scene, remove_scene). Usa @hyperframes/sdk para alterar o HTML-fonte preservando elementos não envolvidos, cria nova versão no Creative Studio (histórico/rollback) e retorna changed/preserved/version/timeline. Nunca cria pipeline paralelo: o HTML/CSS/JS continua fonte de verdade.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string", description: "Projeto do Creative Studio com documento HyperFrames." },
          instruction: { type: "string", description: "Instrução natural: ex. 'troque o título para ...', 'deixe o fundo #0b1220', 'adicione uma cena ...'." },
          operations: { type: "array", items: { type: "object" }, description: "Operações estruturadas (type, target, text, style, start, duration, value, scene, sceneId, transition, assetId...)." },
          note: { type: "string" }, clientId: { type: "string" }, campaignId: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.hyperframesPreview,
      displayName: "HyperFrames: preview embarcado e frames de prévia",
      description:
        "Gera prévia verificável de um projeto HyperFrames: valida sandbox, materializa o projeto isolado, captura frames representativos (snapshot) e retorna embed para <hyperframes-player> (player público @hyperframes/player), URL de preview da UI e artefatos de imagem. Útil antes de renderizar para conferir composição, texto e movimento sem exportar o vídeo final.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, at: { type: "array", items: { type: "number" }, description: "Tempos em segundos para frames de prévia." },
          frames: { type: "number" }, width: { type: "number" }, height: { type: "number" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.hyperframesRender,
      displayName: "HyperFrames: renderizar vídeo/sequência",
      description:
        "Renderiza a composição HyperFrames em MP4/WebM/MOV/GIF/PNG-sequence com Chromium headless + FFmpeg gerenciados, em ambiente isolado, sem rede por padrão, timeout/cancelamento/progresso na fila existente. Suporta fps, qualidade (draft/standard/high), resolução (1080p/4K/vertical/square), variáveis e salvamento como artefato no Artifact Manager + ativo na biblioteca. Opcionalmente valida e compara preview × render.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, format: { type: "string", enum: ["mp4", "webm", "mov", "gif", "png-sequence"] },
          fps: { type: "number" }, quality: { type: "string", enum: ["draft", "standard", "high", "delivery", "looks"] },
          resolution: { type: "string", description: "1080p, 4k, portrait, square, landscape, portrait-4k..." },
          width: { type: "number" }, height: { type: "number" },
          variables: { type: "object" }, filename: { type: "string" }, slug: { type: "string" },
          checkPreviewConsistency: { type: "boolean", description: "Captura snapshot e frame do MP4 final para medir consistência preview × render." },
          saveToLibrary: { type: "boolean" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.hyperframesValidate,
      displayName: "HyperFrames: validar composição (lint/check/sandbox/visual review)",
      description:
        "Executa o gate de qualidade HyperFrames: varredura de segurança (sem rede/APIs privilegiadas/Tauri/eval), hyperframes lint, hyperframes check (runtime/layout/contraste/motion em Chrome headless), snapshots representativos e revisão visual no Visual Review Engine (determinística + multimodal via Provider Gateway quando configurado), devolvendo findings com correções, score/dimensões e limitações explícitas. Também compara consistência entre snapshot e render quando solicitado.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, threshold: { type: "number" }, visualReview: { type: "boolean" },
          brief: { type: "string" }, expectedText: { type: "array", items: { type: "string" } },
          at: { type: "array", items: { type: "number" } }, frames: { type: "number" }, samples: { type: "number" },
          authorizeSpend: { type: "boolean" }, visionProvider: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.hyperframesSnapshot,
      displayName: "HyperFrames: capturar frames/keyframes",
      description:
        "Captura snapshots PNG em tempos específicos (ou amostragem uniforme) da composição HyperFrames via Chromium headless, incluindo contact sheet para revisão, e registra os arquivos como artefatos/ativos de imagem. Usa o mesmo motor de seek determinístico do render final.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, at: { type: "array", items: { type: "number" } }, frames: { type: "number" },
          range: { type: "string" }, output: { type: "string" }, zoom: { type: "string" }, angle: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.hyperframesTimeline,
      displayName: "HyperFrames: timeline estruturada e OTIO derivado",
      description:
        "Lê a timeline real do projeto HyperFrames (hyperframes timeline --json), normaliza para squadia.hyperframes-timeline.v1 (trilhas/clipes, tempos absolutos, arquivo/fonte), atualiza a visualização no documento do Studio e exporta OpenTimelineIO Timeline.1 derivado quando solicitado. Documenta limitações: HTML/GSAP é a única fonte de verdade; OTIO representa janelas de clipes, não tweens internos; não há round-trip destrutivo.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, exportOtio: { type: "boolean" }, registerArtifact: { type: "boolean" }, filename: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs,
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.hyperframesCatalogSearch,
      displayName: "HyperFrames: buscar catálogo/Registry de componentes",
      description:
        "Pesquisa o catálogo HyperFrames Registry (blocos e componentes reutilizáveis: transições, títulos, lower thirds, gráficos, texturas) de forma local/offline via CLI/cache do componente, filtrando por query/tipo/tag e indicando quais itens curados estão instalados para uso offline (ex.: grain-overlay, bar-chart-race, cinematic-zoom, lt-clean-bar, whip-pan). Não acessa serviços comerciais nem HeyGen; telemetria desabilitada.",
      parametersSchema: {
        type: "object",
        properties: {
          query: { type: "string" }, type: { type: "string", enum: ["block", "component"] }, tag: { type: "string" }, limit: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.hyperframesExport,
      displayName: "HyperFrames: exportar projeto editável e fonte HTML",
      description:
        "Exporta o projeto-fonte HyperFrames versionado como ZIP editável autocontido: HTML, CSS, JS, GSAP local, ativos (da biblioteca, com escopo validado), hyperframes.json, meta.json, README e avisos de licença. Registra o ZIP como artefato no Artifact Manager e ativo editable-project na biblioteca, preservando proveniência/hash para edição externa ou arquivamento.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, filename: { type: "string" }, includeAssets: { type: "boolean" }, registerArtifact: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    // Three.js real-time 3D production layer (shared by HyperFrames + Creative Studio)
    {
      name: TOOLS.threeSceneCreate,
      displayName: "3D: criar cena Three.js original (produto, logo, embalagem, ambiente, dados, VFX)",
      description:
        "Cria uma cena 3D interativa/animada original no runtime Three.js local (WebGL2, PBR, luzes, sombras, câmera, efeitos, shaders GLSL, partículas, instancing, LOD) com esquema versionado squadia.3d.scene.v1 e fonte editável no Creative Studio. Gera composição HTML compatível com HyperFrames (canvas Three.js sincronizado à timeline GSAP pausada + overlay HTML/CSS, fontes e ativos locais embutidos, sem CDN/rede). Templates: logo, product, commercial, packaging, environment, data, abstract, custom. Usa marca (paleta/logo) e ativos aprovados; Three.js é opcional e escolhido pelo orquestrador quando faz sentido (tempo real/interatividade/3D programático).",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          prompt: { type: "string", description: "Pedido em linguagem natural (ex.: 'embalagem 360 da linha premium', 'logo 3D animado da marca', 'comercial cinematográfico do produto')." },
          brief: { type: "object", description: "Briefing: objective, product, productName, headline, subheadline, offer, callToAction, mandatoryText, eyebrow, brandName, data, metrics...", additionalProperties: true },
          template: { type: "string", enum: ["logo", "product", "commercial", "packaging", "environment", "data", "abstract", "custom"] },
          style: { type: "string" }, motion: { type: "string", enum: ["calm", "dynamic", "cinematic", "playful", "corporate", "smooth"] },
          kind: { type: "string", enum: ["video", "ad", "story", "still", "square", "portrait"] },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationSeconds: { type: "number" }, seed: { type: "number" },
          palette: { type: "object", description: "Sobrescreve cores da marca: primary, secondary, accent, background, surface, text, muted." },
          assets: { type: "array", items: { type: "object" }, description: "Ativos da biblioteca: assetId, path (assets/...), role (logo|product|reference|hdri), contentType, filename." },
          data: { type: "array", items: { type: "object" }, description: "Dados para template data: [{label, value}] (máx. 8)." },
          overlay: { type: "object", description: "Sobrescreve overlay HTML/CSS: eyebrow, headline, subtitle, cta ou elements[]." },
          scene: { type: "object", description: "Documento squadia.3d.scene.v1 autoral (substitui o gerador; sujeito à varredura de segurança)." },
          lightingPreset: { type: "string", enum: ["studio", "product", "cinematic", "soft", "dramatic", "rim", "neon", "outdoor", "golden"] },
          effectsPreset: { type: "string", enum: ["clean", "product", "cinematic", "film", "neon", "soft", "none"] },
          referenceAnalysisId: { type: "string", description: "Análise ReaVideo autorizada para orientar ritmo/câmera/luz como técnica (conteúdo original)." },
          clientId: { type: "string" }, campaignId: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.threeSceneEdit,
      displayName: "3D: editar cena incrementalmente (objetos, materiais, luz, câmera, efeitos, animação)",
      description:
        "Edita uma cena squadia.3d.scene.v1 existente de forma incremental, preservando objetos/materiais/luzes/efeitos/animações não envolvidos, e cria nova versão no Creative Studio (histórico/rollback). Aceita operações estruturadas (update_object, add_object, remove_object, set_material/apply_material, set_environment, apply_lighting_preset, set_lights, add_light, update_light, remove_light, set_camera, animate_camera, set_effects, apply_effects_preset, add_effect, remove_effect, add_animation, remove_animation, set_duration, set_render, set_overlay, add_asset, replace_asset) ou instrução em linguagem natural (cor/material, iluminação, fundo, bloom, câmera, rotação 360°, título, duração). Não reconstrói a cena inteira: aplica apenas o diff.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, instruction: { type: "string" },
          operations: { type: "array", items: { type: "object" }, description: "Operações estruturadas com type e campos específicos." },
          note: { type: "string" }, clientId: { type: "string" }, campaignId: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeModelImport,
      displayName: "3D: importar modelo GLB/glTF (ex.: produzido no Blender)",
      description:
        "Importa um modelo 3D glTF 2.0 (.glb ou .gltf embutido) da biblioteca ou inline (source), valida cabeçalho/JSON, limites e recursos remotos, extrai metadados (malhas, materiais, texturas, animações, extensões Draco/KTX2) e adiciona o modelo à cena Three.js (criando uma cena de estúdio se projectId não for informado). Preserva proveniência/hash e documenta as perdas de fidelidade Blender ⇄ glTF/GLB ⇄ Three.js.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string", description: "Cena existente para receber o modelo; se omitido, cria uma nova cena." },
          assetId: { type: "string", description: "Ativo GLB/glTF da biblioteca." },
          source: sourceSchema,
          filename: { type: "string" }, name: { type: "string" },
          modelId: { type: "string" }, objectName: { type: "string" },
          position: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          rotation: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          scale: { type: "number" },
          materialOverride: { type: "string", description: "Nome de material da cena para sobrescrever todos os materiais do modelo." },
          lightingPreset: { type: "string" }, effectsPreset: { type: "string" },
          width: { type: "number" }, height: { type: "number" }, durationSeconds: { type: "number" },
          clientId: { type: "string" }, campaignId: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.threeMaterialApply,
      displayName: "3D: aplicar material PBR/GLSL/textura/rótulo",
      description:
        "Aplica ou edita material PBR (physical/standard/basic) em um material existente ou objeto da cena Three.js: cor, metalness, roughness, emissive, transmission, clearcoat, ior, opacidade, mapas de textura locais, rótulo de marca (logo/nome/oferta em textura canvas) e shader GLSL seguro. Se o material for compartilhado por vários objetos e o alvo for um objeto, cria clone incremental para não afetar os demais. Gera nova versão do projeto.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, materialId: { type: "string" }, objectId: { type: "string" },
          material: { type: "object", description: "Propriedades do material: type, color, metalness, roughness, emissive, emissiveIntensity, transmission, thickness, ior, clearcoat, clearcoatRoughness, opacity, side, map, normalMap, label, vertexShader, fragmentShader, uniforms...", additionalProperties: true },
          color: { type: "string" }, metalness: { type: "number" }, roughness: { type: "number" },
          emissive: { type: "string" }, emissiveIntensity: { type: "number" }, clearcoat: { type: "number" }, transmission: { type: "number" }, opacity: { type: "number" },
          label: { type: "object", description: "Rótulo de marca desenhado em Canvas: title, subtitle, footer, background, gradientTo, accent, textColor, logoAsset..." },
          note: { type: "string" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeEnvironmentSetup,
      displayName: "3D: configurar ambiente, fundo, HDRI e atmosfera",
      description:
        "Configura o ambiente da cena Three.js: gradiente/cores/estúdio/room, HDRI equirretangular local (RGBE), intensidade de reflexão (PBR IBL via RoomEnvironment/PMREM), cor de fundo e neblina (fog). Sem CDNs: HDRI deve ser ativo local da biblioteca. Gera nova versão preservando objetos/luzes/materiais.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          preset: { type: "string", enum: ["studio", "dark", "light", "neon", "gradient", "color", "room", "hdri"] },
          environment: { type: "object", description: "type, background, skyColor, groundColor, intensity, fog, asset." },
          type: { type: "string", enum: ["color", "gradient", "room", "studio", "hdri"] },
          background: { type: "string" }, skyColor: { type: "string" }, groundColor: { type: "string" },
          intensity: { type: "number" }, fog: { type: "object" },
          assetId: { type: "string" }, assetPath: { type: "string" },
          note: { type: "string" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeLightingSetup,
      displayName: "3D: configurar iluminação física, sombras e presets",
      description:
        "Define a iluminação 3D física da cena: presets (studio, product, cinematic, soft, dramatic, rim, neon, outdoor, golden) ou lista estruturada de luzes (directional, spot, point, ambient, hemisphere) com cor, intensidade, posição, alvo, ângulo, penumbra, distância, decay e sombras (mapSize/bias). Gera nova versão preservando o restante da cena.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, preset: { type: "string", enum: ["studio", "product", "cinematic", "soft", "dramatic", "rim", "neon", "outdoor", "golden"] },
          lights: { type: "array", items: { type: "object" } },
          target: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          note: { type: "string" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeCameraAnimate,
      displayName: "3D: animar câmera cinematográfica (dolly, órbita, fov, alvo)",
      description:
        "Configura ou anima a câmera perspective da cena Three.js com keyframes determinísticos: posição inicial/final, alvo (lookAt), fov e duração/easing (dolly, push-in, órbita, reveal). Também aceita câmera estática (from=to). Gera nova versão preservando objetos/materiais/luzes.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          from: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          to: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          fromTarget: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          toTarget: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          fov: { type: "number" }, fromFov: { type: "number" },
          duration: { type: "number" }, easing: { type: "string", enum: ["linear", "easeIn", "easeOut", "easeInOut", "backOut", "sine"] },
          note: { type: "string" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeEffectsApply,
      displayName: "3D: aplicar pós-processamento (bloom, DOF, vinheta, grão, aberração, grade)",
      description:
        "Aplica efeitos de pós-processamento reais via EffectComposer/WebGL2: bloom (UnrealBloomPass), profundidade de campo (BokehPass), vinheta, grão de filme determinístico por tempo, aberração cromática e color grade. Aceita preset (clean, product, cinematic, film, neon, soft, none) ou lista effects. Gera nova versão preservando a cena.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, preset: { type: "string", enum: ["clean", "product", "cinematic", "film", "neon", "soft", "none"] },
          effects: { type: "array", items: { type: "object" } },
          note: { type: "string" }, issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeScenePreview,
      displayName: "3D: preview embarcado e frames de prévia (WebGL2 real)",
      description:
        "Gera preview verificável da cena Three.js: atualiza o HTML autocontido do Studio (CSP estrita, sem rede), captura frames PNG reais em Chromium headless (WebGL2) via HyperFrames snapshot no mesmo seek determinístico do render e registra os frames como artefatos/ativos. Retorna previewUrl para o viewport interativo e frames para revisão.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, at: { type: "array", items: { type: "number" }, description: "Tempos (s) dos frames de prévia." },
          frames: { type: "number" }, width: { type: "number" }, height: { type: "number" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeSceneRender,
      displayName: "3D: renderizar vídeo MP4/WebM/MOV/GIF ou still de alta resolução",
      description:
        "Renderiza a cena Three.js com Chromium headless WebGL2 + FFmpeg via pipeline HyperFrames (determinístico, offline, timeout/cancelamento/progresso): vídeo MP4/WebM/MOV/GIF ou still PNG/WebP/JPG de alta resolução (ex.: 4096×4096 para anúncio). Salva artefato no Artifact Manager/Artifacts e ativo na biblioteca; mede consistência preview × render e, opcionalmente, benchmark de CPU/GPU/memória/tempo de render.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          mode: { type: "string", enum: ["video", "still", "image"], description: "video (padrão) ou still/image para imagem publicitária de alta resolução." },
          format: { type: "string", enum: ["mp4", "webm", "mov", "gif", "png", "webp", "jpg", "jpeg"] },
          time: { type: "number", description: "Tempo (s) do frame para still; padrão meio da timeline." },
          width: { type: "number" }, height: { type: "number" }, fps: { type: "number" },
          quality: { type: "string", enum: ["draft", "standard", "high", "delivery", "looks"] },
          resolution: { type: "string" }, filename: { type: "string" }, slug: { type: "string" },
          saveToLibrary: { type: "boolean" }, checkPreviewConsistency: { type: "boolean" }, benchmark: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeSceneExport,
      displayName: "3D: exportar projeto editável (ZIP/HTML), cena JSON ou GLB",
      description:
        "Exporta a cena Three.js como projeto editável autocontido (ZIP com scene3d.json, index.html + runtime Three.js local + GSAP + ativos + README/licenças), cena JSON (squadia.3d.scene.v1), HTML autocontido ou GLB real via GLTFExporter no Chromium. Registra artefato no Artifact Manager e ativo na biblioteca, com SHA-256 e limitações de interoperabilidade.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, format: { type: "string", enum: ["zip", "glb", "json", "html"] },
          filename: { type: "string" }, includeAssets: { type: "boolean" }, registerArtifact: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.threeSceneValidate,
      displayName: "3D: validar cena (schema/segurança/lint/check/visual/benchmark/consistência)",
      description:
        "Executa o gate de qualidade da cena Three.js: normalização de schema, varredura de segurança (shaders/ativos sem rede/APIs privilegiadas, limites de polígonos/texturas), verificação de ativos/proveniência, lint/check HyperFrames em Chromium headless (runtime WebGL2, layout, contraste, movimento), snapshots reais, revisão visual determinística (e multimodal quando configurada), benchmark opcional de CPU/GPU/memória/tempo e consistência preview × render. Retorna relatório JSON registrado como artefato.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, threshold: { type: "number" }, visualReview: { type: "boolean" },
          at: { type: "array", items: { type: "number" } }, frames: { type: "number" }, samples: { type: "number" },
          benchmark: { type: "boolean" }, checkPreviewConsistency: { type: "boolean" },
          authorizeSpend: { type: "boolean" }, visionProvider: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    // Landing Page Intelligence & Website Builder (fb28)
    {
      name: TOOLS.landingPageCreate,
      displayName: "Landing Page: criar página profissional orientada à conversão",
      description:
        "Cria uma landing page original e versionada (schema squadia.landing.v1) a partir de linguagem natural/briefing, com inteligência estratégica (objetivo, campanha, público, persona, proposta de valor, diferenciais, objeções, jornada, canal, marca e referências), arquitetura de informação, narrativa, hierarquia visual e estratégia de conversão. Sete arquiteturas distintas: saas, restaurant, launch, lead-capture, agency, digital-product e three-d (produto 3D interativo com Three.js local). Gera código HTML/CSS/JS estático, leve, sem frameworks/CDN, com direção de arte própria, diretrizes anti-AI-slop, SEO, formulários acessíveis com consentimento/UTM, WhatsApp, integrações e ativos visuais originais salvos na Asset Library (logo, hero, mídia, cena 3D). Usa Brand Kit, Asset Library e Creative Memory; nunca inventa depoimentos, clientes, métricas ou certificações.",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          prompt: { type: "string", description: "Pedido em linguagem natural (ex.: 'landing de captação para clínica odontológica com agendamento em duas etapas')." },
          archetype: { type: "string", enum: ["saas", "restaurant", "launch", "lead-capture", "agency", "digital-product", "three-d", "custom"] },
          template: { type: "string", description: "Alias de archetype/estilo (saas, restaurant, launch, lead-capture, agency, digital-product, three-d)." },
          brief: { type: "object", additionalProperties: true, description: "Briefing estratégico: objective, campaign, audience, persona, product, offer, valueProposition, positioning, differentiators[], objections[], journey[], channel, references[], brandName, brandTone, language, contact{whatsapp,phone,email,address,hours}, content{hero,problem,features,faq,pricing,menu,specs,modules,comparison,work,services,form,cta,...}, forms[], integrations, seo, checkoutUrl, assets[]." },
          palette: { type: "object", description: "Sobrescreve paleta: background, surface, surfaceAlt, ink, muted, primary, accent, border, onPrimary." },
          fonts: { type: "object", description: "Sobrescreve fontes locais OFL: display, heading, body, accent (Inter, Poppins, DM Serif Display, Bebas Neue)." },
          logoAssetId: { type: "string" }, assets: { type: "array", items: { type: "object" }, description: "Ativos da biblioteca: {assetId, role: logo|hero|media|product, alt}." },
          referenceAssetIds: { type: "array", items: { type: "string" } },
          referenceAnalysisId: { type: "string", description: "Memória/análise de referência (creative_landing_page_analyze_reference) usada como princípio, sem cópia." },
          style: { type: "string" }, clientId: { type: "string" }, campaignId: { type: "string" },
          saveMemory: { type: "boolean", description: "Salva a direção/estratégia na Creative Memory (padrão true)." },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
    {
      name: TOOLS.landingPageEdit,
      displayName: "Landing Page: edição incremental, IA assistida e rollback",
      description:
        "Edita uma landing page existente sem reconstruir a página: aplica operações estruturadas (update_section, set_section_prop, set_cta, set_theme, set_animations, set_seo, set_integrations, set_form, reorder_sections, move_section, add_section, remove_section, set_ab_variant, set_scene3d) ou instrução em linguagem natural (título, subtítulo, CTA, cores, tema, fontes, animações, mover/remover seção). Cria nova versão no Creative Studio com histórico, comparação e rollback (rollbackVersion).",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          instruction: { type: "string", description: "Ex.: 'troque o título para \"...\"', 'cor primária #0B6B55', 'remova a seção FAQ', 'mova a seção planos para cima'." },
          operations: { type: "array", items: { type: "object" }, description: "Lista de operações estruturadas {type, ...}." },
          rollbackVersion: { type: "number", description: "Restaura o documento da versão indicada como nova versão." },
          note: { type: "string" }, clientId: { type: "string" }, campaignId: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPagePreview,
      displayName: "Landing Page: preview em tempo real (desktop/tablet/mobile)",
      description:
        "Gera preview verificável da landing page em sandbox CSP estrita (sem rede: connect-src 'none', form-action 'none', sem APIs Tauri): materializa o site versionado, captura screenshot real em Chromium headless e retorna previewUrl para o Landing Page Studio (iframe responsivo desktop/tablet/mobile) e editorUrl. O preview usa o mesmo HTML/CSS/JS e o mesmo endpoint de dados do render/export; formulários operam em modo de prévia sem enviar dados.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, viewport: { type: "string", enum: ["desktop", "tablet", "mobile"] },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPageRender,
      displayName: "Landing Page: renderizar screenshots reais e folha de contato",
      description:
        "Renderiza a landing page em Chromium headless real (puppeteer-core local do componente HyperFrames, offline) capturando screenshots full-page em desktop, tablet e mobile, folha de contato comparativa e opcionalmente PDF. Registra os arquivos no Artifact Manager/Artefatos, salva screenshot como ativo na biblioteca e atualiza o thumbnail do projeto; verifica consistência entre preview, render e publicação local.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          viewports: { type: "array", items: { type: "string", enum: ["desktop", "tablet", "mobile"] } },
          formats: { type: "array", items: { type: "string", enum: ["png", "jpeg", "webp", "pdf"] } },
          saveToLibrary: { type: "boolean" }, filename: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPageAudit,
      displayName: "Landing Page: auditoria de qualidade (estética, UX, WCAG 2.2 AA, SEO, CWV, segurança, anti-slop)",
      description:
        "Executa o ciclo de qualidade com Chromium headless real em 3 resoluções: renderiza e captura screenshots, mede overflow horizontal, contraste WCAG 2.2 AA, alvos de toque, rótulos/landmarks, H1, links/imagens quebradas, peso e recursos, erros de console, DOM, formulário funcional (validação/etapas/consentimento/sucesso em prévia), SEO técnico, segurança (sem APIs Tauri/scripts remotos/eval), identidade de marca e heurísticas anti-AI-slop. Inclui análise visual por pixels e, quando provedor de visão estiver configurado e autorizado, revisão multimodal. Não usa mocks; retorna scores, falhas críticas, evidências e artefatos.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, threshold: { type: "number", description: "Nota mínima para aprovação (padrão 85)." },
          visualReview: { type: "boolean", description: "Habilita revisão multimodal quando disponível (requer authorizeSpend)." },
          authorizeSpend: { type: "boolean" }, visionProvider: { type: "string" },
          registerArtifacts: { type: "boolean", description: "Registra screenshots/relatório como artefatos (padrão true)." },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPageOptimize,
      displayName: "Landing Page: otimização automática com ciclos de correção e reavaliação",
      description:
        "Audita a página, aplica correções determinísticas (SEO title/description/OG, contraste AA/AAA de tokens, CTAs genéricos, textos alternativos, rótulos/consentimento/privacidade de formulários, clichês/placeholders, CTA fixo mobile, reversão de risco) e instruções/ops do usuário, e reavalia em ciclos automáticos (padrão 2, máx. 5) até atingir o threshold ou não haver melhora. Persiste uma nova versão versionada com antes/depois dos scores e evidências, sem inventar provas ou resultados.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, instruction: { type: "string" }, operations: { type: "array", items: { type: "object" } },
          cycles: { type: "number" }, threshold: { type: "number" }, registerArtifacts: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPageExport,
      displayName: "Landing Page: exportar código-fonte (ZIP estático, HTML único, projeto React/Astro, JSON)",
      description:
        "Exporta a landing page versionada como: ZIP estático autocontido (index.html + styles.css + app.js + assets-data.js + landing.json editável + assets + fontes OFL + runtime Three.js local quando 3D + README/NOTICE, sem CDN), HTML único autocontido, projeto-fonte React/Vite, projeto-fonte Astro ou JSON squadia.landing.v1. Registra o artefato no Artifact Manager/Artefatos e salva na Asset Library; o site estático funciona offline e independente da infraestrutura do SquadIA (formulários usam endpoint configurado/WhatsApp/fallback explícito).",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, format: { type: "string", enum: ["zip", "html", "react", "astro", "json"] },
          filename: { type: "string" }, includeAssets: { type: "boolean", default: true },
          saveToLibrary: { type: "boolean" }, registerArtifact: { type: "boolean" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPagePublish,
      displayName: "Landing Page: publicar localmente ou em provedores opcionais (Cloudflare Pages, Vercel, Netlify, S3, servidor próprio)",
      description:
        "Publica a landing page versionada. O adaptador local (padrão) grava o site estático no servidor local do SquadIA, expõe URL loopback pública com CSP e ativa captação de leads (consentimento, honeypot, rate limit, UTMs, eventos, webhook/CRM/CDP, distribuição ao SDR) sem credenciais. Adaptadores externos opcionais (cloudflare_pages, vercel, netlify, s3 compatível/R2, custom_server) exigem autorização explícita (authorize=true) e credenciais via secret refs do Paperclip; credenciais nunca são retornadas em logs/resultados. Nenhum fornecedor é obrigatório.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, adapter: { type: "string", enum: ["local", "cloudflare_pages", "vercel", "netlify", "s3", "custom_server"] },
          authorize: { type: "boolean", description: "Obrigatório true para publicar em provedor externo." },
          siteName: { type: "string" }, branch: { type: "string" }, commitMessage: { type: "string" },
          projectName: { type: "string" }, accountId: { type: "string" }, siteId: { type: "string" }, teamId: { type: "string" },
          endpoint: { type: "string" }, bucket: { type: "string" }, region: { type: "string" }, prefix: { type: "string" }, publicBaseUrl: { type: "string" }, apiBaseUrl: { type: "string" },
          tokenRef: { type: "string" }, accessKeyIdRef: { type: "string" }, secretAccessKeyRef: { type: "string" }, sessionTokenRef: { type: "string" }, webhookSecretRef: { type: "string" },
          credentials: { type: "object", description: "Credenciais/refs opcionais (token, accessKeyId, secretAccessKey, sessionToken, webhookSecret e sufixo Ref)." },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPageAbTest,
      displayName: "Landing Page: criar e avaliar testes A/B (variantes, atribuição e estatística)",
      description:
        "Cria/gerencia testes A/B de landing page: define variante B com mudanças estruturadas (headline, CTA, paleta ou operações/instrução), distribui visitantes de forma determinística e persistente no runtime (a página envia variant no lead e nos eventos), gera preview por variante e avalia resultados reais fornecidos (teste z de duas proporções, confiança, lift e recomendação). Nunca inventa resultados ou declara vencedor sem dados/significância.",
      parametersSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" }, action: { type: "string", enum: ["create", "evaluate", "list"], default: "create" },
          testId: { type: "string" }, name: { type: "string" }, hypothesis: { type: "string" }, metric: { type: "string" },
          variant: { type: "object", description: "Mudanças da variante B: headline, subheadline, eyebrow, primaryCta, palette{...}." },
          changes: { type: "array", items: { type: "object" } }, instruction: { type: "string" },
          results: { type: "array", items: { type: "object" }, description: "Resultados observados: [{variant:'a', visitors: 120, conversions: 14}, ...]." },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
        required: ["projectId"],
      },
    },
    {
      name: TOOLS.landingPageAnalyzeReference,
      displayName: "Landing Page: analisar referência visual (Awwwards/Framer/Webflow/Land-book etc.) sem copiar",
      description:
        "Analisa uma referência visual (imagem da biblioteca/fonte, descrição, plataforma e/ou HTML estático informado) para extrair princípios: paleta/contraste/saturação por pixels reais, dimensões, seções, tipografia, movimento e padrões de layout. Pode usar revisão multimodal quando configurada/autorizada. Retorna o que aprender e o que NÃO copiar (política de originalidade), direção recomendada e salva na Creative Memory como style-reference para orientar futuras landings. Não baixa URLs externas automaticamente.",
      parametersSchema: {
        type: "object",
        properties: {
          name: { type: "string" }, platform: { type: "string", enum: ["awwwards", "framer", "webflow", "land-book", "landbook", "custom", "reference"] },
          sourceUrl: { type: "string", description: "URL apenas como metadado/atribuição; não é baixada automaticamente." },
          description: { type: "string" }, traits: { type: "object", description: "Traços observados: palette[], typography, density, sections[], motion[], layoutPatterns[], mood." },
          html: { type: "string", description: "HTML estático de referência (não executado; apenas análise estrutural)." },
          assetId: { type: "string" }, source: sourceSchema,
          clientId: { type: "string" }, campaignId: { type: "string" },
          visualReview: { type: "boolean" }, authorizeSpend: { type: "boolean" }, visionProvider: { type: "string" },
          issueId: { type: "string" }, waitMs: commonOutputProps.waitMs, timeoutSeconds: { type: "number" },
        },
      },
    },
  ],
};

export default manifest;
