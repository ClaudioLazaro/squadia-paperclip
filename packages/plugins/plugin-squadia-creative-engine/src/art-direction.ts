import { createHash } from "node:crypto";
import { CreativeError } from "./errors.js";
import type { BrandKit, BrandPalette, JsonObject } from "./types.js";

export type SegmentId =
  | "health" | "food" | "tech" | "retail" | "beauty" | "realestate"
  | "education" | "fitness" | "legal" | "finance" | "industry"
  | "tourism" | "pets" | "services" | "generic";

export interface ArtDirectionBrief {
  objective?: string;
  product?: string;
  offer?: string;
  audience?: string;
  channel?: string;
  format?: string;
  segment?: string;
  tone?: string;
  mood?: string;
  keywords?: string[];
  mandatoryElements?: string[];
  forbiddenElements?: string[];
  references?: string[];
  language?: string;
  callToAction?: string;
  headline?: string;
  body?: string;
  assetRequests?: string[];
}

export interface MoodboardReference {
  title: string;
  description: string;
  elements: string[];
  palette: string[];
}

export interface ArtDirectionPlan {
  schema: "squadia.art-direction.v1";
  id?: string;
  companyId?: string;
  createdAt?: string;
  segment: SegmentId;
  segmentLabel: string;
  name: string;
  conceptName: string;
  creativeConcept: string;
  rationale: string;
  visualLanguage: {
    style: string;
    keywords: string[];
    moodboard: MoodboardReference[];
    doList: string[];
    avoidList: string[];
  };
  photography: {
    subject: string;
    lighting: string;
    framing: string;
    lens: string;
    depthOfField: string;
    colorTreatment: string;
  };
  composition: {
    layoutStyle: "editorial-left" | "full-bleed" | "split-grid" | "type-led" | "framed-card" | "centered-formal" | "kinetic-diagonal";
    grid: string;
    hierarchy: string;
    balance: string;
    focalPoint: string;
    density: "airy" | "balanced" | "dense";
    safeAreaPct: number;
    whitespaceRatio: number;
    alignment: "left" | "center";
    imageTreatment: string;
  };
  typography: {
    headingFont: string;
    bodyFont: string;
    headingWeight: number;
    headingCase: "original" | "uppercase";
    scaleRatio: number;
    tracking: number;
    maxTitleLines: number;
    bodyLineHeight: number;
    pairingRationale: string;
  };
  color: {
    palette: BrandPalette;
    derivedFromBrand: boolean;
    mode: "light" | "dark";
    backgroundStyle: "solid" | "tonal" | "photo" | "paper" | "grid";
    accentUsage: string;
    contrastStrategy: string;
    gradientPolicy: "none" | "subtle" | "brand-only";
  };
  imagery: {
    mode: "real-photos" | "generated-scenes" | "typographic" | "illustration" | "hybrid";
    assetPrompts: Array<{ purpose: string; prompt: string; negativePrompt: string }>;
    productPhotoGuidance: string;
    backgroundTreatment: string;
    overlayStrategy: string;
  };
  motion: {
    pacing: "calm" | "measured" | "energetic";
    transitions: string[];
    easing: string;
    camera: string;
    typographyAnimation: string;
  };
  avoidPatterns: string[];
  moodboardPalette: string[];
  brief: ArtDirectionBrief;
  seed: string;
}

interface SegmentProfile {
  id: SegmentId;
  label: string;
  keywords: RegExp[];
  concepts: string[];
  style: string;
  visualKeywords: string[];
  palette: BrandPalette;
  headingFont: string;
  bodyFont: string;
  headingWeight: number;
  headingCase: "original" | "uppercase";
  scaleRatio: number;
  tracking: number;
  pairingRationale: string;
  photography: ArtDirectionPlan["photography"];
  composition: Omit<ArtDirectionPlan["composition"], "safeAreaPct" | "whitespaceRatio"> & { safeAreaPct: number; whitespaceRatio: number };
  imageryMode: ArtDirectionPlan["imagery"]["mode"];
  backgroundStyle: ArtDirectionPlan["color"]["backgroundStyle"];
  backgroundTreatment: string;
  overlayStrategy: string;
  productPhotoGuidance: string;
  accentUsage: string;
  contrastStrategy: string;
  gradientPolicy: ArtDirectionPlan["color"]["gradientPolicy"];
  motion: ArtDirectionPlan["motion"];
  moodboard: MoodboardReference[];
  doList: string[];
  avoidList: string[];
  assetSubjects: string[];
}

function palette(primary: string, secondary: string, accent: string, background: string, surface: string, text: string, muted: string, gradient?: string[]): BrandPalette {
  return { primary, secondary, accent, background, surface, text, muted, ...(gradient ? { gradient } : {}) };
}

