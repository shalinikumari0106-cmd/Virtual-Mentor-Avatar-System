/**
 * seed.js – Seed the Virtual Mentor Avatar System database
 *
 * Creates sample users for ALL roles:
 *   • 3 Students
 *   • 4 Faculty (one per category: Academics, Career, Financial, POSH)
 *   • 1 Admin-level faculty (all categories)
 *
 * Also seeds chat_history with realistic sample Q&A per category.
 *
 * Usage:
 *   node seed.js            # seed the database
 *   node seed.js --clean    # delete all seeded data first, then re-seed
 *
 * All seeded users share the password: password123
 */

require('dotenv').config();
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { createClient } = require('@supabase/supabase-js');

// ─── Config ──────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

const supabaseConfigured =
  SUPABASE_URL &&
  SUPABASE_SERVICE_KEY &&
  SUPABASE_URL !== 'your-supabase-project-url-here' &&
  SUPABASE_SERVICE_KEY !== 'your-supabase-service-role-key-here';

if (!supabaseConfigured) {
  console.error('❌ Supabase is not configured in .env – cannot seed database.');
  console.error('   Set SUPABASE_URL and SUPABASE_SERVICE_KEY first.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// ─── Shared password for all seed users ──────────────────────────────────────
const SEED_PASSWORD = 'password123';

// ─── Category avatar mapping for seeded faculty ──────────────────────────────
const CATEGORY_AVATARS = {
  Academics: '/images/professor.png',
  Career: '/images/psychatrist.png',
  Financial: '/images/finance.png',
  POSH: '/images/posh.png',
};

function getSeedAvatar(user) {
  if (user.role === 'faculty' && user.category && CATEGORY_AVATARS[user.category]) {
    return CATEGORY_AVATARS[user.category];
  }
  return '/images/professor.png';
}

// ─── Seed Users ──────────────────────────────────────────────────────────────
const seedUsers = [
  // ── Students ──
  {
    id: uuidv4(),
    name: 'Aarav Sharma',
    username: 'aarav.student',
    email: 'aarav.sharma@students.edu',
    role: 'student',
    category: null,
  },
  {
    id: uuidv4(),
    name: 'Priya Patel',
    username: 'priya.student',
    email: 'priya.patel@students.edu',
    role: 'student',
    category: null,
  },
  {
    id: uuidv4(),
    name: 'Rohan Mehta',
    username: 'rohan.student',
    email: 'rohan.mehta@students.edu',
    role: 'student',
    category: null,
  },

  // ── Faculty ──
  {
    id: uuidv4(),
    name: 'Dr. Ananya Iyer',
    username: 'ananya.faculty',
    email: 'ananya.iyer@faculty.edu',
    role: 'faculty',
    category: 'Academics',
    avatar_url: '/images/professor.png',
  },
  {
    id: uuidv4(),
    name: 'Prof. Vikram Singh',
    username: 'vikram.faculty',
    email: 'vikram.singh@faculty.edu',
    role: 'faculty',
    category: 'Career',
    avatar_url: '/images/psychatrist.png',
  },
  {
    id: uuidv4(),
    name: 'Dr. Neha Gupta',
    username: 'neha.faculty',
    email: 'neha.gupta@faculty.edu',
    role: 'faculty',
    category: 'Financial',
    avatar_url: '/images/finance.png',
  },
  {
    id: uuidv4(),
    name: 'Prof. Kavita Reddy',
    username: 'kavita.faculty',
    email: 'kavita.reddy@faculty.edu',
    role: 'faculty',
    category: 'POSH',
    avatar_url: '/images/posh.png',
  },
];

// ─── Seed Chat History (keyed by student index → category) ───────────────────
function buildChatHistory(users) {
  const students = users.filter((u) => u.role === 'student');

  const conversations = [
    // ── Academics ──
    {
      studentIdx: 0,
      category: 'Academics',
      entries: [
        {
          question: 'How should I prepare for my Data Structures exam next week?',
          answer:
            'Hello Aarav Sharma, great question! Start with a solid review of core data structures — arrays, linked lists, stacks, queues, trees, and graphs. Practice implementing each from scratch. Use spaced repetition: review today, then again in 2 days, then 5 days. Focus on understanding time & space complexity (Big-O). Try solving 3-5 problems per topic on LeetCode or GeeksforGeeks. Finally, do a timed mock test 2 days before the exam.',
        },
        {
          question: 'What electives would you recommend for a CS student in 3rd year?',
          answer:
            'Hello Aarav Sharma, for a 3rd-year CS student, I\'d recommend: (1) Machine Learning — high demand in industry and research, (2) Cloud Computing — essential for modern software development, (3) Cybersecurity — increasingly critical field, (4) Database Management Systems (advanced) — strengthens core skills. Choose based on your career goals: ML/AI for research or data roles, Cloud for backend/DevOps, or Security for specialized roles.',
        },
      ],
    },
    {
      studentIdx: 1,
      category: 'Academics',
      entries: [
        {
          question: 'I am struggling with calculus. How can I improve my understanding?',
          answer:
            'Hello Priya Patel, calculus can be tricky but here\'s a structured approach: (1) Master the basics — limits and continuity come before derivatives, (2) Watch visual explanations on 3Blue1Brown\'s "Essence of Calculus" series, (3) Practice problems daily — start easy, build to harder ones, (4) Form a study group to discuss concepts, (5) Visit your professor\'s office hours with specific questions. Consistent practice is the key!',
        },
      ],
    },

    // ── Career ──
    {
      studentIdx: 0,
      category: 'Career',
      entries: [
        {
          question: 'How do I prepare for software engineering interviews at top companies?',
          answer:
            'Hello Aarav Sharma, here\'s a roadmap: (1) Master DSA — cover arrays, strings, trees, graphs, dynamic programming. Solve 150+ problems on LeetCode, (2) System Design — study "Designing Data-Intensive Applications" and practice on excalidraw, (3) Behavioral prep — use the STAR method for 10-15 common questions, (4) Mock interviews — use Pramp or Interviewing.io for practice, (5) Build 2-3 strong projects to showcase. Start 3-4 months before your target interview dates.',
        },
      ],
    },
    {
      studentIdx: 1,
      category: 'Career',
      entries: [
        {
          question: 'Should I pursue an MBA after my engineering degree?',
          answer:
            'Hello Priya Patel, it depends on your career goals: (1) If you want to move into management, consulting, or product management — MBA can be very valuable, (2) If you want to stay in deep tech/engineering — consider a Master\'s in CS instead, (3) Work experience matters — most top MBA programs prefer 2-5 years of work experience. My recommendation: work for 2-3 years first, gain clarity on your career direction, then decide. An MBA is a big investment — make sure it aligns with your goals.',
        },
      ],
    },
    {
      studentIdx: 2,
      category: 'Career',
      entries: [
        {
          question: 'How important is an internship, and how should I find one?',
          answer:
            'Hello Rohan Mehta, internships are extremely important — they provide real-world experience and often convert to full-time offers. Here\'s how to find one: (1) Start early — begin applying 3-4 months before the internship period, (2) Use job portals — LinkedIn, Internshala, AngelList, and company career pages, (3) Leverage your college\'s placement cell, (4) Network — attend hackathons, meetups, and reach out to alumni, (5) Tailor your resume for each application. Even a small startup internship is valuable for building your skills.',
        },
      ],
    },

    // ── Financial ──
    {
      studentIdx: 1,
      category: 'Financial',
      entries: [
        {
          question: 'How can I manage my finances as a college student with a part-time job?',
          answer:
            'Hello Priya Patel, financial management as a student is a great skill to build early! Here\'s a plan: (1) Track all expenses for one month using an app like Walnut or Money Manager, (2) Follow the 50/30/20 rule — 50% needs (rent, food, transport), 30% wants (entertainment, dining), 20% savings, (3) Open a savings account with auto-transfer, (4) Avoid unnecessary subscriptions, (5) Build an emergency fund of ₹10,000-20,000. Even small savings add up significantly over time!',
        },
      ],
    },
    {
      studentIdx: 2,
      category: 'Financial',
      entries: [
        {
          question: 'Are there scholarships available for engineering students in India?',
          answer:
            'Hello Rohan Mehta, absolutely! Here are some popular scholarships: (1) AICTE Pragati Scholarship — for girl students in technical courses, (2) Central Sector Scholarship for College Students — merit-based, (3) INSPIRE Scholarship — for science students, (4) State-level scholarships — check your state government\'s education portal, (5) Private scholarships — from Tata, Reliance, Amazon, Google. Apply early and keep your documents ready. Your college\'s scholarship cell can help with applications too.',
        },
        {
          question: 'Should I take an education loan or work part-time to fund my studies?',
          answer:
            'Hello Rohan Mehta, both have pros and cons: Education loans offer tax benefits under Section 80E, and many banks offer student-friendly rates (8-12% p.a.). Part-time work gives you income + experience but may affect academics. My recommendation: (1) Apply for scholarships first, (2) If needed, take a moderate education loan — it builds credit history, (3) Supplement with part-time/freelance work during summer breaks. Don\'t stretch yourself thin during the semester.',
        },
      ],
    },

    // ── POSH ──
    {
      studentIdx: 0,
      category: 'POSH',
      entries: [
        {
          question: 'What are the guidelines for maintaining professional boundaries in a college lab environment?',
          answer:
            'Hello Aarav Sharma, maintaining professional boundaries is crucial. Guidelines include: (1) Address colleagues and professors by their preferred titles, (2) Keep physical space respectful — don\'t invade personal space, (3) Avoid personal comments about appearance — keep conversations academic and professional, (4) Share equipment and resources fairly, (5) If uncomfortable, communicate boundaries clearly and politely, (6) Document any repeated boundary violations and report to the department head or ICC (Internal Complaints Committee). Your college should have a POSH policy — familiarize yourself with it.',
        },
      ],
    },
    {
      studentIdx: 1,
      category: 'POSH',
      entries: [
        {
          question: 'How does the Internal Complaints Committee (ICC) work in colleges?',
          answer:
            'Hello Priya Patel, the ICC is mandated under the Sexual Harassment of Women at Workplace Act, 2013 (extended to educational institutions via UGC guidelines). Here\'s how it works: (1) Composition — presiding officer (senior woman), 2+ members committed to women\'s causes, 1 external member from an NGO, (2) Filing a complaint — submit in writing within 3 months of the incident (extendable to 6 months), (3) Process — ICC conducts an inquiry within 90 days, both parties are heard, (4) Outcomes — can recommend action against the respondent, including suspension or expulsion, (5) Confidentiality — the identity of the complainant is protected. You can reach out to your college\'s ICC or the Women\'s Development Cell for assistance.',
        },
      ],
    },
  ];

  const chatRecords = [];
  for (const conv of conversations) {
    const student = students[conv.studentIdx];
    if (!student) continue;

    for (let i = 0; i < conv.entries.length; i++) {
      const entry = conv.entries[i];
      // Stagger timestamps — each entry is 1 hour apart, conversations are days apart
      const baseDate = new Date('2026-03-25T09:00:00+05:30');
      baseDate.setDate(baseDate.getDate() + conv.studentIdx);
      baseDate.setHours(baseDate.getHours() + i * 2);

      chatRecords.push({
        id: uuidv4(),
        user_id: student.id,
        student_name: student.name,
        category: conv.category,
        question: entry.question,
        answer: entry.answer,
        timestamp: baseDate.toISOString(),
        faculty_edited_by: null,
        faculty_edited_at: null,
      });
    }
  }

  // Add a couple of faculty-edited entries
  if (chatRecords.length >= 2) {
    const faculty = users.find((u) => u.role === 'faculty' && u.category === chatRecords[0].category);
    if (faculty) {
      chatRecords[0].faculty_edited_by = faculty.username;
      chatRecords[0].faculty_edited_at = new Date('2026-03-26T14:30:00+05:30').toISOString();
      chatRecords[0].answer +=
        '\n\n[Faculty Note by ' +
        faculty.name +
        ']: I also recommend reviewing the previous year\'s question papers — they follow a predictable pattern for DSA exams.';
    }
  }

  return chatRecords;
}

// ─── Main ────────────────────────────────────────────────────────────────────
async function main() {
  const clean = process.argv.includes('--clean');

  console.log('');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  🌱 Virtual Mentor Avatar System — Database Seeder');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');

  // ── Health Check ──
  console.log('🔍 Checking Supabase connection...');
  const { error: healthErr } = await supabase.from('users').select('id').limit(1);
  if (healthErr && (healthErr.code === 'PGRST116' || healthErr.message?.includes('does not exist'))) {
    console.error('❌ The "users" table does not exist. Please run supabase-schema.sql first.');
    process.exit(1);
  }
  console.log('✅ Supabase connection verified\n');

  // ── Clean (optional) ──
  if (clean) {
    console.log('🧹 Cleaning existing seed data...');

    const seedEmails = seedUsers.map((u) => u.email);

    // Get IDs of seed users to delete their chat history
    const { data: existingUsers } = await supabase
      .from('users')
      .select('id, email')
      .in('email', seedEmails);

    if (existingUsers && existingUsers.length > 0) {
      const userIds = existingUsers.map((u) => u.id);

      // Delete chat history for seed users
      const { error: chatDelErr } = await supabase
        .from('chat_history')
        .delete()
        .in('user_id', userIds);

      if (chatDelErr) {
        console.warn('   ⚠️  Could not delete chat history:', chatDelErr.message);
      } else {
        console.log(`   ✅ Deleted chat history for ${userIds.length} seed users`);
      }

      // Delete seed users
      const { error: userDelErr } = await supabase
        .from('users')
        .delete()
        .in('email', seedEmails);

      if (userDelErr) {
        console.warn('   ⚠️  Could not delete seed users:', userDelErr.message);
      } else {
        console.log(`   ✅ Deleted ${existingUsers.length} seed users`);
      }
    } else {
      console.log('   ℹ️  No existing seed users found to clean.');
    }
    console.log('');
  }

  // ── Hash password ──
  console.log(`🔐 Hashing password for all seed users (password: ${SEED_PASSWORD})...`);
  const hashedPassword = await bcrypt.hash(SEED_PASSWORD, 10);

  // ── Insert Users ──
  console.log('👤 Inserting seed users...\n');

  const usersToInsert = seedUsers.map((u) => ({
    ...u,
    avatar_url: u.avatar_url || getSeedAvatar(u),
    password: hashedPassword,
    created_at: new Date().toISOString(),
  }));

  let insertedCount = 0;
  let skippedCount = 0;

  for (const user of usersToInsert) {
    // Check if user already exists
    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('email', user.email)
      .single();

    if (existing) {
      console.log(`   ⏭️  ${user.name} (${user.email}) — already exists, skipping`);

      // Keep existing seeded users aligned with current seed avatar/category mapping.
      const { error: updateErr } = await supabase
        .from('users')
        .update({
          category: user.category,
          avatar_url: user.avatar_url || getSeedAvatar(user),
        })
        .eq('id', existing.id);

      if (updateErr) {
        console.warn(`   ⚠️  Could not refresh seed profile for ${user.email}: ${updateErr.message}`);
      }

      // Update the ID to match existing so chat history FK works
      user.id = existing.id;
      const idx = seedUsers.findIndex((u) => u.email === user.email);
      if (idx !== -1) seedUsers[idx].id = existing.id;
      skippedCount++;
      continue;
    }

    const { error } = await supabase.from('users').insert([user]);
    if (error) {
      console.error(`   ❌ Failed to insert ${user.name}: ${error.message}`);
    } else {
      const roleLabel = user.role === 'faculty' ? `faculty / ${user.category}` : 'student';
      console.log(`   ✅ ${user.name} — ${user.email} [${roleLabel}]`);
      insertedCount++;
    }
  }

  console.log(`\n   📊 Users: ${insertedCount} inserted, ${skippedCount} skipped\n`);

  // ── Insert Chat History ──
  console.log('💬 Inserting seed chat history...\n');

  const chatRecords = buildChatHistory(usersToInsert);
  let chatInserted = 0;

  for (const record of chatRecords) {
    const { error } = await supabase.from('chat_history').insert([record]);
    if (error) {
      console.error(`   ❌ Failed to insert chat: ${error.message}`);
    } else {
      const preview = record.question.substring(0, 60) + (record.question.length > 60 ? '...' : '');
      console.log(`   ✅ [${record.category}] ${record.student_name}: "${preview}"`);
      chatInserted++;
    }
  }

  console.log(`\n   📊 Chat messages: ${chatInserted} inserted\n`);

  // ── Summary ──
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  ✅ Seeding Complete!');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');
  console.log('  📋 Seeded Accounts (all use password: password123)');
  console.log('  ─────────────────────────────────────────────────────────');
  console.log('');
  console.log('  🎓 STUDENTS:');
  for (const u of usersToInsert.filter((u) => u.role === 'student')) {
    console.log(`     • ${u.name}`);
    console.log(`       Email: ${u.email}`);
    console.log(`       Username: ${u.username}`);
    console.log('');
  }
  console.log('  🏫 FACULTY:');
  for (const u of usersToInsert.filter((u) => u.role === 'faculty')) {
    console.log(`     • ${u.name} [${u.category}]`);
    console.log(`       Email: ${u.email}`);
    console.log(`       Username: ${u.username}`);
    console.log('');
  }
  console.log('  💬 Chat History: ' + chatInserted + ' sample conversations seeded');
  console.log('');
  console.log('  🚀 Start the server: npm start');
  console.log('     Then log in with any of the accounts above.');
  console.log('');
}

main().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
