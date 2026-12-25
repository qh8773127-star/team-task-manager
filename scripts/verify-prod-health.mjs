const args = process.argv.slice(2);

const readArg = (name) => {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
};

const backend = (readArg("--backend") || "").replace(/\/+$/, "");
const frontend = (readArg("--frontend") || "").replace(/\/+$/, "");

if (!backend || !frontend) {
  console.error("Usage: node scripts/verify-prod-health.mjs --backend <url> --frontend <url>");
  process.exit(2);
}

const checkJson = async (url, expectedStatus) => {
  const response = await fetch(url, { redirect: "follow" });
  if (response.status !== expectedStatus) {
    throw new Error(`${url} returned ${response.status}, expected ${expectedStatus}`);
  }
  return response;
};

const main = async () => {
  const health = await checkJson(`${backend}/api/health`, 200);
  const healthJson = await health.json();
  console.log(`backend health: ${health.status} ok=${Boolean(healthJson.ok)}`);

  const me = await checkJson(`${backend}/api/auth/me`, 401);
  const meCache = me.headers.get("cache-control") || "";
  if (!meCache.includes("no-store")) throw new Error("auth/me is missing Cache-Control: no-store");
  console.log("backend auth/me: 401 no-store");

  const invalidShare = await checkJson(`${backend}/api/public/share/invalid-probe-token-check`, 404);
  const shareHeaders = {
    cache: invalidShare.headers.get("cache-control") || "",
    referrer: invalidShare.headers.get("referrer-policy") || "",
    robots: invalidShare.headers.get("x-robots-tag") || "",
  };
  if (!shareHeaders.cache.includes("no-store") ||
      !shareHeaders.referrer.includes("no-referrer") ||
      !shareHeaders.robots.includes("noindex")) {
    throw new Error("invalid public share response missing privacy headers");
  }
  console.log("public share invalid: 404 privacy headers present");

  for (const path of ["/", "/login", "/my-tasks", "/share/test-probe"]) {
    const response = await fetch(`${frontend}${path}`, { redirect: "follow" });
    if (response.status !== 200) throw new Error(`frontend ${path} returned ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) throw new Error(`frontend ${path} did not return HTML`);
    console.log(`frontend ${path}: 200 HTML`);
  }
};

main().catch((error) => {
  console.error(`Health verification failed: ${error.message}`);
  process.exit(1);
});
