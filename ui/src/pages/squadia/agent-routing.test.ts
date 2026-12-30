import { describe, expect, it } from "vitest";
import { findAgentByTarget, type RoutingAgent } from "./agent-routing";

const agents: RoutingAgent[] = [
  { id: "ceo-id", name: "CEO / Estrategista", role: "ceo", urlKey: "ceo-estrategista" },
  { id: "copy-id", name: "Copywriter / Copy Lead", role: "designer", urlKey: "copywriter-copy-lead" },
  { id: "director-id", name: "Diretor Criativo", role: "designer", urlKey: "diretor-criativo" },
  { id: "landing-id", name: "Landing Page Agent", role: "designer", urlKey: "landing-page-agent" },
  { id: "head-id", name: "Head de Aquisição", role: "cmo", urlKey: "head-de-aquisi-o" },
  { id: "social-id", name: "Social Media", role: "general", urlKey: "social-media" },
  { id: "sdr-id", name: "SDR / Comercial", role: "general", urlKey: "sdr-comercial" },
  { id: "dev-id", name: "Dev / Automações", role: "engineer", urlKey: "dev-automacoes" },
];

describe("findAgentByTarget", () => {
  it("routes duplicated roles by exact name instead of the first role match", () => {
    expect(findAgentByTarget(agents, "Copywriter / Copy Lead")?.id).toBe("copy-id");
    expect(findAgentByTarget(agents, "Diretor Criativo")?.id).toBe("director-id");
    expect(findAgentByTarget(agents, "Landing Page Agent")?.id).toBe("landing-id");
    expect(findAgentByTarget(agents, "Social Media")?.id).toBe("social-id");
    expect(findAgentByTarget(agents, "SDR / Comercial")?.id).toBe("sdr-id");
  });

  it("normalizes case and accents and accepts urlKey", () => {
    expect(findAgentByTarget(agents, "head de aquisicao")?.id).toBe("head-id");
    expect(findAgentByTarget(agents, "DEV / AUTOMACOES")?.id).toBe("dev-id");
    expect(findAgentByTarget(agents, "landing-page-agent")?.id).toBe("landing-id");
  });

  it("uses a role only when it is unique", () => {
    expect(findAgentByTarget(agents, "ceo")?.id).toBe("ceo-id");
    expect(findAgentByTarget(agents, "engineer")?.id).toBe("dev-id");
    expect(findAgentByTarget(agents, "designer")).toBeUndefined();
    expect(findAgentByTarget(agents, "general")).toBeUndefined();
  });

  it("returns undefined for unknown targets", () => {
    expect(findAgentByTarget(agents, "Agente inexistente")).toBeUndefined();
    expect(findAgentByTarget(agents, "  ")).toBeUndefined();
  });
});
