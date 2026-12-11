/**
 * Which deployment this process belongs to. Storage rows are keyed by it, so
 * every host that serves production must report "production".
 * Render sets RENDER=true; set APP_ENV=production on the Render service.
 */
export const deployEnv =
  process.env.APP_ENV ?? process.env.VERCEL_ENV ?? "development";

/** True on a hosting platform, where local file storage would be lost. */
export const isHosted = Boolean(process.env.RENDER || process.env.VERCEL);