const PROFILES: Record<SegmentId, SegmentProfile> = {
  health: {
    id: "health",
    label: "Saúde, clínicas e bem-estar",
    keywords: [/sa[uú]de/i, /cl[ií]nica/i, /odonto/i, /dent/i, /m[eé]dic/i, /terap/i, /psic[oó]log/i, /fisioterap/i, /hospital/i, /est[eé]tica facial/i, /nutri/i, /bem-estar/i],
    concepts: ["Cuidado que se vê", "Precisão que acolhe", "Confiança em cada detalhe", "Leveza com autoridade"],
    style: "Editorial clinics: fotografia humana e luminosa, tipografia serifada confiante, muito respiro e prova social sóbria.",
    visualKeywords: ["luz natural suave", "tons serenos", "espaço em branco generoso", "textura de papel", "sorriso espontâneo"],
    palette: palette("#1F4E4A", "#A7C7B8", "#E0A96D", "#F7F4EE", "#FFFFFF", "#16302D", "#5E736F"),
    headingFont: "DM Serif Display", bodyFont: "Inter", headingWeight: 400, headingCase: "original", scaleRatio: 1.333, tracking: -0.01,
    pairingRationale: "Serifada editorial transmite tradição e cuidado; Inter garante clareza em textos de apoio e agendamento.",
    photography: { subject: "Pessoa real em momento de cuidado, expressão espontânea e olhar confiante", lighting: "Luz natural lateral difusa (janela), sombras suaves e contraste moderado", framing: "Plano médio ou close humano com regra dos terços; olhar com direção para o texto", lens: "50–85mm com profundidade de campo rasa", depthOfField: "Fundo limpo e levemente desfocado, ambiente reconhecível", colorTreatment: "Cores quentes e naturais, pele autêntica, sem filtro pesado" },
    composition: { layoutStyle: "editorial-left", grid: "Coluna editorial à esquerda com imagem sangrada ou painel fotográfico à direita", hierarchy: "Manchete serifada em 2–3 linhas, subtítulo objetivo e CTA discreto com alto contraste", balance: "Assimétrico equilibrado com bastante área negativa", focalPoint: "Rosto ou marca no terço superior; CTA no terço inferior", density: "airy", safeAreaPct: 8, whitespaceRatio: 0.42, alignment: "left", imageTreatment: "Máscara de canto arredondado sutil ou corte editorial reto; sem filtros neon" },
    imageryMode: "hybrid", backgroundStyle: "tonal", backgroundTreatment: "Fundo creme/tom claro sólido com painel tonal; fotografia apenas na área reservada",
    overlayStrategy: "Sem overlay escuro sobre rosto; se houver texto sobre foto, usar painel sólido claro com contraste AA",
    productPhotoGuidance: "Pessoa real e ambiente da clínica; evitar banco de imagens genérico com jaleco encenado e dentes artificiais",
    accentUsage: "Acento quente apenas em CTA e pequenos marcadores (linha ou selo), nunca em grandes áreas",
    contrastStrategy: "Texto escuro sobre fundo claro; CTA em cor primária escura com texto branco (contraste ≥ 4.5:1)",
    gradientPolicy: "none",
    motion: { pacing: "calm", transitions: ["fade suave", "reveal por máscara horizontal"], easing: "ease-out cúbico", camera: "push-in lento de 3–5%", typographyAnimation: "entrada por linha com 120ms de defasagem" },
    moodboard: [
      { title: "Luz de janela", description: "Retrato real com luz lateral suave, pele natural e fundo claro", elements: ["luz natural", "close humano", "contraste suave"], palette: ["#F7F4EE", "#A7C7B8", "#1F4E4A"] },
      { title: "Papel e serifa", description: "Cartão editorial com manchete serifada, linhas finas e muito respiro", elements: ["tipografia serifada", "fio fino", "área negativa"], palette: ["#F7F4EE", "#16302D", "#E0A96D"] },
      { title: "Prova sóbria", description: "Selo discreto de avaliação e detalhe arquitetônico da clínica", elements: ["textura", "detalhe", "confiança"], palette: ["#FFFFFF", "#5E736F", "#1F4E4A"] },
    ],
    doList: ["Valorizar rosto e expressão humana", "Usar área negativa para dar calma", "Manter CTA claramente destacado"],
    avoidList: ["Neon e gradientes saturados", "Círculos decorativos genéricos", "Estoque com pose artificial", "Textos longos sobre foto"],
    assetSubjects: ["retrato autêntico em ambiente de clínica com luz natural suave", "detalhe arquitetônico limpo do consultório com tons claros", "close de cuidado humano espontâneo"],
  },
  food: {
    id: "food",
    label: "Gastronomia, restaurantes e delivery",
    keywords: [/restaurante/i, /delivery/i, /food/i, /gastronom/i, /lanch/i, /burguer|burger/i, /pizza/i, /caf[eé]/i, /padaria/i, /a[cç]a[ií]/i, /comida/i, /cozinha/i, /card[aá]pio/i, /ifood/i, /marmita/i, /doce/i],
    concepts: ["Sabor que chega quente", "Desejo em primeiro plano", "Feito para dar água na boca", "Energia que entrega"],
    style: "Food editorial apetitoso: close-ups texturizados, luz quente, blocos de cor ousados e tipografia condensada de impacto.",
    visualKeywords: ["close apetitoso", "vapor e textura", "luz quente", "cor saturada", "composição dinâmica"],
    palette: palette("#D94F2B", "#F2B134", "#2F3E2A", "#FFF6E9", "#2A1D17", "#2A1D17", "#7A5C4D"),
    headingFont: "Bebas Neue", bodyFont: "Poppins", headingWeight: 400, headingCase: "uppercase", scaleRatio: 1.5, tracking: 0.01,
    pairingRationale: "Bebas Neue dá impacto de cardápio e urgência; Poppins arredondada mantém leitura amigável para oferta e preço.",
    photography: { subject: "Produto em close extremo com textura visível, vapor ou movimento sutil", lighting: "Luz quente lateral/traseira (golden hour de estúdio) com brilho em gotas e bordas", framing: "Close 45° ou top-down com o produto ocupando 55–75% do quadro; espaço para texto em bloco sólido", lens: "85–100mm macro, profundidade rasa no fundo", depthOfField: "Foco no primeiro plano do alimento, fundo apetitoso desfocado", colorTreatment: "Saturação alta e quente, contraste firme, sem filtros lavados" },
    composition: { layoutStyle: "full-bleed", grid: "Foto sangrada com bloco de cor sólida em diagonal/terço para texto", hierarchy: "Manchete condensada enorme + oferta em destaque + CTA com forma sólida", balance: "Dinâmico com diagonal e tensão controlada", focalPoint: "Produto no centro/terço e CTA no canto inferior", density: "balanced", safeAreaPct: 6, whitespaceRatio: 0.22, alignment: "left", imageTreatment: "Corte fechado com máscara angular ou arco; sem contorno decorativo" },
    imageryMode: "generated-scenes", backgroundStyle: "photo", backgroundTreatment: "Fotografia do produto em close com mesa ou superfície de contraste; cor sólida da marca como bloco de apoio",
    overlayStrategy: "Bloco de cor sólido atrás do texto, nunca texto direto sobre comida sem contraste",
    productPhotoGuidance: "Preservar forma, cor, cobertura e embalagem do produto; não inventar ingredientes; usar fotos reais quando existirem",
    accentUsage: "Amarelo mostarda em preço/selo e CTA; verde escuro em texto sobre fundo claro",
    contrastStrategy: "Blocos sólidos de alto contraste; evitar texto fino sobre foto",
    gradientPolicy: "none",
    motion: { pacing: "energetic", transitions: ["corte seco no ritmo", "slide diagonal", "zoom de produto"], easing: "ease-out back para entrada e ease-in-out para respiro", camera: "push-in rápido de 8% no produto", typographyAnimation: "manchete entra por máscara com escala 0.94→1" },
    moodboard: [
      { title: "Close apetitoso", description: "Macro de produto com luz dourada e vapor, fundo desfocado", elements: ["macro", "luz quente", "textura"], palette: ["#D94F2B", "#F2B134", "#2A1D17"] },
      { title: "Bloco de sabor", description: "Fundo fotográfico com faixa de cor sólida e tipografia condensada gigante", elements: ["bloco de cor", "tipografia alta", "diagonal"], palette: ["#FFF6E9", "#D94F2B", "#2A1D17"] },
      { title: "Cardápio urbano", description: "Textura de papel e selo de oferta com número grande", elements: ["selo", "preço grande", "energia"], palette: ["#F2B134", "#2F3E2A", "#FFF6E9"] },
    ],
    doList: ["Colocar o produto como protagonista", "Usar close e textura real", "Destacar oferta/preço em selo sólido"],
    avoidList: ["Fotos de banco com prato frio e vazio", "Gradientes pastel", "Círculos decorativos", "Texto pequeno demais sobre a foto"],
    assetSubjects: ["close macro de produto gastronômico com luz quente lateral e vapor sutil", "superfície de mesa rústica com ingredientes frescos e luz dourada", "embalagem de delivery em fundo de cor sólida com sombra direcional"],
  },
  tech: {
    id: "tech",
    label: "Tecnologia, SaaS e produtos digitais",
    keywords: [/tecnolog/i, /saas/i, /software/i, /app\b/i, /plataforma/i, /startup/i, /ti\b/i, /dados/i, /ia\b/i, /intelig[eê]ncia artificial/i, /automa[cç][aã]o/i, /api/i, /digital/i, /fintech/i],
    concepts: ["Clareza que escala", "Complexidade domada", "Precisão em movimento", "Sistema que trabalha por você"],
    style: "Tech editorial contemporâneo: grade precisa, tipografia geométrica, contraste alto e abstrações funcionais (linhas, dados, luz dura), sem clichês de robô.",
    visualKeywords: ["grade modular", "luz dura e sombra nítida", "interface real", "contraste alto", "detalhe geométrico"],
    palette: palette("#0E1726", "#4F8CFF", "#B7F34A", "#0B1220", "#121C2E", "#F3F6FB", "#93A4BC"),
    headingFont: "Poppins", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.25, tracking: -0.02,
    pairingRationale: "Poppins geométrica em títulos passa modernidade; Inter em corpo mantém legibilidade em UI e números.",
    photography: { subject: "Produto/interface em uso real ou detalhe abstrato de luz e estrutura, nunca robô genérico", lighting: "Luz dura direcional com sombra nítida e recortes gráficos", framing: "Assimetria modular; detalhe macro de tela/textura ou pessoa usando o produto", lens: "35mm para contexto ou 100mm macro para detalhe", depthOfField: "Cena nítida com planos recortados graficamente", colorTreatment: "Contraste frio com acento elétrico único; preto/azul profundo como base" },
    composition: { layoutStyle: "split-grid", grid: "Grade de 12 colunas com módulos assimétricos e linhas de 1px", hierarchy: "Título curto de 2 linhas, dado/benefício em destaque e CTA retangular", balance: "Assimétrico com âncora em canto e muito contraste", focalPoint: "Ponto de dado/benefício + interface ou detalhe luminoso", density: "balanced", safeAreaPct: 7, whitespaceRatio: 0.34, alignment: "left", imageTreatment: "Recorte retangular duro, sem bordas arredondadas; linhas e marcadores funcionais" },
    imageryMode: "hybrid", backgroundStyle: "grid", backgroundTreatment: "Fundo escuro ou claro sólido com grade sutil de baixa opacidade e um detalhe luminoso localizado",
    overlayStrategy: "Texto sempre em área sólida; overlay apenas com gradiente direcional discreto para legibilidade",
    productPhotoGuidance: "Usar capturas reais do produto quando houver; evitar mockups genéricos e ícones decorativos sem função",
    accentUsage: "Acento elétrico em um único ponto focal (dado, CTA ou linha), nunca em grandes áreas",
    contrastStrategy: "Alto contraste com texto quase branco sobre azul-preto e acento reservado a ações",
    gradientPolicy: "subtle",
    motion: { pacing: "measured", transitions: ["wipe por grade", "slide lateral curto", "cut com deslocamento de 24px"], easing: "ease-out quartic", camera: "pan horizontal sutil com parallax entre camadas", typographyAnimation: "linhas reveladas por máscara + contador/linha desenhando" },
    moodboard: [
      { title: "Grade precisa", description: "Composição modular escura com linhas finas e um bloco de dado luminoso", elements: ["grade", "contraste", "dado"], palette: ["#0B1220", "#4F8CFF", "#B7F34A"] },
      { title: "Interface em uso", description: "Close de tela real com luz dura e recorte gráfico", elements: ["produto real", "luz dura", "detalhe"], palette: ["#121C2E", "#F3F6FB", "#4F8CFF"] },
      { title: "Sinal elétrico", description: "Acento lime mínimo sobre base escura e tipografia geométrica", elements: ["acento único", "geometria", "foco"], palette: ["#0E1726", "#B7F34A", "#93A4BC"] },
    ],
    doList: ["Usar grade e alinhamento óptico", "Mostrar produto/dado real", "Reservar o acento para um foco"],
    avoidList: ["Robôs e cérebros flutuantes", "Gradientes roxo-azul genéricos", "Círculos decorativos", "Texto solto sem hierarquia"],
    assetSubjects: ["detalhe abstrato de luz dura sobre estrutura geométrica azul-escura", "close de tela de produto real com reflexo controlado", "textura de grade técnica com um ponto de luz lime"],
  },
  retail: {
    id: "retail",
    label: "Varejo, moda e lifestyle",
    keywords: [/varejo/i, /loja/i, /e-?commerce/i, /moda/i, /roupa/i, /cal[cç]ado/i, /acess[oó]rio/i, /produto f[ií]sico/i, /promo[cç][aã]o/i, /outlet/i, /cole[cç][aã]o/i],
    concepts: ["Desejo em foco", "Escolha com assinatura", "Destaque que veste", "Novo olhar, mesma essência"],
    style: "Varejo editorial: produto herói com luz de estúdio, contraste de cor e layout limpo com sensação de vitrine.",
    visualKeywords: ["produto herói", "sombra direcional", "fundo limpo", "recorte preciso", "tipografia firme"],
    palette: palette("#1C1B1A", "#E7D8C9", "#B85C38", "#F7F3EE", "#FFFFFF", "#1C1B1A", "#6E645D"),
    headingFont: "Poppins", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.333, tracking: -0.015,
    pairingRationale: "Poppins Bold dá presença de vitrine; Inter mantém informações de produto e preço legíveis.",
    photography: { subject: "Produto isolado ou modelo com pose natural e recorte preciso", lighting: "Softbox lateral com sombra direcional definida e realce de material", framing: "Produto herói centralizado ou à direita com área de texto à esquerda", lens: "50–85mm de estúdio com perspectiva neutra", depthOfField: "Produto totalmente nítido, fundo sólido ou gradiente tonal discreto", colorTreatment: "Cor fiel ao produto, contraste firme e fundo neutro" },
    composition: { layoutStyle: "framed-card", grid: "Card/moldura com produto em destaque e faixa de informação", hierarchy: "Nome curto, benefício em uma linha, preço/selo e CTA", balance: "Simétrico com respiro, ou split 60/40", focalPoint: "Produto e selo de oferta", density: "airy", safeAreaPct: 8, whitespaceRatio: 0.4, alignment: "left", imageTreatment: "Recorte limpo com máscara retangular ou arco; sombra direcional real" },
    imageryMode: "hybrid", backgroundStyle: "solid", backgroundTreatment: "Fundo neutro da marca ou tom da coleção com uma faixa/bloco de cor de apoio",
    overlayStrategy: "Informação em painel sólido separado do produto; sem texto sobre o produto",
    productPhotoGuidance: "Preservar cor, tecido, textura e silhueta do produto; não alterar logotipos ou detalhes de fabricação",
    accentUsage: "Acento no selo de oferta e CTA; preto para tipografia principal",
    contrastStrategy: "Preto sobre claro; CTA em preto ou acento com contraste ≥ 4.5:1",
    gradientPolicy: "none",
    motion: { pacing: "measured", transitions: ["slide lateral de produto", "fade com sombra", "recorte por máscara"], easing: "ease-out cubic", camera: "pan suave de 2–4% com parallax de produto", typographyAnimation: "selo entra com leve escala e rotação zero" },
    moodboard: [
      { title: "Vitrine limpa", description: "Produto herói com sombra direcional sobre fundo neutro", elements: ["produto isolado", "sombra", "respiro"], palette: ["#F7F3EE", "#1C1B1A", "#B85C38"] },
      { title: "Card de oferta", description: "Bloco de cor com selo e preço grande ao lado do produto", elements: ["selo", "bloco de cor", "hierarquia"], palette: ["#E7D8C9", "#1C1B1A", "#B85C38"] },
      { title: "Detalhe de material", description: "Macro de textura e costura com luz lateral", elements: ["macro", "textura", "qualidade"], palette: ["#FFFFFF", "#6E645D", "#1C1B1A"] },
    ],
    doList: ["Produto sempre nítido e protagonista", "Fundo neutro para destacar cor real", "Preço/oferta em selo legível"],
    avoidList: ["Fundo com excesso de elementos", "Distorcer proporção do produto", "Gradientes chamativos", "Tipografia decorativa demais"],
    assetSubjects: ["produto de varejo isolado em estúdio com sombra direcional e fundo neutro", "close macro de textura e acabamento do produto", "composição de vitrine minimalista com bloco de cor"],
  },
  beauty: {
    id: "beauty",
    label: "Beleza, cosméticos e estética",
    keywords: [/beleza/i, /cosm[eé]t/i, /maquiagem/i, /perfum/i, /skincare/i, /cabelo/i, /sal[aã]o/i, /barbearia/i, /est[eé]tica/i],
    concepts: ["Ritual de cuidado", "Brilho natural", "Autocuidado com intenção", "Textura que seduz"],
    style: "Beleza editorial: macros de textura, luz suave e íntima, pele real e paleta sofisticada de baixo ruído.",
    visualKeywords: ["macro de textura", "pele real", "luz suave", "tons neutros", "sensorial"],
    palette: palette("#23201E", "#E8D5C4", "#C4A484", "#F6F0EA", "#FFFFFF", "#23201E", "#74665C"),
    headingFont: "DM Serif Display", bodyFont: "Poppins", headingWeight: 400, headingCase: "original", scaleRatio: 1.4, tracking: 0.01,
    pairingRationale: "Serifada elegante para desejo e sofisticação; Poppins para instruções e benefícios com clareza.",
    photography: { subject: "Pele real, textura de produto e gesto de aplicação em close", lighting: "Luz difusa ampla com reflexo suave em pele e embalagem", framing: "Macro ou close íntimo com recorte editorial e espaço para tipografia", lens: "90–100mm macro com fundo cremoso", depthOfField: "Foco seletivo em textura e gota/brilho", colorTreatment: "Tons quentes e naturais, saturação controlada, realce de textura" },
    composition: { layoutStyle: "framed-card", grid: "Composição editorial com moldura fina e macro sangrado no topo/base", hierarchy: "Manchete serifada curta, benefício sensorial, CTA fino", balance: "Centralizado com assimetria no recorte fotográfico", focalPoint: "Textura/brilho do produto", density: "airy", safeAreaPct: 9, whitespaceRatio: 0.45, alignment: "left", imageTreatment: "Moldura fina, arco ou recorte orgânico contido; sem brilhos neon" },
    imageryMode: "generated-scenes", backgroundStyle: "paper", backgroundTreatment: "Fundo creme/neutro com textura de papel sutil e bloco tonal",
    overlayStrategy: "Texto em área limpa, nunca sobre pele; contraste por painel claro",
    productPhotoGuidance: "Preservar embalagem, cor e rótulo do produto; não alterar a fórmula visual ou logotipo",
    accentUsage: "Bronze/dourado discreto em detalhes e CTA; preto quente para títulos",
    contrastStrategy: "Marrom profundo sobre creme; CTA escuro com texto claro",
    gradientPolicy: "subtle",
    motion: { pacing: "calm", transitions: ["fade suave", "reveal por luz passando"], easing: "ease-in-out sine", camera: "macro deslizando lentamente", typographyAnimation: "linhas entram com tracking suave" },
    moodboard: [
      { title: "Textura íntima", description: "Macro de creme/gota com luz difusa e fundo creme", elements: ["macro", "brilho suave", "sensorial"], palette: ["#F6F0EA", "#E8D5C4", "#C4A484"] },
      { title: "Pele real", description: "Close de pele com textura natural e luz ampla", elements: ["pele real", "luz difusa", "autenticidade"], palette: ["#FFFFFF", "#23201E", "#C4A484"] },
      { title: "Moldura editorial", description: "Card com fio fino, tipografia serifada e muito espaço", elements: ["moldura fina", "serifa", "respiro"], palette: ["#F6F0EA", "#23201E", "#74665C"] },
    ],
    doList: ["Usar macro real de textura", "Manter paleta contida e sofisticada", "Deixar área limpa para respiro"],
    avoidList: ["Pele plastificada por IA", "Neon e alto contraste artificial", "Círculos e brilhos genéricos", "Excesso de textos"],
    assetSubjects: ["macro de textura de creme cosmético com luz difusa e fundo neutro", "close natural de pele e gesto de aplicação com luz ampla", "embalagem cosmética sobre papel texturizado com sombra suave"],
  },
  realestate: {
    id: "realestate",
    label: "Imobiliário e arquitetura",
    keywords: [/imobili[aá]ria/i, /im[oó]vel/i, /apartamento/i, /casa/i, /arquitet/i, /incorpora/i, /condom[ií]nio/i, /lote/i, /aluguel/i, /decorad/i],
    concepts: ["Espaço para viver", "Luz que valoriza o lar", "Endereço com propósito", "Arquitetura que acolhe"],
    style: "Arquitetônico editorial: fotografia ampla em golden hour, linhas limpas, serifa elegante e paleta terrosa.",
    visualKeywords: ["golden hour", "linhas arquitetônicas", "espaço", "tonalidade terrosa", "serifa editorial"],
    palette: palette("#23352D", "#C9B79C", "#A66B45", "#F5F1EA", "#FFFFFF", "#1E2A24", "#66756E"),
    headingFont: "DM Serif Display", bodyFont: "Inter", headingWeight: 400, headingCase: "original", scaleRatio: 1.4, tracking: -0.005,
    pairingRationale: "Serifada editorial combina com arquitetura e patrimônio; Inter dá precisão a metragem e localização.",
    photography: { subject: "Arquitetura, interiores e luz do fim do dia com presença humana opcional", lighting: "Golden hour com luz lateral quente e sombras longas", framing: "Grande angular arquitetônico corrigido ou plano médio de interior com luz entrando", lens: "24–35mm corrigido para arquitetura; 50mm para detalhes", depthOfField: "Cena ampla nítida com primeiro plano de apoio", colorTreatment: "Tons terrosos naturais, contraste médio, pele e madeira preservadas" },
    composition: { layoutStyle: "editorial-left", grid: "Grade limpa com foto ampla e faixa de informação em painel claro", hierarchy: "Nome do empreendimento/localização, argumento em 1 linha, detalhes e CTA", balance: "Estável com linhas horizontais e área negativa", focalPoint: "Ponto de luz/arquitetura e CTA", density: "balanced", safeAreaPct: 7, whitespaceRatio: 0.35, alignment: "left", imageTreatment: "Corte reto com ampla perspectiva; linhas finas separando dados" },
    imageryMode: "hybrid", backgroundStyle: "photo", backgroundTreatment: "Fotografia ampla do imóvel com painel claro translúcido/sólido para texto",
    overlayStrategy: "Painel claro ou gradiente escuro direcional controlado para leitura sobre foto",
    productPhotoGuidance: "Usar fotos reais do imóvel quando existirem; não distorcer perspectiva ou metragem",
    accentUsage: "Terracota em detalhes de localização e CTA; verde profundo em títulos",
    contrastStrategy: "Verde escuro sobre creme; sobre foto, painel com contraste ≥ 4.5:1",
    gradientPolicy: "subtle",
    motion: { pacing: "calm", transitions: ["fade suave", "pan horizontal arquitetônico"], easing: "ease-in-out cubic", camera: "travelling lateral lento com parallax", typographyAnimation: "dados entram em sequência discreta" },
    moodboard: [
      { title: "Golden hour", description: "Fachada ou interior com luz dourada e sombras longas", elements: ["luz quente", "arquitetura", "amplitude"], palette: ["#F5F1EA", "#C9B79C", "#23352D"] },
      { title: "Planta e texto", description: "Card com linha fina, dados do imóvel e tipografia serifada", elements: ["linhas finas", "dados", "serifa"], palette: ["#FFFFFF", "#1E2A24", "#A66B45"] },
      { title: "Detalhe de material", description: "Close de madeira, pedra ou luz atravessando cortina", elements: ["textura natural", "luz", "detalhe"], palette: ["#C9B79C", "#A66B45", "#F5F1EA"] },
    ],
    doList: ["Mostrar luz natural e amplitude", "Usar dados objetivos em linhas limpas", "Manter paleta terrosa"],
    avoidList: ["Fotos escuras de banco", "Tipografia condensada agressiva", "Gradientes neon", "Excesso de texto sobre a foto"],
    assetSubjects: ["fotografia arquitetônica ampla de interior com luz dourada de fim de tarde", "detalhe de material natural com luz lateral suave", "fachada residencial contemporânea em golden hour"],
  },
  education: {
    id: "education",
    label: "Educação, cursos e mentoria",
    keywords: [/educa/i, /curso/i, /escola/i, /faculdade/i, /mentoria/i, /treinamento/i, /aula/i, /aluno/i, /vestibular/i, /idiomas/i, /ingl[eê]s/i],
    concepts: ["Aprender muda o jogo", "Clareza para avançar", "Próximo nível começa aqui", "Conhecimento que destrava"],
    style: "Educação contemporânea: tipografia expressiva, blocos de cor confiantes, luz clara e energia de progresso sem infantilizar.",
    visualKeywords: ["tipografia expressiva", "blocos de cor", "progresso", "clareza", "energia otimista"],
    palette: palette("#1F3A93", "#F4B942", "#2F6BFF", "#FFF7E8", "#FFFFFF", "#172033", "#5D6884"),
    headingFont: "Poppins", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.333, tracking: -0.015,
    pairingRationale: "Poppins Bold passa confiança e clareza; Inter no corpo mantém leitura longa confortável.",
    photography: { subject: "Pessoa em momento de aprendizado ou conquista, gesto natural e ambiente real", lighting: "Luz ambiente clara e uniforme com realce suave", framing: "Plano médio com espaço lateral para bloco tipográfico", lens: "35–50mm com naturalidade documental", depthOfField: "Fundo levemente desfocado mantendo contexto", colorTreatment: "Cores vivas e limpas, pele natural" },
    composition: { layoutStyle: "type-led", grid: "Bloco tipográfico dominante com cartão de destaque e faixa de passos", hierarchy: "Promessa grande em 2–3 linhas, prova/benefício em cartão, CTA destacado", balance: "Assimétrico com blocos que orientam o olhar", focalPoint: "Palavra-chave da manchete e CTA", density: "balanced", safeAreaPct: 7, whitespaceRatio: 0.3, alignment: "left", imageTreatment: "Recorte em cartão ou faixa, sem máscaras excessivas" },
    imageryMode: "typographic", backgroundStyle: "tonal", backgroundTreatment: "Fundo claro com blocos tonais e marcas de progresso discretas (linhas/etapas)",
    overlayStrategy: "Texto sempre sobre fundo ou cartão sólido de alto contraste",
    productPhotoGuidance: "Preferir pessoas reais em contexto de estudo; evitar imagens genéricas de formatura",
    accentUsage: "Amarelo em destaque de promessa e CTA; azul em blocos de apoio",
    contrastStrategy: "Azul escuro sobre creme; amarelo apenas com texto escuro",
    gradientPolicy: "none",
    motion: { pacing: "energetic", transitions: ["slide de cartão", "revelação sequencial de tópicos"], easing: "ease-out cubic", camera: "leve zoom de 4% com entrada de cartões", typographyAnimation: "palavras-chave entram em cascata" },
    moodboard: [
      { title: "Bloco de promessa", description: "Fundo creme com tipografia grande e faixa amarela", elements: ["tipografia", "bloco", "contraste"], palette: ["#FFF7E8", "#1F3A93", "#F4B942"] },
      { title: "Aprendizado real", description: "Pessoa estudando com luz natural e expressão focada", elements: ["pessoa real", "foco", "contexto"], palette: ["#FFFFFF", "#172033", "#2F6BFF"] },
      { title: "Passos", description: "Cartões numerados com progresso visual discreto", elements: ["etapas", "cartão", "organização"], palette: ["#FFF7E8", "#2F6BFF", "#5D6884"] },
    ],
    doList: ["Destacar a transformação/promessa", "Usar cartões claros e passos", "Manter contraste forte"],
    avoidList: ["Visual infantilizado", "Excesso de elementos decorativos", "Gradientes pastel", "Textos longos demais"],
    assetSubjects: ["pessoa real estudando com luz natural e expressão focada", " mesa de estudo organizada em luz clara com caderno e notebook", "detalhe de anotações e progresso com luz ambiente suave"],
  },
  fitness: {
    id: "fitness",
    label: "Fitness, esportes e performance",
    keywords: [/fitness/i, /academia/i, /treino/i, /muscula/i, /crossfit/i, /esporte/i, /corrida/i, /personal/i, /emagrec/i, /suplemento/i],
    concepts: ["Energia sem desculpa", "Seu próximo nível", "Movimento que transforma", "Força em foco"],
    style: "Performance de alto contraste: luz dura, tipografia condensada cinética, preto dominante e acento de sinal.",
    visualKeywords: ["alto contraste", "luz lateral dura", "movimento congelado", "tipografia cinética", "textura de suor"],
    palette: palette("#FF4D2E", "#D8FF3E", "#F2F2F2", "#0E0E0E", "#171717", "#FFFFFF", "#A3A3A3"),
    headingFont: "Bebas Neue", bodyFont: "Poppins", headingWeight: 400, headingCase: "uppercase", scaleRatio: 1.5, tracking: 0.01,
    pairingRationale: "Bebas Neue entrega impacto atlético; Poppins arredondada mantém leitura de instruções e oferta.",
    photography: { subject: "Movimento corporal congelado, textura de suor e equipamento em detalhe", lighting: "Luz dura lateral/traseira com recorte forte e sombra profunda", framing: "Diagonal dinâmica com figura cortada ou em ação, espaço para tipografia vertical", lens: "35–70mm com obturador rápido (movimento congelado)", depthOfField: "Foco no corpo/equipamento com fundo escuro", colorTreatment: "Preto e branco de alto contraste com acento saturado" },
    composition: { layoutStyle: "kinetic-diagonal", grid: "Faixas diagonais e blocos deslocados com tipografia gigante", hierarchy: "Manchete enorme em 1–2 palavras, benefício curto, CTA em bloco sólido", balance: "Tenso e dinâmico com sobreposição controlada", focalPoint: "Movimento e palavra de impacto", density: "dense", safeAreaPct: 6, whitespaceRatio: 0.18, alignment: "left", imageTreatment: "Corte diagonal/angular com contraste extremo" },
    imageryMode: "hybrid", backgroundStyle: "solid", backgroundTreatment: "Preto profundo com recorte de luz e acento em faixa diagonal",
    overlayStrategy: "Texto em áreas escuras ou blocos sólidos; nunca sobre pele clara sem contraste",
    productPhotoGuidance: "Preservar corpo real e equipamento; evitar estética plastificada de banco de imagens",
    accentUsage: "Vermelho-sinal em CTA e palavra-chave; lime em detalhe pontual, nunca juntos em excesso",
    contrastStrategy: "Branco/bebas sobre preto; acento com contraste alto",
    gradientPolicy: "none",
    motion: { pacing: "energetic", transitions: ["corte no beat", "slide diagonal rápido", "flash de contraste"], easing: "ease-out expo", camera: "whip-pan curto e zoom de impacto", typographyAnimation: "palavra entra com escala 1.15→1 e corte seco" },
    moodboard: [
      { title: "Impacto escuro", description: "Atleta recortado por luz dura sobre preto profundo", elements: ["luz dura", "movimento", "preto"], palette: ["#0E0E0E", "#FF4D2E", "#FFFFFF"] },
      { title: "Tipo cinética", description: "Palavra gigante em diagonal com faixa de acento", elements: ["diagonal", "tipografia alta", "energia"], palette: ["#0E0E0E", "#D8FF3E", "#171717"] },
      { title: "Detalhe de esforço", description: "Macro de textura, suor e equipamento com contraste forte", elements: ["macro", "textura", "intensidade"], palette: ["#171717", "#A3A3A3", "#FF4D2E"] },
    ],
    doList: ["Usar contraste extremo", "Tipografia grande e cortada com intenção", "Congelar movimento real"],
    avoidList: ["Pastéis e gradientes suaves", "Círculos decorativos", "Visual de banco de imagens posado", "Excesso de texto"],
    assetSubjects: ["atleta em movimento congelado com luz lateral dura e fundo escuro", "close de equipamento esportivo com textura e suor sob luz direcional", "silhueta atlética em contraluz com partículas de giz"],
  },
  legal: {
    id: "legal",
    label: "Jurídico, contabilidade e consultoria regulatória",
    keywords: [/advog/i, /jur[ií]dic/i, /direito/i, /contab/i, /auditor/i, /tribut/i, /licita/i, /contrato/i, /compliance/i],
    concepts: ["Segurança para decidir", "Rigor que protege", "Clareza jurídica", "Confiança construída com método"],
    style: "Institucional sóbrio: simetria formal, serifa de autoridade, paleta vinho/marfim e detalhes em latão.",
    visualKeywords: ["simetria", "serifa clássica", "luz controlada", "textura de papel", "discrição"],
    palette: palette("#3A1F2B", "#C8A96A", "#6E4B5B", "#F6F1EA", "#FFFFFF", "#23161C", "#73636A"),
    headingFont: "DM Serif Display", bodyFont: "Inter", headingWeight: 400, headingCase: "original", scaleRatio: 1.333, tracking: 0.005,
    pairingRationale: "Serifada clássica comunica autoridade e tradição; Inter traz neutralidade técnica para dados e prazos.",
    photography: { subject: "Detalhe arquitetônico, livro, luz em mesa de trabalho ou retrato profissional contido", lighting: "Luz lateral controlada com sombras suaves e atmosfera calma", framing: "Composição simétrica com objeto central e bastante respiro", lens: "50mm com perspectiva neutra", depthOfField: "Foco no objeto central e fundo limpo", colorTreatment: "Tons sóbrios, contraste moderado, sem saturação excessiva" },
    composition: { layoutStyle: "centered-formal", grid: "Eixo central com linhas finas horizontais e informações alinhadas", hierarchy: "Título serifado em 2–3 linhas, subtítulo objetivo, credencial/CTA discreto", balance: "Simétrico e estável", focalPoint: "Título e credencial", density: "airy", safeAreaPct: 10, whitespaceRatio: 0.48, alignment: "center", imageTreatment: "Moldura fina e recorte reto; sem máscaras orgânicas" },
    imageryMode: "hybrid", backgroundStyle: "paper", backgroundTreatment: "Fundo marfim com textura de papel e fio fino dourado",
    overlayStrategy: "Texto sempre em campo sólido; sem sobreposição em foto",
    productPhotoGuidance: "Imagens sóbrias de ambiente, documentos e detalhes; evitar clichês de martelo e balança",
    accentUsage: "Latão em fios, selo e CTA; vinho em títulos",
    contrastStrategy: "Vinho escuro sobre marfim; nunca dourado claro sobre branco",
    gradientPolicy: "none",
    motion: { pacing: "calm", transitions: ["fade institucional", "linha que se desenha"], easing: "ease-in-out sine", camera: "estático ou zoom de 2%", typographyAnimation: "revelação por linha com ritmo pausado" },
    moodboard: [
      { title: "Marfim e vinho", description: "Papel texturizado com fio dourado e serifa central", elements: ["simetria", "fio", "papel"], palette: ["#F6F1EA", "#3A1F2B", "#C8A96A"] },
      { title: "Mesa de trabalho", description: "Luz lateral suave sobre livro e detalhe arquitetônico", elements: ["luz controlada", "detalhe", "sobriedade"], palette: ["#FFFFFF", "#23161C", "#73636A"] },
      { title: "Selo de confiança", description: "Selo discreto e dados alinhados em grade", elements: ["credencial", "grade", "confiança"], palette: ["#F6F1EA", "#6E4B5B", "#C8A96A"] },
    ],
    doList: ["Respeitar simetria e margens amplas", "Usar serifa com moderação", "Comprovar credenciais com clareza"],
    avoidList: ["Cores vibrantes e neon", "Tipografia condensada", "Imagens dramáticas de tribunal", "Excesso de texto"],
    assetSubjects: ["detalhe arquitetônico clássico com luz lateral suave em tons sóbrios", "mesa de trabalho organizada com livro e luz controlada", "textura de papel marfim com fio dourado minimalista"],
  },
  finance: {
    id: "finance",
    label: "Finanças, investimentos e seguros",
    keywords: [/financ/i, /invest/i, /banco/i, /seguro/i, /cr[eé]dito/i, /capital/i, /cripto/i, /patrim[oô]nio/i, /controle financeiro/i],
    concepts: ["Decisão com clareza", "Seu dinheiro trabalhando", "Previsibilidade para crescer", "Método acima do ruído"],
    style: "Financeiro claro e confiável: verde profundo e dourado discreto, gráficos legíveis, grade estruturada e sem euforia.",
    visualKeywords: ["grade estruturada", "dados legíveis", "verde profundo", "dourado discreto", "estabilidade"],
    palette: palette("#0F2E27", "#C9A227", "#2E6F5E", "#EEF3EF", "#FFFFFF", "#0B1F1A", "#5B716A"),
    headingFont: "Inter", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.25, tracking: -0.02,
    pairingRationale: "Uma única família geométrica em pesos distintos mantém precisão de dados e consistência institucional.",
    photography: { subject: "Detalhe de ambiente profissional, luz sobre mesa ou textura abstrata de crescimento", lighting: "Luz natural controlada com sombras limpas", framing: "Plano limpo com objeto à direita e dados à esquerda", lens: "50mm neutro", depthOfField: "Tudo nítido ou fundo desfocado discreto", colorTreatment: "Paleta sóbria com verde profundo e neutros claros" },
    composition: { layoutStyle: "split-grid", grid: "Grade de 12 colunas com bloco de dado em destaque e gráficos simples", hierarchy: "Benefício em 2 linhas, número/dado em destaque, CTA confiável", balance: "Equilibrado com linhas horizontais", focalPoint: "Número/dado e CTA", density: "balanced", safeAreaPct: 8, whitespaceRatio: 0.35, alignment: "left", imageTreatment: "Recorte retangular limpo; gráficos vetoriais simples sem 3D" },
    imageryMode: "typographic", backgroundStyle: "tonal", backgroundTreatment: "Fundo claro com cartão branco e detalhe de grade/dado em verde",
    overlayStrategy: "Texto em cartão branco; sem imagens de fundo atrás do texto",
    productPhotoGuidance: "Preferir dados reais e capturas autorizadas; nunca inventar rendimentos ou gráficos enganosos",
    accentUsage: "Dourado apenas em detalhe de destaque/CTA; verde em títulos e dados",
    contrastStrategy: "Verde escuro sobre claro; dourado nunca para texto pequeno",
    gradientPolicy: "none",
    motion: { pacing: "measured", transitions: ["fade de dado", "crescimento de barra/linha"], easing: "ease-out cubic", camera: "estático com animação de dados", typographyAnimation: "números entram com contagem discreta" },
    moodboard: [
      { title: "Dado limpo", description: "Cartão branco com número grande e linha verde", elements: ["dado", "cartão", "clareza"], palette: ["#EEF3EF", "#0F2E27", "#C9A227"] },
      { title: "Ambiente sóbrio", description: "Luz natural sobre mesa de trabalho com detalhe verde", elements: ["luz natural", "sobriedade", "confiança"], palette: ["#FFFFFF", "#0B1F1A", "#5B716A"] },
      { title: "Crescimento", description: "Gráfico vetorial simples com acento dourado", elements: ["gráfico", "progresso", "método"], palette: ["#EEF3EF", "#2E6F5E", "#C9A227"] },
    ],
    doList: ["Destacar um número/benefício por peça", "Usar dados verificáveis", "Manter visual sóbrio"],
    avoidList: ["Gráficos 3D e moedas voando", "Promessas de lucro", "Neon", "Excesso de métricas"],
    assetSubjects: ["detalhe abstrato sóbrio de luz natural sobre superfície de trabalho com tons verdes", "textura minimalista de linhas de dados em verde profundo", "close de objeto de mesa contemporâneo em luz controlada"],
  },
  industry: {
    id: "industry",
    label: "Indústria, logística e B2B operacional",
    keywords: [/ind[uú]stria/i, /f[aá]brica/i, /log[ií]stica/i, /transporte/i, /caminh[aã]o/i, /m[aá]quina/i, /manufatur/i, /obra/i, /constru[cç][aã]o/i, /energia/i, /agro/i],
    concepts: ["Precisão que produz", "Escala com controle", "Operação sem falhas", "Força que entrega"],
    style: "Industrial B2B: luz direcional dura, tipografia condensada, paleta aço + laranja de segurança e composição em grade firme.",
    visualKeywords: ["aço", "luz direcional", "linhas de produção", "segurança", "escala"],
    palette: palette("#1D2A36", "#D96C2C", "#8C9AA6", "#ECEFF2", "#FFFFFF", "#15202B", "#5B6975"),
    headingFont: "Bebas Neue", bodyFont: "Inter", headingWeight: 400, headingCase: "uppercase", scaleRatio: 1.4, tracking: 0.015,
    pairingRationale: "Bebas Neue comunica força e escala; Inter em corpo dá precisão técnica a especificações e prazos.",
    photography: { subject: "Máquina, linha de produção, veículo ou equipe em operação real", lighting: "Luz direcional dura com contraste de aço e sombras definidas", framing: "Ângulo baixo/telefoto para imponência ou detalhe macro de precisão", lens: "24–70mm com perspectiva controlada", depthOfField: "Nitidez ampla com detalhe em primeiro plano", colorTreatment: "Aço neutro com acento laranja de segurança contido" },
    composition: { layoutStyle: "split-grid", grid: "Grade técnica com faixa de dados e bloco de imagem", hierarchy: "Título condensado curto, benefício operacional, indicador e CTA", balance: "Firme e alinhado com acentos diagonais discretos", focalPoint: "Equipamento/ação e indicador", density: "balanced", safeAreaPct: 7, whitespaceRatio: 0.26, alignment: "left", imageTreatment: "Recorte reto com faixa de segurança/laranja fina; sem máscaras lúdicas" },
    imageryMode: "hybrid", backgroundStyle: "grid", backgroundTreatment: "Fundo aço claro com grade técnica sutil e bloco escuro de contraste",
    overlayStrategy: "Bloco escuro sólido atrás do texto sobre foto",
    productPhotoGuidance: "Usar fotos reais da operação e equipamentos; preservar proporções e detalhes técnicos",
    accentUsage: "Laranja de segurança em CTA e faixa fina; azul-aço em títulos",
    contrastStrategy: "Azul-escuro sobre claro; branco sobre bloco escuro",
    gradientPolicy: "none",
    motion: { pacing: "measured", transitions: ["corte mecânico", "wipe de faixa"], easing: "ease-out cubic", camera: "travelling lateral firme", typographyAnimation: "linhas surgem em bloco com corte seco" },
    moodboard: [
      { title: "Aço e luz", description: "Equipamento industrial com luz dura lateral e sombra definida", elements: ["luz dura", "aço", "escala"], palette: ["#1D2A36", "#8C9AA6", "#ECEFF2"] },
      { title: "Faixa de segurança", description: "Bloco escuro com faixa laranja e dado operacional", elements: ["faixa", "dado", "segurança"], palette: ["#15202B", "#D96C2C", "#FFFFFF"] },
      { title: "Precisão", description: "Macro de detalhe mecânico com foco seletivo", elements: ["macro", "precisão", "textura"], palette: ["#8C9AA6", "#1D2A36", "#D96C2C"] },
    ],
    doList: ["Mostrar operação real", "Destacar indicador concreto", "Usar laranja com moderação"],
    avoidList: ["Gradientes decorativos", "Círculos abstratos", "Fotos posadas de escritório", "Tipografia manuscrita"],
    assetSubjects: ["linha de produção industrial com luz direcional dura e detalhes em aço", "close macro de componente mecânico preciso com reflexo controlado", "veículo logístico em operação com luz lateral e segundo plano limpo"],
  },
  tourism: {
    id: "tourism",
    label: "Turismo, hotelaria e experiências",
    keywords: [/turismo/i, /viagem/i, /hotel/i, /pousada/i, /resort/i, /passeio/i, /destino/i, /praia/i, /serra/i, /experi[eê]ncia/i],
    concepts: ["Vontade de ir agora", "Lugar que respira", "Memória em formação", "Partida sem pressa"],
    style: "Turismo editorial: paisagem ampla em golden hour, paleta oceano/areia e tipografia serifada leve com muito ar.",
    visualKeywords: ["paisagem ampla", "golden hour", "ar", "textura natural", "horizonte"],
    palette: palette("#0E4D64", "#F2C14E", "#E07A5F", "#FFF8EE", "#FFFFFF", "#12262F", "#5E727A"),
    headingFont: "DM Serif Display", bodyFont: "Poppins", headingWeight: 400, headingCase: "original", scaleRatio: 1.4, tracking: 0.005,
    pairingRationale: "Serifada leve evoca hospitalidade e narrativa; Poppins facilita informações práticas de reserva.",
    photography: { subject: "Paisagem ou experiência real com horizonte, luz natural e presença humana discreta", lighting: "Golden hour com luz quente e céu preservado", framing: "Grande angular com linha de horizonte e ponto focal humano", lens: "24–35mm com profundidade ampla", depthOfField: "Tudo nítido do primeiro plano ao horizonte", colorTreatment: "Cores naturais quentes, água e vegetação preservadas" },
    composition: { layoutStyle: "full-bleed", grid: "Foto sangrada com painel claro em faixa inferior ou lateral", hierarchy: "Destino/experiência em serifada, benefício curto e CTA de reserva", balance: "Amplo e respirável", focalPoint: "Horizonte/ponto de interesse e CTA", density: "airy", safeAreaPct: 8, whitespaceRatio: 0.4, alignment: "left", imageTreatment: "Foto ampla com painel de texto translúcido/sólido claro" },
    imageryMode: "hybrid", backgroundStyle: "photo", backgroundTreatment: "Fotografia de destino com painel areia claro para leitura",
    overlayStrategy: "Painel claro ou gradiente direcional suave na base; nunca cobrir o horizonte com texto",
    productPhotoGuidance: "Usar fotos reais do destino/hotel; não super-saturar céu ou água",
    accentUsage: "Areia/amarelo em detalhes e CTA; azul oceano em títulos",
    contrastStrategy: "Azul profundo sobre areia; branco sobre painel escuro",
    gradientPolicy: "subtle",
    motion: { pacing: "calm", transitions: ["fade lento", "panorâmica horizontal"], easing: "ease-in-out sine", camera: "travelling panorâmico lento", typographyAnimation: "título entra com fade e leve subida" },
    moodboard: [
      { title: "Horizonte", description: "Paisagem ampla em golden hour com linha de horizonte limpa", elements: ["amplitude", "luz quente", "horizonte"], palette: ["#FFF8EE", "#0E4D64", "#F2C14E"] },
      { title: "Painel areia", description: "Faixa clara com tipografia serifada sobre a foto", elements: ["painel", "serifa", "respiro"], palette: ["#FFF8EE", "#12262F", "#E07A5F"] },
      { title: "Detalhe de viagem", description: "Textura natural e experiência humana espontânea", elements: ["textura", "experiência", "calor"], palette: ["#F2C14E", "#E07A5F", "#FFFFFF"] },
    ],
    doList: ["Preservar horizonte e luz natural", "Deixar a paisagem respirar", "Usar painel claro para texto"],
    avoidList: ["Sobreposição de saturação", "Clichês de avião e mala", "Gradientes neon", "Excesso de texto"],
    assetSubjects: ["paisagem costeira ampla em golden hour com horizonte limpo", "experiência de viagem espontânea com luz quente natural", "detalhe de hospedagem acolhedora com luz suave e textura natural"],
  },
  pets: {
    id: "pets",
    label: "Pets, veterinária e cuidados animais",
    keywords: [/pet/i, /veterin/i, /cachorro/i, /gato/i, /animal/i, /ra[cç][aã]o/i, /banho e tosa/i, /adestramento/i],
    concepts: ["Amor em cada detalhe", "Cuidado que abana o rabo", "Companhia com saúde", "Alegria de estar junto"],
    style: "Pets acolhedor: luz natural suave, cores quentes e alegres, movimento espontâneo e formas arredondadas contidas.",
    visualKeywords: ["luz natural", "espontaneidade", "cores quentes", "leveza", "olhar animal"],
    palette: palette("#2D6A4F", "#FFB703", "#E76F51", "#FFF9F0", "#FFFFFF", "#1F2A24", "#6D7B72"),
    headingFont: "Poppins", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.333, tracking: -0.01,
    pairingRationale: "Poppins arredondada e alegre combina com o universo pet; Inter mantém clareza em cuidados e orientações.",
    photography: { subject: "Animal em momento espontâneo com tutor ou em ambiente acolhedor", lighting: "Luz natural suave e quente, sombras leves", framing: "Close expressivo na altura do olhar do animal com espaço para texto", lens: "50–85mm com fundo suave", depthOfField: "Olhar nítido, fundo desfocado acolhedor", colorTreatment: "Tons quentes e naturais, pelagem preservada" },
    composition: { layoutStyle: "framed-card", grid: "Foto em cartão arredondado contido com bloco de cor e selo afetivo", hierarchy: "Manchete curta e calorosa, benefício, CTA amigável", balance: "Centralizado com elemento surpresa", focalPoint: "Olhar do animal e CTA", density: "balanced", safeAreaPct: 8, whitespaceRatio: 0.3, alignment: "left", imageTreatment: "Cartão com raio moderado e sombra suave; sem excesso de formas" },
    imageryMode: "hybrid", backgroundStyle: "tonal", backgroundTreatment: "Fundo creme quente com bloco de cor suave",
    overlayStrategy: "Texto em bloco sólido claro; não cobrir o olhar do animal",
    productPhotoGuidance: "Preservar raça, porte e pelagem; usar tutores e animais reais quando possível",
    accentUsage: "Amarelo em selo e CTA; verde em títulos; terracota em detalhe",
    contrastStrategy: "Verde escuro sobre creme; amarelo apenas com texto escuro",
    gradientPolicy: "none",
    motion: { pacing: "measured", transitions: ["slide suave de cartão", "fade com leve escala"], easing: "ease-out back contido", camera: "zoom lento de 3%", typographyAnimation: "entrada com leve subida e fade" },
    moodboard: [
      { title: "Olhar", description: "Close de animal em luz natural suave com fundo quente", elements: ["olhar", "luz suave", "espontaneidade"], palette: ["#FFF9F0", "#FFB703", "#2D6A4F"] },
      { title: "Cartão afetivo", description: "Moldura arredondada com bloco creme e selo", elements: ["cartão", "calor", "leveza"], palette: ["#FFFFFF", "#E76F51", "#1F2A24"] },
      { title: "Cuidado real", description: "Tutor e animal em interação genuína", elements: ["interação", "confiança", "alegria"], palette: ["#FFF9F0", "#2D6A4F", "#6D7B72"] },
    ],
    doList: ["Priorizar o olhar e expressão do animal", "Usar calor e leveza", "Manter texto curto e afetuoso"],
    avoidList: ["Estética infantilizada demais", "Fundo escuro dramático", "Gradientes neon", "Excesso de adesivos"],
    assetSubjects: ["animal de estimação em close espontâneo com luz natural suave", "tutor interagindo com pet em ambiente acolhedor iluminado", "detalhe de cuidado veterinário gentil com luz difusa"],
  },
  services: {
    id: "services",
    label: "Serviços, agências e consultorias",
    keywords: [/consultoria/i, /ag[eê]ncia/i, /servi[cç]o/i, /marketing/i, /assessoria/i, /freelancer/i, /escrit[oó]rio/i, /design/i, /squadia/i],
    concepts: ["Método que gera resultado", "Parceria de verdade", "Clareza que destrava", "Estratégia em ação"],
    style: "Editorial suíço contemporâneo: tipografia forte, grade assimétrica, papel quente e contraste seco com um acento autoral.",
    visualKeywords: ["grade suíça", "tipografia forte", "papel quente", "contraste seco", "assimetria"],
    palette: palette("#1A1A1A", "#F4F0E8", "#E4572E", "#F4F0E8", "#FFFFFF", "#1A1A1A", "#5F5A54"),
    headingFont: "Poppins", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.4, tracking: -0.025,
    pairingRationale: "Poppins Bold dá voz autoral; Inter garante organização de conteúdo e propostas.",
    photography: { subject: "Pessoa real trabalhabilidade, detalhe de processo ou textura urbana", lighting: "Luz natural dura e sombras recortadas", framing: "Recorte editorial com assimetria e espaço para tipografia", lens: "35–50mm documental", depthOfField: "Contexto nítido ou primeiro plano forte", colorTreatment: "Neutros quentes e acento autoral único" },
    composition: { layoutStyle: "type-led", grid: "Grade suíça com linhas de 1px, blocos tipográficos e acento em detalhe", hierarchy: "Manchete forte em 2–3 linhas, benefício objetivo, CTA seco", balance: "Assimétrico com peso à esquerda e respiro à direita", focalPoint: "Palavra-chave e CTA", density: "airy", safeAreaPct: 8, whitespaceRatio: 0.4, alignment: "left", imageTreatment: "Recorte retangular justaposto à grade; sem bordas decorativas" },
    imageryMode: "typographic", backgroundStyle: "paper", backgroundTreatment: "Fundo papel quente com grade sutil e bloco de cor pontual",
    overlayStrategy: "Texto em campo sólido; sem texto sobre foto",
    productPhotoGuidance: "Usar fotos reais da equipe/processo quando existirem; evitar banco de imagens corporativo",
    accentUsage: "Acento autoral em CTA e detalhe de linha/selo",
    contrastStrategy: "Preto sobre papel; acento com contraste ≥ 3:1 para elementos gráficos e 4.5:1 para texto",
    gradientPolicy: "none",
    motion: { pacing: "measured", transitions: ["slide curto de bloco", "revelação por máscara"], easing: "ease-out quartic", camera: "estático com movimento de layout", typographyAnimation: "linhas entram por máscara com 80ms de defasagem" },
    moodboard: [
      { title: "Grade suíça", description: "Papel quente com grade fina e manchete forte", elements: ["grade", "tipografia", "respiro"], palette: ["#F4F0E8", "#1A1A1A", "#E4572E"] },
      { title: "Acento autoral", description: "Bloco pequeno de cor e detalhe gráfico seco", elements: ["acento", "linha", "contraste"], palette: ["#FFFFFF", "#E4572E", "#5F5A54"] },
      { title: "Processo real", description: "Foto documental da equipe com luz natural dura", elements: ["documental", "luz dura", "autenticidade"], palette: ["#F4F0E8", "#1A1A1A", "#FFFFFF"] },
    ],
    doList: ["Usar grade e tipografia forte", "Manter acento único", "Escrever benefício objetivo"],
    avoidList: ["Gradientes genéricos", "Círculos decorativos", "Fotos de aperto de mão", "Excesso de cores"],
    assetSubjects: ["detalhe documental de equipe trabalhando com luz natural dura", "textura urbana geométrica com sombra recortada", "composição abstrata de papel e linha em papel quente"],
  },
  generic: {
    id: "generic",
    label: "Negócio geral",
    keywords: [],
    concepts: ["Clareza em primeiro lugar", "Feito para decidir", "Presença com propósito", "Resultado que se vê"],
    style: "Editorial limpo e adaptável: tipografia forte, paleta neutra com um acento e composição em grade com respiro.",
    visualKeywords: ["grade limpa", "contraste", "respiro", "um acento", "autenticidade"],
    palette: palette("#16181D", "#F5F3EF", "#E4572E", "#F5F3EF", "#FFFFFF", "#16181D", "#625E58"),
    headingFont: "Inter", bodyFont: "Inter", headingWeight: 700, headingCase: "original", scaleRatio: 1.333, tracking: -0.02,
    pairingRationale: "Inter em pesos distintos é neutra e legível; o caráter vem da composição e do acento, não de uma estética imposta.",
    photography: { subject: "Pessoa ou produto real em contexto autêntico do negócio", lighting: "Luz natural ou estúdio limpo, sem filtro pesado", framing: "Regra dos terços com espaço negativo para texto", lens: "35–50mm natural", depthOfField: "Contexto reconhecível e foco claro", colorTreatment: "Cores fiéis e contraste moderado" },
    composition: { layoutStyle: "editorial-left", grid: "Grade de 12 colunas com margem generosa e bloco de conteúdo dominante", hierarchy: "Manchete em 2–3 linhas, subtítulo objetivo, CTA claro", balance: "Assimétrico equilibrado", focalPoint: "Manchete + CTA", density: "airy", safeAreaPct: 8, whitespaceRatio: 0.38, alignment: "left", imageTreatment: "Recorte retangular limpo com painel sólido quando houver texto sobre imagem" },
    imageryMode: "hybrid", backgroundStyle: "tonal", backgroundTreatment: "Fundo claro ou escuro sólido derivado da marca, com bloco tonal de contraste",
    overlayStrategy: "Painel sólido para texto; sem overlay genérico de gradiente",
    productPhotoGuidance: "Usar fotos reais do negócio sempre que disponíveis; preservar produto, pessoas e cores",
    accentUsage: "Acento em CTA e um detalhe focal; resto em neutros",
    contrastStrategy: "Contraste ≥ 4.5:1 para texto; acento reservado a destaques",
    gradientPolicy: "none",
    motion: { pacing: "measured", transitions: ["fade", "slide curto"], easing: "ease-out cubic", camera: "estático ou zoom de 2%", typographyAnimation: "fade com deslocamento de 12px" },
    moodboard: [
      { title: "Editorial limpo", description: "Grade ampla, tipografia forte e área negativa generosa", elements: ["grade", "respiro", "hierarquia"], palette: ["#F5F3EF", "#16181D", "#625E58"] },
      { title: "Acento único", description: "Pequeno bloco de cor como ponto focal", elements: ["acento", "foco", "contraste"], palette: ["#FFFFFF", "#E4572E", "#16181D"] },
      { title: "Contexto real", description: "Foto autêntica do negócio com luz natural", elements: ["autenticidade", "luz natural", "produto"], palette: ["#F5F3EF", "#625E58", "#16181D"] },
    ],
    doList: ["Definir um único foco por peça", "Usar respiro e alinhamento consistentes", "Respeitar a identidade do cliente"],
    avoidList: ["Estética padrão da SquadIA em clientes", "Gradientes genéricos", "Círculos decorativos", "Excesso de fontes"],
    assetSubjects: ["cena autêntica do negócio com luz natural e produto ou pessoa real", "detalhe de produto em contexto limpo com sombra suave", "textura abstrata neutra com luz direcional"],
  },
};

