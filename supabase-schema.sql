-- ============================================================
-- Virtual Mentor Avatar System – Supabase Database Schema
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- ── Users Table ──────────────────────────────────────────────
-- NOTE: This uses custom JWT auth (NOT Supabase Auth).
--       Passwords are hashed with bcrypt on the server.
CREATE TABLE IF NOT EXISTS public.users (
  id          TEXT        PRIMARY KEY,
  name        TEXT        NOT NULL,
  username    TEXT        NOT NULL UNIQUE,
  email       TEXT        NOT NULL UNIQUE,
  password    TEXT        NOT NULL,        -- bcrypt hash
  role        TEXT        NOT NULL DEFAULT 'student',  -- 'student' | 'faculty'
  category    TEXT        DEFAULT NULL,    -- faculty category: Academics | Career | Financial | POSH
  title       TEXT        DEFAULT NULL,    -- faculty title: Mr. | Ms. | Mrs. | Dr.
  is_online   BOOLEAN     DEFAULT FALSE,
  rating      NUMERIC     DEFAULT 4.5,
  experience  TEXT        DEFAULT '5+ years',
  avatar_url  TEXT        DEFAULT '/images/professor.png',
  designation TEXT        DEFAULT NULL,
  company     TEXT        DEFAULT NULL,
  skills      TEXT        DEFAULT NULL,
  achievements TEXT       DEFAULT NULL,
  mentoring_style TEXT    DEFAULT NULL,
  availability TEXT       DEFAULT NULL,
  session_type TEXT       DEFAULT NULL,
  bio         TEXT        DEFAULT NULL,
  course_interest TEXT    DEFAULT NULL,
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Run these if the table already exists (to add new columns):
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS category TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS title TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_online BOOLEAN DEFAULT FALSE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS rating NUMERIC DEFAULT 4.5;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS experience TEXT DEFAULT '5+ years';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT '/images/professor.png';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS designation TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS company TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS skills TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS achievements TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS mentoring_style TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS availability TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS session_type TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS course_interest TEXT DEFAULT NULL;

-- Run this if chat_history already exists (adds faculty-edit tracking columns):
ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS faculty_edited_by TEXT DEFAULT NULL;
ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS faculty_edited_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS message TEXT DEFAULT NULL;
ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS response_time_ms INTEGER DEFAULT NULL;


-- ── Chat History Table ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_history (
  id                  TEXT        PRIMARY KEY,
  user_id             TEXT        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  student_name        TEXT,                       -- student's display name
  category            TEXT        NOT NULL,        -- Academics | Career | Financial | POSH
  message             TEXT        DEFAULT NULL,
  question            TEXT        NOT NULL,
  answer              TEXT        NOT NULL,
  timestamp           TIMESTAMPTZ DEFAULT NOW(),
  faculty_edited_by   TEXT        DEFAULT NULL,   -- username of faculty who last edited
  faculty_edited_at   TIMESTAMPTZ DEFAULT NULL,   -- when faculty last edited
  response_time_ms    INTEGER     DEFAULT NULL    -- response SLA metric
);

-- ── Indexes ───────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_chat_history_user_id  ON public.chat_history(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_history_category ON public.chat_history(category);
CREATE INDEX IF NOT EXISTS idx_chat_history_timestamp ON public.chat_history(timestamp DESC);

-- ── Row Level Security ────────────────────────────────────────
-- We use the service_role key server-side, so RLS is bypassed.
-- Enable RLS anyway as a best practice; policies allow all
-- for service_role (which bypasses RLS automatically).
ALTER TABLE public.users        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;

-- ── Chat Sessions Table ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id          TEXT        PRIMARY KEY,
  user_id     TEXT        REFERENCES public.users(id) ON DELETE CASCADE,
  student_id  TEXT        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mentor_id   TEXT        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  last_message TEXT        DEFAULT NULL,
  last_message_at TIMESTAMPTZ DEFAULT NOW(),
  is_resolved BOOLEAN     DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES public.users(id) ON DELETE CASCADE;
UPDATE public.chat_sessions SET user_id = student_id WHERE user_id IS NULL;

-- ── Messages Table ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.messages (
  id          TEXT        PRIMARY KEY,
  chat_id     TEXT        NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  sender_id   TEXT        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  sender_type TEXT        DEFAULT 'user',
  message     TEXT        NOT NULL,
  is_read     BOOLEAN     DEFAULT FALSE,
  timestamp   TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_type TEXT DEFAULT 'user';

CREATE INDEX IF NOT EXISTS idx_messages_chat_id ON public.messages(chat_id);
CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON public.messages(timestamp ASC);

-- ── Feedback Table ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.feedback (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  TEXT        DEFAULT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  mentor_id   TEXT        DEFAULT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  student_id  TEXT        DEFAULT NULL REFERENCES public.users(id) ON DELETE SET NULL,
  category    TEXT        DEFAULT NULL,
  rating      NUMERIC     DEFAULT NULL,
  feedback    TEXT        DEFAULT NULL,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_mentor_id ON public.feedback(mentor_id);
CREATE INDEX IF NOT EXISTS idx_feedback_session_id ON public.feedback(session_id);

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages       ENABLE ROW LEVEL SECURITY;

-- ── Notifications Table ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notifications (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     TEXT        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  text        TEXT        NOT NULL,
  type        TEXT        NOT NULL, -- 'message', 'reply', 'resolved', 'assigned'
  is_read     BOOLEAN     DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ── Done ─────────────────────────────────────────────────────
-- After running this, go back to server/.env and set:
--   SUPABASE_URL  = your project URL
--   SUPABASE_SERVICE_KEY = your service_role key
