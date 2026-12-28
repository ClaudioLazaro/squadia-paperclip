/**
 * SquadIA API entrypoint.
 *
 * The implementation lives in `./squadia/` and is split by concern:
 * - `types.ts`          shared contracts and defaults
 * - `storage.ts`        encrypted config, business context, audit, leads, schedules, reports
 * - `providers.ts`      Meta / WhatsApp / Google operations, token refresh, connection tests
 * - `oauth.ts`          Google + Meta OAuth (PKCE) flows
 * - `routes-core.ts`    state, context, integrations, diagnostics, audit, leads, reports
 * - `routes-marketing.ts` Meta Ads, Instagram, WhatsApp, Google Ads, GA4
 * - `scheduler.ts`      background publisher for scheduled Instagram posts
 * - `index.ts`          router assembly + session-token guard
 */
export { squadiaRoutes } from "./squadia/index.js";
export type {
  BusinessContextForm,
  Ga4Config,
  GoogleAdsConfig,
  IntegrationsConfig,
  MetaConfig,
  OAuthConfig,
  WhatsAppConfig,
} from "./squadia/types.js";
