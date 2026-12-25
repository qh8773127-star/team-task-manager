export const renderConfigurationError = (error) => (
  document.body.innerHTML = `
    <main style="min-height:100vh;display:grid;place-items:center;font-family:sans-serif;background:#f8fafc;color:#0f172a">
      <section style="max-width:520px;padding:24px;border:1px solid #fecaca;border-radius:12px;background:white">
        <h1 style="color:#b91c1c">Application configuration error</h1>
        <p>${String(error?.message || error).replace(/[<>&]/g, "")}</p>
        <p>Set VITE_API_URL only when deploying this frontend to a separate backend origin. Vercel services may use same-origin routing.</p>
      </section>
    </main>`
);
