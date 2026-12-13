# JellyFlow: handover guide

**From:** Sayam · **To:** Sudhanshu (takes over development) and Sairaj (Supabase project owner)

**Written:** 12 December 2026, during HackOdisha 6.0

**Code:** `github.com/sayamdamor05/PROJECT-JELLY`, branch `feat/ai-voice-copilot`

> **Claude / AI agents:** this file is your briefing. Read sections 0, 4, 5 and 9 before changing code, and follow section 10 when committing. The repo's `AGENTS.md` also applies: this is Next.js 16.5, so check `node_modules/next/dist/docs/` before using a Next.js API from memory.

---

## 0. Who does what

| Person | Job | Section |
|---|---|---|
| **Sairaj** | Run one SQL snippet in his Supabase project (about 2 minutes) | 3 |
| **Sayam** | Push or merge the branch, send `.env.local` values privately, add the Gnani key | 6 |
| **Sudhanshu** | Run the app, test voice, deploy, run the security scan, build the next features | 2, 6, 8 |

**Rules for Claude Code in this repo**

1. **No AI attribution, ever.** Do not add `Co-Authored-By: Claude …`, "Generated with Claude Code", or any other mention of Claude to commits or PR descriptions. Only the human committing is the author.
2. Never commit `.env.local` or any real key. `.env.example` is the committed template and holds placeholders only.
3. Before every commit, run `npm test`, `npx tsc --noEmit`, `npx eslint src`, and `npm run build` when routes or config changed. All of them pass today.
4. Keep the existing style: compact TypeScript, comments that explain *why*, server-side access checks in every action and route, no new dependencies unless needed.

---

## 1. What JellyFlow is and what was added

JellyFlow is a shared flowchart whiteboard, built as a single Next.js 16 app: Firebase sign-in, Supabase Postgres, Storage and Realtime. Every shape is stored as plain JSON, so a model can draw a whole board.

Hackathon work starts **after commit `6c507af`**; the README section "Built at HackOdisha 6.0" says so. All earlier commits are Sairaj's existing app. Added on the branch:

| Commit | What |
|---|---|
| `0fee2ac` | Fix: one browser Supabase client per tab (stops the "Multiple GoTrueClient instances" warning) |
| `4a26e44` | Connector labels (Yes/No) and cleaner line routing |
| `b391f81` | AI board copilot and voice-to-flowchart (Prune, Featherless, Gnani), daily spend cap |
| `a759f8e` | First-visit guided tours; copilot button on the board; edit connector labels |
| `b7035bf` | README: features, setup, hackathon additions |
| `66050a0` | Fix: read Gemini-shaped replies that come back through Prune |
| `07b1a8a` | Fix: dashboard hydration error from date formatting |

**What a user sees:**

- **AI board copilot:** the "✨ AI copilot" button on a board opens a panel. Type "map a signup flow" and click **Draw it**, and a full flowchart appears as normal, editable shapes. Ctrl+Z removes it in one step. The panel shows the model used, the cost, and Prune's signed receipt.
- **Voice to flowchart:** press 🎙 and describe a process in Hindi or English. Gnani transcribes it, the model draws it, and Gnani reads a 2–3 sentence summary back.
- **Spend cap on screen:** the meter at the bottom of the panel shows "$x of $0.25 today · n/40 drawings" per person per UTC day. The server refuses new drawings once the cap is hit.
- **Guided tours:** a spotlight walkthrough runs on the first visit to the dashboard and to a board. The **?** button replays it.

---

## 2. Get it running (Sudhanshu)

```bash
git clone https://github.com/sayamdamor05/PROJECT-JELLY
cd PROJECT-JELLY
git checkout feat/ai-voice-copilot      # or main, once Sayam merges it
npm ci
# create .env.local (see below), then:
npm run dev                             # http://localhost:3000
```

**`.env.local`:** ask Sayam for the values privately (never through the repo, this PDF, or a public chat). The variable names are in `.env.example`:

| Variable | What it is | Status |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_*` (4), `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firebase web config and service account | set |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Sairaj's Supabase project | set |
| `PRUNE_API_KEY`, `PRUNE_MODEL=gemini-3.5-flash-lite` | Prune gateway; a Gemini key is saved in Sayam's Prune vault | set, tested |
| `FEATHERLESS_API_KEY`, `FEATHERLESS_MODEL` | Open models; optional | not set |
| `GNANI_API_KEY` | Voice (mic button and read-aloud) | **not set yet** |
| `AI_DAILY_CAP_USD=0.25`, `AI_DAILY_REQUEST_CAP=40` | Per-person daily limits | set |

