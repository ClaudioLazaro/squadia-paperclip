import type { SquadiaBusinessContext } from "@/api/squadia";

export type AgencyTab =
  | "agencia"
  | "resultados"
  | "hoje"
  | "campanhas"
  | "whatsapp"
  | "conexoes"
  | "projetos"
  | "aprovacoes";

export const EMPTY_CONTEXT: SquadiaBusinessContext = {
  isConfigured: false,
  businessName: "",
  segment: "",
  description: "",
  differential: "",
  toneOfVoice: "",
  avoidInCommunication: "",
  goal90Days: "",
  idealCustomer: "",
  location: "",
  painPoints: "",
  mainDesire: "",
  mainOfferName: "",
  mainOfferPromise: "",
  mainOfferDeliverables: "",
  mainOfferPrice: "",
  mainOfferGuarantee: "",
  salesProcess: "",
  objections: "",
  socialProof: "",
  ctaDefault: "",
};

export const SPECIALISTS = [
  {
    slug: "ceo-estrategista",
    role: "ceo",
    agentName: "CEO / Estrategista",
    name: "CEO / Estrategista",
    subtitle: "Estratégia & Direção",
    desc: "Configura o negócio, define metas, avalia a oferta e coordena a agência.",
    icon: "/brands/squadia/agents/orquestrador.svg",
  },
  {
    slug: "copywriter",
    role: "designer",
    agentName: "Copywriter / Copy Lead",
    name: "Copywriter / Copy Lead",
    subtitle: "Oferta, Anúncios & Conteúdo",
    desc: "Escreve copy de oferta, anúncios, VSL, conteúdo e conversa com provas reais.",
    icon: "/brands/squadia/agents/copywriting.svg",
  },
  {
    slug: "diretor-criativo",
    role: "designer",
    agentName: "Diretor Criativo",
    name: "Diretor Criativo",
    subtitle: "Criativos & Marca",
    desc: "Cria identidade visual, criativos, vídeo/motion e direção visual de VSL.",
    icon: "/brands/squadia/agents/copywriting.svg",
  },
  {
    slug: "landing-page",
    role: "designer",
    agentName: "Landing Page Agent",
    name: "Landing Page Agent",
    subtitle: "Landing Pages & Conversão",
    desc: "Cria, audita, otimiza e publica landing pages orientadas à conversão.",
    icon: "/brands/squadia/agents/engenharia.svg",
  },
  {
    slug: "head-aquisicao",
    role: "cmo",
    agentName: "Head de Aquisição",
    name: "Head de Aquisição",
    subtitle: "Tráfego & Performance",
    desc: "Planeja e opera campanhas Meta/Google, ângulos e leitura de performance.",
    icon: "/brands/squadia/agents/trafego.svg",
  },
  {
    slug: "social-media",
    role: "general",
    agentName: "Social Media",
    name: "Social Media",
    subtitle: "Conteúdo Orgânico & Comunidade",
    desc: "Cuida do calendário editorial, legendas, publicação no Instagram e comunidade.",
    icon: "/brands/squadia/agents/trafego.svg",
  },
  {
    slug: "pesquisador",
    role: "researcher",
    agentName: "Pesquisador / Analista de Mercado",
    name: "Pesquisador",
    subtitle: "Mercado & Pesquisa",
    desc: "Pesquisa mercado, concorrentes, público e tendências com fontes.",
    icon: "/brands/squadia/agents/dados.svg",
  },
  {
    slug: "sdr-comercial",
    role: "general",
    agentName: "SDR / Comercial",
    name: "SDR / Comercial",
    subtitle: "WhatsApp & Vendas",
    desc: "Monta propostas, contorna objeções e conduz follow-ups no WhatsApp.",
    icon: "/brands/squadia/agents/sdr.svg",
  },
  {
    slug: "especialista-operacao-cs",
    role: "pm",
    agentName: "Especialista de Operação / CS",
    name: "Operação / CS",
    subtitle: "Onboarding & Retenção",
    desc: "Prepara boas-vindas de 30 dias e relatórios claros de resultado.",
    icon: "/brands/squadia/agents/operacoes.svg",
  },
  {
    slug: "dev-automacoes",
    role: "engineer",
    agentName: "Dev / Automações",
    name: "Dev / Automações",
    subtitle: "Integrações & Bastidor",
    desc: "Configura webhooks, CRM e automações e diagnostica integrações com segurança.",
    icon: "/brands/squadia/agents/engenharia.svg",
  },
] as const;

