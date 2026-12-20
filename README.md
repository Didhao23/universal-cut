# Universal Cut — backend

Backend source for a yard and playground planning tool for construction teams. This repository is a source snapshot for review and local testing; it does not control or deploy the live application.

## What it does

- Validates yard layouts and saves order and estimate data.
- Calculates prices and freezes estimate versions.
- Generates plan previews and CAD exports (SVG / DXF).
- Supports optional AI-assisted planning and Telegram delivery.

## Code layout

| Path | Responsibility |
| --- | --- |
| src/worker.js | Worker entry point and HTTP routes |
| src/orders.js | Plan validation, orders and delivery |
| src/costing.js | Pricing and estimate snapshots |
| src/business.js | Business settings endpoints |
| src/security.js | Input validation, sessions and rate limits |
| src/ai.js | Optional AI planning integration |
| src/plan-* | CAD and raster export code |
| public/*.js | Shared catalog, placement and geometry modules imported by the backend |
| schema.sql | Database schema; no database dump or customer records |
| tests/plan-cad.test.mjs | CAD export tests |

## Run the included tests

Use Node.js 22 or newer. No keys or third-party services are required for these tests.

    npm test

The Worker expects Cloudflare D1 through the DB binding for database-backed operations. The complete site uses an ASSETS binding for frontend files; the frontend and deployment settings are intentionally not included in this backend snapshot. Optional integrations use environment bindings, including OPENAI_API_KEY, TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID. If you configure the team endpoints, provide TEAM_PASSWORD or TEAM_CREDENTIALS through a secret store. Never commit their values.

The embedded DejaVu font data is accompanied by its original license in src/DejaVu-LICENSE.txt.
