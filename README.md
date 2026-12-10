# CASE ZERO: THE LOST WORLD

> **THE WORLD FORGETS. WE INVESTIGATE.**  
> *Every object has a past. Every clue leads somewhere.*

CASE ZERO is an AI-powered lost-and-found investigation universe built for campuses, institutions, and large public spaces. Every missing item opens a classified dossier, every found item creates forensic evidence, and the **ORION** multi-agent suite coordinates four autonomous divisions (**SPECTRA**, **NEXUS**, **SENTINEL**, and **PULSE**) backed by PostgreSQL, Firebase Authentication, and the Google Gemini API.

## Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Motion (Framer Motion), Lucide Icons, Leaflet + OpenStreetMap
- **Backend**: Express + TypeScript (`server.ts`), Drizzle ORM (`drizzle-orm/pg-core`), PostgreSQL (Cloud SQL / Supabase-compatible schema)
- **Authentication & RBAC**: Firebase Authentication (Google Sign-In) with cryptographic server-side ID token verification (`firebase-admin`) and role-based access control (`investigator` / `admin`)
- **AI Intelligence (Server-Side `@google/genai`)**:
  - **ORION**: Central natural-language & multimodal investigation orchestrator (`gemini-4-hydrogen`)
  - **Division 01 · SPECTRA**: Visual characteristic extraction, clarity grading, and multimodal embeddings (`gemini-embedding-2`)
  - **Division 02 · NEXUS**: Weighted cross-case matching combining cosine embedding similarity, semantic description overlap, Haversine spatial proximity, and temporal scoring
  - **Division 03 · SENTINEL**: Sealed private ownership verification question generation, answer evaluation, suspicious claim flagging, and mandatory admin release gating
  - **Division 04 · PULSE**: Real-time match alerts, recovery confirmation timelines, and anti-duplicate XP/achievement crediting

## Database Schema

All 12 core tables (`profiles`, `lost_items`, `found_items`, `item_analyses`, `matches`, `claims`, `verification_questions`, `notifications`, `recovery_records`, `user_xp`, `achievements`, `agent_activity`) plus `uploaded_assets` and `evidence_notes` are defined in `src/db/schema.ts` and mirrored in `sql/schema_postgres.sql` (including PostgreSQL Row Level Security policy templates for Supabase migrations).

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `GEMINI_API_KEY`: Server-side Google Gemini API key (never exposed to browser code)
- `APP_URL`: Public URL of the running app
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`: PostgreSQL connection parameters
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`: Schema migration credentials for Drizzle Kit
- `ADMIN_EMAIL`: Email address automatically granted `admin` clearance on Google sign-in

## Local Setup & Commands

```bash
npm install
npm run lint
npx tsx --test src/utils/investigation.test.ts
npm run dev
```

## Production Build & Deployment

```bash
npm run build
npm start
```

## Verification Checklist

- [ ] Cinematic opening terminal reveals investigation desk with ambient audio toggle and `Skip Intro`
- [ ] `Report Lost` and `Report Found` validate inputs, upload photos, persist to PostgreSQL, and execute SPECTRA + NEXUS
- [ ] `Evidence Wall` supports dragging cards, filtering by category/date/location/status/confidence, and clicking match threads for NEXUS explanations
- [ ] `Mystery Map` renders OpenStreetMap via Leaflet with ~100m privacy-obfuscated public markers and campus hotspots
- [ ] `ORION AI` responds to natural-language queries with real Gemini structured JSON referencing live dossiers
- [ ] `Ownership Verification Chamber` keeps private traits sealed from finders and routes claims to Administrator Intelligence Centre
- [ ] `Administrator Intelligence Centre` enforces server-side RBAC and triggers the cinematic `CASE SOLVED. RECOVERY CONFIRMED.` Recovery Moment
- [ ] `Detective Academy` tracks all 6 ranks, achievements, daily/weekly missions, leaderboard, and anti-duplicate XP ledger