const SEGMENT_ALIASES: Array<{ pattern: RegExp; segment: SegmentId }> = [
  { pattern: /\b(sa[uú]de|cl[ií]nica|odonto|dental|m[eé]dic|terap|psic|nutri|fisio|hospital|bem-estar)/i, segment: "health" },
  { pattern: /\b(restaurante|delivery|food|gastronom|lanch|burger|pizza|caf[eé]|padaria|a[cç]a[ií]|comida|cozinha|ifood|marmita|doce)/i, segment: "food" },
  { pattern: /\b(tech|tecnolog|saas|software|app|plataforma|startup|dados|intelig[eê]ncia artificial|\bia\b|automa[cç][aã]o|fintech)/i, segment: "tech" },
  { pattern: /\b(varejo|loja|e-?commerce|moda|roupa|cal[cç]ado|acess[oó]rio|outlet|cole[cç][aã]o)/i, segment: "retail" },
  { pattern: /\b(beleza|cosm[eé]t|maquiagem|perfum|skincare|cabelo|sal[aã]o|barbearia|est[eé]tica)/i, segment: "beauty" },
  { pattern: /\b(imobili[aá]ria|im[oó]vel|apartamento|casa|arquitet|incorpora|condom[ií]nio|aluguel|decorad)/i, segment: "realestate" },
  { pattern: /\b(educa|curso|escola|faculdade|mentoria|treinamento|aula|aluno|vestibular|idiomas|ingl[eê]s)/i, segment: "education" },
  { pattern: /\b(fitness|academia|treino|muscula|crossfit|esporte|corrida|personal|emagrec|suplemento)/i, segment: "fitness" },
  { pattern: /\b(advog|jur[ií]dic|direito|contab|auditor|tribut|licita|contrato|compliance)/i, segment: "legal" },
  { pattern: /\b(financ|invest|banco|seguro|cr[eé]dito|capital|cripto|patrim[oô]nio)/i, segment: "finance" },
  { pattern: /\b(ind[uú]stria|f[aá]brica|log[ií]stica|transporte|caminh[aã]o|m[aá]quina|manufatur|obra|constru[cç][aã]o|energia|agro)/i, segment: "industry" },
  { pattern: /\b(turismo|viagem|hotel|pousada|resort|passeio|destino|praia|serra)/i, segment: "tourism" },
  { pattern: /\b(pet|veterin|cachorro|gato|animal|ra[cç][aã]o|banho e tosa|adestramento)/i, segment: "pets" },
  { pattern: /\b(consultoria|ag[eê]ncia|servi[cç]o|marketing|assessoria|freelancer|escrit[oó]rio|design)/i, segment: "services" },
];

