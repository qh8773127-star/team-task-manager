import api from "./axios";

let inFlight = null;
let cached = null;
let cachedAt = 0;

export const getAuthMe = ({ force = false } = {}) => {
  const now = Date.now();
  if (!force && cached && now - cachedAt < 5_000) return Promise.resolve(cached);
  if (!force && inFlight) return inFlight;
  inFlight = api.get("/auth/me").then((response) => {
    cached = response;
    cachedAt = Date.now();
    return response;
  }).finally(() => {
    inFlight = null;
  });
  return inFlight;
};

export const clearAuthMeCache = () => {
  cached = null;
  cachedAt = 0;
  inFlight = null;
};
