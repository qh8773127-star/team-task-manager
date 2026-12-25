const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "connect.sid";

const normalizeOrigin = (origin) =>
  String(origin || "").trim().replace(/\/+$/, "");

const getSessionCookieOptions = () => {
  const production = process.env.NODE_ENV === "production";
  const cookieMode = String(process.env.COOKIE_MODE || "proxy").toLowerCase();
  const options = {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: production,
    sameSite: production && cookieMode === "cross-site" ? "none" : "lax",
    path: "/",
  };
  if (process.env.SESSION_COOKIE_DOMAIN) {
    options.domain = process.env.SESSION_COOKIE_DOMAIN;
  }
  return options;
};

module.exports = { SESSION_COOKIE_NAME, normalizeOrigin, getSessionCookieOptions };