function normalizeSegmentInput(input: string | undefined | null): SegmentId | null {
  if (!input) return null;
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  if (raw in PROFILES) return raw as SegmentId;
  for (const alias of SEGMENT_ALIASES) if (alias.pattern.test(raw)) return alias.segment;
  // Also allow profile labels or common Portuguese segment names.
  for (const profile of Object.values(PROFILES)) {
    if (profile.label.toLowerCase().includes(raw) || raw.includes(profile.id)) return profile.id;
  }
  return null;
}

export function detectSegment(input: { segment?: string; brief?: ArtDirectionBrief; brand?: BrandKit; templateSpec?: Record<string, unknown> }): SegmentId {
  const explicit = normalizeSegmentInput(input.segment) ?? normalizeSegmentInput(typeof input.templateSpec?.segment === "string" ? input.templateSpec.segment : undefined);
  if (explicit) return explicit;
  const haystack = [
    input.brief?.segment,
    input.brief?.objective,
    input.brief?.product,
    input.brief?.offer,
    input.brief?.audience,
    input.brief?.tone,
    input.brief?.mood,
    ...(input.brief?.keywords ?? []),
    input.brand?.guidelines ?? "",
    input.brand && !input.brand.id.startsWith("default:") ? input.brand.name : "",
  ].filter(Boolean).join(" ");
  for (const alias of SEGMENT_ALIASES) {
    if (alias.pattern.test(haystack)) return alias.segment;
  }
  return "generic";
}

