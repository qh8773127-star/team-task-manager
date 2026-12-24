const bcrypt = require("bcrypt");
const crypto = require("crypto");
const pool = require("../config/db");
const prisma = require("../config/prisma");
const passport = require("../config/passport");
const { registerSchema } = require("../validations/authValidation");
const { ZodError } = require("zod");
const { normalizeEmail, sendVerificationEmail } = require("../utils/email");
const sse = require("../services/sseService");
const { SESSION_COOKIE_NAME, getSessionCookieOptions } = require("../config/sessionCookie");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const safeReturnTo = (value) => {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  return value;
};

const verificationExpiry = () => {
  const hours = Math.max(1, Number(process.env.EMAIL_VERIFY_EXPIRY_HOURS || 24));
  return new Date(Date.now() + hours * 60 * 60 * 1000);
};

const issueVerificationToken = async (user, tx) => {
  await tx.emailVerificationToken.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  const rawToken = crypto.randomBytes(32).toString("hex");
  await tx.emailVerificationToken.create({
    data: {
      userId: user.id,
      email: normalizeEmail(user.email),
      tokenHash: hashToken(rawToken),
      expiresAt: verificationExpiry(),
    },
  });
  return rawToken;
};

const register = async (req, res, next) => {
  try {
    const validation = registerSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        error: "Validation failed",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path[0],
          message: issue.message,
        })),
      });
    }

    const { name, email, password } = validation.data;
    const normalizedEmail = normalizeEmail(email);

    const userExists = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (userExists) {
      return res.status(400).json({
        error: "User already exists with this email",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    let rawToken;
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          email: normalizedEmail,
          password: hashedPassword,
          emailVerified: false,
          emailVerifiedAt: null,
        },
      });
      rawToken = await issueVerificationToken(created, tx);
      return created;
    });

    let deliveryStatus = "sent";
    const returnTo = safeReturnTo(req.body.returnTo);
    const verifyUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/verify-email?token=${rawToken}${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ""}`;
    try {
      await sendVerificationEmail({ email: normalizedEmail, verificationUrl: verifyUrl });
    } catch (error) {
      deliveryStatus = "failed";
      console.error("Verification email delivery failed:", error.message);
    }

    req.logIn(user, (err) => {
      if (err) return next(err);
      req.session.save((err) => {
        if (err) return next(err);
        return res.status(201).json({
          message: "User registered and logged in successfully",
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            emailVerified: false,
            emailVerifiedAt: null,
          },
          verificationEmailStatus: deliveryStatus,
          resendAvailable: true,
        });
      });
    });

  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: "Validation failed",
        errors: error.issues.map((issue) => ({
          field: issue.path[0],
          message: issue.message,
        })),
      });
    }
    console.error("Register Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const login = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  passport.authenticate("local", (err, user, info) => {
    if (err) return next(err);
    if (!user) return res.status(401).json({ error: info?.message || "Invalid email or password" });
    req.session.regenerate((regenerateErr) => {
      if (regenerateErr) return next(regenerateErr);
      req.logIn(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        req.session.save((saveErr) => {
          if (saveErr) return next(saveErr);
          return res.status(200).json({
            message: "Logged in successfully",
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              emailVerified: Boolean(user.email_verified_at || user.email_verified || user.emailVerified),
              emailVerifiedAt: user.email_verified_at || null,
            },
          });
        });
      });
    });
  })(req, res, next);
};

const logout = (req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  const userId = req.user?.id || null;
  const sessionId = req.sessionID || null;
  const clearOptions = { ...getSessionCookieOptions() };
  delete clearOptions.name;

  const finish = (error) => {
    res.clearCookie(SESSION_COOKIE_NAME, clearOptions);
    if (sessionId) sse.closeSession(sessionId);
    if (error) {
      console.error("Session logout store failure", { userId, sessionId, error: error.message });
      return res.status(500).json({
        ok: false,
        code: "LOGOUT_STORE_ERROR",
        error: "The session could not be destroyed. Please try again.",
      });
    }
    return res.status(200).json({ ok: true });
  };

  if (!req.session) return finish();
  if (typeof req.logout === "function") {
    req.logout((logoutErr) => {
      if (logoutErr) return finish(logoutErr);
      req.session.destroy((destroyErr) => finish(destroyErr));
    });
  } else {
    req.session.destroy((destroyErr) => finish(destroyErr));
  }
};

const getMe = (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!req.user) return res.status(401).json({ error: "Not authenticated" });
  const emailVerifiedAt = req.user.email_verified_at || req.user.emailVerifiedAt || null;
  return res.status(200).json({
    user: {
      ...req.user,
      emailVerified: Boolean(emailVerifiedAt),
      emailVerifiedAt,
    },
  });
};

const getAllUsers = async (req, res) => {
  try {
    const users = await pool.query("SELECT id, name FROM users");
    return res.status(200).json(users.rows);
  } catch (error) {
    console.error("Get All Users Error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

const verifyEmail = async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");

  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  if (!token) return res.status(400).json({ code: "INVALID_TOKEN", error: "Verification token is required." });

  const now = new Date();
  const tokenHash = hashToken(token);
  let claimedInvites = [];
  let claimedUserId = null;

  try {
    await prisma.$transaction(async (tx) => {
      const consume = await tx.emailVerificationToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });

      if (consume.count === 0) {
        const existing = await tx.emailVerificationToken.findUnique({ where: { tokenHash } });
        if (!existing) {
          throw Object.assign(new Error("Invalid verification token"), { status: 400, code: "INVALID_TOKEN" });
        }
        if (existing.usedAt) {
          throw Object.assign(new Error("Verification token already used"), { status: 409, code: "TOKEN_ALREADY_USED" });
        }
        throw Object.assign(new Error("Verification token expired"), { status: 410, code: "TOKEN_EXPIRED" });
      }

      const verification = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      if (!verification) {
        throw Object.assign(new Error("Invalid verification token"), { status: 400, code: "INVALID_TOKEN" });
      }
      if (normalizeEmail(verification.email) !== normalizeEmail(verification.user.email)) {
        throw Object.assign(new Error("Token email does not match the account"), { status: 409, code: "TOKEN_EMAIL_MISMATCH" });
      }

      await tx.user.update({
        where: { id: verification.userId },
        data: { emailVerified: true, emailVerifiedAt: now },
      });
      await tx.emailVerificationToken.updateMany({
        where: { userId: verification.userId, usedAt: null },
        data: { usedAt: now },
      });
      claimedUserId = verification.userId;

      const activeInvites = await tx.teamInvitation.findMany({
        where: {
          inviteeEmail: normalizeEmail(verification.email),
          inviteeUserId: null,
          status: "PENDING",
          expiresAt: { gt: now },
        },
        include: { team: true, inviter: { select: { name: true } } },
      });

      for (const invitation of activeInvites) {
        const linked = await tx.teamInvitation.updateMany({
          where: {
            id: invitation.id,
            inviteeEmail: normalizeEmail(verification.email),
            inviteeUserId: null,
            status: "PENDING",
            expiresAt: { gt: now },
          },
          data: { inviteeUserId: verification.userId, updatedAt: now },
        });
        if (linked.count !== 1) continue;

        const existingNotification = await tx.notification.findFirst({
          where: {
            userId: verification.userId,
            invitationId: invitation.id,
            type: "TEAM_INVITE",
          },
        });
        if (!existingNotification) {
          await tx.notification.create({
            data: {
              userId: verification.userId,
              type: "TEAM_INVITE",
              title: "Team invitation",
              message: `You were invited to join ${invitation.team.name}.`,
              invitationId: invitation.id,
              metadata: {
                teamId: invitation.teamId,
                teamName: invitation.team.name,
                inviterName: invitation.inviter?.name || "A team member",
                role: invitation.role,
                invitationId: invitation.id,
              },
            },
          });
        }
        claimedInvites.push(invitation);
      }
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ code: error.code, error: error.message });
    }
    console.error("Verify email error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }

  for (const invitation of claimedInvites) {
    sse.publish(claimedUserId, "notification", {
      type: "TEAM_INVITE",
      invitationId: invitation.id,
    });
  }

  const verification = await prisma.emailVerificationToken.findFirst({
    where: { tokenHash },
    include: { user: { select: { email: true } } },
  });
  return res.status(200).json({
    verified: true,
    claimedInvitesCount: claimedInvites.length,
    email: normalizeEmail(verification?.user?.email || ""),
  });
};

const resendVerification = async (req, res) => {
  const unauthenticated = !req.isAuthenticated?.();
  let user = null;

  if (req.user) {
    user = await prisma.user.findUnique({ where: { id: req.user.id } });
  } else if (typeof req.body?.email === "string") {
    user = await prisma.user.findUnique({ where: { email: normalizeEmail(req.body.email) } });
  }

  if (!user) {
    return unauthenticated
      ? res.status(200).json({ success: true, message: "If an account exists, a verification email will be sent." })
      : res.status(404).json({ code: "NOT_FOUND", error: "Account not found." });
  }
  if (user.emailVerifiedAt || user.emailVerified) {
    return unauthenticated
      ? res.status(200).json({ success: true, message: "If an account exists and needs verification, a verification email will be sent." })
      : res.status(200).json({ success: true, verified: true });
  }

  const now = new Date();
  const cooldownAt = new Date(now.getTime() - 60 * 1000);
  const latest = await prisma.emailVerificationToken.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
  if (latest && latest.createdAt > cooldownAt) {
    if (unauthenticated) return res.status(200).json({ success: true, message: "If an account exists, a verification email will be sent." });
    return res.status(429).json({
      code: "RESEND_COOLDOWN",
      error: "Please wait before requesting another verification email.",
      retryAfterSeconds: Math.ceil((latest.createdAt.getTime() + 60 * 1000 - now.getTime()) / 1000),
    });
  }

  const hourlyCount = await prisma.emailVerificationToken.count({
    where: { userId: user.id, createdAt: { gt: new Date(now.getTime() - 60 * 60 * 1000) } },
  });
  if (hourlyCount >= 5) {
    if (unauthenticated) return res.status(200).json({ success: true, message: "If an account exists, a verification email will be sent." });
    return res.status(429).json({ code: "RESEND_RATE_LIMITED", error: "Too many verification requests. Please try again later." });
  }

  let rawToken;
  await prisma.$transaction(async (tx) => {
    rawToken = await issueVerificationToken(user, tx);
  });

  const verifyUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/verify-email?token=${rawToken}`;
  try {
    await sendVerificationEmail({ email: normalizeEmail(user.email), verificationUrl: verifyUrl });
  } catch (error) {
    console.error("Resend verification email failed:", error.message);
  }

  return res.status(200).json({
    success: true,
    message: "If an account exists and needs verification, a verification email will be sent.",
  });
};

module.exports = {
  register,
  login,
  logout,
  getMe,
  getAllUsers,
  verifyEmail,
  resendVerification,
};