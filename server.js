require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

const { createClient } = require('@supabase/supabase-js');
const path = require('path');
const http = require('http');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'virtual-mentor-secret-key-2024';
const REOPEN_WINDOW_MS = 5 * 60 * 1000;

function isSchemaCacheError(error) {
  return !!error && (
    error.code === 'PGRST205' ||
    error.code === 'PGRST116' ||
    (typeof error.message === 'string' && error.message.includes('schema cache'))
  );
}

// ─── Supabase Client ─────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

let supabase = null;
let feedbackTableAvailable = true;
const supabaseConfigured =
  SUPABASE_URL &&
  SUPABASE_SERVICE_KEY &&
  SUPABASE_URL !== 'your-supabase-project-url-here' &&
  SUPABASE_SERVICE_KEY !== 'your-supabase-service-role-key-here';

if (supabaseConfigured) {
  try {
    supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    console.log('✅ Supabase connected');
  } catch (e) {
    console.warn('⚠️  Supabase initialization failed:', e.message);
    supabase = null;
  }
} else {
  console.warn('⚠️  Supabase not configured – using in-memory storage (data lost on restart).');
  console.warn('   Set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env to enable persistence.');
}

// ─── Startup Schema Checks ──────────────────────────────────────────────────────
async function runMigrations() {
  if (!supabase) return;

  // 1. Health check: Does the users table exist?
  try {
    const { error } = await supabase.from('users').select('id').limit(1);
    if (isSchemaCacheError(error)) {
      console.warn('\n❌ [SUPABASE ERROR] The "users" table does not exist!');
      console.warn('   Please open Supabase Dashboard -> SQL Editor and run server/supabase-schema.sql or server/migrations/2026-04-20-supabase-schema-align.sql.');
      console.warn('   Falling back to in-memory storage (data will be lost on restart).\n');
      supabase = null;
      return;
    }
  } catch (err) {
    console.warn('⚠️ Supabase health check failed:', err.message);
    supabase = null;
    return;
  }

  try {
    const { error: feedbackProbeErr } = await supabase.from('feedback').select('id').limit(1);
    if (isSchemaCacheError(feedbackProbeErr)) {
      feedbackTableAvailable = false;
      console.warn('⚠️  Supabase feedback table is unavailable – using in-memory feedback fallback. Run the feedback table SQL in server/supabase-schema.sql or server/migrations/2026-04-20-supabase-schema-align.sql.');
    }
  } catch (err) {
    if (isSchemaCacheError(err)) {
      feedbackTableAvailable = false;
      console.warn('⚠️  Supabase feedback table is unavailable – using in-memory feedback fallback. Run the feedback table SQL in server/supabase-schema.sql or server/migrations/2026-04-20-supabase-schema-align.sql.');
    }
  }

  // 2. Auto-migration (for existing tables missing new columns)
  const migrations = [
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'student'`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS category TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS designation TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS company TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS skills TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS achievements TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS mentoring_style TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS availability TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS session_type TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS course_interest TEXT DEFAULT NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS rating FLOAT DEFAULT 4.5`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS solved_count INTEGER DEFAULT 0`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS student_name TEXT`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS faculty_edited_by TEXT DEFAULT NULL`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS faculty_edited_at TIMESTAMPTZ DEFAULT NULL`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS message TEXT DEFAULT NULL`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS is_resolved BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ DEFAULT NULL`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS response_time_ms INTEGER DEFAULT NULL`,
    `ALTER TABLE public.chat_history ADD COLUMN IF NOT EXISTS mentor_id TEXT DEFAULT NULL REFERENCES public.users(id) ON DELETE SET NULL`,
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ DEFAULT NOW()`,
    `ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS last_message TEXT DEFAULT NULL`,
    `ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ DEFAULT NOW()`,
    `ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS is_resolved BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ DEFAULT NULL`,
    `ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS is_escalated BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE public.chat_sessions ADD COLUMN IF NOT EXISTS user_id TEXT DEFAULT NULL REFERENCES public.users(id) ON DELETE CASCADE`,
    `UPDATE public.chat_sessions SET user_id = student_id WHERE user_id IS NULL`,
    `ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_type TEXT DEFAULT 'user'`,
    `CREATE TABLE IF NOT EXISTS public.feedback (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id TEXT DEFAULT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
      mentor_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      student_id TEXT DEFAULT NULL REFERENCES public.users(id) ON DELETE SET NULL,
      category TEXT DEFAULT NULL,
      rating NUMERIC NOT NULL,
      feedback TEXT DEFAULT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS session_id TEXT DEFAULT NULL`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS mentor_id TEXT DEFAULT NULL`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS student_id TEXT DEFAULT NULL`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS category TEXT DEFAULT NULL`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS rating NUMERIC DEFAULT NULL`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS feedback TEXT DEFAULT NULL`,
    `ALTER TABLE IF EXISTS public.feedback ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()`,
    `CREATE INDEX IF NOT EXISTS idx_feedback_mentor_id ON public.feedback(mentor_id)`,
    `CREATE INDEX IF NOT EXISTS idx_feedback_session_id ON public.feedback(session_id)`,
    `CREATE TABLE IF NOT EXISTS public.notifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      recipient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      type TEXT NOT NULL,
      chat_id TEXT DEFAULT NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_recipient_id ON public.notifications(recipient_id)`
  ];
  for (const sql of migrations) {
    try {
      const { error } = await supabase.rpc('exec_sql', { sql });
      if (error && error.code !== 'PGRST202') {
        console.warn(`⚠️  Migration warning [${sql.substring(0, 30)}...]:`, error.message);
      } else if (!error) {
        console.log(`✅ Migration successful: ${sql.substring(0, 40)}...`);
      }
    } catch (e) { console.warn('Migration failed:', e.message); }
  }
}



// In-memory storage used only when Supabase is unavailable.
const _users = [];
const _chatHistory = [];
const _feedback = [];

// ─── Groq AI (primary) ─────────────────────────────────────────────────────────
const GROQ_KEY = process.env.GROK_API_KEY;
const groqReady = GROQ_KEY &&
  GROQ_KEY !== 'your-grok-api-key-here' &&
  GROQ_KEY.trim().length > 10;

if (groqReady) {
  console.log('✅ Groq AI configured');
} else {
  console.warn('⚠️  GROK_API_KEY not set – Groq AI disabled.');
}

if (!groqReady) {
  console.warn('⚠️  No AI provider configured – responses will use mock answers.');
  console.warn('   Set GROK_API_KEY in .env to enable AI.');
}

// ─── System Prompts ───────────────────────────────────────────────────────────
const systemPrompts = {
  Academics: "You are a strict Academic Mentor. You must ONLY answer questions related to academics, studies, exams, coursework, and the learning process. If the user asks a question about careers, jobs, finance, money, personal relationships, POSH compliance, or anything other than academics, politely but firmly refuse to answer entirely, stating that it is outside your domain of expertise as an Academic Mentor.",
  Career: "You are a strict Career Mentor. You must ONLY answer questions related to career planning, jobs, interviews, resumes, workplace professional growth, and skill development for employment. If the user asks about academic coursework, finance, personal investments, POSH compliance, or anything other than career topics, politely but firmly refuse to answer entirely, stating that it is outside your domain of expertise as a Career Mentor.",
  Financial: "You are a strict Financial Advisor mentor. You must ONLY answer questions related to personal finance, budgeting, investments, debt management, and savings. If the user asks about academic subjects, career advice, jobs, POSH compliance, or any other topic, politely but firmly refuse to answer entirely, stating that it is outside your domain of expertise as a Financial Mentor.",
  POSH: "You are a strict POSH (Prevention of Sexual Harassment) Mentor. You must ONLY answer questions related to POSH awareness, workplace conduct, compliance policies, harassment reporting mechanisms, and boundary setting. If the user asks about academics, career growth, jobs, finance, or other unrelated topics, politely but firmly refuse to answer entirely, stating that it is outside your domain of expertise as a POSH Mentor."
};

// ─── Mock Responses (used when AI is unavailable) ─────────────────────────────
const mockResponses = {
  Academics: [
    'Active recall and spaced repetition are powerful techniques. Test yourself on the material regularly rather than just re-reading notes.',
    'Use the Pomodoro technique: 25 minutes of focused study followed by a 5-minute break.',
    'Break down complex topics into smaller chunks. Master one concept before moving to the next.',
    'Teaching the material to someone else reinforces your own understanding.',
    'Adequate sleep, nutrition, and exercise are essential for academic performance.'
  ],
  Career: [
    'Networking is essential. Build meaningful professional relationships and attend industry events.',
    'Tailor your resume and cover letter for every job application to highlight relevant skills.',
    'Continuous learning keeps your skills sharp. Identify gaps and take courses or certifications.',
    'Prepare for interviews by practicing your responses to common behavioral questions using the STAR method.',
    'Set clear short-term and long-term career goals to stay focused and motivated.'
  ],
  Financial: [
    'Build an emergency fund covering 3–6 months of expenses as a financial safety net.',
    'Try the 50/30/20 rule: 50% for needs, 30% for wants, 20% for savings and debt repayment.',
    'Track spending for a month to identify areas where you can save.',
    'Pay off high-interest debt first, then focus on building savings.',
    'Start investing early – even small amounts compound significantly over time.'
  ],
  POSH: [
    'Always document incidents with dates, times, and details. Keep records of all communications.',
    'Know your company\'s policies and procedures for reporting harassment or misconduct.',
    'Seek support from trusted HR representatives or external counselling services.',
    'Maintain professional boundaries in all workplace interactions.',
    'Report concerns promptly – early intervention prevents escalation.'
  ]
};

function getInitials(name) {
  const safeName = (typeof name === 'string' ? name.trim() : '') || 'User';
  const parts = safeName.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function buildIdentityAvatarDataUrl(name, role) {
  const seed = `${name || 'User'}:${role || 'student'}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  }

  const hue = Math.abs(hash);
  const saturation = role === 'faculty' ? 62 : 56;
  const lightness = role === 'faculty' ? 44 : 48;
  const initials = getInitials(name);

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">',
    `<rect width="160" height="160" fill="hsl(${hue},${saturation}%,${lightness}%)"/>`,
    '<text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"',
    ' font-family="Arial, sans-serif" font-size="56" font-weight="700" fill="#ffffff">',
    initials,
    '</text>',
    '</svg>'
  ].join('');

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function resolveAvatarUrl(name, role, avatarUrl) {
  if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
    return avatarUrl.trim();
  }
  return buildIdentityAvatarDataUrl(name, role);
}

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.set('max http header size', 64 * 1024);
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// Serve images from the project-level images folder
app.use('/images', express.static(path.join(__dirname, '..', 'images')));

