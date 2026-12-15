# Pearlcity Server

Small Express API that sends Pearlcity Hub's contact, course registration and newsletter emails over Hostinger SMTP.

## Endpoints

| Method | Path                   | Body                                                        |
| ------ | ---------------------- | ----------------------------------------------------------- |
| GET    | `/`                    | –                                                           |
| GET    | `/api/health`          | –                                                           |
| GET    | `/api/health?verify=1` | – (opens a real SMTP connection and reports the result)     |
| POST   | `/api/contact-us`      | `email`, `name`, `subject`, `message`                       |
| POST   | `/api/register-course` | `fullName`, `email`, `courseId`, `phone`, `experience`, `laptop`, `about`, `hearAbout[]`, `paymentOption`, `agreeToTerms` |
| POST   | `/api/newsletter-sub`  | `email`                                                     |

## Environment variables

| Name          | Default                 | Notes                                                        |
| ------------- | ----------------------- | ------------------------------------------------------------ |
| `SMTP_HOST`   | `smtp.hostinger.com`    |                                                              |
| `SMTP_PORT`   | `465`                   | Hostinger supports `465` (TLS) and `587` (STARTTLS)           |
| `SMTP_SECURE` | `true` when port is 465 |                                                              |
| `SMTP_USER`   | –                       | Required. The full mailbox address (`frontdesk@pearlcityhub.com`). |
| `SMTP_PASS`   | –                       | Required. Use an app/mailbox password, not the cPanel login.  |
| `SMTP_FROM`   | `SMTP_USER`             | Must be an address the mailbox may send as, on a domain with SPF. |
| `MAIL_DOMAIN` | `pearlcityhub.com`      | Domain used for the contact/course/newsletter inboxes.        |
| `CONTACT_TO`  | `info@$MAIL_DOMAIN`     | Single inbox for contact, newsletter and course notifications. |
| `HEALTH_TOKEN`| –                       | Optional. Required as `?token=` when set.                     |
| `PORT`        | `5000`                  | Local only; Vercel handles this.                              |

> `pearl-itcity.com` (used in earlier versions) is **not a registered domain** — it returns NXDOMAIN, so any mailbox on it fails SMTP auth with `535`. The live domain is `pearlcityhub.com`.

Copy `.env.example` to `.env` for local development.

## Local development

```bash
npm install
npm run dev            # http://localhost:5000
curl "http://localhost:5000/api/health?verify=1"
```

## Deploying to Vercel

1. Import the repo at [vercel.com/new](https://vercel.com/new) and keep the default build settings — Vercel detects the Express app from `src/index.ts` (no `vercel.json` needed).
2. Add `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (and optionally `SMTP_HOST`, `SMTP_PORT`, `MAIL_DOMAIN`, `CONTACT_TO`, `HEALTH_TOKEN`) under **Settings → Environment Variables** for Production and Preview.
3. **Redeploy** — environment changes only apply to new deployments.
4. Open `https://<project>.vercel.app/api/health?verify=1`. A working setup returns:

```json
{ "ok": true, "smtp": { "host": "smtp.hostinger.com", "port": 465, "secure": true, "hasCredentials": true }, "verify": { "ok": true, "durationMs": 812 } }
```

If `verify.ok` is `false`, the `code` tells you what happened:

| Code           | Meaning                                                              |
| -------------- | -------------------------------------------------------------------- |
| `EAUTH`        | Wrong mailbox password, or `SMTP_USER` is not the full email address |
| `ETIMEDOUT` / `ESOCKET` | Outbound connection blocked or the host is wrong            |
| `EDNS`         | `SMTP_HOST` does not resolve                                         |
| `EMISSINGCONFIG` | `SMTP_USER` / `SMTP_PASS` are missing from the deployment         |

### Notes on serverless SMTP

- Vercel blocks outbound port **25** only; **465 and 587 are open** ([docs](https://vercel.com/kb/guide/serverless-functions-and-smtp)).
- Every send is awaited before the response, because work is paused once a function responds.
- The transporter is not pooled: Vercel pauses idle instances and pooled sockets go stale.
- Timeouts are capped (10s connect, 20s socket, 2 attempts) so a dead mail server returns an error instead of hitting the function duration limit.

## Tests

```bash
npm run typecheck
npm run build
```
