# JellyFlow

JellyFlow is a visual thinking tool to brainstorm, sketch and organize ideas on an infinite canvas, built as a single Next.js web app.

## Features

- Email/password, Google and GitHub sign-in (Supabase Auth)
- Dashboard: create, search, star, rename, delete, import projects; edit profile and avatar; delete account
- Canvas: rectangle, square, rounded square, circle, diamond, parallelogram, cylinder, triangle, inverted triangle, text box, sticky note
- Move, resize, recolor and edit text on nodes; drag from a node's dots to connect it to another node
- Connectors: solid, dashed or dotted, with adjustable thickness and color
- Undo/redo, zoom and pan, background color, export to JSON or SVG
- Live sync between open tabs over Supabase Realtime broadcast

## Stack

Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres, Auth, Storage, Realtime).
One monolith, no separate backend: server work lives in Server Components and Server Actions, and data is protected by row level security.

## Structure

```
supabase/schema.sql              tables, RLS policies, storage bucket
src/proxy.ts                     session refresh + route guard
src/lib/canvas.ts                canvas object model, colors, geometry
src/lib/project-file.ts          import/export format (+ .test.ts)
src/lib/supabase/                browser and server clients
src/app/Logo.tsx, icon.svg       brand mark and favicon
src/app/(auth)/                  login and signup pages
src/app/auth/                    auth server actions + OAuth callback
src/app/dashboard/               project list, profile, server actions
src/app/workspace/[workspace_id] canvas editor
```

## Setup

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
2. Optional: enable the Google and GitHub providers in Supabase Auth and add `http://localhost:3000/auth/callback` to the redirect URLs.
3. Copy `.env.example` to `.env.local` and fill in the values.
4. Run:

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # import/export self-check
npm run build
```