// ─── Auth Middleware ──────────────────────────────────────────────────────────
async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });

  if (supabase) {
    try {
      const { data: { user }, error } = await supabase.auth.getUser(token);
      if (!error && user) {
        req.user = {
          id: user.id,
          email: user.email,
          name: user.user_metadata?.name,
          username: user.user_metadata?.username || user.email.split('@')[0],
          role: user.user_metadata?.role || 'student',
          category: user.user_metadata?.category || null
        };

        // Auto-Sync User to public.users table (blocking to prevent FK errors)
        const { data: dbUser, error: checkError } = await supabase.from('users').select('id').eq('id', user.id).single();
        if (!dbUser) {
          const { error: insertErr } = await supabase.from('users').insert([{
            id: user.id,
            email: user.email,
            name: req.user.name,
            username: req.user.username,
            password: 'supabase_auth_bypass',
            role: req.user.role,
            category: req.user.category,
            avatar_url: resolveAvatarUrl(req.user.name, req.user.role, user.user_metadata?.avatar_url),
            is_online: true
          }]);
          if (insertErr && insertErr.code !== '23505') {
            console.warn("User auto-sync insert failed:", insertErr.message);
          } else if (!insertErr) {
            console.log(`Auto-synced new Supabase user to public.users: ${req.user.username}`);
          }
        } else {
          // Update status to online and refresh last_seen_at
          await supabase.from('users').update({
            is_online: true,
            last_seen_at: new Date().toISOString()
          }).eq('id', user.id);
        }

        return next();
      }

      // If Supabase auth lookup fails, fall back to legacy app JWT so existing sessions keep working.
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        return next();
      } catch (jwtErr) {
        return res.status(403).json({ error: 'Invalid or expired Supabase token' });
      }
    } catch (err) {
      // Supabase fetch/network error: fall back to legacy app JWT for compatibility.
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        return next();
      } catch (jwtErr) {
        console.error('Auth verification error:', err);
        return res.status(403).json({ error: 'Invalid token' });
      }
    }
  } else {
    jwt.verify(token, JWT_SECRET, (err, decodedUser) => {
      if (err) return res.status(403).json({ error: 'Invalid or expired token' });
      req.user = decodedUser;
      next();
    });
  }
}

// ─── DB Helpers (Supabase or in-memory) ──────────────────────────────────────

async function findUserByEmail(email) {
  if (supabase) {
    const { data, error } = await supabase.from('users').select('*').eq('email', email).single();
    if (error && error.code !== 'PGRST116') throw error; // PGRST116 = not found
    return data || null;
  }
  return _users.find(u => u.email === email) || null;
}

async function findUserByUsername(username) {
  if (supabase) {
    const { data, error } = await supabase.from('users').select('*').eq('username', username).single();
    if (error && error.code !== 'PGRST116') throw error;
    return data || null;
  }
  return _users.find(u => u.username === username) || null;
}

async function findUserById(id) {
  if (supabase) {
    const { data, error } = await supabase.from('users').select('*').eq('id', id).single();
    if (error && error.code !== 'PGRST116') throw error;
    return data || null;
  }
  return _users.find(u => u.id === id) || null;
}

async function createUser(user) {
  if (supabase) {
    // Try full insert first
    const { data, error } = await supabase.from('users').insert([user]).select().single();
    if (!error) return data;
    // If PGRST205 (schema cache / missing column), retry without optional columns
    if (isSchemaCacheError(error)) {
      console.warn('⚠️  Schema mismatch on users table – retrying without optional columns:', error.message);
      const minimal = { id: user.id, name: user.name, username: user.username, email: user.email, password: user.password, created_at: user.created_at };
      const { data: d2, error: e2 } = await supabase.from('users').insert([minimal]).select().single();
      if (e2) throw e2;
      return d2;
    }
    throw error;
  }
  _users.push(user);
  return user;
}

async function saveChatMessage({ userId, category, question, answer, studentName, mentorId, message, timestamp }) {
  const record = {
    id: uuidv4(),
    user_id: userId,
    mentor_id: mentorId || null,
    student_name: studentName || null,
    category,
    message: message || question,
    question,
    answer,
    timestamp: timestamp || new Date().toISOString()
  };
  if (supabase) {
    let { error } = await supabase.from('chat_history').insert([record]);
    if (isSchemaCacheError(error)) {
      // Retry without optional columns that might not exist yet
      console.warn('⚠️  Schema mismatch on chat_history – retrying without optional columns');
      const minimal = { id: record.id, user_id: record.user_id, category: record.category, question: record.question, answer: record.answer, timestamp: record.timestamp };
      const res2 = await supabase.from('chat_history').insert([minimal]);
      error = res2.error;
    }
    if (error) {
      console.error('Error saving chat to Supabase:', error.message);
      // Non-fatal – don't throw
    }
  } else {
    _chatHistory.push(record);
  }
  return record;
}


async function getUserHistory(userId) {
  if (supabase) {
    const { data, error } = await supabase
      .from('chat_history')
      .select('*')
      .eq('user_id', userId)
      .order('timestamp', { ascending: false });
    if (error) throw error;
    return data || [];
  }
  return _chatHistory.filter(c => c.user_id === userId);
}

async function deleteUserHistory(userId) {
  if (supabase) {
    const { error } = await supabase.from('chat_history').delete().eq('user_id', userId);
    if (error) throw error;
  } else {
    const before = _chatHistory.length;
    const kept = _chatHistory.filter(c => c.user_id !== userId);
    _chatHistory.length = 0;
    _chatHistory.push(...kept);
    return before - _chatHistory.length;
  }
}

// ─── Sensitive Keywords Detection ─────────────────────────────────────────────
function requiresHumanIntervention(category, question) {
  const lower = question.toLowerCase();

  const sensitive = {
    Academics: [
      'cheating', 'plagiarism', 'suicide', 'depression', 'failure', 'dropout', 'exams', 'pressure', 'bully', 'anxiety',
      'stress', 'fail', 'suspended', 'expelled', 'copy', 'exam', 'paper', 'grade', 'professor', 'university', 'college',
      'tuition', 'scholarship', 'loan', 'debt', 'study', 'homework', 'assignment', 'test', 'quiz', 'lecture', 'notes',
      'textbook', 'library', 'research', 'thesis', 'dissertation', 'degree', 'diploma', 'graduation', 'alumni', 'student',
      'teacher', 'classroom', 'campus', 'semester', 'quarter', 'winter', 'spring', 'summer', 'fall', 'break', 'holiday',
      'vacation', 'club', 'sport', 'organization', 'volunteer', 'community', 'leadership', 'project', 'internship', 'job',
      'career', 'major', 'minor', 'elective', 'prerequisite', 'core', 'general', 'requirement', 'credit', 'hour', 'units',
      'gpa', 'transcript', 'honors', 'dean', 'list', 'probation', 'warning', 'appeal', 'grievance', 'complaint',
      'harassment', 'discrimination', 'bias', 'inclusion', 'diversity', 'equity', 'academic', 'dishonesty', 'misconduct',
      'failing', 'repeat', 'course', 'drop', 'withdraw', 'transfer', 'enrollment', 'admission', 'eligibility', 'probationary'
    ],
    Career: [
      'harassment', 'toxic', 'fired', 'resignation', 'layoff', 'discrimination', 'abuse', 'illegal', 'salary', 'bribe',
      'corruption', 'whistleblowing', 'strike', 'union', 'exploitation', 'hazardous', 'safety', 'injury', 'compensation',
      'benefit', 'insurance', 'pension', 'retirement', 'promotion', 'demotion', 'transfer', 'relocation', 'contract',
      'agreement', 'non-compete', 'confidentiality', 'stealth', 'poaching', 'vacancy', 'hire', 'recruitment', 'interview',
      'resume', 'cv', 'portfolio', 'linkedin', 'networking', 'referral', 'feedback', 'performance', 'appraisal', 'review',
      'mentor', 'coach', 'training', 'dev', 'skill', 'certification', 'workshop', 'seminar', 'webinar', 'conference',
      'expo', 'summit', 'meet', 'forum', 'group', 'association', 'institute', 'council', 'board', 'committee', 'chair',
      'member', 'fellow', 'associate', 'analyst', 'manager', 'director', 'lead', 'head', 'chief', 'officer', 'ceo', 'cto',
      'cfo', 'coo', 'cmo', 'hr', 'legal', 'finance', 'ops', 'sales', 'marketing', 'engineering', 'tech', 'product',
      'design', 'ux', 'ui', 'web', 'app', 'mobile', 'data', 'ai', 'ml', 'cloud', 'devops'
    ],
    Financial: [
      'fraud', 'scam', 'bankruptcy', 'debt', 'loss', 'theft', 'laundering', 'Ponzi', 'pyramid', 'phishing', 'hack',
      'breach', 'data', 'identity', 'credit', 'card', 'banking', 'account', 'balance', 'statement', 'transaction',
      'transfer', 'wire', 'payment', 'invoice', 'receipt', 'tax', 'vat', 'gst', 'audit', 'compliance', 'regulation',
      'law', 'policy', 'procedure', 'internal', 'control', 'risk', 'management', 'insurance', 'claim', 'premium',
      'coverage', 'benefit', 'asset', 'liability', 'equity', 'capital', 'investment', 'portfolio', 'stock', 'bond',
      'mutual', 'fund', 'etf', 'index', 'market', 'exchange', 'trade', 'broker', 'dealer', 'trader', 'analyst',
      'advisor', 'consultant', 'planner', 'liquid', 'cash', 'flow', 'budget', 'forecast', 'report', 'analysis',
      'assurance', 'advisory', 'strategy', 'm&a', 'IPO', 'venture', 'private', 'wealth', 'estate', 'trust',
      'foundation', 'charity', 'NGO', 'mortgage', 'loan', 'interest', 'penalty', 'foreclosure', 'default', 'repayment',
      'saving', 'checking', 'fdr', 'pension', 'dividend', 'share'
    ],
    POSH: [
      'sexual', 'harassment', 'assault', 'misconduct', 'violation', 'boundaries', 'consent', 'creep', 'touch', 'comment',
      'joke', 'image', 'video', 'message', 'email', 'call', 'stalk', 'track', 'follow', 'threat', 'blackmail', 'coercion',
      'force', 'power', 'authority', 'junior', 'intern', 'student', 'subordinate', 'colleague', 'coworker', 'peer', 'boss',
      'manager', 'director', 'head', 'lead', 'chair', 'member', 'board', 'committee', 'hr', 'legal', 'policy', 'act',
      'training', 'awareness', 'report', 'complaint', 'investigation', 'witness', 'evidence', 'proof', 'record',
      'document', 'statement', 'hearing', 'trial', 'court', 'judge', 'lawyer', 'advocate', 'counselor', 'psychiatrist',
      'psychologist', 'therapist', 'help', 'support', 'victim', 'survivor', 'perpetrator', 'accused', 'guilty', 'innocent',
      'justice', 'punishment', 'penalty', 'fine', 'jail', 'prison', 'bail', 'parole', 'probation', 'record', 'history',
      'background', 'check', 'redressal', 'internal', 'local', 'committee', 'aggrieved', 'respondent', 'conciliation',
      'inquiry', 'stalking', 'voyeurism', 'rape'
    ]
  };

  const general = ['suicide', 'self-harm', 'abuse', 'trauma', 'crisis', 'emergency', 'assault', 'fraud', 'scam', 'suicidal', 'kill myself', 'end my life'];

  const catKeywords = sensitive[category] || [];
  const allSensitive = [...catKeywords, ...general];

  const found = allSensitive.find(kw => lower.includes(kw.toLowerCase()));
  if (found) {
    console.log(`[SENSITIVE] Keyword detected: "${found}" in category: ${category}`);
    return true;
  }
  return false;
}

