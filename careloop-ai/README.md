# CareLoop AI

**Multi-agent dementia & chronic-disease co-pilot for family caregivers and eldercare staff.**

Built for the **Tencent Cloud "Age Well" AI Agent Track** — Singapore Hackathon 2026.

---

## The Problem

Family caregivers of elderly parents — especially those with early dementia — face a daily monitoring burden:

- They can't be physically present 24/7
- Decline shows up in tiny signals (a vague sentence, a missed meal, a skipped pill)
- Reading a 10-minute transcript every day is unrealistic
- By the time a crisis is obvious, it's often too late for early intervention

## The Solution

Three AI agents, chained end-to-end, that turn a 2-minute daily voice check-in into actionable caregiver output:

| Agent | Role | Trigger |
|---|---|---|
| **Agent 1** — Patient Memory Companion | Daily voice check-in (ASR + Hunyuan + TTS) | Cron, 9am |
| **Agent 2** — Clinical/Behavioral Evaluator | Scores transcript against 7-day history | `session.completed` |
| **Agent 3** — Caregiver Coordinator | Summary + alerts + auto-appointment + Slack notification | `score.persisted` |

Caregivers get a **1-screen dashboard** instead of a 10-minute transcript. They get **alerts** when something drifts, not when something breaks. They get an **auto-scheduled clinic visit** before a crisis, not after.

---

## Architecture

```
   [Senior]              [Caregiver]              [Clinician]
      | voice                | web                    | calendar
      v                      v                        v
  ASR + Hunyuan + TTS   EdgeOne Dashboard       Mock EMR (REST)
      |                      ^                        ^
      | transcript           |                        |
      v                      |                        |
  ===========================================        |
  AGENT 1  ->  AGENT 2  ->  AGENT 3  ---------------+
  Companion  Evaluator    Coordinator
      |            |             |
      +--COS------+--TDSQL-C-----+--Slack/Discord/Telegram
```

Each agent is independently deployable as a Tencent Cloud SCF function or ADP workflow. The handoff is event-driven (`session.completed` triggers Agent 2; `score.persisted` triggers Agent 3).

---

## Repository Layout

```
careloop-ai/
├── agents/
│   ├── agent1-companion/      # Voice check-in loop
│   ├── agent2-evaluator/      # Rubric-based scoring
│   ├── agent3-coordinator/    # Alerts + appointments + notifications
│   └── db-helper.js           # Shared SQLite/path helper
├── database/
│   ├── schema.sql             # MySQL/TDSQL-C compatible DDL
│   ├── seed.py                # 7-day synthetic declining patient
│   └── careloop.db            # SQLite (local prototype)
├── orchestration/
│   ├── orchestration.js       # Event-driven Agent 1 -> 2 -> 3 chain
│   ├── demo-run.js            # 3-minute demo script
│   ├── architecture.js        # ASCII architecture diagram
│   └── api-server.js          # REST API for dashboard (Express)
├── dashboard/
│   └── index.html             # Caregiver dashboard (Chart.js, plain HTML)
├── package.json
└── README.md
```

---

## Quickstart

### 1. Install dependencies

```bash
cd careloop-ai
npm install
```

### 2. Configure credentials

Get your Tencent Cloud API keys from **https://console.tencentcloud.com/cam/capi** (or **CAM → API Keys** in the console).

```bash
cp .env.example .env
```

Edit `.env` and fill in your real `TENCENT_SECRET_ID` and `TENCENT_SECRET_KEY`. The `.env` file is gitignored — never commit your real keys.

Alternatively, export them inline for a single session:

```bash
export TENCENT_SECRET_ID=AKIDxxxxx
export TENCENT_SECRET_KEY=xxxxx
```

The activation screen you saw in the Tencent Cloud console is **Tencent KYC verification** — required before any root-account keys can call Hunyuan / ASR / TTS. Until that flips to "Verified", API calls return `You are not authorized to perform this operation` and the agents gracefully fall back to deterministic heuristics so the demo still works.

