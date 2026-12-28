import { definePlugin, runWorker } from "@paperclipai/plugin-sdk";
import { createStackHandlers } from "./handlers.js";

const plugin = definePlugin({
  async setup(ctx) {
    const handlers = createStackHandlers();
    for (const [key, handler] of Object.entries(handlers)) {
      const separator = key.indexOf(":");
      const appSlug = key.slice(0, separator);
      const toolName = key.slice(separator + 1);
      ctx.connectors.register(appSlug, toolName, async (params, runCtx) => {
        try {
          return await handler((params ?? {}) as Record<string, unknown>, runCtx);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          ctx.logger.warn(`SquadIA stack tool falhou (${appSlug}:${toolName}): ${message}`);
          return { error: message };
        }
      });
    }
  },

  async onHealth() {
    return { status: "ok", message: "SquadIA stack plugin worker is running" };
  },
});

export default plugin;
runWorker(plugin, import.meta.url);