export function normalizeBrief(raw: unknown): ArtDirectionBrief {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const str = (value: unknown, max = 2000): string | undefined => {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, max) : undefined;
  };
  const list = (value: unknown, maxItems = 20): string[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const items = value.map((entry) => str(entry, 400)).filter((entry): entry is string => Boolean(entry)).slice(0, maxItems);
    return items.length > 0 ? items : undefined;
  };
  const brief: ArtDirectionBrief = {};
  const fields: Array<[keyof ArtDirectionBrief, number]> = [
    ["objective", 3000], ["product", 1000], ["offer", 1000], ["audience", 1000], ["channel", 120],
    ["format", 120], ["segment", 120], ["tone", 240], ["mood", 240], ["language", 32], ["callToAction", 240],
    ["headline", 400], ["body", 3000],
  ];
  for (const [key, max] of fields) {
    const value = str(record[key], max);
    if (value) (brief as Record<string, unknown>)[key] = value;
  }
  for (const key of ["keywords", "mandatoryElements", "forbiddenElements", "references", "assetRequests"] as const) {
    const values = list(record[key]);
    if (values) brief[key] = values;
  }
  return brief;
}

function hashSeed(input: string): number {
  const digest = createHash("sha256").update(input).digest();
  return digest.readUInt32BE(0);
}

