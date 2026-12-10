-- CASE ZERO: THE LOST WORLD — PostgreSQL / Supabase Reference Schema & RLS Policies
-- Live AI Studio persistence uses Drizzle ORM against Cloud SQL PostgreSQL (src/db/schema.ts).
-- This SQL script provides a standalone reference for external PostgreSQL or Supabase deployments.

CREATE TABLE IF NOT EXISTS profiles (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'investigator',
  xp INTEGER NOT NULL DEFAULT 0,
  rank_level INTEGER NOT NULL DEFAULT 1,
  rank_title TEXT NOT NULL DEFAULT 'ROOKIE',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lost_items (
  id SERIAL PRIMARY KEY,
  case_code TEXT NOT NULL UNIQUE,
  reporter_id INTEGER NOT NULL REFERENCES profiles(id),
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  color TEXT NOT NULL,
  last_seen_date TEXT NOT NULL,
  approximate_time TEXT NOT NULL,
  general_location TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  photo_url TEXT,
  private_characteristics TEXT NOT NULL,
  estimated_value TEXT NOT NULL DEFAULT 'STANDARD',
  status TEXT NOT NULL DEFAULT 'UNDER_INVESTIGATION',
  board_x INTEGER,
  board_y INTEGER,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS found_items (
  id SERIAL PRIMARY KEY,
  case_code TEXT NOT NULL UNIQUE,
  reporter_id INTEGER NOT NULL REFERENCES profiles(id),
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  color TEXT NOT NULL,
  found_date TEXT NOT NULL,
  found_location TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  photo_url TEXT,
  custody_info TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'UNDER_INVESTIGATION',
  board_x INTEGER,
  board_y INTEGER,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS item_analyses (
  id SERIAL PRIMARY KEY,
  report_type TEXT NOT NULL,
  report_id INTEGER NOT NULL,
  case_code TEXT NOT NULL UNIQUE,
  detected_object TEXT NOT NULL,
  dominant_colors JSONB NOT NULL DEFAULT '[]'::jsonb,
  shape TEXT NOT NULL,
  extracted_category TEXT NOT NULL,
  distinguishing_marks JSONB NOT NULL DEFAULT '[]'::jsonb,
  quality_assessment TEXT NOT NULL DEFAULT 'CLEAR',
  quality_notes TEXT NOT NULL DEFAULT '',
  embedding_vector JSONB NOT NULL DEFAULT '[]'::jsonb,
  embedding_method TEXT NOT NULL DEFAULT 'gemini-embedding-2',
  summary TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  lost_item_id INTEGER NOT NULL REFERENCES lost_items(id),
  found_item_id INTEGER NOT NULL REFERENCES found_items(id),
  overall_score DOUBLE PRECISION NOT NULL,
  visual_score DOUBLE PRECISION NOT NULL,
  text_score DOUBLE PRECISION NOT NULL,
  location_score DOUBLE PRECISION NOT NULL,
  time_score DOUBLE PRECISION NOT NULL,
  similarity_method TEXT NOT NULL,
  explanation TEXT NOT NULL,
  matching_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'POTENTIAL',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (lost_item_id, found_item_id)
);

CREATE TABLE IF NOT EXISTS claims (
  id SERIAL PRIMARY KEY,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  lost_item_id INTEGER NOT NULL REFERENCES lost_items(id),
  found_item_id INTEGER NOT NULL REFERENCES found_items(id),
  claimant_id INTEGER NOT NULL REFERENCES profiles(id),
  status TEXT NOT NULL DEFAULT 'OPEN',
  sentinel_confidence DOUBLE PRECISION,
  sentinel_summary TEXT,
  is_suspicious BOOLEAN NOT NULL DEFAULT FALSE,
  suspicious_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  requires_admin_approval BOOLEAN NOT NULL DEFAULT TRUE,
  reviewed_by_id INTEGER REFERENCES profiles(id),
  admin_notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS verification_questions (
  id SERIAL PRIMARY KEY,
  claim_id INTEGER NOT NULL REFERENCES claims(id),
  question_text TEXT NOT NULL,
  expected_criterion TEXT NOT NULL,
  claimant_answer TEXT,
  ai_match_assessment TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES profiles(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_case_code TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recovery_records (
  id SERIAL PRIMARY KEY,
  claim_id INTEGER NOT NULL UNIQUE REFERENCES claims(id),
  lost_case_code TEXT NOT NULL,
  found_case_code TEXT NOT NULL,
  handover_method TEXT NOT NULL DEFAULT 'Campus Security Desk',
  thank_you_message TEXT,
  verified_by_admin_id INTEGER REFERENCES profiles(id),
  timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  recovered_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_xp (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES profiles(id),
  action_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  points INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, action_key)
);

CREATE TABLE IF NOT EXISTS achievements (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES profiles(id),
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  unlocked_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, code)
);

CREATE TABLE IF NOT EXISTS agent_activity (
  id SERIAL PRIMARY KEY,
  division TEXT NOT NULL,
  action TEXT NOT NULL,
  case_code TEXT,
  status TEXT NOT NULL DEFAULT 'COMPLETED',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  details TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Example Supabase RLS Policies (enable when using Supabase Auth directly):
-- ALTER TABLE claims ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY "claimants_and_admins_read_claims" ON claims FOR SELECT
--   USING (claimant_id IN (SELECT id FROM profiles WHERE uid = auth.uid()::text)
--          OR EXISTS (SELECT 1 FROM profiles WHERE uid = auth.uid()::text AND role = 'admin'));
