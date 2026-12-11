This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## AUTO GTP

The AUTO GTP column builds a draft GTP for a docket from its data sources (code in `lib/auto-gtp/`, route `app/api/auto-gtp`).
It needs the `AutoGtpRun` table (migration `20261211090000_add_auto_gtp_run`) and these variables:

| Variable | Needed for |
|---|---|
| `ANTHROPIC_API_KEY` | Reading the tender documents. Without it the draft is built from the sheets only |
| `AUTO_GTP_MAX_INPUT_TOKENS` | Optional. Most tender text one run may send to Claude; default 400000 (about $1.60) |
| `SMARTSHEET_API_TOKEN`, `SMARTSHEET_SHEET_ID` | Docket items and row attachments (already used by Sync) |
| `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY` | Specification Master, MASTER BOM ACTUAL, NEW TYPE TEST (read-only) |
| `SFG_API_URL` | Optional. SFG data API; defaults to the public address |
| `GTP_TENDERS_URL`, `GTP_TENDERS_KEY` | Tenders app: base URL and its `EXTERNAL_API_KEY` |
| `GTP_EMAILS_URL`, `GTP_EMAILS_KEY` | Match Emails portal: base URL and its `GTP_FEED_API_KEY` |
| `GTP_ENQUIRY_URL`, `GTP_ENQUIRY_KEY` | Enquiry dashboard: base URL and its `WORKER_API_KEY` |
| `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | Cloudflare Access service token, when the office apps are called from outside the office |

An office app whose variables are not set is skipped and named in the run's notes.

Checks: `npx tsx scratch/test-auto-gtp.ts` (offline), `npx tsx --env-file=.env scratch/test-auto-gtp.ts ENQ-22389-25-26` (real sources).
