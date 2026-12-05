# Secret Santa 🎁

Zero-dependency Node app (Node 18+). No `npm install` needed.

```
node server.js      # http://localhost:3000
```

## Supabase storage
1. Supabase dashboard -> SQL Editor -> run [supabase.sql](supabase.sql) (creates `events` and `tokens`, with RLS locked down).
2. Dashboard -> Project Settings -> API -> copy the **service_role** key.
3. Set it as a secret/env var on the server (never in code, never in the browser):
   - PowerShell: `$env:SUPABASE_SERVICE_KEY = "<key>"; node server.js`
   - Replit: add `SUPABASE_SERVICE_KEY` under Secrets.
   `SUPABASE_URL` defaults to your project (`https://qphaharzofprnjrnvafw.supabase.co`).
The server logs `Storage: Supabase` on start. Without the key it falls back to a local `data.json`.

## On Replit
Import the folder, run `node server.js` (the `start` script does this). Set AI with either:
- **Replit AI Integrations** (OpenAI-compatible): the `AI_INTEGRATIONS_OPENAI_BASE_URL` / `AI_INTEGRATIONS_OPENAI_API_KEY` secrets are used automatically (`AI_MODEL` optional, default `gpt-4o-mini`).
- or `ANTHROPIC_API_KEY` (`AI_MODEL` optional, default `claude-haiku-5-5`).

With neither, "Help me word this" and "Gift ideas" still work using simple built-in fallbacks.

## Privacy model
- The draw result lives only in `data.json` on the server. Host endpoints never return it; the host only gets one pair at a time after pressing **Reveal day**.
- Participant pages are served by unguessable tokens; hints never include the sender's identity.
- Caveat: the host holds everyone's links (to share them), so a host who opens someone else's link could see that person's match. The host list shows "Opened ✓" per link so participants/host can notice.
