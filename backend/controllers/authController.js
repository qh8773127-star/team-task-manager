const bcrypt = require("bcrypt");
const crypto = require("crypto");
const pool = require("../config/db");
const prisma = require("../config/prisma");
const passport = require("../config/passport");
const { registerSchema } = require("../validations/authValidation");
const { ZodError } = require("zod");
const {
  normalizeEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendPasswordChangedEmail,
} = require("../utils/email");
const sse = require("../services/sseService");
const { SESSION_COOKIE_NAME, getSessionCookieOptions } = require("../config/sessionCookie");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const getClearCookieOptions = () => {
  const options = { ...getSessionCookieOptions() };
  delete options.name;
  return options;
};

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

const login = async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!email || password.length < 1 || password.length > 128) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Enter a valid email and password." });
  }

  const dummyHash = "$2b$12$C6UzMDM.H6dfI/f/IKcEe.c9Q8Xq2yZ7p5qkYv5e1ZtQyQvYQeTMe";
  let user = await prisma.user.findUnique({ where: { email } });
  const candidateHash = user?.password || dummyHash;
  const passwordMatches = await bcrypt.compare(password, candidateHash);

  if (!user) {
    await prisma.authAuditLog.create({
      data: {
        emailHash: crypto.createHash("sha256").update(email).digest("hex"),
        event: "LOGIN_FAILED",
        ipAddress: req.ip,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
        requestId: req.requestId,
      },
    }).catch(() => null);
    return res.status(401).json({ code: "INVALID_CREDENTIALS", error: "Invalid email or password." });
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return res.status(429).json({
      code: "LOGIN_LOCKED",
      error: "Too many failed attempts. Try again later.",
      retryAfterSeconds: Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000),
    });
  }
  if (!user.isActive) {
    return res.status(403).json({ code: "ACCOUNT_DISABLED", error: "This account is disabled." });
  }
  if (!passwordMatches) {
    const attempts = user.failedLoginAttempts + 1;
    const shouldLock = attempts >= 5;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: attempts,
        lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
    });
    await prisma.authAuditLog.create({
      data: {
        userId: user.id,
        emailHash: crypto.createHash("sha256").update(email).digest("hex"),
        event: shouldLock ? "LOGIN_LOCKED" : "LOGIN_FAILED",
        ipAddress: req.ip,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
        requestId: req.requestId,
      },
    }).catch(() => null);
    return res.status(shouldLock ? 429 : 401).json({
      code: shouldLock ? "LOGIN_LOCKED" : "INVALID_CREDENTIALS",
      error: shouldLock ? "Too many failed attempts. Try again later." : "Invalid email or password.",
    });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  req.session.regenerate((regenerateErr) => {
    if (regenerateErr) return next(regenerateErr);
    req.logIn(user, (loginErr) => {
      if (loginErr) return next(loginErr);
      req.session.sessionVersion = user.sessionVersion;
      req.session.authTime = Date.now();
      req.session.absoluteExpiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
      req.session.save(async (saveErr) => {
        if (saveErr) return next(saveErr);
        const sidHash = crypto.createHash("sha256").update(req.sessionID).digest("hex");
        await prisma.userSession.upsert({
          where: { sidHash },
          create: {
            sidHash,
            userId: user.id,
            userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
            ipAddress: req.ip,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
          update: { lastActiveAt: new Date(), revokedAt: null },
        }).catch(() => null);
        await prisma.authAuditLog.create({
          data: {
            userId: user.id,
            emailHash: crypto.createHash("sha256").update(email).digest("hex"),
            event: "LOGIN_SUCCESS",
            ipAddress: req.ip,
            userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
            requestId: req.requestId,
          },
        }).catch(() => null);
        return res.status(200).json({
          message: "Logged in successfully",
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            emailVerified: Boolean(user.emailVerifiedAt),
            emailVerifiedAt: user.emailVerifiedAt,
            isActive: user.isActive,
            createdAt: user.createdAt,
            lastLoginAt: new Date(),
            passwordChangedAt: user.passwordChangedAt,
          },
        });
      });
    });
  });
};