function formatSize(format: string | undefined): { width: number; height: number; ratio: string; orientation: "square" | "portrait" | "landscape" } {
  const raw = (format ?? "").trim().toLowerCase();
  const presets: Record<string, [number, number]> = {
    "1:1": [1080, 1080], "square": [1080, 1080], "quadrado": [1080, 1080],
    "4:5": [1080, 1350], "feed": [1080, 1350],
    "9:16": [1080, 1920], "story": [1080, 1920], "stories": [1080, 1920], "reel": [1080, 1920], "reels": [1080, 1920], "vertical": [1080, 1920],
    "16:9": [1920, 1080], "landscape": [1920, 1080], "youtube": [1920, 1080], "horizontal": [1920, 1080], "banner": [1200, 628],
    "1.91:1": [1200, 628], "linkedin": [1200, 628],
  };
  if (presets[raw]) {
    const [width, height] = presets[raw]!;
    return { width, height, ratio: width === height ? "1:1" : width < height ? "9:16" : "1.91:1", orientation: width === height ? "square" : width < height ? "portrait" : "landscape" };
  }
  return { width: 1080, height: 1080, ratio: "1:1", orientation: "square" };
}

function buildAssetPrompts(profile: SegmentProfile, brief: ArtDirectionBrief, paletteUsed: BrandPalette, conceptName: string): ArtDirectionPlan["imagery"]["assetPrompts"] {
  const requests = brief.assetRequests && brief.assetRequests.length > 0 ? brief.assetRequests : profile.assetSubjects;
  const subjectBase = brief.product || brief.offer || brief.objective || conceptName;
  return requests.slice(0, 6).map((subject, index) => ({
    purpose: index === 0 ? "hero" : index === 1 ? "background" : index === 2 ? "supporting" : `detail-${index}`,
    prompt: [
      `${subject}`,
      `contexto: ${subjectBase}`,
      `direção de arte (${profile.label}): ${profile.style}`,
      `fotografia: ${profile.photography.lighting}; ${profile.photography.framing}; ${profile.photography.lens}`,
      `paleta: ${paletteUsed.primary}, ${paletteUsed.secondary}, ${paletteUsed.accent}, ${paletteUsed.background}`,
      `conceito: ${conceptName}`,
      "estética autêntica de fotografia publicitária, sem aparência de imagem gerada por IA, sem texto, sem logotipos, sem marcas d'água",
    ].join(". "),
    negativePrompt: [
      "texto", "letras", "logotipo", "marca d'água", "robô", "gradiente neon", "círculos decorativos genéricos",
      "pele plastificada", "mãos deformadas", "low resolution", "oversaturated", "plastic look", ...profile.avoidList,
    ].join(", "),
  }));
}

