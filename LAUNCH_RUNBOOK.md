# Launch Runbook

## Vercel environment variables

Backend:
- `NODE_ENV=production`
- `DATABASE_URL`
- `SESSION_SECRET`
- `FRONTEND_URL=https://team-task-manager-coral-nine.vercel.app`
- `COOKIE_MODE=proxy`
- `EMAIL_PROVIDER=resend`
- `RESEND_API_KEY`
- `EMAIL_FROM`

Frontend:
- No `VITE_API_URL` is required for same-origin `/api` proxy mode.

## Deployment sequence

1. Deploy and promote database migrations:
   `cd backend && npx prisma migrate deploy`
2. Deploy the backend project.
3. Deploy the frontend project.
4. Verify:
   `node scripts/verify-prod-health.mjs --backend <backend-url> --frontend <frontend-url>`
5. Add an uptime check on `/api/health`.
6. Verify daily PostgreSQL backups in the provider dashboard.

## Logging

Do not log passwords, cookies, session IDs, raw invite/share tokens, or full email addresses. Keep `X-Request-Id` on responses and use provider-supported privacy headers. Sentry or another APM can be added as an opt-in service after real traffic begins.