const logout = (req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  const userId = req.user?.id || null;
  const sessionId = req.sessionID || null;
  const clearOptions = { ...getSessionCookieOptions() };
  delete clearOptions.name;

  const finish = (error) => {
    res.clearCookie(SESSION_COOKIE_NAME, clearOptions);
    if (sessionId) {
      const sidHash = crypto.createHash("sha256").update(sessionId).digest("hex");
      prisma.userSession.updateMany({
        where: { sidHash },
        data: { revokedAt: new Date() },
      }).catch(() => null);
    }
    if (userId) {
      prisma.authAuditLog.create({
        data: {
          userId,
          event: "LOGOUT",
          ipAddress: req.ip,
          userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
          requestId: req.requestId,
        },
      }).catch(() => null);
    }
    if (sessionId) {
      sse.closeSession(crypto.createHash("sha256").update(sessionId).digest("hex"));
    }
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
  prisma.user.findUnique({ where: { id: req.user.id } }).then((user) => {
    if (!user || !user.isActive ||
      !req.session?.absoluteExpiresAt ||
      req.session.absoluteExpiresAt <= Date.now() ||
      req.session.sessionVersion !== user.sessionVersion) {
      return req.session?.destroy(() => {
        res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions());
        return res.status(401).json({ code: "SESSION_INVALID", error: "Session expired or revoked." });
      });
    }
    return res.status(200).json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        emailVerifiedAt: user.emailVerifiedAt,
        isActive: user.isActive,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
        passwordChangedAt: user.passwordChangedAt,
      },
    });
  }).catch(() => res.status(500).json({ code: "SERVER_ERROR", error: "Server error" }));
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

const logoutAll = async (req, res) => {
  if (!req.user) return res.status(401).json({ code: "UNAUTHORIZED", error: "Not authenticated." });
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: req.user.id },
      data: { sessionVersion: { increment: 1 } },
    });
    await tx.userSession.updateMany({
      where: { userId: req.user.id, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.authAuditLog.create({
      data: {
        userId: req.user.id,
        event: "LOGOUT_ALL",
        ipAddress: req.ip,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
        requestId: req.requestId,
      },
    });
  });
  sse.closeUser(req.user.id);
  res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions());
  req.session?.destroy(() => res.status(200).json({ ok: true }));
};

const listSessions = async (req, res) => {
  if (!req.user) return res.status(401).json({ code: "UNAUTHORIZED", error: "Not authenticated." });
  const sidHash = req.sessionID
    ? crypto.createHash("sha256").update(req.sessionID).digest("hex")
    : null;
  const sessions = await prisma.userSession.findMany({
    where: {
      userId: req.user.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { lastActiveAt: "desc" },
  });
  return res.json({
    sessions: sessions.map((session) => ({
      id: session.id,
      deviceLabel: String(session.userAgent || "Unknown device").slice(0, 80),
      maskedIp: session.ipAddress ? `${String(session.ipAddress).split(".").slice(0, 3).join(".")}.***` : null,
      createdAt: session.createdAt,
      lastActiveAt: session.lastActiveAt,
      isCurrent: session.sidHash === sidHash,
    })),
  });
};

const revokeSession = async (req, res) => {
  const session = await prisma.userSession.findUnique({ where: { id: req.params.sessionId } });
  if (!session) return res.status(404).json({ code: "NOT_FOUND", error: "Session not found." });
  if (session.userId !== req.user.id) return res.status(403).json({ code: "FORBIDDEN", error: "Forbidden." });
  await prisma.userSession.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });
  sse.closeSession(session.sidHash);
  await prisma.authAuditLog.create({
    data: {
      userId: req.user.id,
      event: "SESSION_REVOKED",
      ipAddress: req.ip,
      userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
      requestId: req.requestId,
    },
  }).catch(() => null);
  return res.json({ ok: true });
};

