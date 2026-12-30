import type { SquadiaBusinessContext } from "@/api/squadia";

export type AgencyTab = "agencia" | "resultados" | "hoje" | "campanhas" | "whatsapp" | "conexoes";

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
    name: "CEO / Estrategista",
    subtitle: "Estratégia & Direção",
    desc: "Configura o negócio, define metas e avalia a força da sua oferta.",
    icon: "/brands/squadia/agents/orquestrador.svg",
  },
  {
    slug: "head-aquisicao",
    role: "cmo",
    name: "Head de Aquisição",
    subtitle: "Tráfego & Conteúdo",
    desc: "Cria campanhas Meta Ads, anúncios e roteiros de vídeo/carrossel.",
    icon: "/brands/squadia/agents/trafego.svg",
  },
  {
    slug: "diretor-criativo",
    role: "designer",
    name: "Diretor Criativo",
    subtitle: "Criativos & Marca",
    desc: "Cria identidade visual, criativos, VSLs e roteiros de conteúdo.",
    icon: "/brands/squadia/agents/copywriting.svg",
  },
  {
    slug: "pesquisador",
    role: "researcher",
    name: "Pesquisador",
    subtitle: "Mercado & Pesquisa",
    desc: "Pesquisa mercado, concorrentes, público e tendências com fontes.",
    icon: "/brands/squadia/agents/dados.svg",
  },
  {
    slug: "sdr-comercial",
    role: "general",
    name: "SDR / Comercial",
    subtitle: "WhatsApp & Vendas",
    desc: "Monta propostas, contorna objeções e conduz follow-ups.",
    icon: "/brands/squadia/agents/sdr.svg",
  },
  {
    slug: "especialista-operacao-cs",
    role: "pm",
    name: "Operação / CS",
    subtitle: "Onboarding & Retenção",
    desc: "Prepara boas-vindas de 30 dias e relatórios claros de resultado.",
    icon: "/brands/squadia/agents/operacoes.svg",
  },
] as const;

export const QUICK_PLAYBOOKS = [
  {
    title: "Diagnosticar Oferta",
    subtitle: "Notas 0–10 e versão melhorada",
    agentRole: "ceo",
    desc: "Execute a skill diagnostico-oferta usando context/*.md e entregue scorecard + nova promessa.",
  },
  {
    title: "Criar Anúncios",
    subtitle: "3 ângulos para Meta e Google",
    agentRole: "cmo",
    desc: "Execute a skill copy-anuncios com 3 ângulos (dor, desejo e prova) prontos para rodar.",
  },
  {
    title: "Roteiros de Reels",
    subtitle: "Topo, meio e fundo de funil",
    agentRole: "designer",
    desc: "Execute a skill roteiro-conteudo com 3 roteiros práticos para gravar esta semana.",
  },
  {
    title: "Roteiro de VSL",
    subtitle: "Hook, oferta, objeções e CTA",
    agentRole: "designer",
    desc: "Execute a skill roteiro-vsl e entregue o roteiro completo com storyboard e checklist de produção.",
  },
  {
    title: "Criativos da Campanha",
    subtitle: "3 a 5 conceitos prontos para rodar",
    agentRole: "designer",
    desc: "Execute a skill criativos-anuncios com ângulos, hooks, direção visual e arquivos anexados como artefato.",
  },
  {
    title: "Pesquisa de Mercado",
    subtitle: "Concorrentes, público e tendências",
    agentRole: "researcher",
    desc: "Execute a skill pesquisa-mercado com fontes citadas e um briefing acionável.",
  },
  {
    title: "Proposta Comercial",
    subtitle: "Pronta para enviar ao cliente",
    agentRole: "general",
    desc: "Execute a skill proposta-comercial conectada à oferta principal do negócio.",
  },
  {
    title: "Follow-up WhatsApp",
    subtitle: "5 mensagens sem ser chato",
    agentRole: "general",
    desc: "Execute a skill follow-up-whatsapp para pós-proposta (D+1, D+3, D+7, D+14 e encerramento).",
  },
  {
    title: "Relatório Mensal",
    subtitle: "Resumo executivo para retenção",
    agentRole: "pm",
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