You also need to activate each service you want to use:
- **Hunyuan** → console.tencentcloud.com/hunyuan
- **ASR** → console.tencentcloud.com/asr
- **TTS** → console.tencentcloud.com/tts

### 2a. Beginner walkthrough — fill in your keys (step-by-step, no prior experience needed)

If you've never set environment variables before, follow these exact steps:

**Step 1 — Open the Tencent Cloud console in your browser**

Go to **https://console.tencentcloud.com/cam/capi**

Sign in with the account that owns the API key.

**Step 2 — Find your SecretId and SecretKey**

You'll see a table of API keys. Each row has two values:
- **SecretId** — starts with `AKID` followed by about 30 characters (example: `AKIDZ9x8y7w6v5u4t3s2r1q0p`)
- **SecretKey** — a 32-character random string (example: `aBcD1234eFgH5678iJkL9012mNoP3456`)

Click the **"显示" / "Display" / "View"** link next to a key to reveal the SecretKey.

**Step 3 — Copy the `.env.example` template into a real `.env` file**

In the project folder, open a terminal and run:

```bash
cd "C:\Users\ag0nySG\Desktop\SIT\hack\tencent_cloud_hackathon\careloop-ai"

# Windows cmd / PowerShell:
copy .env.example .env

# Git Bash / WSL / macOS / Linux:
cp .env.example .env
```

This creates a new file called `.env` in the same folder. The `.env` file is gitignored — your real keys will never be committed.

**Step 4 — Open `.env` and paste your values**

```bash
notepad .env          # Windows — opens in Notepad
# or
code .env             # if you have VS Code
```

The file looks like this:

```
TENCENT_SECRET_ID=PASTE_YOUR_SECRET_ID_HERE
TENCENT_SECRET_KEY=PASTE_YOUR_SECRET_KEY_HERE
```

Replace `PASTE_YOUR_SECRET_ID_HERE` with your real SecretId (the one starting with `AKID`).
Replace `PASTE_YOUR_SECRET_KEY_HERE` with your real SecretKey (the 32-character string).

Save the file. It should now look something like:

```
TENCENT_SECRET_ID=AKIDZ9x8y7w6v5u4t3s2r1q0p
TENCENT_SECRET_KEY=aBcD1234eFgH5678iJkL9012mNoP3456
```

**Step 5 — Verify it works**

```bash
node -e "import('./agents/llm-helper.js').then(m => m.hunyuanChat({model:'hunyuan-lite',messages:[{Role:'user',Content:'hi'}]})).then(r => console.log('OK:', r)).catch(e => console.error('ERR:', e.message))"
```

- If you see `OK: ...` → you're done. Run the pipeline.
- If you see `ERR: You are not authorized...` → you still need to (a) finish KYC verification, and/or (b) activate Hunyuan / ASR / TTS in the console. The agents will use fallback heuristics until that's resolved, so the demo still works.

**How do I change my keys later?**

If you rotate your API keys (recommended after pasting them into chat), just open `.env` again, paste the new values, save, and restart the API server. That's the only place keys live — nowhere in the source code.

### 3. Initialize the database

```bash
python database/seed.py
```

This loads 7 days of synthetic patient history (Mdm. Tan Siew Hwa, declining trend) so the dashboard has something to show.

### 4. Run the API server (serves API + dashboard)

```bash
node orchestration/api-server.js
```

Opens on **http://localhost:3001** — the dashboard is at `/dashboard`, the API is at `/api/*`.

### 5. Trigger the agent pipeline

In a second terminal (or background the API server first):

```bash
# Get the patient ID
curl -s http://localhost:3001/api/patients | python -c "import sys,json; print(json.load(sys.stdin)[0]['id'])"

# Run the full chain: Agent 1 (check-in) → Agent 2 (scoring) → Agent 3 (coordinator)
node orchestration/orchestration.js <paste-patient-id>
```

Or run the scripted 3-minute demo:

```bash
node orchestration/demo-run.js
```

### 6. Refresh the dashboard tab

You'll see the new transcript, score, alerts, and notification appear.

---