export const QUICK_PLAYBOOKS = [
  {
    title: "Diagnosticar Oferta",
    subtitle: "Notas 0–10 e versão melhorada",
    agentName: "CEO / Estrategista",
    agentKey: "ceo-estrategista",
    desc: "Execute a skill diagnostico-oferta usando context/*.md e entregue scorecard + nova promessa.",
  },
  {
    title: "Copy de Oferta",
    subtitle: "Promessa, mecanismo, objeções e CTA",
    agentName: "Copywriter / Copy Lead",
    agentKey: "copywriter",
    desc: "Execute a skill copy-oferta e entregue a copy da oferta com prova real, objeções e CTA.",
  },
  {
    title: "Criar Anúncios",
    subtitle: "3 ângulos para Meta e Google",
    agentName: "Copywriter / Copy Lead",
    agentKey: "copywriter",
    desc: "Execute a skill copy-anuncios com 3 ângulos (dor, desejo e prova) prontos para rodar.",
  },
  {
    title: "Roteiros de Reels",
    subtitle: "Topo, meio e fundo de funil",
    agentName: "Copywriter / Copy Lead",
    agentKey: "copywriter",
    desc: "Execute a skill roteiro-conteudo com 3 roteiros práticos para gravar esta semana.",
  },
  {
    title: "Roteiro de VSL",
    subtitle: "Hook, oferta, objeções e CTA",
    agentName: "Copywriter / Copy Lead",
    agentKey: "copywriter",
    desc: "Execute a skill roteiro-vsl e entregue o roteiro completo com storyboard e checklist de produção.",
  },
  {
    title: "Criativos da Campanha",
    subtitle: "3 a 5 conceitos prontos para rodar",
    agentName: "Diretor Criativo",
    agentKey: "diretor-criativo",
    desc: "Execute a skill criativos-anuncios com ângulos, hooks, direção visual e arquivos anexados como artefato.",
  },
  {
    title: "Landing Page",
    subtitle: "Página completa com auditoria",
    agentName: "Landing Page Agent",
    agentKey: "landing-page",
    desc: "Execute a skill landing-page-designer e entregue uma landing page auditada, exportada e pronta para publicar.",
  },
  {
    title: "Calendário Social Media",
    subtitle: "1 semana de conteúdo pronto",
    agentName: "Social Media",
    agentKey: "social-media",
    desc: "Execute a skill social-media e entregue calendário da semana com pautas, legendas e specs de arte.",
  },
  {
    title: "Automação / Integração",
    subtitle: "Diagnóstico e plano seguro",
    agentName: "Dev / Automações",
    agentKey: "dev-automacoes",
    desc: "Execute a skill dev-automacoes para diagnosticar a integração e entregar plano seguro de correção/automação.",
  },
  {
    title: "Pesquisa de Mercado",
    subtitle: "Concorrentes, público e tendências",
    agentName: "Pesquisador / Analista de Mercado",
    agentKey: "pesquisador",
    desc: "Execute a skill pesquisa-mercado com fontes citadas e um briefing acionável.",
  },
  {
    title: "Proposta Comercial",
    subtitle: "Pronta para enviar ao cliente",
    agentName: "SDR / Comercial",
    agentKey: "sdr-comercial",
    desc: "Execute a skill proposta-comercial conectada à oferta principal do negócio.",
  },
  {
    title: "Follow-up WhatsApp",
    subtitle: "5 mensagens sem ser chato",
    agentName: "SDR / Comercial",
    agentKey: "sdr-comercial",
    desc: "Execute a skill follow-up-whatsapp para pós-proposta (D+1, D+3, D+7, D+14 e encerramento).",
  },
  {
    title: "Relatório Mensal",
    subtitle: "Resumo executivo para retenção",
    agentName: "Especialista de Operação / CS",
    agentKey: "especialista-operacao-cs",
    desc: "Execute a skill relatorio-resultados destacando números, entregas e próximos passos.",
  },
] as const;

export function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(value || 0),
  );
}

export const INPUT_CLS =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring";
export const LABEL_CLS = "block text-xs font-medium text-foreground mb-1";
export const CARD_CLS = "squadia-brand-card rounded-xl border border-border bg-card p-5 shadow-sm";