`next dev` reloads `.env.local` on its own when it changes. To replay a tour, delete the `jellyflow:tour:dashboard` or `jellyflow:tour:canvas` key from the browser's localStorage, or press **?**.

---

## 3. Sairaj: run this once in Supabase

Supabase dashboard → your project → **SQL Editor → New query** → paste → **Run**. It only adds one table and one function; existing projects and data are not touched. It's the same as the new section in `supabase/schema.sql`, and re-running the whole file is also safe.

```sql
-- JellyFlow AI copilot: per-user daily AI spend
create table if not exists public.ai_usage (
  uid text not null,
  day date not null,
  spent_usd numeric(12, 6) not null default 0,
  requests integer not null default 0,
  tokens integer not null default 0,
  primary key (uid, day)
);
alter table public.ai_usage enable row level security;
grant select, insert, update, delete on public.ai_usage to service_role;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.add_ai_usage(p_uid text, p_day date, p_cost numeric, p_tokens integer)
returns table (spent_usd numeric, requests integer)
language sql security definer set search_path = public as $$
  insert into public.ai_usage as u (uid, day, spent_usd, requests, tokens)
  values (p_uid, p_day, p_cost, 1, p_tokens)
  on conflict (uid, day) do update
    set spent_usd = u.spent_usd + excluded.spent_usd, requests = u.requests + 1, tokens = u.tokens + excluded.tokens
  returning u.spent_usd, u.requests;
$$;
revoke all on function public.add_ai_usage(text, date, numeric, integer) from public, anon, authenticated;
grant execute on function public.add_ai_usage(text, date, numeric, integer) to service_role;
```

**Until this runs,** the app still works, but the spend meter counts in server memory and resets on every restart. The panel shows a small note about it.

---

## 4. How the new features work (code map)

```
src/lib/ai/flow.ts         model JSON -> validated FlowSpec -> laid-out shapes and connectors (pure; tested)
src/lib/ai/flow.test.ts    self-check: parsing, aliases, layout order, loops, no overlaps
src/lib/ai/llm.ts          Prune / Featherless chat call, receipts, cost (server-only)
src/lib/ai/usage.ts        per-user daily spend: ai_usage table, in-memory fallback
src/lib/voice/gnani.ts     Gnani speech-to-text and text-to-speech (server-only)
src/lib/voice/recorder.ts  browser mic -> 16 kHz mono WAV (AudioWorklet)
src/app/api/voice/transcribe/route.ts   POST audio -> { transcript, language }
src/app/api/voice/speak/route.ts        POST { text, language } -> audio/wav
src/app/workspace/[workspace_id]/ai-actions.ts  getAiStatus(), drawFlow() server actions + the model prompt
src/app/workspace/[workspace_id]/Copilot.tsx    the copilot panel (UI, mic, meter, receipt)
src/app/workspace/[workspace_id]/Canvas.tsx     copilot button, placement, fit-to-view, label input, tour
src/app/Tour.tsx           spotlight tour; targets elements marked data-tour="..."
src/lib/canvas.ts          connector model: optional label and route_offset; connectorPoints() routing
```

**Drawing a flowchart:**

1. `Copilot.tsx` calls `drawFlow(workspaceId, prompt, origin, provider?)`.
2. `drawFlow` checks the session and edit access, then the user's daily cap, *before* calling any model.
3. `chat()` in `llm.ts` sends the system prompt (in `ai-actions.ts`) and the user's text to `https://api.withprune.com/v1/chat/completions`, with `X-Prune-Customer-Id: <firebase uid>`, or to Featherless.
4. The reply is parsed by `parseFlowSpec`, which takes JSON out of prose or code fences, maps kind aliases, drops bad edges, and caps nodes at 40. On failure it asks the model once more for JSON only.
5. `layoutFlow` places it:
   - rows are the longest path from the start;
   - the longest remaining path stays in its parent's column (the "spine");
   - branches open columns to the right;
   - loops leave from the side, run around the outside, and come into the top of their target;
   - notes sit beside their step with a dotted line.
6. Cost is added with `add_ai_usage`, then the objects go back to the browser. `Canvas.addDrawing` commits them as **one undoable edit**, so saving, live sync and export all work as usual.