## Re-run on localhost (after closing/reopening)

If you stopped the server and want to start over:

```bash
cd careloop-ai

# Stop any lingering servers
taskkill /F /IM node.exe 2>/dev/null

# Reset to a clean 7-day state (optional — wipes today's pipeline output)
python database/seed.py

# Start the API server in the background
node orchestration/api-server.js &

# Trigger the pipeline (replace <patient_id> with the ID from /api/patients)
node orchestration/orchestration.js <patient_id>

# Open the dashboard
start http://localhost:3001/dashboard       # Windows
# or just paste http://localhost:3001/dashboard into your browser
```

---

## Environment Variables

| Variable | Required? | Default | Purpose |
|---|---|---|---|
| `TENCENT_SECRET_ID` | Yes (for LLM/ASR/TTS) | — | Tencent Cloud API SecretId |
| `TENCENT_SECRET_KEY` | Yes (for LLM/ASR/TTS) | — | Tencent Cloud API SecretKey |
| `TENCENT_REGION` | No | `ap-guangzhou` | Tencent Cloud region for all services |

If unset, agents automatically fall back to deterministic heuristics/templates so the demo pipeline never breaks — you just lose the real LLM-generated text.

---

## Data Model

| Table | Purpose |
|---|---|
| `patients` | Demographics + baseline notes + caregiver link |
| `sessions` | One per daily check-in (transcript + audio URL) |
| `scores` | Agent 2 output: sentiment, memory, medication (keyed by date) |
| `alerts` | Agent 3 output: type, detail, severity, resolved |
| `appointments` | Auto or manual scheduling, with reason |
| `caregivers` | Contact info for notification dispatch |

Full DDL in `database/schema.sql` — compatible with TDSQL-C / MySQL for production migration.

---

## Agent 1 — Patient Memory Companion

**Input:** Microphone audio (or text chat fallback for demo)
**Output:** Transcript stored to `sessions` table, tagged with `session_id` + `patient_id`

**Persona:** Warm, slow-paced, repeats/simplifies if the senior seems confused.