// ─── Groq AI Response (primary) ───────────────────────────────────────────────
async function getGroqResponse(systemPrompt, question) {
  if (!groqReady) return null;

  const groqModels = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'gemma2-9b-it'];

  for (const model of groqModels) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${GROQ_KEY}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: question }
          ],
          temperature: 0.7,
          max_tokens: 1024
        })
      });

      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(`${response.status} ${response.statusText}: ${errBody.substring(0, 200)}`);
      }

      const data = await response.json();
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Empty response');
      console.log(`✅ Groq response received via ${model}`);
      return text;
    } catch (err) {
      console.warn(`⚠️  Groq model ${model} failed: ${err.message}`);
    }
  }
  return null;
}

// ─── Combined AI Response (Groq → Mock) ──────────────────────────────────────
async function getAIResponse(category, question) {
  const systemPrompt = systemPrompts[category] || systemPrompts.Academics;

  // 1. Try Groq (primary)
  const groqReply = await getGroqResponse(systemPrompt, question);
  if (groqReply) return groqReply;

  // 2. Mock responses (fallback)
  console.warn('⚠️  Groq failed — using mock response');
  return getMockResponse(category);
}

function getMockResponse(category) {
  const responses = mockResponses[category] || ['I\'m here to help. Please provide more details.'];
  return responses[Math.floor(Math.random() * responses.length)];
}

