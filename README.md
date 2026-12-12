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

## Stack

Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript, Tailwind CSS 4, Firebase Auth, Supabase (Postgres, Storage, Realtime).

One monolith, no separate backend:
- **Auth:** Firebase signs the user in the browser. The server swaps the ID token for an httpOnly session cookie (`firebase-admin`), and every page and server action verifies that cookie.
- **Data:** only the server talks to Supabase, using the service role key, and it checks owner/editor access on every query. The browser's publishable key has no table access; it is used for live-sync broadcast only.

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
src/app/Logo.tsx, icon.svg       brand mark and favicon
src/app/(auth)/                  login and signup pages
src/app/auth/                    session cookie create / sign-out actions
src/app/dashboard/               project list, profile, server actions
src/app/workspace/[workspace_id] canvas editor + save actions
```

## Setup

1. **Supabase:** create a project and run `supabase/schema.sql` in the SQL editor.
2. **Firebase:** create a project, add a Web app, and enable Email/Password, Google and GitHub under Authentication -> Sign-in method. `localhost` is an authorized domain by default; add your production domain later.
3. Copy `.env.example` to `.env.local` and fill in the Firebase web config, the Firebase service account and the Supabase keys.
4. Run:

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # import/export self-check
npm run build
```