export function buildArtDirection(input: {
  companyId: string;
  brand: BrandKit;
  brief?: unknown;
  segment?: string;
  format?: string;
  seed?: string | number;
  artDirectionId?: string;
  createdAt?: string;
}): ArtDirectionPlan {
  const brief = normalizeBrief(input.brief);
  if (input.segment) brief.segment = brief.segment ?? String(input.segment);
  if (input.format) brief.format = brief.format ?? String(input.format);
  const segment = detectSegment({ segment: input.segment, brief, brand: input.brand });
  const profile = PROFILES[segment];
  const seedText = String(input.seed ?? `${input.companyId}|${segment}|${brief.objective ?? ""}|${brief.product ?? ""}|${brief.headline ?? ""}`);
  const seed = hashSeed(seedText);
  const conceptIndex = seed % profile.concepts.length;
  const conceptName = profile.concepts[conceptIndex]!;
  const dimensions = formatSize(brief.format);
  const brandConfigured = !input.brand.id.startsWith("default:");
  const paletteUsed: BrandPalette = brandConfigured
    ? { ...input.brand.palette, gradient: input.brand.palette.gradient ? [...input.brand.palette.gradient] : undefined }
    : { ...profile.palette, gradient: profile.palette.gradient ? [...profile.palette.gradient] : undefined };
  const isDark = (() => {
    const hex = paletteUsed.background.replace("#", "");
    const r = parseInt(hex.slice(0, 2), 16) || 0;
    const g = parseInt(hex.slice(2, 4), 16) || 0;
    const b = parseInt(hex.slice(4, 6), 16) || 0;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45;
  })();
  const headingCase = profile.headingCase;
  const alignment: "left" | "center" = dimensions.orientation === "portrait" && profile.composition.layoutStyle === "centered-formal" ? "center" : profile.composition.alignment;
  const safeAreaPct = Math.max(5, Math.min(12, profile.composition.safeAreaPct + (dimensions.orientation === "portrait" ? 1 : 0)));
  const layoutStyle = dimensions.orientation === "portrait"
    ? (profile.composition.layoutStyle === "split-grid" ? "framed-card" : profile.composition.layoutStyle)
    : dimensions.orientation === "landscape" && profile.composition.layoutStyle === "full-bleed" ? "split-grid" : profile.composition.layoutStyle;
  const subject = brief.product || brief.offer || "produto ou serviço do cliente";
  const assetPrompts = buildAssetPrompts(profile, brief, paletteUsed, conceptName);
  const name = brief.headline || brief.objective?.split(/[.!?\n]/)[0]?.slice(0, 80) || `${profile.label} — ${conceptName}`;
  const plan: ArtDirectionPlan = {
    schema: "squadia.art-direction.v1",
    id: input.artDirectionId,
    companyId: input.companyId,
    createdAt: input.createdAt,
    segment,
    segmentLabel: profile.label,
    name: String(name).slice(0, 120),
    conceptName,
    creativeConcept: `${conceptName}. ${brief.objective ? `Objetivo: ${brief.objective}. ` : ""}${brief.product ? `Produto: ${brief.product}. ` : ""}A direção traduz o posicionamento em ${profile.style.toLowerCase()}`,
    rationale: `${profile.label}: ${profile.pairingRationale} A paleta ${brandConfigured ? "vem do brand kit do cliente" : "é derivada do segmento até o brand kit do cliente ser configurado"} e a composição ${layoutStyle} prioriza ${profile.composition.focalPoint.toLowerCase()} em formato ${dimensions.ratio}.`,
    visualLanguage: {
      style: profile.style,
      keywords: [...profile.visualKeywords, ...(brief.keywords ?? [])].slice(0, 12),
      moodboard: profile.moodboard.map((reference) => ({ ...reference, palette: [...reference.palette] })),
      doList: [...profile.doList],
      avoidList: [...profile.avoidList, ...(brief.forbiddenElements ?? [])].slice(0, 16),
    },
    photography: { ...profile.photography, subject: brief.product ? `${profile.photography.subject} — foco em ${subject}` : profile.photography.subject },
    composition: {
      ...profile.composition,
      layoutStyle,
      alignment,
      safeAreaPct,
      whitespaceRatio: profile.composition.whitespaceRatio,
      focalPoint: brief.callToAction ? `${profile.composition.focalPoint}; CTA "${brief.callToAction}"` : profile.composition.focalPoint,
    },
    typography: {
      headingFont: input.brand.fonts.heading && brandConfigured ? input.brand.fonts.heading : profile.headingFont,
      bodyFont: input.brand.fonts.body && brandConfigured ? input.brand.fonts.body : profile.bodyFont,
      headingWeight: profile.headingWeight,
      headingCase,
      scaleRatio: profile.scaleRatio,
      tracking: profile.tracking,
      maxTitleLines: dimensions.orientation === "landscape" ? 3 : 4,
      bodyLineHeight: 1.45,
      pairingRationale: profile.pairingRationale,
    },
    color: {
      palette: paletteUsed,
      derivedFromBrand: brandConfigured,
      mode: isDark ? "dark" : "light",
      backgroundStyle: profile.backgroundStyle,
      accentUsage: profile.accentUsage,
      contrastStrategy: profile.contrastStrategy,
      gradientPolicy: profile.gradientPolicy,
    },
    imagery: {
      mode: profile.imageryMode,
      assetPrompts,
      productPhotoGuidance: profile.productPhotoGuidance,
      backgroundTreatment: profile.backgroundTreatment,
      overlayStrategy: profile.overlayStrategy,
    },
    motion: { ...profile.motion, transitions: [...profile.motion.transitions] },
    avoidPatterns: [...new Set([...profile.avoidList, "template rígido repetido", "gradiente genérico como muleta", ...(brief.forbiddenElements ?? [])])].slice(0, 18),
    moodboardPalette: [paletteUsed.background, paletteUsed.surface, paletteUsed.primary, paletteUsed.secondary, paletteUsed.accent, paletteUsed.text].filter(Boolean),
    brief,
    seed: seedText,
  };
  return plan;
}