// ═══════════════════════════════════════════════════════════════════════════════
//  ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// POST /api/register
app.post('/api/register', async (req, res) => {
  try {
    const {
      name, username, email, password, role, category, title,
      designation, company, experience, skills, achievements,
      mentoringStyle, availability, sessionType, bio, avatarUrl
    } = req.body;

    const userRole = (role === 'faculty') ? 'faculty' : 'student'; // default student

    if (!name || !username || !email || !password)
      return res.status(400).json({ error: 'All fields are required: name, username, email, password' });

    // Faculty validations
    const validTitles = ['Mr.', 'Ms.', 'Mrs.', 'Dr.'];
    if (userRole === 'faculty' && !validTitles.includes(title))
      return res.status(400).json({ error: 'Faculty must select a title: Mr., Ms., Mrs., or Dr.' });

    // Faculty must choose a category
    const validCategories = ['Academics', 'Career', 'Financial', 'POSH'];
    if (userRole === 'faculty' && !validCategories.includes(category))
      return res.status(400).json({ error: 'Faculty must select a valid category: Academics, Career, Financial, or POSH' });

    if (password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });

    if (await findUserByEmail(email))
      return res.status(400).json({ error: 'Email already registered' });

    if (await findUserByUsername(username))
      return res.status(400).json({ error: 'Username already taken' });

    const hashedPassword = await bcrypt.hash(password, 10);
    const resolvedAvatarUrl = resolveAvatarUrl(name, userRole, avatarUrl);
    const newUser = {
      id: uuidv4(),
      name,
      username,
      email,
      password: hashedPassword,
      role: userRole,
      category: userRole === 'faculty' ? category : null,
      title: userRole === 'faculty' ? title : null,
      designation: userRole === 'faculty' ? designation : null,
      company: userRole === 'faculty' ? company : null,
      experience: userRole === 'faculty' ? (experience || '0 years') : null,
      skills: userRole === 'faculty' ? skills : null,
      achievements: userRole === 'faculty' ? achievements : null,
      mentoring_style: userRole === 'faculty' ? mentoringStyle : null,
      availability: userRole === 'faculty' ? availability : null,
      session_type: userRole === 'faculty' ? sessionType : null,
      bio: userRole === 'faculty' ? bio : null,
      avatar_url: resolvedAvatarUrl,
      created_at: new Date().toISOString()
    };

    await createUser(newUser);

    const token = jwt.sign(
      { id: newUser.id, email: newUser.email, username: newUser.username, role: newUser.role, category: newUser.category },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    console.log(`New user registered: ${username} (${email}) [${newUser.role}${newUser.category ? ' / ' + newUser.category : ''}]`);
    res.status(201).json({
      message: 'Registration successful',
      token,
      user: {
        id: newUser.id,
        name: newUser.name,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role,
        category: newUser.category,
        avatar_url: newUser.avatar_url
      }
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// POST /api/supabase-register  (creates Supabase Auth user with email auto-confirmed)
app.post('/api/supabase-register', async (req, res) => {
  try {
    const {
      name, username, email, password, role, category, title,
      designation, company, experience, skills, achievements,
      mentoringStyle, availability, sessionType, bio, avatarUrl, courseInterest
    } = req.body;
    const userRole = (role === 'faculty') ? 'faculty' : 'student';
    const normalizedUsername = (username || '').trim();
    const derivedUsername = email ? email.split('@')[0] : '';
    const finalUsername = normalizedUsername || (userRole === 'student' ? derivedUsername : '');

    if (!name || !email || !password)
      return res.status(400).json({ error: 'All fields are required: name, email, password' });

    if (userRole === 'faculty' && !finalUsername)
      return res.status(400).json({ error: 'Faculty username is required' });

    const validCategories = ['Academics', 'Career', 'Financial', 'POSH'];
    if (userRole === 'faculty' && !validCategories.includes(category))
      return res.status(400).json({ error: 'Faculty must select a valid category.' });

    const validTitles = ['Mr.', 'Ms.', 'Mrs.', 'Dr.'];
    if (userRole === 'faculty' && !validTitles.includes(title))
      return res.status(400).json({ error: 'Faculty must select a title: Mr., Ms., Mrs., or Dr.' });

    if (password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });

    const resolvedAvatarUrl = resolveAvatarUrl(name, userRole, avatarUrl);

    if (!supabase)
      return res.status(500).json({ error: 'Supabase not configured on server.' });

    // Create user via admin API — email is auto-confirmed (no verification email sent)
    const { data: adminData, error: adminErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,   // ← Skip email verification
      user_metadata: {
        name,
        username: finalUsername,
        role: userRole,
        category: userRole === 'faculty' ? category : null,
        title: userRole === 'faculty' ? title : null,
        avatar_url: resolvedAvatarUrl,
        course_interest: userRole === 'student' ? (courseInterest || null) : null
      }
    });

    if (adminErr) {
      console.error('Supabase admin createUser error:', adminErr.message);
      // Friendly duplicate-email handling
      if (adminErr.message.includes('already been registered') || adminErr.message.includes('duplicate'))
        return res.status(400).json({ error: 'Email already registered.' });
      return res.status(400).json({ error: adminErr.message });
    }

    const supaUser = adminData.user;

    // Sync to public.users table for chat_history FK
    const syncUser = {
      id: supaUser.id,
      name, username: finalUsername, email,
      password: 'supabase_auth_managed',
      role: userRole,
      category: userRole === 'faculty' ? category : null,
      title: userRole === 'faculty' ? title : null,
      designation: userRole === 'faculty' ? designation : null,
      company: userRole === 'faculty' ? company : null,
      experience: userRole === 'faculty' ? (experience || '0 years') : null,
      skills: userRole === 'faculty' ? skills : null,
      achievements: userRole === 'faculty' ? achievements : null,
      mentoring_style: userRole === 'faculty' ? mentoringStyle : null,
      availability: userRole === 'faculty' ? availability : null,
      session_type: userRole === 'faculty' ? sessionType : null,
      bio: userRole === 'faculty' ? bio : null,
      avatar_url: resolvedAvatarUrl,
      course_interest: userRole === 'student' ? (courseInterest || null) : null,
      is_online: true,
      created_at: new Date().toISOString()
    };
    const { error: syncErr } = await supabase.from('users').upsert([syncUser], { onConflict: 'id' });
    if (syncErr) console.warn('User sync warning:', syncErr.message);

    const token = jwt.sign(
      { id: supaUser.id, email, username: finalUsername, role: userRole, category: userRole === 'faculty' ? category : null },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    console.log(`[supabase-register] Created: ${finalUsername} (${email}) [${userRole}${category ? ' / ' + category : ''}] — token issued`);
    res.status(201).json({
      message: 'Registration successful',
      token,
      user: {
        id: supaUser.id,
        name,
        username: finalUsername,
        email,
        role: userRole,
        category: userRole === 'faculty' ? category : null,
        avatar_url: resolvedAvatarUrl,
        course_interest: userRole === 'student' ? (courseInterest || null) : null
      }
    });
  } catch (err) {
    console.error('supabase-register error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// POST /api/login
app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password)
      return res.status(400).json({ error: 'Email and password are required' });

    const user = await findUserByEmail(email);
    if (!user)
      return res.status(401).json({ error: 'Invalid email or password' });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid)
      return res.status(401).json({ error: 'Invalid email or password' });

    const token = jwt.sign(
      { id: user.id, email: user.email, username: user.username, role: user.role || 'student', category: user.category || null },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    console.log(`User logged in: ${user.username} [${user.role || 'student'}${user.category ? ' / ' + user.category : ''}]`);
    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role || 'student',
        category: user.category || null,
        avatar_url: resolveAvatarUrl(user.name, user.role || 'student', user.avatar_url)
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

// Faculty-only middleware
function requireFaculty(req, res, next) {
  if (req.user.role !== 'faculty') {
    return res.status(403).json({ error: 'Faculty access only' });
  }
  next();
}

// GET /api/profile
app.get('/api/profile', authenticateToken, async (req, res) => {
  try {
    const user = await findUserById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    // Return full details for faculty, basic for others
    if (user.role === 'faculty') {
      return res.json({
        user: {
          id: user.id, name: user.name, username: user.username, email: user.email,
          role: user.role, category: user.category, title: user.title,
          designation: user.designation, company: user.company, experience: user.experience,
          skills: user.skills, achievements: user.achievements, mentoring_style: user.mentoring_style,
          availability: user.availability, session_type: user.session_type, bio: user.bio,
          avatar_url: resolveAvatarUrl(user.name, user.role || 'faculty', user.avatar_url),
          rating: user.rating, solved_count: user.solved_count, created_at: user.created_at
        }
      });
    }
    res.json({
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        avatar_url: resolveAvatarUrl(user.name, user.role || 'student', user.avatar_url),
        created_at: user.created_at
      }
    });
  } catch (err) {
    console.error('Profile error:', err);
    res.status(500).json({ error: 'Could not fetch profile' });
  }
});

// PATCH /api/profile (update editable fields)
app.patch('/api/profile', authenticateToken, async (req, res) => {
  const { mentoring_style, availability, bio } = req.body;
  try {
    if (supabase) {
      const { data, error } = await supabase
        .from('users')
        .update({ mentoring_style, availability, bio })
        .eq('id', req.user.id)
        .select()
        .single();
      if (error) throw error;
      res.json({ message: 'Profile updated', user: data });
    } else {
      const user = _users.find(u => u.id === req.user.id);
      if (user) {
        if (mentoring_style !== undefined) user.mentoring_style = mentoring_style;
        if (availability !== undefined) user.availability = availability;
        if (bio !== undefined) user.bio = bio;
      }
      res.json({ message: 'Profile updated', user });
    }
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Could not update profile' });
  }
});

// GET /api/faculty/questions  (faculty only – filtered by faculty's category and assignment)
app.get('/api/faculty/questions', authenticateToken, requireFaculty, async (req, res) => {
  const facultyCategory = req.user.category;
  const facultyId = req.user.id;
  try {
    let questions;
    if (supabase) {
      let query = supabase
        .from('chat_history')
        .select('id, user_id, category, question, answer, timestamp, student_name, faculty_edited_by, faculty_edited_at, is_resolved, resolved_at, mentor_id')
        .order('timestamp', { ascending: false });

      // Strict filter: Faculty can ONLY see chats assigned to them
      query = query.eq('mentor_id', facultyId);

      const { data, error } = await query;
      if (error) throw error;
      questions = data || [];
    } else {
      // In-memory fallback: filter strictly by facultyId
      let all = [..._chatHistory].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      questions = all.filter(q => q.mentor_id === facultyId);
    }
    res.json({ questions, facultyCategory: facultyCategory || null });
  } catch (err) {
    console.error('Faculty questions error:', err);
    res.status(500).json({ error: 'Could not fetch questions' });
  }
});

// GET /api/mentors  (student only – filter by category)
app.get('/api/mentors', authenticateToken, async (req, res) => {
  const { role, includeOffline } = req.query;
  try {
    if (!supabase) return res.json({ mentors: [] });
    let query = supabase
      .from('users')
      .select('id, name, username, role, category, title, is_online, rating, experience, avatar_url')
      .eq('role', 'mentor');

    if (role) {
      query = query.eq('category', role);
    }

    if (includeOffline !== '1') {
      query = query.eq('is_online', true);
    }

    let { data, error } = await query;

    // Legacy fallback: seeded mentors may still be stored as faculty rows.
    if ((!data || data.length === 0) && role) {
      let fallbackQuery = supabase
        .from('users')
        .select('id, name, username, role, category, title, is_online, rating, experience, avatar_url')
        .eq('role', 'faculty')
        .eq('category', role);

      if (includeOffline !== '1') {
        fallbackQuery = fallbackQuery.eq('is_online', true);
      }

      const fallback = await fallbackQuery;
      data = fallback.data;
      error = fallback.error;
    }

    if (error) throw error;

    const mentors = (data || []).map((mentor) => ({
      ...mentor,
      avatar_url: resolveAvatarUrl(mentor.name, mentor.role || 'faculty', mentor.avatar_url),
      role: 'mentor',
      is_online: true
    }));

    console.log('[API Mentors] Returning mentors:', mentors.map((mentor) => ({
      id: mentor.id,
      name: mentor.name,
      category: mentor.category,
      is_online: mentor.is_online
    })));

    res.json({ mentors });
  } catch (err) {
    console.error('Mentors fetch error:', err);
    res.status(500).json({ error: 'Could not fetch mentors' });
  }
});

// POST /api/status  (protected – update online status)
app.post('/api/status', authenticateToken, async (req, res) => {
  const { is_online } = req.body;
  try {
    if (supabase) {
      await supabase.from('users').update({ is_online }).eq('id', req.user.id);
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Status update error:', err);
    res.status(500).json({ error: 'Could not update status' });
  }
});

// POST /api/sessions  (protected - reuse unresolved session unless explicitly forced)
app.post('/api/sessions', authenticateToken, async (req, res) => {
  const { mentor_id, force_new } = req.body;
  const student_id = req.user.id;
  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase required' });

    if (!mentor_id) {
      return res.status(400).json({ error: 'mentor_id is required' });
    }

    if (!force_new) {
      const { data: existingSessions, error: lookupError } = await supabase
        .from('chat_sessions')
        .select('id, is_resolved, last_message_at')
        .eq('student_id', student_id)
        .eq('mentor_id', mentor_id)
        .eq('is_resolved', false)
        .order('last_message_at', { ascending: false })
        .limit(1);

      if (lookupError) throw lookupError;

      const existingSession = (existingSessions || [])[0];
      if (existingSession) {
        return res.json({ session_id: existingSession.id, reused: true });
      }
    }

    const newSession = {
      id: uuidv4(),
      student_id,
      mentor_id,
      is_resolved: false,
      is_escalated: false,
      last_message: null,
      last_message_at: new Date().toISOString()
    };
    let { error } = await supabase.from('chat_sessions').insert([{ ...newSession, user_id: student_id }]);

    // Backward compatibility: if user_id column is not present yet, retry with legacy payload.
    if (error && (error.message || '').toLowerCase().includes('user_id')) {
      const retry = await supabase.from('chat_sessions').insert([newSession]);
      error = retry.error;
    }

    if (error) throw error;

    res.json({ session_id: newSession.id, reused: false });
  } catch (err) {
    console.error('Session create error:', err);
    res.status(500).json({ error: 'Could not create session' });
  }
});

// GET /api/messages/:chat_id (protected)
app.get('/api/messages/:chat_id', authenticateToken, async (req, res) => {
  const { chat_id } = req.params;
  try {
    if (!supabase) return res.json({ messages: [] });

    // Privacy Check: Ensure user is part of this chat session
    const { data: session, error: sessionErr } = await supabase
      .from('chat_sessions')
      .select('student_id, mentor_id, is_escalated, is_resolved, resolved_at, last_message_at')
      .eq('id', chat_id)
      .single();

    let sessionRow = session;
    let sessionError = sessionErr;
    if (sessionError && /resolved_at/i.test(sessionError.message || '')) {
      const retrySession = await supabase
        .from('chat_sessions')
        .select('student_id, mentor_id, is_escalated, is_resolved, last_message_at')
        .eq('id', chat_id)
        .single();
      sessionRow = { ...(retrySession.data || {}), resolved_at: null };
      sessionError = retrySession.error;
    }

    if (sessionError || !sessionRow) {
      return res.status(404).json({ error: 'Chat session not found' });
    }

    if (sessionRow.student_id !== req.user.id && sessionRow.mentor_id !== req.user.id) {
      console.warn(`Unauthorized chat access attempt by ${req.user.id} on session ${chat_id}`);
      return res.status(403).json({ error: 'Unauthorized to view this chat' });
    }

    const isMentor = req.user.role === 'faculty' || req.user.role === 'mentor';
    if (isMentor && !sessionRow.is_escalated) {
      return res.status(403).json({ error: 'Chat is not escalated for mentor access' });
    }

    let { data, error } = await supabase
      .from('messages')
      .select('id, chat_id, sender_id, sender_type, message, is_read, timestamp')
      .eq('chat_id', chat_id)
      .order('timestamp', { ascending: true });

    // Backward compatibility for older schemas missing sender_type / is_read.
    if (error && /sender_type|is_read/i.test(error.message || '')) {
      const retry = await supabase
        .from('messages')
        .select('id, chat_id, sender_id, message, timestamp')
        .eq('chat_id', chat_id)
        .order('timestamp', { ascending: true });
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    const messages = (data || []).map((m) => ({
      ...m,
      sender_type: m.sender_type || 'user',
      is_read: typeof m.is_read === 'boolean' ? m.is_read : false
    }));
    const senderIds = [...new Set(messages.map(m => m.sender_id).filter(Boolean))];
    let senderMap = {};

    if (senderIds.length > 0) {
      const { data: senders } = await supabase
        .from('users')
        .select('id, name, username, avatar_url, role')
        .in('id', senderIds);

      senderMap = (senders || []).reduce((acc, user) => {
        acc[user.id] = user;
        return acc;
      }, {});
    }

    const enrichedMessages = messages.map((m) => ({
      ...m,
      sender: senderMap[m.sender_id] || null
    }));

    res.json({
      messages: enrichedMessages,
      session: {
        id: chat_id,
        is_escalated: !!sessionRow.is_escalated,
        is_resolved: !!sessionRow.is_resolved,
        resolved_at: sessionRow.resolved_at || null,
        last_message_at: sessionRow.last_message_at || null
      }
    });
  } catch (err) {
    console.error('Messages fetch error:', err);
    res.status(500).json({ error: 'Could not fetch messages' });
  }
});

// POST /api/messages (protected)
app.post('/api/messages', authenticateToken, async (req, res) => {
  const { chat_id, message, mentorId, category } = req.body;
  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase required' });

    if (!chat_id || !message || !String(message).trim()) {
      return res.status(400).json({ error: 'chat_id and message are required' });
    }

    const { data: session, error: sessionErr } = await supabase
      .from('chat_sessions')
      .select('student_id, mentor_id, is_escalated, is_resolved')
      .eq('id', chat_id)
      .single();

    if (sessionErr || !session) {
      return res.status(404).json({ error: 'Chat session not found' });
    }

    if (session.student_id !== req.user.id && session.mentor_id !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to send message in this chat' });
    }

    const isMentor = req.user.role === 'faculty' || req.user.role === 'mentor';
    if (isMentor && !session.is_escalated) {
      return res.status(403).json({ error: 'Chat is not escalated for mentor access' });
    }

    if (session.is_resolved) {
      return res.status(409).json({
        error: 'This query has been resolved. Start a new conversation to continue.',
        code: 'SESSION_RESOLVED'
      });
    }

    // Save student message
    const newMessage = {
      id: uuidv4(),
      chat_id,
      sender_id: req.user.id,
      sender_type: (req.user.role === 'faculty' || req.user.role === 'mentor') ? 'mentor' : 'user',
      message,
      timestamp: new Date().toISOString()
    };
    let insertResult = await supabase.from('messages').insert([newMessage]);
    if (insertResult.error && /sender_type/i.test(insertResult.error.message || '')) {
      const legacyMsg = {
        id: newMessage.id,
        chat_id: newMessage.chat_id,
        sender_id: newMessage.sender_id,
        message: newMessage.message,
        timestamp: newMessage.timestamp
      };
      insertResult = await supabase.from('messages').insert([legacyMsg]);
    }
    if (insertResult.error) throw insertResult.error;

    let assignedMentorId = session?.mentor_id || mentorId || null;
    let mentor = assignedMentorId ? await findUserById(assignedMentorId) : null;
    const historyCategory = mentor?.category || category || null;

    // Persist exactly one chat_history row per student message.
    if (newMessage.sender_type === 'user' && historyCategory) {
      await saveChatMessage({
        userId: req.user.id,
        category: historyCategory,
        message,
        question: message,
        answer: 'Pending mentor response',
        studentName: req.user.name || req.user.username || req.user.email,
        mentorId: assignedMentorId,
        timestamp: newMessage.timestamp
      });
    }

    // Insert a single "mentor joined" system note after the mentor's first response.
    if (newMessage.sender_type === 'mentor') {
      let hasJoinMessage = false;
      const joinLookup = await supabase
        .from('messages')
        .select('id')
        .eq('chat_id', chat_id)
        .eq('sender_type', 'system')
        .ilike('message', '%has joined the conversation%')
        .limit(1);

      if (!joinLookup.error) {
        hasJoinMessage = !!(joinLookup.data && joinLookup.data.length > 0);
      } else if (/sender_type/i.test(joinLookup.error.message || '')) {
        const legacyLookup = await supabase
          .from('messages')
          .select('id, message')
          .eq('chat_id', chat_id)
          .limit(200);
        if (!legacyLookup.error) {
          hasJoinMessage = (legacyLookup.data || []).some((row) =>
            /has joined the conversation/i.test(String(row.message || ''))
          );
        }
      }

      if (!hasJoinMessage) {
        const mentorProfile = await findUserById(req.user.id);
        const mentorDisplayName = `${mentorProfile?.title || ''} ${mentorProfile?.name || req.user.name || req.user.username || 'Mentor'}`
          .replace(/\s+/g, ' ')
          .trim();

        const systemMsg = {
          id: uuidv4(),
          chat_id,
          sender_id: req.user.id,
          sender_type: 'system',
          message: `${mentorDisplayName} has joined the conversation`,
          timestamp: new Date().toISOString()
        };

        let joinInsert = await supabase.from('messages').insert([systemMsg]);
        if (joinInsert.error && /sender_type/i.test(joinInsert.error.message || '')) {
          const legacySystemMsg = {
            id: systemMsg.id,
            chat_id: systemMsg.chat_id,
            sender_id: systemMsg.sender_id,
            message: systemMsg.message,
            timestamp: systemMsg.timestamp
          };
          joinInsert = await supabase.from('messages').insert([legacySystemMsg]);
        }
        if (joinInsert.error) {
          console.warn('Join system message insert warning:', joinInsert.error.message);
        }
      }
    }

    if (session) {
      // IF SESSION IS ALREADY ESCALATED, STOP AI RESPONSES
      if (session.is_escalated) {
        console.log(`[CHART] Chat ${chat_id} is ESCALATED. AI response skipped.`);
        // Just update metadata for the incoming message
        await supabase.from('chat_sessions').update({
          last_message: message,
          last_message_at: newMessage.timestamp
        }).eq('id', chat_id);
      } else {
        if (mentor) {
          // Trigger AI response (simulating mentor or as fallback)
          let aiReply;
          if (requiresHumanIntervention(mentor.category, message)) {
            aiReply = `I've noted your concern. As this is a sensitive matter, I will review this carefully and get back to you soon. Please stay safe.`;

            // Escalation Logic (Only if not already escalated)
            if (!session.is_escalated) {
              console.log(`[DUAL_NOTIF] Escalating chat ${chat_id}. Creating dual notifications.`);
              await supabase.from('chat_sessions').update({
                is_escalated: true,
                mentor_id: mentor.id
              }).eq('id', chat_id);

              // 1. Mentor Notification
              await supabase.from('notifications').insert([{
                recipient_id: mentor.id,
                text: `⚠️ URGENT: New sensitive query assigned`,
                type: 'URGENT',
                chat_id: chat_id
              }]);

              // 2. User Notification
              await supabase.from('notifications').insert([{
                recipient_id: req.user.id,
                text: `You have been connected with ${mentor.title || ''} ${mentor.name}`,
                type: 'ASSIGNED',
                chat_id: chat_id
              }]);
            }
          } else {
            aiReply = await getAIResponse(mentor.category, message);
          }

          if (aiReply) {
            const mentorMsg = {
              id: uuidv4(),
              chat_id,
              sender_id: mentor.id,
              sender_type: 'ai',
              message: aiReply,
              timestamp: new Date().toISOString()
            };
            await supabase.from('messages').insert([mentorMsg]);

            // Update session metadata
            await supabase.from('chat_sessions').update({
              last_message: aiReply,
              last_message_at: mentorMsg.timestamp
            }).eq('id', chat_id);

            // Update chat_history if possible (link by userId and category)
            if (historyCategory) {
              const { data: latestHistory } = await supabase
                .from('chat_history')
                .select('id')
                .eq('user_id', session.student_id)
                .eq('category', historyCategory)
                .order('timestamp', { ascending: false })
                .limit(1)
                .single();
              
              if (latestHistory) {
                await supabase.from('chat_history').update({
                  answer: aiReply,
                  faculty_edited_at: mentorMsg.timestamp
                }).eq('id', latestHistory.id);
              }
            }

            try {
              // Emit student's message and the AI mentor reply to the chat room in real-time
              emitMessageToRoom(chat_id, { ...newMessage, sender: { id: req.user.id, name: req.user.name || req.user.username, role: req.user.role } });
              emitMessageToRoom(chat_id, { ...mentorMsg, sender: { id: mentor.id, name: mentor.name || mentor.username || 'Mentor', role: 'mentor' } });
            } catch (e) { console.warn('Socket emit failed:', e.message || e); }
            return res.json({ message: newMessage, reply: aiReply, aiMsgId: mentorMsg.id });
          }
        }
      }
    }

    // Update session metadata for human mentor
    if (supabase) {
      await supabase.from('chat_sessions').update({
        last_message: message,
        last_message_at: newMessage.timestamp
      }).eq('id', chat_id);

      // Create notification for recipient
      const { data: sessionData } = await supabase.from('chat_sessions').select('student_id, mentor_id').eq('id', chat_id).single();
      if (sessionData) {
        const recipientId = (req.user.id === sessionData.student_id) ? sessionData.mentor_id : sessionData.student_id;
        await supabase.from('notifications').insert([{
          recipient_id: recipientId,
          text: `New message from ${req.user.name || req.user.username}`,
          type: 'message',
          chat_id: chat_id
        }]);
      }
    }

    try {
      emitMessageToRoom(chat_id, { ...newMessage, sender: { id: req.user.id, name: req.user.name || req.user.username, role: req.user.role } });
    } catch (e) { console.warn('Socket emit failed:', e.message || e); }
    res.json({ message: newMessage });
  } catch (err) {
    console.error('Message send error:', err);
    res.status(500).json({ error: 'Could not send message' });
  }
});

// GET /api/past-conversations (protected - student only)
app.get('/api/past-conversations', authenticateToken, async (req, res) => {
  try {
    if (!supabase) return res.json({ conversations: [] });
    if (req.user.role === 'faculty' || req.user.role === 'mentor') {
      return res.status(403).json({ error: 'Only students can access past conversations' });
    }

    const { data: sessions, error: sessionsError } = await supabase
      .from('chat_sessions')
      .select('id, mentor_id, last_message, last_message_at, created_at, is_resolved')
      .eq('student_id', req.user.id)
      .eq('is_resolved', true)
      .order('last_message_at', { ascending: false });

    if (sessionsError) throw sessionsError;

    const latestByMentor = new Map();
    (sessions || []).forEach((session) => {
      if (!session.mentor_id) return;
      if (!latestByMentor.has(session.mentor_id)) {
        latestByMentor.set(session.mentor_id, session);
      }
    });

    const mentorIds = [...latestByMentor.keys()];
    if (mentorIds.length === 0) {
      return res.json({ conversations: [] });
    }

    const { data: mentors, error: mentorsError } = await supabase
      .from('users')
      .select('id, name, title, category, rating, avatar_url')
      .in('id', mentorIds);

    if (mentorsError) throw mentorsError;

    const mentorMap = (mentors || []).reduce((acc, mentor) => {
      acc[mentor.id] = mentor;
      return acc;
    }, {});

    const conversations = mentorIds
      .map((mentorId) => {
        const session = latestByMentor.get(mentorId);
        const mentor = mentorMap[mentorId] || {};
        return {
          session_id: session.id,
          mentor_id: mentorId,
          mentor_name: mentor.name || 'Mentor',
          mentor_title: mentor.title || '',
          mentor_category: mentor.category || '',
          mentor_avatar_url: resolveAvatarUrl(mentor.name || 'Mentor', 'faculty', mentor.avatar_url),
          mentor_rating: typeof mentor.rating === 'number' ? mentor.rating : 4.5,
          last_message: session.last_message || '',
          last_interaction_at: session.last_message_at || session.created_at || null,
          is_resolved: true
        };
      })
      .sort((a, b) => {
        const aTs = a.last_interaction_at ? new Date(a.last_interaction_at).getTime() : 0;
        const bTs = b.last_interaction_at ? new Date(b.last_interaction_at).getTime() : 0;
        return bTs - aTs;
      });

    res.json({ conversations });
  } catch (err) {
    console.error('Past conversations fetch error:', err);
    res.status(500).json({ error: 'Could not fetch past conversations' });
  }
});

// GET /api/inbox (protected)
app.get('/api/inbox', authenticateToken, async (req, res) => {
  try {
    if (!supabase) return res.json({ sessions: [] });

    // Determine which ID to match against
    const isFaculty = req.user.role === 'faculty';
    const field = isFaculty ? 'mentor_id' : 'student_id';
    const otherField = isFaculty ? 'student_id' : 'mentor_id';

    // Fetch sessions with latest message info and user details
    let query = supabase
      .from('chat_sessions')
      .select(`
        id, 
        last_message, 
        last_message_at, 
        is_resolved,
        resolved_at,
        is_escalated,
        ${otherField},
        other_user:users!chat_sessions_${otherField}_fkey (id, name, username, role, category, avatar_url, is_online),
        messages ( message, timestamp, sender_id, sender_type )
      `);

    if (isFaculty) {
      console.log(`[API Inbox] Fetching for mentor_id: ${req.user.id}`);
      query = query.eq('mentor_id', req.user.id).eq('is_escalated', true);
    } else {
      query = query.eq(field, req.user.id);
    }

    let { data, error } = await query.order('last_message_at', { ascending: false });

    if (error && /sender_type/i.test(error.message || '')) {
      let fallbackQuery = supabase
        .from('chat_sessions')
        .select(`
          id,
          last_message,
          last_message_at,
          is_resolved,
          resolved_at,
          is_escalated,
          ${otherField},
          other_user:users!chat_sessions_${otherField}_fkey (id, name, username, role, category, avatar_url, is_online),
          messages ( message, timestamp, sender_id )
        `);

      if (isFaculty) fallbackQuery = fallbackQuery.eq('mentor_id', req.user.id).eq('is_escalated', true);
      else fallbackQuery = fallbackQuery.eq(field, req.user.id);

      const retry = await fallbackQuery.order('last_message_at', { ascending: false });
      data = retry.data;
      error = retry.error;
    }

    if (error && /resolved_at/i.test(error.message || '')) {
      let noResolvedAtQuery = supabase
        .from('chat_sessions')
        .select(`
          id,
          last_message,
          last_message_at,
          is_resolved,
          is_escalated,
          ${otherField},
          other_user:users!chat_sessions_${otherField}_fkey (id, name, username, role, category, avatar_url, is_online),
          messages ( message, timestamp, sender_id, sender_type )
        `);

      if (isFaculty) noResolvedAtQuery = noResolvedAtQuery.eq('mentor_id', req.user.id).eq('is_escalated', true);
      else noResolvedAtQuery = noResolvedAtQuery.eq(field, req.user.id);

      const retryNoResolvedAt = await noResolvedAtQuery.order('last_message_at', { ascending: false });
      data = (retryNoResolvedAt.data || []).map((row) => ({ ...row, resolved_at: null }));
      error = retryNoResolvedAt.error;
    }

    if (error) throw error;

    // Get unread counts and latest message from the joined messages array
    const sessionsWithUnread = await Promise.all((data || []).map(async (s) => {
      // Find exact count for unread
      let unreadCount = 0;
      const unreadQuery = await supabase
        .from('messages')
        .select('*', { count: 'exact', head: true })
        .eq('chat_id', s.id)
        .neq('sender_id', req.user.id)
        .eq('is_read', false);

      if (unreadQuery.error && /is_read/i.test(unreadQuery.error.message || '')) {
        unreadCount = 0;
      } else {
        unreadCount = unreadQuery.count || 0;
      }
        
      // Ensure last_message is reliable from the JOIN
      let latestMsgText = s.last_message || 'No messages yet';
      let latestMsgTime = s.last_message_at || new Date().toISOString();
      if (s.messages && s.messages.length > 0) {
        // Sort explicitly in javascript just in case
        s.messages.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        const lastM = s.messages[s.messages.length - 1];
        latestMsgText = lastM.message;
      }
      
      // Clean up the large messages array before sending to frontend to save bandwidth
      delete s.messages;

      return { 
        ...s, 
        last_message: latestMsgText,
        last_message_at: latestMsgTime,
        unread_count: unreadCount 
      };
    }));

    console.log(`[API Inbox] Returned ${sessionsWithUnread.length} chats for user ${req.user.id}`);
    res.json({ sessions: sessionsWithUnread });
  } catch (err) {
    console.error('Inbox fetch error:', err);
    res.status(500).json({ error: 'Could not fetch inbox' });
  }
});

// GET /api/notifications (protected)
app.get('/api/notifications', authenticateToken, async (req, res) => {
  try {
    if (!supabase) return res.json({ notifications: [] });
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('recipient_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) throw error;
    res.json({ notifications: data || [] });
  } catch (err) {
    console.error('Notifications fetch error:', err);
    res.status(500).json({ error: 'Could not fetch notifications' });
  }
});

// PATCH /api/notifications/:id/read (protected)
app.patch('/api/notifications/:id/read', authenticateToken, async (req, res) => {
  try {
    if (!supabase) throw new Error('Supabase required');
    await supabase.from('notifications').update({ is_read: true }).eq('id', req.params.id).eq('recipient_id', req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/notifications/read-all (protected)
app.patch('/api/notifications/read-all', authenticateToken, async (req, res) => {
  try {
    if (!supabase) throw new Error('Supabase required');
    await supabase.from('notifications').update({ is_read: true }).eq('recipient_id', req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/notifications (protected)
app.delete('/api/notifications', authenticateToken, async (req, res) => {
  try {
    if (!supabase) throw new Error('Supabase required');
    await supabase.from('notifications').delete().eq('recipient_id', req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/messages/read (protected)
app.patch('/api/messages/read', authenticateToken, async (req, res) => {
  const { chat_id } = req.body;
  try {
    if (!supabase) throw new Error('Supabase required');
    const result = await supabase.from('messages')
      .update({ is_read: true })
      .eq('chat_id', chat_id)
      .neq('sender_id', req.user.id);

    if (result.error && /is_read/i.test(result.error.message || '')) {
      // Older schema: silently skip read markers to preserve chat behavior.
      return res.json({ success: true, skipped: true });
    }

    if (result.error) throw result.error;
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// PUT /api/faculty/questions/:id  (faculty only – edit answer)
app.put('/api/faculty/questions/:id', authenticateToken, requireFaculty, async (req, res) => {
  const { id } = req.params;
  const { answer } = req.body;

  if (!answer || !answer.trim()) {
    return res.status(400).json({ error: 'Answer cannot be empty' });
  }

  try {
    const editedAt = new Date().toISOString();
    const editorName = req.user.username || req.user.email;

    if (supabase) {
      // Calculate response time: difference between question timestamp and now
      const { data: original } = await supabase
        .from('chat_history')
        .select('timestamp, response_time_ms')
        .eq('id', id)
        .single();
      let responseTimeMs = null;
      if (original && original.timestamp && !original.response_time_ms) {
        responseTimeMs = Date.now() - new Date(original.timestamp).getTime();
      }

      const updatePayload = {
        answer: answer.trim(),
        faculty_edited_by: editorName,
        faculty_edited_at: editedAt
      };
      if (responseTimeMs !== null) updatePayload.response_time_ms = responseTimeMs;

      const { data, error } = await supabase
        .from('chat_history')
        .update(updatePayload)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Question not found' });

      // Update faculty's solved_count
      await supabase.rpc('exec_sql', {
        sql: `UPDATE public.users SET solved_count = COALESCE(solved_count, 0) + 1 WHERE id = (SELECT faculty_edited_by FROM public.users WHERE username = '${editorName}' LIMIT 1)`
      }).catch(() => { }); // non-fatal

      res.json({ message: 'Answer updated', question: data });
    } else {
      const record = _chatHistory.find(c => c.id === id);
      if (!record) return res.status(404).json({ error: 'Question not found' });
      if (record.timestamp && !record.response_time_ms) {
        record.response_time_ms = Date.now() - new Date(record.timestamp).getTime();
      }
      record.answer = answer.trim();
      record.faculty_edited_by = editorName;
      record.faculty_edited_at = editedAt;
      // Update in-memory user's solved_count
      const fUser = _users.find(u => u.username === editorName || u.email === editorName);
      if (fUser) fUser.solved_count = (fUser.solved_count || 0) + 1;
      res.json({ message: 'Answer updated', question: record });
    }

    console.log(`Faculty ${editorName} edited answer for question ${id}`);
  } catch (err) {
    console.error('Edit answer error:', err);
    res.status(500).json({ error: 'Could not update answer' });
  }
});

// PATCH /api/faculty/questions/:id/resolve  (faculty only – mark as resolved)
app.patch('/api/faculty/questions/:id/resolve', authenticateToken, requireFaculty, async (req, res) => {
  const { id } = req.params;
  try {
    const resolvedAt = new Date().toISOString();
    if (supabase) {
      const { data: questionRow, error: fetchError } = await supabase
        .from('chat_history')
        .select('id, user_id, mentor_id, category')
        .eq('id', id)
        .single();
      if (fetchError) throw fetchError;
      if (!questionRow) return res.status(404).json({ error: 'Question not found' });

      const { data, error } = await supabase
        .from('chat_history')
        .update({ is_resolved: true, resolved_at: resolvedAt })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Question not found' });

      const mentorId = questionRow.mentor_id || req.user.id;
      const { data: matchingSessions, error: sessionLookupError } = await supabase
        .from('chat_sessions')
        .select('id, student_id, mentor_id')
        .eq('student_id', questionRow.user_id)
        .eq('mentor_id', mentorId)
        .eq('is_resolved', false)
        .order('last_message_at', { ascending: false })
        .limit(1);

      if (sessionLookupError) throw sessionLookupError;
      const sessionData = (matchingSessions || [])[0] || null;

      if (sessionData) {
        await supabase
          .from('chat_sessions')
          .update({ is_resolved: true })
          .eq('id', sessionData.id);
      }

      await supabase.from('notifications').insert([{
        recipient_id: questionRow.user_id,
        text: 'Your query has been marked as resolved. Please rate your session.',
        type: 'RESOLVED',
        chat_id: sessionData ? sessionData.id : data.id
      }]);

      res.json({ message: 'Marked as resolved', question: data, session_id: sessionData ? sessionData.id : null });
    } else {
      const record = _chatHistory.find(c => c.id === id);
      if (!record) return res.status(404).json({ error: 'Question not found' });
      record.is_resolved = true;
      record.resolved_at = resolvedAt;
      res.json({ message: 'Marked as resolved', question: record });
    }
  } catch (err) {
    console.error('Resolve error:', err);
    res.status(500).json({ error: 'Could not mark as resolved' });
  }
});

// GET /api/faculty/stats  (faculty only – performance dashboard)
app.get('/api/faculty/stats', authenticateToken, requireFaculty, async (req, res) => {
  const facultyId = req.user.id;
  const facultyCategory = req.user.category;
  try {
    if (supabase) {
      const [{ data: sessions, error: sessionErr }, { data: fUser, error: userErr }] = await Promise.all([
        supabase
          .from('chat_sessions')
          .select('id, is_resolved, last_message_at, created_at')
          .eq('mentor_id', facultyId),
        supabase
          .from('users')
          .select('solved_count')
          .eq('id', facultyId)
          .single()
      ]);

      if (sessionErr) throw sessionErr;
      if (userErr) throw userErr;

      const total = (sessions || []).length;
      const solved = (sessions || []).filter((q) => q.is_resolved).length;
      const pending = Math.max(0, total - solved);
      const avgResponseMs = null;
      const avgResponseMin = null;
      let feedbackSourceRows = _feedback.filter((row) => row.mentor_id === facultyId);
      if (feedbackTableAvailable) {
        const { data: feedbackRows, error: feedbackErr } = await supabase
          .from('feedback')
          .select('rating')
          .eq('mentor_id', facultyId);
        if (feedbackErr) {
          if (isSchemaCacheError(feedbackErr)) {
            feedbackTableAvailable = false;
            console.warn('⚠️  Supabase feedback table is unavailable – using in-memory feedback fallback. Run the feedback table SQL in server/supabase-schema.sql or server/migrations/2026-04-20-supabase-schema-align.sql.');
          } else {
            throw feedbackErr;
          }
        } else {
          feedbackSourceRows = feedbackRows || [];
        }
      }
      const ratingValues = feedbackSourceRows.map((row) => Number(row.rating || 0)).filter((value) => !Number.isNaN(value));
      const rating = ratingValues.length
        ? Math.round((ratingValues.reduce((a, b) => a + b, 0) / ratingValues.length) * 10) / 10
        : 4.5;
      const solvedCount = fUser ? (fUser.solved_count || solved) : solved;
      const isTopMentor = solvedCount >= 10 && rating >= 4.5;

      return res.json({ total, solved, pending, avgResponseMs, avgResponseMin, rating, solvedCount, isTopMentor });
    } else {
      // In-memory
      const sessions = facultyCategory ? _chatHistory.filter(c => c.mentor_id === facultyId) : _chatHistory.filter(c => c.mentor_id === facultyId);
      const feedbackRows = _feedback.filter((row) => row.mentor_id === facultyId);
      const total = sessions.length;
      const solved = sessions.filter(c => c.is_resolved).length;
      const pending = Math.max(0, total - solved);
      const avgResponseMs = null;
      const avgResponseMin = null;
      const fUser = _users.find(u => u.id === facultyId);
      const ratingValues = feedbackRows.map((row) => Number(row.rating || 0)).filter((value) => !Number.isNaN(value));
      const rating = ratingValues.length
        ? Math.round((ratingValues.reduce((a, b) => a + b, 0) / ratingValues.length) * 10) / 10
        : (fUser ? (fUser.rating || 4.5) : 4.5);
      const solvedCount = fUser ? (fUser.solved_count || solved) : solved;
      const isTopMentor = solvedCount >= 10 && rating >= 4.5;
      return res.json({ total, solved, pending, avgResponseMs, avgResponseMin, rating, solvedCount, isTopMentor });
    }
  } catch (err) {
    console.error('Faculty stats error:', err);
    res.status(500).json({ error: 'Could not fetch faculty stats' });
  }
});

// GET /api/faculty/dashboard-analytics  (faculty only – dashboard charts + KPI)
app.get('/api/faculty/dashboard-analytics', authenticateToken, requireFaculty, async (req, res) => {
  const facultyId = req.user.id;
  try {
    if (supabase) {
      const { data: sessions, error: sessionsErr } = await supabase
        .from('chat_sessions')
        .select('id, is_resolved, created_at')
        .eq('mentor_id', facultyId);
      if (sessionsErr) throw sessionsErr;

      const { data: facultyUser, error: userErr } = await supabase
        .from('users')
        .select('category')
        .eq('id', facultyId)
        .single();
      if (userErr) throw userErr;

      let feedbackRows = _feedback.filter((row) => row.mentor_id === facultyId);
      if (feedbackTableAvailable) {
        const { data, error: feedbackErr } = await supabase
          .from('feedback')
          .select('rating')
          .eq('mentor_id', facultyId);
        if (feedbackErr) {
          if (isSchemaCacheError(feedbackErr)) {
            feedbackTableAvailable = false;
            console.warn('⚠️  Supabase feedback table is unavailable – using in-memory feedback fallback. Run the feedback table SQL in server/supabase-schema.sql or server/migrations/2026-04-20-supabase-schema-align.sql.');
          } else {
            throw feedbackErr;
          }
        } else {
          feedbackRows = data || [];
        }
      }

      const totalQueries = (sessions || []).length;
      const resolvedQueries = (sessions || []).filter((s) => !!s.is_resolved).length;
      const pendingQueries = Math.max(0, totalQueries - resolvedQueries);
      const ratingValues = feedbackRows.map((row) => Number(row.rating || 0)).filter((value) => !Number.isNaN(value));
      const avgRating = ratingValues.length
        ? Math.round((ratingValues.reduce((sum, value) => sum + value, 0) / ratingValues.length) * 10) / 10
        : 4.5;

      const categoryBreakdown = {
        Academics: 0,
        Career: 0,
        Financial: 0,
        POSH: 0,
      };
      if (facultyUser?.category && categoryBreakdown[facultyUser.category] !== undefined) {
        categoryBreakdown[facultyUser.category] = totalQueries;
      }

      return res.json({
        totalQueries,
        resolvedQueries,
        pendingQueries,
        avgRating,
        categoryBreakdown,
      });
    }

    // In-memory fallback
    const sessions = _chatHistory.filter((h) => h.mentor_id === facultyId);
    const feedbackRows = _feedback.filter((row) => row.mentor_id === facultyId);
    const totalQueries = sessions.length;
    const resolvedQueries = sessions.filter((s) => !!s.is_resolved).length;
    const pendingQueries = Math.max(0, totalQueries - resolvedQueries);
    const facultyUser = _users.find((u) => u.id === facultyId);
    const ratingValues = feedbackRows.map((row) => Number(row.rating || 0)).filter((value) => !Number.isNaN(value));
    const avgRating = ratingValues.length
      ? Math.round((ratingValues.reduce((sum, value) => sum + value, 0) / ratingValues.length) * 10) / 10
      : Number((facultyUser && facultyUser.rating) || 4.5);
    const categoryBreakdown = { Academics: 0, Career: 0, Financial: 0, POSH: 0 };
    if (facultyUser && facultyUser.category && categoryBreakdown[facultyUser.category] !== undefined) {
      categoryBreakdown[facultyUser.category] = totalQueries;
    }

    return res.json({
      totalQueries,
      resolvedQueries,
      pendingQueries,
      avgRating,
      categoryBreakdown,
    });
  } catch (err) {
    console.error('Faculty dashboard analytics error:', err);
    return res.status(500).json({ error: 'Could not fetch faculty dashboard analytics' });
  }
});

// PATCH /api/faculty/sessions/:id/resolve  (faculty only – resolve a chat session)
app.patch('/api/faculty/sessions/:id/resolve', authenticateToken, requireFaculty, async (req, res) => {
  const { id } = req.params;
  const facultyId = req.user.id;
  try {
    if (supabase) {
      const { data: session, error: fetchErr } = await supabase
        .from('chat_sessions')
        .select('id, mentor_id, student_id')
        .eq('id', id)
        .single();
      if (fetchErr) throw fetchErr;
      if (!session) return res.status(404).json({ error: 'Session not found' });
      if (session.mentor_id !== facultyId) return res.status(403).json({ error: 'Forbidden: session not assigned to you' });

      const { data: updatedSession, error: updErr } = await supabase
        .from('chat_sessions')
        .update({ is_resolved: true, resolved_at: new Date().toISOString(), last_message_at: new Date().toISOString() })
        .eq('id', id)
        .select('id, student_id, mentor_id, is_resolved, resolved_at')
        .single();

      let finalUpdatedSession = updatedSession;
      if (updErr && /resolved_at/i.test(updErr.message || '')) {
        const retryUpdate = await supabase
          .from('chat_sessions')
          .update({ is_resolved: true, last_message_at: new Date().toISOString() })
          .eq('id', id)
          .select('id, student_id, mentor_id, is_resolved')
          .single();
        if (retryUpdate.error) throw retryUpdate.error;
        finalUpdatedSession = { ...(retryUpdate.data || {}), resolved_at: new Date().toISOString() };
      } else if (updErr) {
        throw updErr;
      }

      await supabase.from('notifications').insert([{
        recipient_id: session.student_id,
        text: 'Your chat session has been marked as resolved. You can still view your history anytime.',
        type: 'RESOLVED',
        chat_id: id,
      }]);

      return res.json({ message: 'Session marked as resolved', session: finalUpdatedSession });
    }

    return res.status(500).json({ error: 'Supabase required' });
  } catch (err) {
    console.error('Resolve session error:', err);
    return res.status(500).json({ error: 'Could not mark session as resolved' });
  }
});

// PATCH /api/sessions/:id/reopen  (student or assigned mentor – reopen a resolved chat session)
app.patch('/api/sessions/:id/reopen', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  try {
    if (!supabase) return res.status(500).json({ error: 'Supabase required' });

    const { data: session, error: fetchErr } = await supabase
      .from('chat_sessions')
      .select('id, mentor_id, student_id, is_resolved, resolved_at, last_message_at')
      .eq('id', id)
      .single();

    let sessionRow = session;
    let sessionError = fetchErr;
    if (sessionError && /resolved_at/i.test(sessionError.message || '')) {
      const retrySession = await supabase
        .from('chat_sessions')
        .select('id, mentor_id, student_id, is_resolved, last_message_at')
        .eq('id', id)
        .single();
      sessionRow = { ...(retrySession.data || {}), resolved_at: null };
      sessionError = retrySession.error;
    }

    if (sessionError) throw sessionError;
    if (!sessionRow) return res.status(404).json({ error: 'Session not found' });
    const isStudentOwner = sessionRow.student_id === userId;
    const isAssignedMentor = sessionRow.mentor_id === userId;
    const isFacultyRole = req.user.role === 'faculty' || req.user.role === 'mentor';

    if (!isStudentOwner && !(isFacultyRole && isAssignedMentor)) {
      return res.status(403).json({ error: 'Forbidden: session not assigned to you' });
    }

    if (!sessionRow.is_resolved) {
      return res.json({
        message: 'Session is already active',
        session: {
          id: sessionRow.id,
          mentor_id: sessionRow.mentor_id,
          student_id: sessionRow.student_id,
          is_resolved: false,
          resolved_at: null
        }
      });
    }

    const resolvedReference = sessionRow.resolved_at || sessionRow.last_message_at || null;
    const resolvedAtMs = resolvedReference ? new Date(resolvedReference).getTime() : NaN;
    const reopenAllowed = Number.isFinite(resolvedAtMs) && (Date.now() - resolvedAtMs) < REOPEN_WINDOW_MS;
    if (!reopenAllowed) {
      return res.status(409).json({
        error: 'This conversation has been closed. Please start a new chat.',
        code: 'REOPEN_WINDOW_EXPIRED'
      });
    }

    const { data: reopenedSession, error: updateErr } = await supabase
      .from('chat_sessions')
      .update({ is_resolved: false, resolved_at: null, last_message_at: new Date().toISOString() })
      .eq('id', id)
      .select('id, student_id, mentor_id, is_resolved, resolved_at')
      .single();

    let finalReopenedSession = reopenedSession;
    if (updateErr && /resolved_at/i.test(updateErr.message || '')) {
      const retryUpdate = await supabase
        .from('chat_sessions')
        .update({ is_resolved: false, last_message_at: new Date().toISOString() })
        .eq('id', id)
        .select('id, student_id, mentor_id, is_resolved')
        .single();
      if (retryUpdate.error) throw retryUpdate.error;
      finalReopenedSession = { ...(retryUpdate.data || {}), resolved_at: null };
    } else if (updateErr) {
      throw updateErr;
    }

    const reopenSystemMsg = {
      id: uuidv4(),
      chat_id: id,
      sender_id: userId,
      sender_type: 'system',
      message: 'This conversation has been reopened.',
      timestamp: new Date().toISOString()
    };

    let reopenInsert = await supabase.from('messages').insert([reopenSystemMsg]);
    if (reopenInsert.error && /sender_type/i.test(reopenInsert.error.message || '')) {
      const legacyReopenSystemMsg = {
        id: reopenSystemMsg.id,
        chat_id: reopenSystemMsg.chat_id,
        sender_id: reopenSystemMsg.sender_id,
        message: reopenSystemMsg.message,
        timestamp: reopenSystemMsg.timestamp
      };
      reopenInsert = await supabase.from('messages').insert([legacyReopenSystemMsg]);
    }
    if (reopenInsert.error) throw reopenInsert.error;

    await supabase.from('notifications').insert([{
      recipient_id: isStudentOwner ? sessionRow.mentor_id : sessionRow.student_id,
      text: isStudentOwner
        ? 'A student has reopened a previously resolved chat.'
        : 'Your mentor has reopened this chat session.',
      type: 'REOPENED',
      chat_id: id,
    }]);

    return res.json({ message: 'Session reopened', session: finalReopenedSession });
  } catch (err) {
    console.error('Reopen session error:', err);
    return res.status(500).json({ error: 'Could not reopen session' });
  }
});

// GET /api/user/analytics  (student – chat analytics)
app.get('/api/user/analytics', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  try {
    let history = [];
    if (supabase) {
      const { data, error } = await supabase
        .from('chat_history')
        .select('category, timestamp, student_name')
        .eq('user_id', userId)
        .order('timestamp', { ascending: false });
      if (error) throw error;
      history = data || [];
    } else {
      history = _chatHistory.filter(c => c.user_id === userId);
    }

    const categories = ['Academics', 'Career', 'Financial', 'POSH'];
    const counts = {};
    categories.forEach(c => { counts[c] = 0; });
    history.forEach(h => { if (counts[h.category] !== undefined) counts[h.category]++; });

    const total = history.length;
    let mostInteracted = null;
    let maxCount = 0;
    for (const [cat, cnt] of Object.entries(counts)) {
      if (cnt > maxCount) { maxCount = cnt; mostInteracted = cat; }
    }

    // Recent sessions: get last 5 distinct mentor interactions (from chat_sessions if available)
    let recentMentors = [];
    if (supabase) {
      const { data: sessions } = await supabase
        .from('chat_sessions')
        .select('id, mentor_id, created_at, users!chat_sessions_mentor_id_fkey(name, category)')
        .eq('student_id', userId)
        .order('created_at', { ascending: false })
        .limit(5);
      if (sessions) {
        recentMentors = sessions.map(s => ({
          name: s.users ? s.users.name : 'Unknown',
          category: s.users ? s.users.category : '–',
          date: s.created_at
        }));
      }
    }

    res.json({ counts, total, mostInteracted, recentMentors });
  } catch (err) {
    console.error('User analytics error:', err);
    res.status(500).json({ error: 'Could not fetch analytics' });
  }
});

// GET /api/user/recommend  (student – smart mentor recommendations)
app.get('/api/user/recommend', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  try {
    // Find user's most interacted category
    let history = [];
    if (supabase) {
      const { data } = await supabase
        .from('chat_history')
        .select('category')
        .eq('user_id', userId);
      history = data || [];
    } else {
      history = _chatHistory.filter(c => c.user_id === userId);
    }

    const counts = {};
    history.forEach(h => { counts[h.category] = (counts[h.category] || 0) + 1; });
    const topCategory = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    if (!topCategory) return res.json({ mentors: [], reason: 'No interaction history yet' });

    // Get top-rated mentors in that category
    let mentors = [];
    if (supabase) {
      const { data } = await supabase
        .from('users')
        .select('id, name, title, category, rating, solved_count, experience, avatar_url, is_online')
        .eq('role', 'faculty')
        .eq('category', topCategory)
        .order('rating', { ascending: false })
        .limit(2);
      mentors = data || [];
    } else {
      mentors = _users
        .filter(u => u.role === 'faculty' && u.category === topCategory)
        .sort((a, b) => (b.rating || 4.5) - (a.rating || 4.5))
        .slice(0, 2);
    }

    res.json({ mentors, topCategory, reason: `Based on your ${topCategory} sessions` });
  } catch (err) {
    console.error('Recommend error:', err);
    res.status(500).json({ error: 'Could not fetch recommendations' });
  }
});

// POST /api/review (submit a review and update mentor rating)
app.post('/api/review', authenticateToken, async (req, res) => {
  const { mentor_id, rating, feedback, session_id } = req.body;
  if (!mentor_id || !rating) return res.status(400).json({ error: 'mentor_id and rating required' });
  const ratingVal = parseFloat(rating);
  if (isNaN(ratingVal) || ratingVal < 1 || ratingVal > 5)
    return res.status(400).json({ error: 'Rating must be 1–5' });

  try {
    if (supabase) {
      const { data: sessionRow } = session_id
        ? await supabase
            .from('chat_sessions')
            .select('id, student_id')
            .eq('id', session_id)
            .single()
        : { data: null };

      const { data: mentor } = await supabase
        .from('users')
        .select('category')
        .eq('id', mentor_id)
        .single();

      const feedbackRecord = {
        id: uuidv4(),
        session_id: session_id || null,
        mentor_id,
        student_id: sessionRow?.student_id || req.user.id,
        category: mentor?.category || null,
        rating: ratingVal,
        feedback: feedback || null,
        created_at: new Date().toISOString()
      };

      if (feedbackTableAvailable) {
        const { error: feedbackErr } = await supabase.from('feedback').insert([feedbackRecord]);
        if (feedbackErr) {
          if (isSchemaCacheError(feedbackErr)) {
            feedbackTableAvailable = false;
            console.warn('⚠️  Supabase feedback table is unavailable – storing review in memory fallback only. Run the feedback table SQL in server/supabase-schema.sql or server/migrations/2026-04-20-supabase-schema-align.sql.');
            _feedback.push(feedbackRecord);
          } else {
            throw feedbackErr;
          }
        }
      } else {
        _feedback.push(feedbackRecord);
      }

      const ratings = _feedback.filter((row) => row.mentor_id === mentor_id).map((row) => Number(row.rating || 0)).filter((value) => !Number.isNaN(value));
      const newRating = ratings.length
        ? Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10
        : ratingVal;
      await supabase
        .from('users')
        .update({ rating: newRating, review_count: ratings.length || 1 })
        .eq('id', mentor_id);
    } else {
      const mentor = _users.find(u => u.id === mentor_id);
      if (mentor) {
        const feedbackRecord = {
          id: uuidv4(),
          session_id: session_id || null,
          mentor_id,
          student_id: req.user.id,
          category: mentor.category || null,
          rating: ratingVal,
          feedback: feedback || null,
          created_at: new Date().toISOString()
        };
        _feedback.push(feedbackRecord);
        const ratings = _feedback.filter((row) => row.mentor_id === mentor_id).map((row) => Number(row.rating || 0));
        mentor.rating = Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10;
        mentor.review_count = ratings.length;
      }
    }
    res.json({ message: 'Review submitted', newRating: ratingVal });
  } catch (err) {
    console.error('Review error:', err);
    res.status(500).json({ error: 'Could not submit review' });
  }
});

// POST /api/ask  (protected)
app.post('/api/ask', authenticateToken, async (req, res) => {
  const { name, category, question } = req.body;

  if (!name || !category || !question)
    return res.status(400).json({ reply: 'Please provide all required fields: name, category, and question.' });

  let reply;
  try {
    if (requiresHumanIntervention(category, question)) {
      reply = `Hello ${name}, your question requires personalised guidance from a human expert. A mentor will be assigned and will respond within 24 hours. Please take care of yourself.`;
    } else {
      const aiReply = await getAIResponse(category, question);
      reply = `Hello ${name}, ${aiReply}`;
    }
  } catch (err) {
    console.error('/api/ask error executing AI fallback:', err);
    reply = `Hello ${name}, sorry – I am unable to provide guidance right now. A mentor will respond within 24 hours.`;
  }

  try {
    // Persist to Supabase (or in-memory fallback) unconditionally
    await saveChatMessage({
      userId: req.user.id,
      category,
      question,
      answer: reply,
      studentName: name,
      mentorId: req.body.mentorId || null
    });
    res.json({ reply });
  } catch (err) {
    console.error('Error saving chat message:', err);
    res.json({ reply });
  }
});

// GET /api/history  (protected)
app.get('/api/history', authenticateToken, async (req, res) => {
  try {
    const history = await getUserHistory(req.user.id);
    res.json({ history });
  } catch (err) {
    console.error('History fetch error:', err);
    res.status(500).json({ error: 'Could not fetch history' });
  }
});

// DELETE /api/history  (protected)
app.delete('/api/history', authenticateToken, async (req, res) => {
  try {
    await deleteUserHistory(req.user.id);
    res.json({ message: 'Chat history cleared' });
  } catch (err) {
    console.error('History delete error:', err);
    res.status(500).json({ error: 'Could not clear history' });
  }
});

// GET /health
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    supabase: !!supabase,
    inMemoryUsers: supabase ? 'N/A (Supabase)' : _users.length,
    inMemoryChats: supabase ? 'N/A (Supabase)' : _chatHistory.length
  });
});

// ─── Start Server + Socket.IO ─────────────────────────────────────────────────
const server = http.createServer(app);
server.maxHeaderSize = 64 * 1024;

// Attach Socket.IO for real-time delivery (keeps Supabase as primary storage)
const { Server: IOServer } = require('socket.io');
const io = new IOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Helper: authenticate socket handshake token (accepts Supabase access token or legacy JWT)
async function authenticateSocketToken(token) {
  if (!token) return null;
  if (supabase) {
    try {
      const { data: { user }, error } = await supabase.auth.getUser(token);
      if (!error && user) return { id: user.id, email: user.email, name: user.user_metadata?.name, role: user.user_metadata?.role || 'student' };
    } catch (e) {
      // fall through to JWT
    }
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded;
  } catch (e) {
    return null;
  }
}

// Emit helper to send message object to a room
function emitMessageToRoom(chatId, msgObj) {
  io.to(`chat:${chatId}`).emit('message', msgObj);
}

// Create/insert message, update session metadata, notifications and broadcast
async function saveAndBroadcastMessage({ chat_id, sender, message }) {
  const newMessage = {
    id: uuidv4(),
    chat_id,
    sender_id: sender.id,
    sender_type: (sender.role === 'faculty' || sender.role === 'mentor') ? 'mentor' : 'user',
    message,
    timestamp: new Date().toISOString()
  };

  if (supabase) {
    // Insert into messages table (with backward compatibility)
    let insertResult = await supabase.from('messages').insert([newMessage]);
    if (insertResult.error && /sender_type/i.test(insertResult.error.message || '')) {
      const legacyMsg = { id: newMessage.id, chat_id: newMessage.chat_id, sender_id: newMessage.sender_id, message: newMessage.message, timestamp: newMessage.timestamp };
      insertResult = await supabase.from('messages').insert([legacyMsg]);
    }
    if (insertResult.error) throw insertResult.error;

    // Update chat_sessions metadata
    await supabase.from('chat_sessions').update({ last_message: message, last_message_at: newMessage.timestamp }).eq('id', chat_id);

    // Create notification for recipient
    const { data: sessionData } = await supabase.from('chat_sessions').select('student_id, mentor_id').eq('id', chat_id).single();
    if (sessionData) {
      const recipientId = (sender.id === sessionData.student_id) ? sessionData.mentor_id : sessionData.student_id;
      if (recipientId) {
        await supabase.from('notifications').insert([{ recipient_id: recipientId, text: `New message from ${sender.name || sender.username || 'Someone'}`, type: 'message', chat_id }]);
      }
    }
  }

  // Broadcast to room
  emitMessageToRoom(chat_id, { ...newMessage, sender });

  return { ...newMessage };
}

// Socket.IO connection handler
io.on('connection', (socket) => {
  console.log(`[Socket] New connection: ${socket.id}`);

  // Expect client to send token via query or will pass token via 'auth' event
  socket.on('authenticate', async ({ token }) => {
    console.log(`[Socket] Auth attempt from ${socket.id}`);
    const user = await authenticateSocketToken(token || socket.handshake.query?.token);
    if (!user) {
      console.warn(`[Socket] Auth failed for ${socket.id}`);
      return socket.emit('unauthorized');
    }
    socket.user = user;
    console.log(`[Socket] Auth successful: ${user.id} (${user.role})`);
    socket.emit('authenticated', { id: user.id });
  });

  // Join a chat room (chat_id or conversation id). Rooms are namespaced as `chat:{chat_id}`
  socket.on('join', async ({ chat_id, token }) => {
    console.log(`[Socket] Join attempt: ${socket.id} -> ${chat_id}`);
    if (!socket.user) {
      console.log(`[Socket] Join failed - user not authenticated, attempting auth...`);
      const user = await authenticateSocketToken(token || socket.handshake.query?.token);
      if (!user) return socket.emit('unauthorized');
      socket.user = user;
    }
    socket.join(`chat:${chat_id}`);
    console.log(`[Socket] ${socket.user.id} joined room chat:${chat_id}`);
    socket.emit('joined', { chat_id });
  });

  socket.on('leave', ({ chat_id }) => {
    console.log(`[Socket] Leave room: chat:${chat_id}`);
    socket.leave(`chat:${chat_id}`);
  });

  // send_message -> persist in Supabase, then emit to room
  socket.on('send_message', async (payload) => {
    try {
      const { chat_id, message } = payload;
      if (!socket.user) return socket.emit('unauthorized');
      if (!chat_id || !message) return socket.emit('error', { message: 'chat_id and message required' });

      const saved = await saveAndBroadcastMessage({ chat_id, sender: socket.user, message });
      console.log(`[Socket] Message sent: ${saved.id} -> ${chat_id}`);
      // Acknowledge sender with saved message id
      socket.emit('sent', { id: saved.id, chat_id });
    } catch (err) {
      console.error('socket send_message error:', err.message || err);
      socket.emit('error', { message: 'Could not send message' });
    }
  });

  socket.on('disconnect', () => {
    console.log(`[Socket] Disconnected: ${socket.id}`);
  });

  socket.on('error', (err) => {
    console.error(`[Socket] Error on ${socket.id}:`, err);
  });
});

server.listen(PORT, async () => {
  console.log(`\n🚀 Virtual Mentor server running at http://localhost:${PORT}`);
  if (!process.env.GEMINI_API_KEY) console.warn('   ⚠️  Set GEMINI_API_KEY in .env for AI responses.');
  if (!supabase) console.warn('   ⚠️  Set SUPABASE_URL + SUPABASE_SERVICE_KEY in .env for persistent storage.');
  await runMigrations();
  console.log();
});

module.exports = app;
