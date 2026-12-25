# Team Task Manager

A full-stack web application that allows users to create teams, assign tasks, and manage their workflow securely.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS
- **Backend:** Node.js, Express.js
- **Database:** PostgreSQL (Neon / Google Cloud SQL)
- **Authentication:** Passport.js, Express-Session, Bcrypt, Zod (Validation)

## Features

- **Secure Authentication:** Custom Register/Login using Passport.js with HTTP-only cookies.
- **Database Sessions:** User sessions are stored securely in PostgreSQL using `connect-pg-simple` (survives server restarts).
- **Input Validation:** Request bodies are strictly validated using Zod.
- **Password Security:** Passwords are hashed using Bcrypt.
- **Protected Routes:** Custom Auth Middleware to protect all non-auth routes.

## Security Notes

Never commit .env files or database credentials to GitHub.

Use a strong, randomly generated session secret.

Ensure HTTP-only cookies and session security settings are configured appropriately for your deployment.

## Setup Instructions

Prerequisites

Make sure you have the following installed:

Node.js

npm (included with Node.js)

PostgreSQL database (Neon or Google Cloud SQL)

1. Clone the Repository

git clone <https://github.com/qh8773127-star/team-task-manager>
cd <task-manager-assessment>

2. Backend Setup

cd backend
npm install

Create a .env file inside the backend directory and configure the following environment variables:

PORT=5000
DATABASE_URL="your_postgresql_connection_string"
SESSION_SECRET="your_secure_random_secret"
NODE_ENV=development
FRONTEND_URL=http://localhost:5173
TEAM_INVITE_EXPIRY_DAYS=7
EMAIL_PROVIDER=resend
RESEND_API_KEY="your_resend_api_key"
EMAIL_FROM="TeamTask <noreply@your-domain.com>"
EMAIL_VERIFY_EXPIRY_HOURS=24

Replace the placeholder values with your own configuration. Keep your .env file private and never commit secrets to version control.

Start the backend server:

npm run dev

# Environment Variables

PORT (Backend server port)

DATABASE_URL (PostgreSQL connection string)

SESSION_SECRET (Secret used to sign session cookies)
FRONTEND_URL (Comma-separated exact frontend origins)
TEAM_INVITE_EXPIRY_DAYS (Invite lifetime in days; defaults to 7)
## Vercel multi-service deployment

The repository root includes `vercel.json` with two services:

- `backend`: Express service rooted at `backend`
- `frontend`: Vite service rooted at `frontend`

`/api/*` routes to the backend service and all other routes route to the frontend.
The frontend uses same-origin `/api` paths, so `VITE_API_URL` is normally unnecessary
inside this Vercel services project.

Deploy by linking/importing the repository at the repository root, then set shared
production environment variables for the project:

- `DATABASE_URL`
- `SESSION_SECRET`
- `FRONTEND_URL` (the exact Vercel production and/or preview frontend origins)
- `TEAM_INVITE_EXPIRY_DAYS`
- `EMAIL_PROVIDER`, `EMAIL_FROM`, and provider credentials

Run database migrations once for the deployed database:

```bash
cd backend
npx prisma migrate deploy
```
EMAIL_PROVIDER (resend, brevo, smtp, or console for development)
RESEND_API_KEY (Required for the Resend provider)
BREVO_API_KEY (Required for the Brevo provider)
EMAIL_FROM (Verified sender address used by HTTPS and SMTP providers)
EMAIL_VERIFY_EXPIRY_HOURS (Email verification lifetime; defaults to 24)