export function normalizeArtDirectionPlan(raw: unknown): ArtDirectionPlan {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CreativeError("invalid_art_direction", "Plano de direção de arte inválido");
  }
  const record = raw as ArtDirectionPlan;
  if (record.schema !== "squadia.art-direction.v1") {
    throw new CreativeError("invalid_art_direction", "Plano de direção de arte deve usar schema squadia.art-direction.v1");
  }
  return record;
}

export function segmentProfilesSummary(): Array<{ id: SegmentId; label: string; layoutStyle: string; headingFont: string; bodyFont: string; palette: BrandPalette }> {
  return Object.values(PROFILES).map((profile) => ({
    id: profile.id,
    label: profile.label,
    layoutStyle: profile.composition.layoutStyle,
    headingFont: profile.headingFont,
    bodyFont: profile.bodyFont,
    palette: profile.palette,
  }));
}

export function promotionOrSpecialSegmentKeywords(): string[] {
  return Object.values(PROFILES).flatMap((profile) => profile.keywords.map((regex) => regex.source));
}

export function artDirectionSummary(plan: ArtDirectionPlan): JsonObject {
  return {
    id: plan.id ?? null,
    segment: plan.segment,
    segmentLabel: plan.segmentLabel,
    name: plan.name,
    conceptName: plan.conceptName,
    style: plan.visualLanguage.style,
    layoutStyle: plan.composition.layoutStyle,
    headingFont: plan.typography.headingFont,
    bodyFont: plan.typography.bodyFont,
    palette: plan.color.palette,
    derivedFromBrand: plan.color.derivedFromBrand,
    avoidPatterns: plan.avoidPatterns,
  };
}
