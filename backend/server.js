const express = require("express");
const cors = require("cors");
const session = require("express-session");
const pgSession = require("connect-pg-simple")(session);
const passport = require("./config/passport");
const pool = require("./config/db");
const authRoutes = require("./routes/auth");
const teamRoutes = require("./routes/teamRoutes");
const taskRoutes = require("./routes/taskRoutes");
const inviteRoutes = require("./routes/inviteRoutes");
const publicRoutes = require("./routes/publicRoutes");
const helmet = require("helmet");
const prisma = require("./config/prisma");
const sse = require("./services/sseService");
const { SESSION_COOKIE_NAME, getSessionCookieOptions } = require("./config/sessionCookie");
require("dotenv").config();
const crypto = require("crypto");
const { env, normalizeOrigin } = require("./config/env");

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

// Middlewares
const allowedOrigins = env.FRONTEND_ORIGINS;

const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(normalizeOrigin(origin))) return callback(null, true);
    return callback(Object.assign(new Error("Origin not allowed"), { code: "CSRF_ORIGIN_MISMATCH" }));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token", "X-Request-Id"],
  exposedHeaders: ["X-Request-Id"],
});

app.use((req, res, next) => {
  req.requestId = req.headers["x-request-id"] || crypto.randomUUID();
  res.set("X-Request-Id", req.requestId);
  next();
});

app.use(corsMiddleware);
app.options(/.*/, corsMiddleware);
app.use(express.json());

app.use((req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin) {
    if (!allowedOrigins.includes(normalizeOrigin(req.headers.origin))) {
      return res.status(403).json({ code: "CSRF_ORIGIN_MISMATCH", error: "Origin not allowed." });
    }
  }
  if (req.path.startsWith("/api/auth")) {
    res.set({
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "Pragma": "no-cache",
      "Referrer-Policy": "no-referrer",
    });
  }
  next();
});

app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Health check failed:", error.message);
    return res.status(503).json({ ok: false });
  }
});
app.get("/api/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("API health check failed:", error.message);
    return res.status(503).json({ ok: false });
  }
});

// Session Setup
app.use(
  session({
    name: SESSION_COOKIE_NAME,
    store: new pgSession({
      pool: pool,
      tableName: "session",
      createTableIfMissing: false,
      pruneSessionInterval: 60 * 15,
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      ...(() => {
        const { name, ...cookieOptions } = getSessionCookieOptions();
        return cookieOptions;
      })(),
      maxAge: 1000 * 60 * 60 * 24,
    },
  }),
);

// Passport Middleware
app.use(passport.initialize());
app.use(passport.session());


app.use("/api/auth", authRoutes);
app.use("/api/teams", teamRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api", publicRoutes);
app.use("/api", inviteRoutes);


// Test route
app.get("/", (req, res) => {
  res.send("Backend Server is running with Auth!");
});

app.use((error, req, res, next) => {
  if (error?.code === "P2002") {
    return res.status(409).json({ code: "CONFLICT", error: "A unique database constraint was violated." });
  }
  if (error?.code === "P2025") {
    return res.status(404).json({ code: "NOT_FOUND", error: "Resource not found." });
  }
  if (error?.code === "CSRF_ORIGIN_MISMATCH" || error?.message === "Origin not allowed") {
    return res.status(403).json({ code: "CSRF_ORIGIN_MISMATCH", error: "Origin not allowed." });
  }
  console.error("Unhandled server error:", error.message);
  return res.status(500).json({
    code: "SERVER_ERROR",
    error: process.env.NODE_ENV === "production" ? "Internal server error" : error.message,
  });
});

const PORT = process.env.PORT || 5000;
let server;
if (!process.env.VERCEL && require.main === module) {
  server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 Server running on port ${PORT}`);
  });
}

const shutdown = (signal) => {
  console.info(`${signal} received; shutting down gracefully.`);
  sse.closeAll();
  if (server) {
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  } else {
    prisma.$disconnect().finally(() => process.exit(0));
  }
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

module.exports = app;
