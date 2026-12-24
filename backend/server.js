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
const helmet = require("helmet");
const prisma = require("./config/prisma");
const sse = require("./services/sseService");
const { SESSION_COOKIE_NAME, normalizeOrigin, getSessionCookieOptions } = require("./config/sessionCookie");
require("dotenv").config();

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

// Middlewares
const allowedOrigins = (process.env.FRONTEND_URL || process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")
  .map(normalizeOrigin)
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Origin not allowed"));
    },
    credentials: true,
  }),
);
app.use(express.json());

app.use((req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin) {
    if (!allowedOrigins.includes(normalizeOrigin(req.headers.origin))) {
      return res.status(403).json({ code: "FORBIDDEN_ORIGIN", error: "Origin not allowed." });
    }
  }
  next();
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
app.use("/api", inviteRoutes);

app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Health check failed:", error.message);
    return res.status(503).json({ ok: false });
  }
});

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
  if (error?.message === "Origin not allowed") {
    return res.status(403).json({ code: "FORBIDDEN_ORIGIN", error: "Origin not allowed." });
  }
  console.error("Unhandled server error:", error.message);
  return res.status(500).json({
    code: "SERVER_ERROR",
    error: process.env.NODE_ENV === "production" ? "Internal server error" : error.message,
  });
});

const PORT = process.env.PORT || 5000;
let server;
if (require.main === module) {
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
