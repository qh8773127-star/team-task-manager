const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "connect.sid";

const normalizeOrigin = (origin) =>
  String(origin || "").trim().replace(/\/+$/, "");

const getSessionCookieOptions = () => {
  const production = process.env.NODE_ENV === "production";
  const options = {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: production,
    sameSite: production ? "none" : "lax",
    path: "/",
  };
  if (process.env.SESSION_COOKIE_DOMAIN) {
    options.domain = process.env.SESSION_COOKIE_DOMAIN;
  }
  return options;
};

module.exports = { SESSION_COOKIE_NAME, normalizeOrigin, getSessionCookieOptions };
