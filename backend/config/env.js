const { z } = require("zod");

const normalizeOrigin = (value) =>
  String(value || "").trim().replace(/\/+$/, "");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  FRONTEND_URL: z.string().min(1),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_MODE: z.enum(["proxy", "cross-site"]).default("proxy"),
  EMAIL_PROVIDER: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  BREVO_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  EMAIL_VERIFY_EXPIRY_HOURS: z.coerce.number().positive().default(24),
});

const source = {
  ...process.env,
  FRONTEND_URL: process.env.FRONTEND_URL ||
    (process.env.NODE_ENV === "production" ? undefined : "http://localhost:5173"),
};
const raw = envSchema.safeParse(source);
if (!raw.success) {
  const details = raw.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  throw new Error(`Invalid server environment: ${details}`);
}

const env = raw.data;
env.FRONTEND_ORIGINS = env.FRONTEND_URL
  .split(",")
  .map(normalizeOrigin)
  .filter(Boolean);

module.exports = { env, normalizeOrigin };