**Conversation structure:**
1. Greeting + mood check
2. Recurring memory prompt: *"Where did you walk today?"* (compared against yesterday's answer by Agent 2)
3. Daily routine: *"What did you eat for breakfast?"*
4. Medication confirmation: *"Did you take your morning medication?"*

**Production stack:**
- Tencent Cloud ASR (speech-to-text)
- Hunyuan-turbo (conversational replies)
- Tencent Cloud TTS (spoken reply)

**Demo fallback:** Text-based simulation of the conversation (no audio required). The transcript format is identical to what real ASR would produce, so Agent 2 and Agent 3 work the same way.

---

## Agent 2 — Clinical/Behavioral Evaluator

**Input:** Transcript (text only) + last 7 days of stored scores
**Output:** Structured JSON, stored in `scores` table

Three lightweight, explainable scoring passes (rubric-based, fixed JSON schema):

```json
{
  "sentiment_score": 0.43,
  "sentiment_rationale": "...",
  "memory_score": 0.06,
  "memory_rationale": "...",
  "medication_confirmed": "unclear",
  "medication_rationale": "..."
}
```

**Multi-turn / stateful:** Agent 2 reads the trailing 7 days of scores, so a decline shows up as a *trend*, not a single data point. This is the piece most worth making genuinely stateful — a one-off score is noise; a 7-day slope is signal.

---

## Agent 3 — Caregiver Coordinator

**Input:** Today's score + trailing week's scores
**Output:** Summary + alerts + auto-appointment + notification

**Action thresholds:**

| Trigger | Condition | Action |
|---|---|---|
| Cognitive decline | Memory drop ≥ 0.3 over available history | HIGH alert |
| Medication miss | 2+ unclear/no in last 3 days | CRITICAL alert |
| Mood drop | 2+ negative sentiment days | HIGH alert |
| Auto-appointment | Memory drop ≥ 0.4 | Schedule clinic follow-up +2 days |

**Notification:** Caregiver receives the summary + active alert list via their configured channel (Slack / Discord / Telegram / email). In production, this is dispatched via WorkBuddy's remote-control integration. In prototype, it's logged to stdout and returned in the API response.

**Manual override:** Caregivers can cancel auto-scheduled appointments or resolve alerts from the dashboard — judges should see this as a "human-in-the-loop" feature, not a lack of autonomy.

---

## Caregiver Dashboard

Single-page web app (plain HTML + Chart.js, no build step):

- Today's summary + 7-day trend (sparkline) for mood and memory
- Medication compliance streak (last 7 days)
- Active alerts with one-click resolve
- Next scheduled appointment + cancel/reschedule button
- Agent 2 rationale panel (the actual reasoning, not just the score)

---

## Demo Script (3 minutes)

1. **Open dashboard** — show seeded 7-day decline trend. *"This is what a caregiver sees every morning before they check in."*
2. **Trigger check-in** — run `demo-run.js`. Show Agent 1 transcript appear.
3. **Agent 2 scores** — show structured JSON appear in near-real-time.
4. **Agent 3 acts** — show alerts created, appointment scheduled, notification dispatched to Slack.
5. **Human override** — click "Resolve" on an alert and "Cancel" on the appointment. *"A human can always intervene. This isn't fully autonomous care."*
6. **Architecture close** — show the 3-agent chain + name the Tencent Cloud service each box maps to.

---

## Guardrails (for the pitch)

- **Decision-support, not diagnostic.** Agent 2's scores flag patterns for human clinicians to review — they are not a dementia diagnosis.
- **Consent.** Both the senior and the caregiver are informed that sessions are recorded and analyzed.
- **Data sensitivity.** Transcripts and audio are health-adjacent. COS supports encryption at rest. Dashboard access is per-caregiver in production.
- **Aging-in-place framing.** This isn't just a caregiver tool — it's how seniors stay independent longer by catching decline early, instead of being forced into premature higher-touch care.

---

## Tech Stack & Tencent Cloud Services Used

### Where credentials are stored

**The keys are NOT stored inside any file in the repo.** They're only ever read from environment variables at runtime, in `agents/llm-helper.js`:

```js
const secretId = process.env.TENCENT_SECRET_ID;
const secretKey = process.env.TENCENT_SECRET_KEY;
```

To swap keys, you have two options:

**Option A — `.env` file** (recommended, gitignored):
```bash
cd careloop-ai
# Edit the .env you created during setup; replace the values, save.
notepad .env       # Windows
# or: code .env   # VS Code
```

**Option B — Inline shell env vars** (one session only):
```bash
# Windows cmd
set TENCENT_SECRET_ID=AKIDxxxxx
set TENCENT_SECRET_KEY=xxxxx

# Windows PowerShell
$env:TENCENT_SECRET_ID="AKIDxxxxx"
$env:TENCENT_SECRET_KEY="xxxxx"

# Git Bash / WSL
export TENCENT_SECRET_ID=AKIDxxxxx
export TENCENT_SECRET_KEY=xxxxx
```

After updating, **restart the API server** (Ctrl+C then `node orchestration/api-server.js` again) so it picks up the new env vars.

### Full tech stack

| Layer | Tech | Used by | Requires API key? | Requires service activation? |
|---|---|---|---|---|
| **Build agent** | **WorkBuddy AI** | Scaffolded this entire repo | n/a | n/a |
| **LLM (conversational)** | **Tencent Hunyuan-turbo** | Agent 1 (companion replies), Agent 3 (caregiver summaries) | Yes | Yes — `console.tencentcloud.com/hunyuan` |
| **LLM (scoring)** | **Tencent Hunyuan-lite** | Agent 2 (rubric-based scoring) | Yes | Yes — same as above |
| **Speech-to-text** | **Tencent Cloud ASR** (`SentenceRecognition`) | Agent 1 — input audio → text | Yes | Yes — `console.tencentcloud.com/asr` |
| **Text-to-speech** | **Tencent Cloud TTS** (`TextToVoice`) | Agent 1 — companion reply → audio MP3 | Yes | Yes — `console.tencentcloud.com/tts` |
| **Database (prod target)** | **TDSQL-C / MySQL** | All agents | No (uses DB user creds, separate from API key) | No — schema in `database/schema.sql` |
| **Database (prototype)** | **SQLite** | All agents locally | n/a | n/a |
| **Object storage** | **COS (Cloud Object Storage)** | Audio MP3s, transcript JSON (currently paths are fake `cos://careloop/...` — wire real bucket later) | Yes | Yes — `console.tencentcloud.com/cos` |
| **Cron / glue functions** | **Tencent Cloud SCF** | Production: daily 9am check-in trigger | Yes | Optional — only for prod |
| **Multi-agent orchestration (prod)** | **Agent Development Platform (ADP)** | Production: define Agent 1/2/3 as workflow nodes | Yes | Optional — only for prod |
| **API gateway** | **API Gateway** | REST endpoints in prod | Yes | Optional — only for prod |
| **Dashboard hosting** | **EdgeOne Pages** | Static hosting for `dashboard/index.html` in prod | No (deploy is public-link based) | Optional — only for prod |
| **Runtime (this app)** | **Node.js 22** + Express + `tencentcloud-sdk-nodejs` | API server + agents | n/a | n/a |
| **Frontend** | Plain HTML + Chart.js (CDN) | Dashboard | n/a | n/a |

### SDK dependency

All Tencent service calls go through the official SDK in `node_modules/tencentcloud-sdk-nodejs`. Single package, three clients:

```js
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const tencentcloud = require('tencentcloud-sdk-nodejs');

const HunyuanClient = tencentcloud.hunyuan.v20230901.Client;   // LLM
const AsrClient     = tencentcloud.asr.v20190614.Client;       // ASR
const TtsClient     = tencentcloud.tts.v20190823.Client;       // TTS
```

All three clients accept the same `{ credential: { secretId, secretKey }, region }` shape — see `agents/llm-helper.js`.

### Service activation checklist

Before the LLM/ASR/TTS fallback warnings disappear, you need:

1. **Account KYC verification** — completes in the console (the "Authentication Status: Verification in Progress" screen you saw)
2. **Service activation** for each of:
   - [ ] `console.tencentcloud.com/hunyuan` (LLM)
   - [ ] `console.tencentcloud.com/asr` (speech-to-text)
   - [ ] `console.tencentcloud.com/tts` (speech synthesis)
3. **API key with permission** to call those services — for **root-account keys**, activation above is enough. For **sub-user keys**, also attach `QcloudHunyuanFullAccess`, `QcloudAsrFullAccess`, `QcloudTtsFullAccess` policies via CAM → Users → Permissions.
4. **Region** — default is `ap-guangzhou`. If you activated services in a different region, set `TENCENT_REGION=ap-shanghai` (etc.) in `.env`.

Verify it works with:

```bash
node -e "import('./agents/llm-helper.js').then(m => m.hunyuanChat({model:'hunyuan-lite',messages:[{Role:'user',Content:'hi'}]})).then(r => console.log('OK:', r)).catch(e => console.error('ERR:', e.message))"
```

`OK: ...` = working. `ERR: You are not authorized...` = service not activated yet (or wrong region).

---

## License

MIT — built for the hackathon, open-source so others can extend it.

---

## Security

This codebase **never hardcodes credentials**. All Tencent Cloud API keys are read from environment variables (`TENCENT_SECRET_ID`, `TENCENT_SECRET_KEY`) — see `agents/llm-helper.js`.

For local development, use a `.env` file (template at `.env.example`, real `.env` is gitignored via `.gitignore`). For deployment, set the env vars in your platform's secret store (Vercel/EdgeOne environment variables, Tencent Cloud SCF environment config, etc.).

**Before committing**, verify no secrets are present:

```bash
# Should print nothing matching your real key
grep -r "IKID\|X3bK\|AKID" --exclude-dir=node_modules .
```

Rotate keys immediately if you ever paste them into chat, commit them by accident, or push to a public repo.