**Voice:**
- Gnani does not accept WebM, which is all Chrome records natively. So `recorder.ts` captures raw samples, downsamples them, and writes a WAV itself. Clips are capped at Gnani's 30-second limit.
- Audio goes through **route handlers**, not server actions, because a clip is close to the 1 MB server-action body limit.
- Speech-to-text uses `prisma-v3.0` with `language_code` set to `hi-IN,en-IN` for auto-detect.
- Text-to-speech uses `timbre-v3.0` with voice `Shivani` (Hindi) or `Sunaina` (English), returned as WAV at 24 kHz.

**Prune specifics, found by testing:**
- With a Gemini upstream, Prune returns **Gemini's own response shape** (`candidates`, `usageMetadata`) even on `/v1/chat/completions`. `llm.ts` reads both shapes.
- The signed receipt is in `prune_metadata`: `receipt_signature`, `receipt_signing_key_id`, `receipt_request_id`, `cost_with_prune_usd` and others. The panel keeps the receipt fields plus a cost summary. The full metadata has about 150 keys.
- One drawing costs about **$0.0002** and takes 3–7 seconds, so the request cap (40 a day), not the dollar cap, is the real limit.

---

## 5. What is verified and what is not

**Verified (12 Dec):**
- `npm test`, `npx tsc`, `eslint` and `npm run build` all pass.
- A real end-to-end run through Prune with `gemini-3.5-flash-lite`, English and Hindi prompts. Valid JSON came back, receipts were signed, and Hindi labels came out in Devanagari.
- Layout checked visually by rendering real model output in a headless browser.
- The voice routes return 401 when not signed in.
- Sayam signed in on localhost and the board pages load.

**Not verified yet:**
- **Gnani speech-to-text and text-to-speech have never been called**, because there's no key yet. They're written from Gnani's docs (`docs.gnani.ai`). If a call fails, check the error text in the server log against the docs first.
- The mic recorder in real browsers: Chrome, Firefox, Safari and mobile.
- The full copilot click-through in the browser (panel, meter, receipt view, Ctrl+Z).
- Featherless (no key).
- The `ai_usage` SQL (waiting on Sairaj).

---

## 6. Remaining work (in order)

**Sayam**
- [ ] Push the branch (`git push -u origin feat/ai-voice-copilot`) or merge it into `main` and push.
- [ ] Send Sudhanshu the `.env.local` values privately.
- [ ] Create a Gnani key at <https://app.gnani.ai/voice> (5,000 free credits) and add it as `GNANI_API_KEY`.
- [ ] Check that Gnani's problem statement on the Devfolio dashboard allows this idea.
- [ ] Ask the organizers whether building on the existing app is allowed. The README marks the starting commit; there is no LICENSE file in this repo.
- [ ] After the event, regenerate the Prune key (Connect → API Keys). It was shared in a chat and a screenshot.

**Sairaj**
- [ ] Run the SQL in section 3.

**Sudhanshu**
1. [ ] Run the app (section 2) and click through the copilot: draw, check the meter and receipt, Ctrl+Z, export.
2. [ ] Once the Gnani key is in, test voice in Hindi and English in Chrome and Firefox (and Safari if possible), then fix anything that differs from the docs.
3. [ ] **Deploy** (Vercel is simplest). Add every `.env.local` variable to the host and add the deployed domain under Firebase → Authentication → Settings → Authorized domains. Re-test sign-in there.
4. [ ] **ArgosX security scan** on the deployed URL (section 7), then fix the findings.
5. [ ] Graphify: connect the repo (section 7). Optionally build the import in section 8, idea 6.
6. [ ] Prepare the demo (script below) and take a screenshot of a signed Prune receipt for Prune's judging.
7. [ ] Build features from section 8 as time allows.

**Demo script (about 2 minutes):**
1. Sign in. The dashboard tour runs; skip it after two steps.
2. New project, then **✨ AI copilot**.
3. Press 🎙 and say a Hindi process ("ऑनलाइन खाना ऑर्डर करने की प्रक्रिया … अगर भुगतान फेल हो तो दोबारा कोशिश …"). The flowchart is drawn and Gnani reads the summary.
4. Show the spend meter and expand **Prune receipt ✓ signed**.
5. Edit a shape, press Ctrl+Z to show the drawing is one step, and export SVG.

---

## 7. Sponsor tracks

