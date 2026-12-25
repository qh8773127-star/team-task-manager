const normalizeAndValidateTaskLinkUrl = (input) => {
  const trimmed = String(input || "").trim();
  if (!trimmed) throw new Error("URL is required.");
  if (trimmed.length > 2048) throw new Error("URL must be 2048 characters or fewer.");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL must be a valid absolute HTTP(S) URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only HTTP and HTTPS URLs are allowed.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs containing embedded credentials are not allowed.");
  }
  return parsed.href;
};

const detectLinkProvider = (url) => {
  let hostname;
  try {
    hostname = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "link";
  }
  if (hostname === "github.com" || hostname.endsWith(".github.com")) return "github";
  if (hostname === "figma.com" || hostname.endsWith(".figma.com")) return "figma";
  if (hostname === "drive.google.com" || hostname === "docs.google.com") return "drive";
  if (hostname === "loom.com" || hostname.endsWith(".loom.com")) return "loom";
  if (hostname === "vercel.com" || hostname === "vercel.app" || hostname.endsWith(".vercel.app") || hostname.endsWith(".vercel.com")) return "vercel";
  if (hostname === "docs.google.com" || hostname === "notion.so" || hostname.endsWith(".notion.so")) return "docs";
  return "link";
};

const getHostname = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

module.exports = { normalizeAndValidateTaskLinkUrl, detectLinkProvider, getHostname };
