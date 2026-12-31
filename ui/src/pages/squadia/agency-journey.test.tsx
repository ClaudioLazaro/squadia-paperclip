import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Wizard } from "./Wizard";
import { Results, Journey } from "./Growth";
import { WhatsAppTab } from "./WhatsAppTab";
import { EMPTY_CONTEXT, QUICK_PLAYBOOKS, SPECIALISTS } from "./constants";
import { TodayTab } from "./TodayTab";
import type { SquadiaController } from "./useSquadia";

vi.mock("@/i18n/squadia-text", () => ({ useSquadiaText: () => (text: string) => text }));
vi.mock("@/components/ui/button", () => ({ Button: "button" }));
vi.mock("@/api/client", () => ({ api: {} }));
function fixture(overrides: Partial<SquadiaController> = {}) {
  return {
    bizForm: { ...EMPTY_CONTEXT, isConfigured: true, businessName: "Loja", mainOfferName: "Oferta" },
    wizardStep: 1,
    leadForm: { name: "", phone: "", email: "", message: "" },
    leads: [],
    metaCampaigns: [],
    waTemplates: [],
    waMessage: "",
    waTo: "",
    waTemplate: "",
    ...overrides,
  } as unknown as SquadiaController;
}
describe("SquadIA agency journeys", () => {
  it("starts with the offer and never asks for provider secrets", () => {
    const html = renderToStaticMarkup(<Wizard squadia={fixture()} />);
    expect(html).toContain("Produto ou serviço");
    expect(html).not.toMatch(/password|access.token|App Secret/i);
  });
  it("confirms the plan before navigating to media", () => {
    const html = renderToStaticMarkup(<Wizard squadia={fixture({ wizardStep: 2 })} />);
    expect(html).toContain("Planejar campanha");
    expect(html).toContain("A definir com a agência");
  });
  it("offers a useful first action without Meta", () => {
    const html = renderToStaticMarkup(<Results compact squadia={fixture()} />);
    expect(html).toContain("Planejar campanha");
    expect(html).not.toContain("R$ 0");
  });
  it("asks for missing revenue before proposing more spend", () => {
    const s = fixture();
    s.leads = [
      {
        id: "1",
        name: "A",
        phone: "",
        email: "",
        source: "manual",
        message: "",
        status: "ganho",
        createdAt: "",
        updatedAt: "",
      },
    ];
    expect(renderToStaticMarkup(<Results compact squadia={s} />)).toContain("Confirme o valor das vendas");
  });
  it("does not display a creation action before reviewing the plan", () => {
    const html = renderToStaticMarkup(<Journey squadia={fixture()} />);
    expect(html).toContain("Revisar plano");
    expect(html).not.toContain("Criar campanha pausada");
  });
  it("shows a retry instead of an empty inbox when the request fails", () => {
    const html = renderToStaticMarkup(<WhatsAppTab squadia={fixture({ leadError: true })} />);
    expect(html).toContain("Tentar novamente");
    expect(html).not.toContain("Adicione o primeiro contato");
  });
  it("lists the full ten-agent team and routes every playbook to an existing specialist name", () => {
    expect(SPECIALISTS).toHaveLength(10);
    const agentNames = SPECIALISTS.map((specialist) => specialist.agentName);
    expect(agentNames).toEqual(expect.arrayContaining([
      "Copywriter / Copy Lead",
      "Diretor Criativo",
      "Landing Page Agent",
      "Head de Aquisição",
      "Social Media",
      "Dev / Automações",
    ]));
    const agentKeys = SPECIALISTS.map((specialist) => specialist.slug);
    for (const playbook of QUICK_PLAYBOOKS) {
      expect(agentNames).toContain(playbook.agentName);
      expect(agentKeys).toContain(playbook.agentKey);
    }
    const html = renderToStaticMarkup(
      <TodayTab squadia={fixture({ openAgentChat: vi.fn(), handleDispatchPlaybook: vi.fn() })} />,
    );
    expect(html).toContain("Copywriter / Copy Lead");
    expect(html).toContain("Landing Page Agent");
    expect(html).toContain("Social Media");
    expect(html).toContain("Dev / Automações");
    expect(html).toContain("Copy de Oferta");
    expect(html).toContain("Calendário Social Media");
    expect(html).toContain("Automação / Integração");
  });
});