| Sponsor | Use in JellyFlow | Status / next step |
|---|---|---|
| **Prune** (Best Prune Track) | The model gateway for every drawing; per-user customer id; signed receipts in the UI | Done. Team is on Pro (response header `x-prune-plan: pro`). Screenshot a receipt for judging. |
| **Gnani** | Voice input (speech-to-text) and read-aloud (text-to-speech), Hindi and English | Code done; needs `GNANI_API_KEY` and testing |
| **Featherless** | Open-model option in the copilot's model picker | Code done; optional key |
| **Graphify** (Best Use of Graphify) | Repo knowledge graph, wiki and PR reviews for the team; possibly repo-to-diagram import | Sign up at graphify.com (free: 3 repos) and connect this repo. Discord: discord.graphify.com |
| **ArgosX** (Most Secure Build) | Security scan of the deployed app | Sign up with team code `HACKODISHA-6`: getargosx.com/login?mode=signup&code=HACKODISHA-6 |
| **Teamski** | Team chat with an AI agent that reads the repo | teamski.in/hackodisha, code `W39W-8ASW-9HU7-AJFC`. A team tool, not part of the app. |

---

## 8. Suggested next features (with hints)

1. **Edit the board by voice or text** ("add an OTP step after login"). Send the current graph to the model as compact JSON (shapes with text, connectors with from/to/label). Ask it for operations (`add`, `remove`, `relabel`, `connect`), apply them as one `commit()`, and lay out only the new nodes next to their neighbours. This is the strongest demo upgrade.
2. **Share dialog and live cursors.** `workspace.editorId` and `viewerId` already exist and `getWorkspaceAccess` already enforces them; only the UI is missing. Add a server action that finds a user by email with `adminAuth().getUserByEmail` and appends their uid. Use Supabase Realtime presence on the existing `canvas:<id>` channel for cursors and avatars.
3. **"Explain this board" aloud.** Turn any board into a graph, ask the model for a summary, and speak it with Gnani. It's an accessibility angle and reuses everything already built.
4. **Landing page at `/`** for signed-out visitors. Today judges land straight on the login page. `src/app/page.tsx` redirects; render a page when `getUser()` returns null.
5. **Real thumbnails on dashboard cards** (today they're just the background colour), plus PNG export and a public read-only share link.
6. **Repo to diagram (Graphify).** Graphify-style tools export a graph as JSON (NetworkX node-link: `nodes[]` and `links[]` with `source` and `target`). Map it to a `FlowSpec`: keep the about 30 nodes with the most connections and their edges, and set `kind` from the node type. Then call `layoutFlow`. Get a real export first; the format is unverified.
7. **Prune semantic cache.** Prune reports `why_no_savings: semantic_disabled`. Sending `X-Prune-Cache: semantic` would show savings in receipts, but similar prompts could get a cached diagram meant for a *different* prompt. Only enable it for fixed template prompts.
8. **Templates gallery** (signup, CI/CD, hospital admission, college admission). Generate once and store as JSON files, so they're instant and free.

---

## 9. Gotchas

- **Next.js 16:** `src/proxy.ts` replaces middleware, `PageProps` and `LayoutProps` are global types, and server actions cap request bodies at 1 MB. Read `node_modules/next/dist/docs/` before relying on memory.
- **Node test runner:** tests run with `node --experimental-strip-types`, so files they import can't use TS-only syntax such as constructor parameter properties or enums. Relative imports inside `src/lib/ai/flow.ts` use the `.ts` extension for the same reason.
- **Server-only modules** (`llm.ts`, `usage.ts`, `gnani.ts`) import `server-only`. Import only *types* from them in client components.
- **Dates in client components:** format them in the browser (see `ProjectCard` in `Dashboard.tsx`), or hydration fails.
- **Gnani limits:** 30 seconds per speech-to-text clip, 2,048 characters per text-to-speech request, 1 request a second on the free plan (the app shows a "busy" message on 429).
- **Featherless:** smaller plans only serve models up to about 15B, hence the 14B default.
- **Colours** are stored as ARGB integers (Flutter's `Color.value` format) and connector colours as ARGB hex without `#`. Use the helpers in `canvas.ts`.
- `supabase/schema.sql` is written to be re-run safely. Keep it that way.

---

## 10. Commits and pull requests

- Use conventional messages, as in the history: `feat(ai): …`, `fix(dashboard): …`, `docs: …`. Explain *why* in the body.
- **No AI co-author lines or "Generated with" footers** (see section 0).
- Work on a branch, open a pull request into `main`, and merge after the checks in section 0 pass.