const forgotPassword = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const email = normalizeEmail(req.body?.email);
  if (!email) return res.status(200).json({ message: "If an account exists, a password reset email will be sent." });
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) {
    let rawToken;
    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      rawToken = crypto.randomBytes(32).toString("hex");
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });
      await tx.authAuditLog.create({
        data: {
          userId: user.id,
          emailHash: hashToken(email),
          event: "PASSWORD_RESET_REQUESTED",
          ipAddress: req.ip,
          userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
          requestId: req.requestId,
        },
      });
    });
    const resetUrl = `${process.env.FRONTEND_URL?.split(",")[0].replace(/\/+$/, "") || "http://localhost:5173"}/reset-password?token=${rawToken}`;
    await sendPasswordResetEmail({ email, resetUrl }).catch((error) =>
      console.error("Password reset email failed:", error.message),
    );
  }
  return res.status(200).json({ message: "If an account exists, a password reset email will be sent." });
};

const resetPassword = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!token) return res.status(400).json({ code: "INVALID_TOKEN", error: "Reset token is required." });
  if (newPassword.length < 10 || newPassword.length > 128) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Password must be 10 to 128 characters." });
  }
  const now = new Date();
  const tokenHash = hashToken(token);
  let userId;
  try {
    await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        const existing = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
        if (!existing) throw Object.assign(new Error("Invalid reset token"), { status: 400, code: "INVALID_TOKEN" });
        if (existing.usedAt) throw Object.assign(new Error("Reset token already used"), { status: 409, code: "TOKEN_ALREADY_USED" });
        throw Object.assign(new Error("Reset token expired"), { status: 410, code: "TOKEN_EXPIRED" });
      }
      const reset = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      userId = reset.userId;
      const salt = await bcrypt.genSalt(12);
      const passwordHash = await bcrypt.hash(newPassword, salt);
      await tx.user.update({
        where: { id: userId },
        data: {
          password: passwordHash,
          passwordChangedAt: now,
          sessionVersion: { increment: 1 },
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });
      await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.authAuditLog.create({
        data: {
          userId,
          event: "PASSWORD_RESET_COMPLETED",
          ipAddress: req.ip,
          userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
          requestId: req.requestId,
        },
      });
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  sse.closeUser(userId);
  if (userId) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (user) await sendPasswordChangedEmail({ email: user.email }).catch(() => null);
  }
  return res.json({ ok: true });
};

const changePassword = async (req, res) => {
  if (!req.user) return res.status(401).json({ code: "UNAUTHORIZED", error: "Not authenticated." });
  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (newPassword.length < 10 || newPassword.length > 128) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Password must be 10 to 128 characters." });
  }
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
    return res.status(401).json({ code: "INVALID_PASSWORD", error: "Current password is incorrect." });
  }
  if (await bcrypt.compare(newPassword, user.password)) {
    return res.status(400).json({ code: "PASSWORD_REUSED", error: "New password must differ from the current password." });
  }
  const now = new Date();
  const passwordHash = await bcrypt.hash(newPassword, 12);
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.user.update({
      where: { id: user.id },
      data: {
        password: passwordHash,
        passwordChangedAt: now,
        sessionVersion: { increment: 1 },
      },
    });
    await tx.userSession.updateMany({
      where: { userId: user.id, sidHash: { not: crypto.createHash("sha256").update(req.sessionID).digest("hex") }, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.authAuditLog.create({
      data: {
        userId: user.id,
        event: "PASSWORD_CHANGED",
        ipAddress: req.ip,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 500),
        requestId: req.requestId,
      },
    });
    return result;
  });
  req.session.sessionVersion = updated.sessionVersion;
  req.session.save(() => null);
  await sendPasswordChangedEmail({ email: user.email }).catch(() => null);
  return res.json({ ok: true });
};

module.exports = {
  register,
  login,
  logout,
  getMe,
  getAllUsers,
  verifyEmail,
  resendVerification,
  logoutAll,
  listSessions,
  revokeSession,
  forgotPassword,
  resetPassword,
  changePassword,
};