// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { agentAvatarUrl, appearanceForPalette } from "@paperclipai/shared";
import { expect, it, vi } from "vitest";
import { AgentAvatar, squadiaAgentIconUrl, type AgentAvatarProps } from "./AgentAvatar";
import { AgentCharacter } from "./AgentCharacter";

const settings = vi.hoisted(() => ({ uiRefresh: false }));
vi.mock("@/lib/ui-refresh", () => settings);

it("offers both preset densities for immediate painting from the browser cache", () => {
  const appearance = appearanceForPalette("violet-ember");
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(<AgentAvatar appearance={appearance} size={24} />);
  const image = container.querySelector("img")!;

  expect(image.srcset).toBe(`${agentAvatarUrl(appearance, 24, 1)} 1x, ${agentAvatarUrl(appearance, 24, 2)} 2x`);
  expect(image.getAttribute("decoding")).toBe("sync");
  expect(image.style.transform).toBe("");
});

it("requests sized 1x and 2x thumbnail URLs for custom avatar assets", () => {
  const custom = {
    ...appearanceForPalette("violet-ember"),
    customAvatarAssetId: "22222222-2222-4222-8222-222222222222",
  };
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(<AgentAvatar appearance={custom} size={24} />);
  const image = container.querySelector("img")!;

  expect(image.getAttribute("src")).toBe("/api/assets/22222222-2222-4222-8222-222222222222/content?size=32");
  expect(image.srcset).toBe(
    "/api/assets/22222222-2222-4222-8222-222222222222/content?size=32 1x, /api/assets/22222222-2222-4222-8222-222222222222/content?size=48 2x",
  );
  expect(image.getAttribute("decoding")).toBe("async");
});

it("eagerly loads repeat mounts only after the preset has loaded", () => {
  const appearance = appearanceForPalette("cherry-pop");
  const custom = { ...appearance, customAvatarAssetId: "22222222-2222-4222-8222-222222222222" };
  const container = document.createElement("div");
  const root = createRoot(container);
  let key = 0;
  function mount(props: AgentAvatarProps) {
    flushSync(() => root.render(<AgentAvatar key={++key} {...props} />));
    return container.querySelector("img")!;
  }

  try {
    const preset = { appearance, size: 32 } as const;
    const first = mount(preset);
    expect(first.getAttribute("loading")).toBe("lazy");
    first.dispatchEvent(new Event("load"));
    expect(mount(preset).getAttribute("loading")).toBe("eager");
    expect(mount({ appearance, size: 24 }).getAttribute("loading")).toBe("lazy");
    mount({ appearance: custom }).dispatchEvent(new Event("load"));
    expect(mount({ appearance: custom }).getAttribute("loading")).toBe("lazy");
  } finally {
    root.unmount();
  }
});

it("uses shaded portraits even in small slots while retaining uploads, poses and explicit views", () => {
  const appearance = appearanceForPalette("lime-lagoon");
  const agent = { id: "agent", appearance };
  const custom = { ...appearance, customAvatarAssetId: "22222222-2222-4222-8222-222222222222" };
  const container = document.createElement("div");
  settings.uiRefresh = true;
  try {
    container.innerHTML = renderToStaticMarkup(<>
      <AgentAvatar agent={agent} size={16} label="Designer" />
      <AgentAvatar appearance={appearance} size={32} />
      <AgentAvatar appearance={custom} size={20} />
      <AgentAvatar agent={agent} pose="working" size={64} muted />
      <AgentAvatar agent={agent} view="front" size={24} />
    </>);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(5);
    expect(Array.from(images, image => image.style.transform)).toEqual([
      "scaleX(-1)", "scaleX(-1)", "", "scaleX(-1)", "",
    ]);
    expect(images[0].closest('[role="img"]')?.getAttribute("aria-label")).toBe("Designer");
    expect(images[0].width).toBe(16);
    for (const image of [images[0], images[1]]) {
      expect(image.getAttribute("src")).toBe(agentAvatarUrl(appearance, 48, 1, "rest", false, "transparent", "portrait"));
      expect(image.srcset).toContain(agentAvatarUrl(appearance, 48, 2, "rest", false, "transparent", "portrait"));
    }
    expect(images[2].getAttribute("src")).toBe(agentAvatarUrl(custom, 20));
    expect(images[3].getAttribute("src")).toBe(agentAvatarUrl(appearance, 64, 1, "working", true, "transparent", "portrait"));
    expect(images[4].getAttribute("src")).toBe(agentAvatarUrl(appearance, 24));
  } finally {
    settings.uiRefresh = false;
  }
});

it("uses the SquadIA brand kit tile for agency specialists and as default for every named agent", () => {
  const genericAppearance = appearanceForPalette("violet-ember");
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(<>
    <AgentAvatar name="CEO / Estrategista" size={24} />
    <AgentAvatar name="Diretor Criativo" size={24} />
    <AgentAvatar name="Pesquisador / Analista de Mercado" size={24} />
    <AgentAvatar name="Landing Page Agent" size={24} />
    <AgentAvatar name="Copywriter / Copy Lead" size={24} />
    <AgentAvatar name="Social Media" size={24} />
    <AgentAvatar name="Dev / Automações" size={24} />
    <AgentAvatar agent={{ id: "agent", name: "Agente novo", appearance: genericAppearance }} size={24} />
  </>);
  const images = container.querySelectorAll("img");
  expect(Array.from(images, image => image.getAttribute("src"))).toEqual([
    "/brands/squadia/agents/orquestrador.svg",
    "/brands/squadia/agents/copywriting.svg",
    "/brands/squadia/agents/dados.svg",
    "/brands/squadia/agents/engenharia.svg",
    "/brands/squadia/agents/copywriting.svg",
    "/brands/squadia/agents/trafego.svg",
    "/brands/squadia/agents/engenharia.svg",
    "/brands/squadia/app-icon.svg",
  ]);
  expect(squadiaAgentIconUrl("Head de Aquisição")).toBe("/brands/squadia/agents/trafego.svg");
  expect(squadiaAgentIconUrl("SDR / Comercial")).toBe("/brands/squadia/agents/sdr.svg");
  expect(squadiaAgentIconUrl("Especialista de Operação / CS")).toBe("/brands/squadia/agents/operacoes.svg");
  expect(squadiaAgentIconUrl("Landing Page Agent")).toBe("/brands/squadia/agents/engenharia.svg");
  expect(squadiaAgentIconUrl("Outro agente")).toBe("/brands/squadia/app-icon.svg");
  expect(squadiaAgentIconUrl("   ")).toBeNull();
});

it("keeps the SquadIA brand tile when a specialist is selected/rendered as a character", () => {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(
    <AgentCharacter agent={{ id: "agent-ceo", name: "CEO / Estrategista" }} size={40} />,
  );
  expect(container.querySelector("img")!.getAttribute("src")).toBe(
    "/brands/squadia/agents/orquestrador.svg",
  );
});
