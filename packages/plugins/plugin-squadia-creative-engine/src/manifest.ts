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
    "Produção multimídia local-first para agentes: imagens, anúncios, carrosséis, vídeos, motion graphics, narração, transcrição, legendas, mixagem, documentos, apresentações, render HTML/SVG/PDF, conversão/compressão, validação técnica/visual e entrega versionada no Artifact Manager.",
  author: "SquadIA",
  categories: ["automation"],
  capabilities: [
    "agent.tools.register",
    "companies.read",
    "issues.read",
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
        description: "Necessário para usar provedores opcionais (OpenAI-compatível, ComfyUI). O padrão é local-first.",
      },
      allowPaidProviders: { type: "boolean", title: "Permitir provedores pagos" },
      maxExternalCallsPerJob: { type: "number", title: "Máximo de chamadas externas por job", minimum: 1, maximum: 50 },
      maxCostCentsPerJob: { type: "number", title: "Custo máximo por job (centavos)", minimum: 0 },
      openaiBaseUrl: { type: "string", title: "Base URL OpenAI-compatível" },
      openaiApiKey: { type: "string", format: "secret-ref", title: "Segredo da API OpenAI-compatível" },
      openaiImageModel: { type: "string", title: "Modelo de imagem" },
      openaiTtsModel: { type: "string", title: "Modelo de TTS" },
      openaiTtsVoice: { type: "string", title: "Voz de TTS" },
      openaiSttModel: { type: "string", title: "Modelo de transcrição" },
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
            kind: { type: "string", enum: ["image", "video", "tts", "stt"] },
            type: { type: "string", enum: ["openai", "comfyui"] },
            baseUrl: { type: "string" },
            secretRef: { type: "string", format: "secret-ref" },
            model: { type: "string" },
            voice: { type: "string" },
            workflow: { type: "object" },
            checkpoint: { type: "string" },
            enabled: { type: "boolean" },
            costPerCallCents: { type: "number" },
            timeoutMs: { type: "number" },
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
      description: "Lista templates visuais reutilizáveis (embutidos + da empresa) para imagens, carrosséis, vídeo, documentos e apresentações.",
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
        "Gera uma imagem final (anúncio, banner, capa) com composição local usando brand kit/template (provider=local, padrão) ou provedor externo opcional (ComfyUI/OpenAI-compatível) com provider configurado. Sempre entrega arquivo real (PNG/JPEG/WebP/SVG) anexado à issue e registrado no Artifact Manager. Se retornar jobId, aguarde com creative_job_wait.",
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
        "Valida tecnicamente e visualmente um arquivo (anexo/artefato/arquivo): dimensões, formato, proporção, duração, codecs, FPS, páginas, tamanho, estrutura DOCX/PPTX/PDF, legendas, idioma, placeholders, imagem em branco, presença de cores da marca, contraste e frame de vídeo não vazio. Retorna checks pass/warn/fail e sugestões.",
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
  ],
};

export default manifest;
