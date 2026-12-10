# CASE ZERO · LOST & FOUND DETECTIVE AI

> **THE WORLD FORGETS. WE INVESTIGATE.**  
> *AI-Powered Lost & Found Investigation, Matching, Location Intelligence & Safe Recovery Platform*

**CASE ZERO: Lost & Found Detective** transforms traditional lost-and-found boards into an intelligent digital detective agency. Users can report lost or found belongings with **Smart AI Image Auto-Fill**, search live dossiers instantaneously, discover explainable **NEXUS** cross-case matches, inspect items in a **3D Evidence Lab**, converse with **ORION AI** via text or real-time voice (`gemini-4-live`), explore **Hyderabad & Campus Maps**, verify ownership securely through **SENTINEL**, and coordinate handovers anonymously via the **Safe Relay & 5-Stage Recovery Journey Hub**.

---

## System Architecture

| Layer | Technology & Implementation |
| --- | --- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, GSAP ScrollTrigger, Motion, Three.js WebGL Studio, Lucide Icons |
| **Backend** | Express + TypeScript (`server.ts`), WebSocket Server (`ws`) for real-time Gemini Live Audio, Zod validation, sliding-window rate limiting |
| **Database** | PostgreSQL (Cloud SQL) managed via Drizzle ORM (`src/db/schema.ts`, 16 relational tables) |
| **Authentication & RBAC** | Firebase Authentication (Google Sign-In) with server-side `firebase-admin` ID token verification (`investigator` / `admin` roles) |
| **AI Intelligence Engine** | Server-side `@google/genai` SDK (`GEMINI_API_KEY` never sent to browser):<br>• **ORION**: Multimodal search orchestrator + Real-Time Voice (`gemini-4-live`)<br>• **SPECTRA**: Smart Photo Auto-Fill, clarity grading & multimodal embeddings (`gemini-embedding-2`)<br>• **NEXUS**: Explainable cross-case match scoring (visual + semantic + spatial + temporal)<br>• **SENTINEL**: Sealed ownership verification Q&A & suspicious claim detection<br>• **PULSE & Safe Relay**: Anonymous PII-shielded owner-finder chat, verified public handover desks & one-time PINs |
| **Location Intelligence** | Interactive **Hyderabad Map** (Google Maps Platform with 11 landmarks & nearby search) + **Campus Mystery Map** (Leaflet + OpenStreetMap with ~100m privacy obfuscation) |

---

## Database Schema (16 PostgreSQL Tables)

Defined in `src/db/schema.ts`:
`profiles`, `lost_items`, `found_items`, `item_analyses`, `matches`, `claims`, `verification_questions`, `safe_relay_messages`, `handover_plans`, `recovery_records`, `notifications`, `user_xp`, `achievements`, `agent_activity`, `uploaded_assets`, `evidence_notes`.

---

## Security & Privacy Safeguards

- **Server-Side AI & Secrets**: All Gemini API calls run exclusively in Express (`server.ts` / `src/server/*`); keys stay in `process.env`.
- **Parameterized Queries & Input Validation**: All SQL operations use Drizzle ORM parameterized builders and strict Zod schemas.
- **Privacy Shield on Safe Relay**: Emails, phone numbers, and external URLs are automatically redacted (`[EMAIL SHIELDED]`, `[PHONE SHIELDED]`, `[LINK SHIELDED]`) before persistence; handover PINs are restricted to verified participants and admins.
- **Sealed Ownership Details**: `privateCharacteristics` are never included in public API responses or AI prompts exposed to finders.
- **Rate Limiting & Upload Checks**: Sliding-window rate limiting protects AI endpoints; uploads enforce JPEG/PNG/WebP allowlists and size caps.

---

## Environment Variables

Copy `.env.example` to `.env` and populate:

```bash
GEMINI_API_KEY=            # Server-side Google Gemini API key
APP_URL=http://localhost:3000
SQL_HOST=                  # PostgreSQL host (Cloud SQL / Supabase / Neon)
SQL_USER=
SQL_PASSWORD=
SQL_DB_NAME=
SQL_ADMIN_USER=
SQL_ADMIN_PASSWORD=
ADMIN_EMAIL=               # Initial admin email granted Administrator clearance
VITE_GOOGLE_MAPS_API_KEY=  # Public browser key restricted to Maps JS / Places
```

---

## Local Installation & Verification

```bash
npm install
npm run lint                                # TypeScript strict check
npx tsx --test src/utils/*.test.ts          # 38 pure logic & security unit tests
npm run dev                                 # Starts Express + Vite on http://localhost:3000
```

Production build:
```bash
npm run build
npm start
```

---

## 3-Minute Live Hackathon Demo Script

1. **0:00 – 0:30 · Hook & 3D Cinematic Entry**: Launch the landing experience showcasing the interactive 3D ORION spatial scene, live PostgreSQL stats, and enter the **Lost & Found Detective Command Deck**.
2. **0:30 – 1:10 · Smart Photo Auto-Fill & Reporting**: Open **Report Lost**, upload an item photo, click **Auto-Fill Fields with AI** to show SPECTRA extracting category, color, brand/model, image clarity, and duplicate checks live — then submit to trigger SPECTRA + NEXUS automatically.
3. **1:10 – 1:50 · Instant Search, Evidence Wall & Hyderabad Map**: Type `"silver watch"` in the Command Deck instant search bar, open the **Evidence Wall** to inspect explainable NEXUS match scores, and explore **Hyderabad Map** & **Mystery Map** (Leaflet/OSM).
4. **1:50 – 2:30 · SENTINEL Verification & Safe Relay Hub**: Open **Safe Relay & Journey** to showcase the live 5-stage recovery pipeline, demonstrate **Privacy Shield** masking a phone number in chat, click **AI Draft Safe Message**, and lock a **CCTV-Monitored Handover Desk + One-Time PIN**.
5. **2:30 – 3:00 · ORION Live Voice & 3D Evidence Lab**: Show **ORION Voice** (`gemini-4-live`) and spin/explode the composite 3D watch & lens inside **3D Evidence Lab** to close on memorable technical polish.

---

## Judge Q&A — Technical Highlights & Roadmap

- **Why multi-signal NEXUS scoring instead of pure image similarity?** Visual similarity alone produces false positives on mass-market items. NEXUS fuses multimodal embeddings (`gemini-embedding-2`) with text semantics, Haversine distance, and temporal windows, and routes every claim through sealed SENTINEL Q&A + Admin release.
- **Known Limitations & Future Roadmap**: Expand multilingual UI catalogs (Telugu/Hindi/English), add SMS/WhatsApp webhook relays for campus security desks, and support multi-city custom geofence presets.
