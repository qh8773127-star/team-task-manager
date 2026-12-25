const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

const postWithTimeout = async (url, options, timeoutMs = 10_000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const sendEmail = async ({ to, subject, html }) => {
  const provider = String(process.env.EMAIL_PROVIDER || "").trim().toLowerCase();
  const from = process.env.EMAIL_FROM;

  if (provider === "resend") {
    if (!process.env.RESEND_API_KEY || !from) throw new Error("Resend email configuration is incomplete.");
    const response = await postWithTimeout("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!response.ok) throw new Error(`Resend delivery failed (${response.status}).`);
    return;
  }

  if (provider === "brevo") {
    if (!process.env.BREVO_API_KEY || !from) throw new Error("Brevo email configuration is incomplete.");
    const response = await postWithTimeout("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sender: { email: from }, to: [{ email: to }], subject, htmlContent: html }),
    });
    if (!response.ok) throw new Error(`Brevo delivery failed (${response.status}).`);
    return;
  }

  if (provider === "smtp") {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !from) {
      throw new Error("SMTP email configuration is incomplete.");
    }
    let nodemailer;
    try {
      nodemailer = require("nodemailer");
    } catch {
      throw new Error("SMTP provider is configured but nodemailer is not installed.");
    }
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({ from, to, subject, html });
    return;
  }

  if (process.env.NODE_ENV !== "production") {
    console.info("[dev] Email:", { to, subject, html });
    return;
  }
  throw new Error("No email provider configured.");
};

const sendInviteEmail = async ({ email, inviteUrl, teamName }) => {
  await sendEmail({
    to: email,
    subject: `Invitation to join ${teamName}`,
    html: `<p>You have been invited to join <strong>${teamName}</strong>.</p><p><a href="${inviteUrl}">View invitation</a></p>`,
  });
};

const sendVerificationEmail = async ({ email, verificationUrl }) => {
  await sendEmail({
    to: email,
    subject: "Verify your TeamTask email",
    html: `<p>Confirm your email address to accept team invitations.</p><p><a href="${verificationUrl}">Verify email</a></p><p>This link expires soon.</p>`,
  });
};

const sendPasswordResetEmail = async ({ email, resetUrl }) => {
  await sendEmail({
    to: email,
    subject: "Reset your TeamTask password",
    html: `<p>Use this link to reset your password:</p><p><a href="${resetUrl}">Reset password</a></p><p>This link expires soon.</p>`,
  });
};

const sendPasswordChangedEmail = async ({ email }) => {
  await sendEmail({
    to: email,
    subject: "Your TeamTask password changed",
    html: `<p>Your password was changed successfully. If this was not you, contact support immediately.</p>`,
  });
};

module.exports = {
  normalizeEmail,
  sendEmail,
  sendInviteEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendPasswordChangedEmail,
};
