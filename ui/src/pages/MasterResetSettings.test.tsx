// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MasterResetSettings } from "./MasterResetSettings";

vi.mock("@/context/BreadcrumbContext", () => ({
  useBreadcrumbs: () => ({ setBreadcrumbs: vi.fn() }),
}));

vi.mock("@/i18n/squadia-text", () => ({
  useSquadiaText: () => (text: string, vars?: Record<string, string | number>) => {
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (match, key: string) =>
      key in vars ? String(vars[key]) : match,
    );
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("MasterResetSettings", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  const invoke = vi.fn();

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    invoke.mockReset();
    (window as unknown as { __TAURI__?: unknown }).__TAURI__ = {
      core: { invoke },
    };
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    delete (window as unknown as { __TAURI__?: unknown }).__TAURI__;
  });

  async function renderPage() {
    root = createRoot(container);
    await act(async () => {
      root!.render(<MasterResetSettings />);
    });
  }

  function submitButton(): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Executar Master Reset"),
    );
    expect(button).toBeTruthy();
    return button as HTMLButtonElement;
  }

  it("only enables the reset after typing the exact confirmation phrase", async () => {
    await renderPage();
    expect(submitButton().disabled).toBe(true);

    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "resetar tudo");
    });
    expect(submitButton().disabled).toBe(true);

    await act(async () => {
      setInputValue(input, "RESETAR TUDO");
    });
    expect(submitButton().disabled).toBe(false);
  });

  it("invokes master_reset with the confirmation and shows the blocking overlay", async () => {
    invoke.mockResolvedValue({ ok: true, restarting: true });
    await renderPage();

    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "RESETAR TUDO");
    });
    await act(async () => {
      submitButton().click();
    });

    expect(invoke).toHaveBeenCalledWith("master_reset", {
      confirmation: "RESETAR TUDO",
      removeComponents: false,
    });
    expect(container.textContent).toContain("Master Reset em andamento...");
  });

  it("disables the reset when the desktop bridge is unavailable", async () => {
    delete (window as unknown as { __TAURI__?: unknown }).__TAURI__;
    await renderPage();
    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "RESETAR TUDO");
    });
    expect(submitButton().disabled).toBe(true);
    expect(container.textContent).toContain(
      "Master Reset está disponível apenas no aplicativo desktop SquadIA.",
    );
  });
});
