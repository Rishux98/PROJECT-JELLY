# JellyFlow

JellyFlow is a visual thinking tool to brainstorm, sketch and organize ideas on an infinite canvas, built as a single Next.js web app.

## Features

- Email/password, Google and GitHub sign-in (Firebase Auth)
- Dashboard: create, search, star, rename, delete, import projects; edit profile and avatar; delete account
- Canvas: rectangle, square, rounded square, circle, diamond, parallelogram, cylinder, triangle, inverted triangle, text box, sticky note
- Move, resize, recolor and edit text on nodes; drag from a node's dots to connect it to another node
- Connectors: solid, dashed or dotted, with adjustable thickness and color
- Undo/redo, zoom and pan, background color, export to JSON or SVG
- Live sync between open tabs over Supabase Realtime broadcast
- **AI board copilot:** type "map a signup flow" and a model draws the whole flowchart as normal, editable shapes, with an on-screen daily spend cap
- **Change the board by text or voice:** "add an OTP step after login" becomes add / relabel / remove / connect operations on the existing shapes; the rest of the flow moves down to make room, and one Ctrl+Z undoes it
- **Explain this board:** the copilot walks through the flowchart in a few sentences and reads it aloud
- **Flowchart from a GitHub repository:** paste a public repo link and the copilot draws how the code works, each box labelled with its real file path (the approach of [GitDiagram](https://github.com/ahmedkhaleel2004/gitdiagram), MIT)
- **Voice to flowchart:** describe a process out loud in Hindi or English; Gnani transcribes it, the model draws it, and Gnani reads a summary back
- Labels on connectors (e.g. Yes / No out of a decision)
- Guided tour on first visit to the dashboard and to a board, replayable from the **?** button

## Stack

Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript, Tailwind CSS 4, lucide-react icons, Firebase Auth, Supabase (Postgres, Storage, Realtime), Prune and Featherless (models), Gnani (speech).

One monolith, no separate backend:
- **Auth:** Firebase signs the user in the browser. The server swaps the ID token for an httpOnly session cookie (`firebase-admin`), and every page and server action verifies that cookie.
- **Data:** only the server talks to Supabase, using the service role key, and it checks owner/editor access on every query. The browser's publishable key has no table access; it is used for live-sync broadcast only.
- **AI:** the browser never sees a model or speech key. The `drawFlow` server action checks edit access and the user's daily cap, asks the model (through Prune, or Featherless for open models) for a small JSON graph, validates it, lays it out (`src/lib/ai/flow.ts`) and returns ordinary canvas objects. The board saves them like any other edit, so undo, live sync and export just work.
- **Voice:** the browser records 16 kHz WAV (Gnani doesn't take WebM) and posts it to `/api/voice/transcribe`; summaries are spoken through `/api/voice/speak`. Both routes verify the session cookie.

## Structure

```
supabase/schema.sql              tables, RLS policies, storage bucket
src/proxy.ts                     redirects signed-out users to /login
src/lib/auth.ts                  session cookie verification (getUser / requireUser)
src/lib/firebase/                Firebase client (browser) and admin (server)
src/lib/workspaces.ts            owner/editor/viewer access check
src/lib/canvas.ts                canvas object model, colors, geometry
src/lib/project-file.ts          import/export format (+ .test.ts)
src/lib/supabase/                server (service role) and browser (realtime) clients
src/lib/ai/flow.ts               model JSON -> validated graph -> laid-out shapes (+ .test.ts)
src/lib/ai/edit.ts               board -> compact graph for the model; model edit ops -> validated changes (+ .test.ts)
src/lib/ai/repo.ts               GitHub link parsing, file-tree digest for the model, path checks (+ .test.ts)
src/lib/ai/prompts.ts            the copilot's instructions to the model (draw, change, explain, repo)
src/lib/github.ts                reads a public GitHub repository (details, tree, README, manifest)
scripts/ai-smoke.mts             live check of all four copilot actions against the real model
src/lib/ai/llm.ts, usage.ts      Prune / Featherless calls, receipts, per-user daily spend cap
src/lib/voice/                   Gnani speech-to-text / text-to-speech, browser WAV recorder
src/app/api/voice/               transcribe and speak route handlers
src/app/Tour.tsx                 first-visit guided tour
src/app/Logo.tsx, icon.svg       brand mark and favicon
src/app/(auth)/                  login and signup pages
src/app/auth/                    session cookie create / sign-out actions
src/app/dashboard/               project list, profile, server actions
src/app/workspace/[workspace_id] canvas editor, save actions, AI copilot panel
```

## Setup

1. **Supabase:** create a project and run `supabase/schema.sql` in the SQL editor.
2. **Firebase:** create a project, add a Web app, and enable Email/Password, Google and GitHub under Authentication -> Sign-in method. `localhost` is an authorized domain by default; add your production domain later.
3. Copy `.env.example` to `.env.local` and fill in the Firebase web config, the Firebase service account and the Supabase keys.
4. Optional, for the AI copilot and voice (the copilot panel says what's missing):
   - **Prune:** sign up at <https://www.withprune.com/hackodisha>, save a provider key (OpenAI, Anthropic, Gemini or OpenRouter) under Connect -> Providers, create a key under Connect -> API Keys, and set `PRUNE_API_KEY` (and `PRUNE_MODEL` to a model that provider serves).
   - **Featherless:** create an API key at <https://featherless.ai> and set `FEATHERLESS_API_KEY`. With both set, the panel lets you pick the model.
   - **Gnani:** create a key at <https://app.gnani.ai/voice> and set `GNANI_API_KEY` to turn on the mic button and read-aloud.
   - **GitHub:** optional `GITHUB_TOKEN` (fine-grained, public repositories read-only) raises the repo-mapping limit from 60 to 5,000 GitHub requests an hour.
   - Re-run `supabase/schema.sql` to add the `ai_usage` table, so spend is remembered across restarts.
5. Run:

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # self-checks: import/export, flowchart layout, board edits, repo digest
npm run smoke:ai  # live check of the copilot against the real model (costs a fraction of a cent)
npm run build
```

## Built at HackOdisha 6.0

Work for the hackathon starts after commit `6c507af` (the last commit of the existing app). Added during the event:

- AI board copilot with Prune (gateway, spend caps, signed receipts) and Featherless (open models), with a per-user daily spend meter
- Voice to flowchart in Hindi and English with Gnani speech-to-text and text-to-speech
- Automatic flowchart layout: main path down the middle, branches to the side, loops around the outside
- Connector labels, cleaner connector routing, first-visit guided tours
- Fix: one browser Supabase client per tab
- Copilot changes an existing board, explains it aloud, and maps a public GitHub repository into a flowchart
- Copilot panel redesign; lucide-react icons in place of emoji across the app

