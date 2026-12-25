const rawApiUrl = String(import.meta.env.VITE_API_URL || "").trim();

const normalizeHttpUrl = (value) => {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Unsupported protocol");
    return url.toString().replace(/\/+$/, "");
  } catch {
    throw new Error("VITE_API_URL must be a valid HTTP(S) URL.");
  }
};

let API_ORIGIN;
if (import.meta.env.PROD) {
  if (!rawApiUrl) throw new Error("VITE_API_URL is required in production.");
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/i.test(rawApiUrl)) {
    throw new Error("VITE_API_URL cannot point to localhost in production.");
  }
  API_ORIGIN = normalizeHttpUrl(rawApiUrl);
} else {
  const devFallback = ["http:", "", "localhost:5000"].join("//");
  API_ORIGIN = normalizeHttpUrl(rawApiUrl || devFallback);
}

export const API_BASE_URL = `${API_ORIGIN.replace(/\/api\/?$/, "")}/api`;
export const API_ORIGIN_URL = API_ORIGIN.replace(/\/api\/?$/, "");
