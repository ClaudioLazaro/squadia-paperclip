# Third-party notices — SquadIA Creative Engine

Este plugin distribui ou baixa os componentes abaixo. Nenhum binário GPL do FFmpeg é embutido ou baixado pelo catálogo padrão.

## Bibliotecas npm (embutidas no runtime do plugin)

| Pacote | Versão | Licença | Projeto |
|---|---|---|---|
| `sharp` | 0.35.6 | Apache-2.0 (binários libvips: LGPL-2.1-or-later) | https://sharp.pixelplumbing.com/ · https://www.libvips.org/ |
| `@resvg/resvg-js` | 2.6.2 | MPL-2.0 | https://github.com/thx/resvg-js |
| `pdf-lib` | 1.17.1 | MIT | https://pdf-lib.js.org/ |
| `docx` | 9.22.0 | MIT | https://docx.js.org/ |
| `pptxgenjs` | 4.0.1 | MIT | https://gitbrent.github.io/PptxGenJS/ |
| `fflate` | 0.8.4 | MIT | https://github.com/101arrowz/fflate |
| `opentype.js` | 1.3.4 | MIT | https://opentype.js.org/ |

## Fontes licenciadas embarcadas (`assets/fonts/`, copiadas para `dist/fonts/`)

| Família | Pesos | Licença | Origem |
|---|---|---|---|
| **Inter** | 400, 600, 700, 800 | SIL Open Font License 1.1 (`OFL-Inter.txt`) | rsms/inter v4.1 (`extras/ttf`) |
| **Poppins** | 400, 600, 700 | SIL Open Font License 1.1 (`OFL-Poppins.txt`) | Google Fonts / Indian Type Foundry |
| **DM Serif Display** | 400 | SIL Open Font License 1.1 (`OFL-DMSerifDisplay.txt`) | Google Fonts |
| **Bebas Neue** | 400 | SIL Open Font License 1.1 (`OFL-BebasNeue.txt`) | Google Fonts |

As fontes são distribuídas junto com o plugin para garantir tipografia consistente e métricas reais (avanços/kerning) em Linux, Windows e macOS sem depender de fontes do sistema. `sharp`/Resvg externos continuam opcionais como fallback para fontes customizadas do cliente.

Os binários nativos por plataforma do `sharp` (`@img/sharp-*`, `@img/sharp-libvips-*`) e do `resvg` (`@resvg/resvg-js-*`) são instalados pelo gerenciador de pacotes conforme a plataforma do build.

## Componentes baixados sob demanda (gerenciador de componentes)

| Componente | Versão/origem | Licença | Tamanho aprox. | Observações |
|---|---|---|---|---|
| FFmpeg + FFprobe (Linux x64/arm64, Windows x64/arm64) | Builds LGPL do BtbN/FFmpeg-Builds, tag fixa `autobuild-2026-12-28-13-27` (`ffmpeg-n9.1-68-g08fe207199-*-lgpl-9.1`) | LGPL-2.1-or-later (build configurado sem componentes GPL) | 51–179 MB | SHA-256 fixado no catálogo. |
| FFmpeg (macOS arm64/x64) | `mt-mograph/ffmpeg-lgpl` 8.1.2 (`--disable-gpl --disable-nonfree --disable-version3`) | LGPL-2.1-or-later | 10–11 MB | Sem FFprobe; o plugin usa fallback de probe via `ffmpeg -i`. |
| Piper TTS | rhasspy/piper `2023.11.14-2` | MIT | 19–26 MB | Requer autorização explícita. |
| Vozes Piper (pt-BR Faber medium, en-US Lessac medium, es-ES Davefx medium) | rhasspy/piper-voices (Hugging Face) | MIT | ~63 MB cada | Requer autorização explícita. |
| whisper.cpp (`whisper-cli`) | ggml-org/whisper.cpp `b5907` | MIT | 4–10 MB | Linux/Windows; requer autorização. |
| Modelos Whisper `ggml-tiny` / `ggml-base` | ggerganov/whisper.cpp (Hugging Face) | MIT | ~74 MB / ~141 MB | Requer autorização explícita. |

URLs, SHA-256 e tamanhos exatos ficam em `src/components.ts` (`COMPONENT_CATALOG`).

## Ferramentas do sistema (não redistribuídas)

- **Chromium/Chrome** (opcional, renderização HTML): não é distribuído pelo plugin. É usado apenas se já estiver instalado ou configurado em `SQUADIA_CHROMIUM_PATH`, com JavaScript desativado e resolução DNS externa bloqueada.
- **tar** (Linux/macOS): usado apenas para extrair arquivos `.tar.xz` verificados por SHA-256.

## Texto de licença LGPL (FFmpeg)

FFmpeg é software livre licenciado sob LGPL-2.1-or-later (https://ffmpeg.org/legal.html). As builds usadas são configuradas sem componentes GPL (`--enable-gpl` ausente). O código-fonte do FFmpeg está disponível em https://ffmpeg.org/download.html e o script de build das builds LGPL em https://github.com/BtbN/FFmpeg-Builds e https://github.com/mt-mograph/ffmpeg-lgpl.
