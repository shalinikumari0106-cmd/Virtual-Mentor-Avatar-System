console.log('--- app.js: Loading ---');
try {
  initApp_Script();
} catch (e) {
  console.error('--- app.js: Initial load error ---', e);
}

function initApp_Script() {
  console.log('--- app.js: Initializing logic ---');
let selectedMentor = null;
let authToken = localStorage.getItem('authToken') || null;
let authUser = JSON.parse(localStorage.getItem('authUser') || 'null');
let selectedRole = 'student';
let currentSessionId = null;
let selectedMentorData = null;
let currentChatResolved = false;
let currentChatLockReason = null;
let pastConversations = [];
const API_BASE = (window.location.protocol === 'file:') ? 'http://localhost:3000' : '';
const DEFAULT_AVATAR = '/images/professor.png';
const COMPLETED_CHAT_STORAGE_KEY = 'studentCompletedChatSessionIds';
const REOPEN_WINDOW_MS = 5 * 60 * 1000;

function loadCompletedChatSessionIds() {
  try {
    const stored = JSON.parse(localStorage.getItem(COMPLETED_CHAT_STORAGE_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter(Boolean) : [];
  } catch (err) {
    return [];
  }
}

function saveCompletedChatSessionIds(ids) {
  localStorage.setItem(COMPLETED_CHAT_STORAGE_KEY, JSON.stringify(Array.from(new Set(ids.filter(Boolean)))));
}

let completedChatSessionIds = new Set(loadCompletedChatSessionIds());

function markSessionCompleted(sessionId) {
  if (!sessionId) return;
  completedChatSessionIds.add(sessionId);
  saveCompletedChatSessionIds([...completedChatSessionIds]);
}

function removeSessionCompleted(sessionId) {
  if (!sessionId) return;
  completedChatSessionIds.delete(sessionId);
  saveCompletedChatSessionIds([...completedChatSessionIds]);
}

function isSessionCompleted(session) {
  return !!(session && (session.is_resolved || completedChatSessionIds.has(session.id)));
}

function isValidAuthToken(token) {
  return typeof token === 'string' && token.length > 0 && token.length < 4096 && token.split('.').length === 3;
}

if (!isValidAuthToken(authToken)) {
  localStorage.removeItem('authToken');
  localStorage.removeItem('authUser');
  authToken = null;
  authUser = null;
}

// ─── Supabase Initialization ──────────────────────────────────────────────────
const VITE_SUPABASE_URL = 'https://xvmzkoluxripmmtjjtka.supabase.co';
const VITE_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh2bXprb2x1eHJpcG1tdGpqdGthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI0NjE5MTIsImV4cCI6MjA4ODAzNzkxMn0.Qyy0yXjN-6pB4C8Q7NhxpQlSlpWn7Bq7gL1ZR7H3hDI';
const supabase = window.supabase ? window.supabase.createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) : null;

// ─── Toast Notification System ────────────────────────────────────────────────
const toastIcons = {
  error:   '\u274C',
  success: '\u2705',
  info:    '\u2139\uFE0F',
  warning: '\u26A0\uFE0F'
};

function showToast(message, type = 'info', duration = 4000) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${toastIcons[type] || toastIcons.info}</span>
    <span class="toast-message">${message}</span>
    <button class="toast-close" onclick="this.parentElement.classList.add('removing'); setTimeout(() => this.parentElement.remove(), 300)">\u00D7</button>
    <div class="toast-progress"></div>
  `;
  toast.querySelector('.toast-progress').style.animationDuration = duration + 'ms';

  container.appendChild(toast);

  // Auto-dismiss
  const timer = setTimeout(() => {
    if (toast.parentElement) {
      toast.classList.add('removing');
      setTimeout(() => toast.remove(), 300);
    }
  }, duration);

  // Pause on hover
  toast.addEventListener('mouseenter', () => {
    toast.querySelector('.toast-progress').style.animationPlayState = 'paused';
    clearTimeout(timer);
  });
  toast.addEventListener('mouseleave', () => {
    toast.querySelector('.toast-progress').style.animationPlayState = 'running';
    setTimeout(() => {
      if (toast.parentElement) {
        toast.classList.add('removing');
        setTimeout(() => toast.remove(), 300);
      }
    }, 2000);
  });
}

// ─── Utility helpers ──────────────────────────────────────────────────────────

function setButtonLoading(btnId, loading, label) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.disabled = loading;
  btn.textContent = loading ? 'Please wait\u2026' : label;
}

function setDisplay(id, displayValue) {
  const el = document.getElementById(id);
  if (el) el.style.display = displayValue;
}

function normalizeAvatarUrl(url) {
  if (typeof url !== 'string') return DEFAULT_AVATAR;
  const clean = url.trim();
  return clean || DEFAULT_AVATAR;
}

function applyAvatarToCircle(element, avatarUrl, fallbackInitial) {
  if (!element) return;
  const src = normalizeAvatarUrl(avatarUrl);
  const initial = (fallbackInitial || 'U').toString().charAt(0).toUpperCase();
  element.textContent = initial;
  element.style.background = 'linear-gradient(135deg, #007AFF, #5856D6)';
  element.innerHTML = `<img src="${src}" alt="User avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;" onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}';">`;
  element.style.background = 'transparent';
}

async function fetchCurrentUserProfile(token, fallbackUser) {
  const fallback = {
    id: fallbackUser?.id || '',
    email: fallbackUser?.email || '',
    name: fallbackUser?.name || '',
    username: fallbackUser?.username || '',
    role: fallbackUser?.role || 'student',
    category: fallbackUser?.category || null,
    avatar_url: normalizeAvatarUrl(fallbackUser?.avatar_url || DEFAULT_AVATAR),
    course_interest: fallbackUser?.course_interest || null
  };

  if (!token) {
    console.log('User Data:', fallback);
    return fallback;
  }

  try {
    const res = await fetch(API_BASE + '/api/profile', {
      headers: { 'Authorization': 'Bearer ' + token }
    });

    if (!res.ok) {
      console.log('User Data:', fallback);
      return fallback;
    }

    const data = await res.json();
    const user = data && data.user ? data.user : {};
    const merged = {
      ...fallback,
      ...user,
      avatar_url: normalizeAvatarUrl((user && user.avatar_url) || fallback.avatar_url || DEFAULT_AVATAR)
    };

    console.log("User Data:", merged);
    return merged;
  } catch (err) {
    console.warn('Profile fetch failed:', err);
    console.log('User Data:', fallback);
    return fallback;
  }
}

// ─── Role selector helpers & Stepper logic ──────────────────────────────────────

let currentStep = 1;
const facultyTotalSteps = 4;
const studentTotalSteps = 3;
let selectedStudentAvatar = DEFAULT_AVATAR;

function getActiveTotalSteps() {
  return selectedRole === 'faculty' ? facultyTotalSteps : studentTotalSteps;
}

function updateStudentConfirmPreview() {
  const name = (document.getElementById('registerName')?.value || '').trim();
  const email = (document.getElementById('registerEmail')?.value || '').trim();
  const course = (document.getElementById('studentCourseInterest')?.value || '').trim();
  const summary = document.getElementById('studentConfirmSummary');
  if (!summary) return;
  summary.innerHTML = [
    `<p><strong>Name:</strong> ${name || 'Not provided'}</p>`,
    `<p><strong>Email:</strong> ${email || 'Not provided'}</p>`,
    `<p><strong>Course / Interest:</strong> ${course || 'Not provided'}</p>`
  ].join('');
}

function showStep(step) {
  currentStep = step;
  const backBtn = document.getElementById('backStepBtn');
  const nextBtn = document.getElementById('nextStepBtn');
  const regBtn = document.getElementById('registerBtn');
  const facultyStepper = document.getElementById('facultyStepper');
  const studentStepper = document.getElementById('studentStepper');
  const usernameGroup = document.getElementById('registerUsernameGroup');
  const usernameInput = document.getElementById('registerUsername');
  const facultyGroup = document.getElementById('facultyCategoryGroup');

  document.querySelectorAll('.form-step').forEach(el => {
    el.style.display = 'none';
  });

  if (selectedRole === 'faculty') {
    if (facultyStepper) facultyStepper.style.display = 'flex';
    if (studentStepper) studentStepper.style.display = 'none';
    if (usernameGroup) usernameGroup.style.display = 'block';
    if (facultyGroup) facultyGroup.style.display = 'block';
    if (usernameInput) usernameInput.required = true;

    const targetStep = document.getElementById(`regStep${step}`);
    if (targetStep) targetStep.style.display = 'flex';

    for (let i = 1; i <= facultyTotalSteps; i++) {
      const dot = document.getElementById(`dot${i}`);
      if (dot) dot.classList.toggle('active', i === step);
    }

    if (backBtn) backBtn.style.display = step > 1 ? 'block' : 'none';
    if (nextBtn) nextBtn.style.display = step < facultyTotalSteps ? 'block' : 'none';
    if (regBtn) regBtn.style.display = step === facultyTotalSteps ? 'block' : 'none';
    return;
  }

  if (facultyStepper) facultyStepper.style.display = 'none';
  if (studentStepper) studentStepper.style.display = 'flex';
  if (usernameGroup) usernameGroup.style.display = 'none';
  if (facultyGroup) facultyGroup.style.display = 'none';
  if (usernameInput) {
    usernameInput.required = false;
    usernameInput.value = '';
  }

  if (step === 1) {
    const s1 = document.getElementById('regStep1');
    if (s1) s1.style.display = 'flex';
  } else if (step === 2) {
    const s2 = document.getElementById('studentRegStep2');
    if (s2) s2.style.display = 'flex';
  } else {
    const s3 = document.getElementById('studentRegStep3');
    if (s3) s3.style.display = 'flex';
    updateStudentConfirmPreview();
  }

  for (let i = 1; i <= studentTotalSteps; i++) {
    const dot = document.getElementById(`sdot${i}`);
    if (dot) dot.classList.toggle('active', i === step);
  }

  if (backBtn) backBtn.style.display = step > 1 ? 'block' : 'none';
  if (nextBtn) nextBtn.style.display = step < studentTotalSteps ? 'block' : 'none';
  if (regBtn) regBtn.style.display = step === studentTotalSteps ? 'block' : 'none';
}

function setRole(role) {
  selectedRole = role;
  document.getElementById('roleStudent').classList.toggle('active', role === 'student');
  document.getElementById('roleFaculty').classList.toggle('active', role === 'faculty');
  document.getElementById('roleHint').innerHTML =
    `Logging in as <strong>${role === 'student' ? 'Student \uD83C\uDF93' : 'Faculty \uD83D\uDC68\u200D\uD83C\uDFEB'}</strong>`;
  if (role === 'student') {
    const avatarPreview = document.getElementById('studentAvatarPreview');
    if (avatarPreview) avatarPreview.src = selectedStudentAvatar;
  }

  currentStep = 1;
  showStep(1);
}

// ─── Message helpers ──────────────────────────────────────────────────────────

function addSystemMessage(text) {
  const cc = document.getElementById('chatContainer');
  const div = document.createElement('div');
  div.className = 'message system';
  div.textContent = text;
  cc.appendChild(div);
  cc.scrollTop = cc.scrollHeight;
}

function getCurrentStudentAvatar() {
  return normalizeAvatarUrl((authUser && authUser.avatar_url) || selectedStudentAvatar || DEFAULT_AVATAR);
}

function getCurrentMentorAvatar() {
  if (selectedMentorData && selectedMentorData.avatar) return selectedMentorData.avatar;
  const chatAvatar = document.getElementById('chatAvatarImg');
  return chatAvatar && chatAvatar.src ? chatAvatar.src : '/images/professor.png';
}

function appendChatBubble(text, kind, msgId, allowHtml, avatarUrl) {
  const cc = document.getElementById('chatContainer');
  const row = document.createElement('div');
  row.className = `chat-row ${kind}`;
  if (msgId) row.id = msgId;

  const avatar = document.createElement('img');
  avatar.className = 'chat-msg-avatar';
  avatar.alt = kind === 'user' ? 'Student avatar' : 'Mentor avatar';
  avatar.src = avatarUrl || (kind === 'user' ? getCurrentStudentAvatar() : getCurrentMentorAvatar());

  const bubble = document.createElement('div');
  bubble.className = `message ${kind}`;
  if (allowHtml) bubble.innerHTML = text;
  else bubble.textContent = text;

  if (kind === 'user') {
    row.appendChild(bubble);
    row.appendChild(avatar);
  } else {
    row.appendChild(avatar);
    row.appendChild(bubble);
  }

  cc.appendChild(row);
  cc.scrollTop = cc.scrollHeight;
}

function addUserMessage(text, msgId, avatarUrl) {
  appendChatBubble(text, 'user', msgId, false, avatarUrl);
}
function addMentorMessage(text, msgId, avatarUrl) {
  appendChatBubble(text.replace(/\n/g, '<br>'), 'mentor', msgId, true, avatarUrl);
}
function addTypingIndicator() {
  const cc = document.getElementById('chatContainer');
  const div = document.createElement('div');
  div.className = 'message mentor typing-indicator';
  div.id = 'typingIndicator';
  div.innerHTML = '<span></span><span></span><span></span>';
  cc.appendChild(div);
  cc.scrollTop = cc.scrollHeight;
}
function removeTypingIndicator() {
  const el = document.getElementById('typingIndicator');
  if (el) el.remove();
}

// ─── Helper: Get User Display Info ──────────────────────────────────────────
function getUserDisplayInfo(user) {
  if (!user) return { name: 'Student', initial: 'S' };
  const name = user.name || user.username || (user.email ? user.email.split('@')[0] : 'Student');
  const initial = name.charAt(0).toUpperCase();
  return { name, initial };
}

// ─── Auth redirect helper ─────────────────────────────────────────────────────

function redirectAfterAuth() {
  const role = authUser && authUser.role ? authUser.role : selectedRole;
  if (role === 'faculty') {
    window.location.href = 'faculty.html';
  } else {
    updateStatus(true);
    document.getElementById('authPage').style.display = 'none';
    document.getElementById('mentorSelection').style.display = 'block';
    
    // Show and initialize Student Navbar
    const studentNavbar = document.getElementById('studentNavbar');
    if (studentNavbar) {
      studentNavbar.style.display = 'flex';
      const wrapperFixed = document.getElementById('profileWrapperFixed');
      if (wrapperFixed) wrapperFixed.style.display = 'block';

      const { name, initial } = getUserDisplayInfo(authUser);
      const avatar = document.getElementById('navProfileAvatar');
      if (avatar) applyAvatarToCircle(avatar, authUser && authUser.avatar_url, initial);
    }
    
    setTimeout(fetchRecommendations, 1000);
    setTimeout(fetchPastConversations, 1200);
  }
}

async function updateStatus(isOnline) {
  if (!authToken) return;
  try {
    await fetch(API_BASE + '/api/status', {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}` 
      },
      body: JSON.stringify({ is_online: isOnline })
    });
  } catch (err) { console.error('Status sync error:', err); }
}

// ─── Idle Timer & End Chat ────────────────────────────────────────────────────
const IDLE_TIMEOUT_MS = 2 * 60 * 1000;
let idleTimer = null;

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  hideIdlePrompt();
  if (document.getElementById('chatPage').style.display === 'block') {
    idleTimer = setTimeout(showIdlePrompt, IDLE_TIMEOUT_MS);
  }
}

function stopIdleTimer() {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  hideIdlePrompt();
}

function showIdlePrompt() {
  const el = document.getElementById('idlePrompt');
  if (el) el.style.display = 'block';
}

function hideIdlePrompt() {
  const el = document.getElementById('idlePrompt');
  if (el) el.style.display = 'none';
}

function endChat() {
  if (currentSessionId) {
    markSessionCompleted(currentSessionId);
  }
  setStudentChatLockState(true, 'ended');
  stopChatPolling();
  stopIdleTimer();
  document.getElementById('chatPage').style.display = 'none';
  document.getElementById('reviewPage').style.display = 'block';
  const catLabel = document.getElementById('reviewMentorCategory');
  if (catLabel) catLabel.textContent = selectedMentor || 'Mentor';
  currentRating = 0;
  document.querySelectorAll('#starRating .star').forEach(s => s.classList.remove('active'));
  document.getElementById('ratingLabel').textContent = 'Tap a star to rate';
  document.getElementById('reviewFeedback').value = '';
}

async function markNotificationRead(notificationId) {
  if (!notificationId || !authToken) return;
  try {
    await fetch(API_BASE + '/api/notifications/' + notificationId + '/read', {
      method: 'PATCH',
      headers: { 'Authorization': 'Bearer ' + authToken }
    });
  } catch (err) {
    console.warn('Notification read update failed:', err);
  }
}

async function showResolutionReviewPopup(chatId, notificationId) {
  if (!chatId) return;
  await markNotificationRead(notificationId);

  try {
    const res = await fetch(API_BASE + '/api/inbox', {
      headers: { 'Authorization': 'Bearer ' + authToken }
    });
    const data = await res.json();
    const session = (data.sessions || []).find(s => s.id === chatId);

    if (!session) {
      showToast('Session not found for feedback.', 'warning');
      return;
    }

    currentSessionId = chatId;
    selectedMentor = session.other_user?.name || 'Mentor';
    selectedMentorData = {
      id: session.mentor_id,
      name: session.other_user?.name || 'Mentor',
      avatar: session.other_user?.avatar_url || '/images/professor.png'
    };

    document.getElementById('mentorSelection').style.display = 'none';
    document.getElementById('mentorList').style.display = 'none';
    document.getElementById('chatPage').style.display = 'none';
    document.getElementById('reviewPage').style.display = 'block';
    document.getElementById('reviewMentorCategory').textContent = session.other_user?.category || selectedMentor || 'Mentor';
    currentRating = 0;
    document.querySelectorAll('#starRating .star').forEach(s => s.classList.remove('active'));
    document.getElementById('ratingLabel').textContent = 'Tap a star to rate';
    document.getElementById('reviewFeedback').value = '';
  } catch (err) {
    console.error('Open feedback popup error:', err);
  }
}

// ─── Star Rating ──────────────────────────────────────────────────────────────
let currentRating = 0;
const ratingLabels = ['', 'Poor', 'Fair', 'Good', 'Very Good', 'Excellent'];

// ─── Positive Thought of the Day ──────────────────────────────────────────────
const positiveThoughts = [
  "Believe you can and you're halfway there. - Theodore Roosevelt",
  "Your only limit is your mind.",
  "Quality is not an act, it is a habit. - Aristotle",
  "The only way to do great work is to love what you do. - Steve Jobs",
  "Strive for progress, not perfection.",
  "Success is not final; failure is not fatal: it is courage to continue. - Winston Churchill",
  "Hard work beats talent when talent doesn't work hard.",
  "Focus on being productive instead of busy.",
  "Your attitude determines your direction.",
  "Small steps in the right direction can turn out to be the biggest step.",
  "Don't stop until you're proud.",
  "Challenges make life interesting; overcoming them makes life meaningful.",
  "The secret of getting ahead is getting started. - Mark Twain",
  "Action is the foundational key to all success. - Pablo Picasso",
  "Efficiency is doing things right; effectiveness is doing the right things."
];

function getThoughtOfTheDay() {
  const dayOfYear = Math.floor((new Date() - new Date(new Date().getFullYear(), 0, 0)) / (1000 * 60 * 60 * 24));
  return positiveThoughts[dayOfYear % positiveThoughts.length];
}

// ─── Main App Initialization Logic ─────────────────────────────────────────────
console.log('--- app.js: Ready status ---');

  // ── Role selector ──────────────────────────────────────────────────────────
  document.getElementById('roleStudent').addEventListener('click', function () { setRole('student'); });
  document.getElementById('roleFaculty').addEventListener('click', function () { setRole('faculty'); });

  // ── Get Started ────────────────────────────────────────────────────────────
  document.getElementById('getStartedBtn').addEventListener('click', function () {
    document.getElementById('welcomePage').style.display = 'none';
    document.getElementById('authPage').style.display = 'block';
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'block';
    document.querySelector('#authPage h1').textContent = 'Create Account';
    document.getElementById('loginFormElement').reset();
    document.getElementById('registerFormElement').reset();
    setRole('student');
  });

  // ── Back to Welcome ────────────────────────────────────────────────────────
  document.getElementById('backToWelcomeBtn').addEventListener('click', function () {
    document.getElementById('authPage').style.display = 'none';
    document.getElementById('welcomePage').style.display = 'flex';
  });

  // ── Login Form ─────────────────────────────────────────────────────────────
  document.getElementById('loginFormElement').addEventListener('submit', async function (e) {
    e.preventDefault();

    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    setButtonLoading('loginBtn', true, 'Login');
    try {
      if (!supabase) throw new Error('Supabase client not initialized.');

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email,
        password: password
      });

      if (error) {
        console.error('Login error:', error);
        showToast(error.message || 'Login failed. Please try again.', 'error');
        return;
      }

      if (data.session) {
        const userRole = data.user.user_metadata.role || 'student';
        if (userRole !== selectedRole) {
          showToast(`This account is registered as a ${userRole}. Please select the correct role above.`, 'warning');
          await supabase.auth.signOut();
          return;
        }

        authToken = data.session.access_token;
        const loginUser = {
          id: data.user.id,
          email: data.user.email,
          name: data.user.user_metadata.name,
          username: data.user.user_metadata.username || email.split('@')[0],
          role: userRole,
          category: data.user.user_metadata.category || null,
          avatar_url: normalizeAvatarUrl(data.user.user_metadata.avatar_url || DEFAULT_AVATAR),
          course_interest: data.user.user_metadata.course_interest || null
        };

        authUser = await fetchCurrentUserProfile(authToken, loginUser);
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('authUser', JSON.stringify(authUser));
        document.getElementById('loginFormElement').reset();
        showToast('Welcome Back', 'success');
        redirectAfterAuth();
      }
    } catch (err) {
      console.error('Login error:', err);
      showToast(err.message || 'Network error occurred during login.', 'error');
    } finally {
      setButtonLoading('loginBtn', false, 'Login');
    }
  });

  // ── Registration Stepper Logic ─────────────────────────────────────────────
  document.getElementById('nextStepBtn')?.addEventListener('click', () => {
    if (currentStep === 1) {
      const form = document.getElementById('registerFormElement');
      if (!form.reportValidity()) return;
      
      const pwd = document.getElementById('registerPassword').value;
      const pwdC = document.getElementById('registerConfirmPassword').value;
      if (pwd !== pwdC) {
        showToast('Passwords do not match!', 'error');
        return;
      }
    }
    
    if (currentStep < getActiveTotalSteps()) {
      currentStep++;
      showStep(currentStep);
    }
  });

  document.getElementById('backStepBtn')?.addEventListener('click', () => {
    if (currentStep > 1) {
      currentStep--;
      showStep(currentStep);
    }
  });

  document.querySelectorAll('.student-avatar-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedStudentAvatar = btn.dataset.avatar || '/images/professor.png';
      const preview = document.getElementById('studentAvatarPreview');
      if (preview) preview.src = selectedStudentAvatar;
      document.querySelectorAll('.student-avatar-option').forEach((opt) => opt.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  document.getElementById('studentAvatarFile')?.addEventListener('change', async function () {
    const file = this.files && this.files[0];
    if (!file) return;
    selectedStudentAvatar = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result);
      reader.onerror = (error) => reject(error);
    });
    const preview = document.getElementById('studentAvatarPreview');
    if (preview) preview.src = selectedStudentAvatar;
    document.querySelectorAll('.student-avatar-option').forEach((opt) => opt.classList.remove('active'));
  });

  // ── Register Form (with email verification) ───────────────────────────────
  document.getElementById('registerFormElement').addEventListener('submit', async function (e) {
    e.preventDefault();

    if (currentStep < getActiveTotalSteps()) {
      document.getElementById('nextStepBtn').click();
      return;
    }

    const name = document.getElementById('registerName').value.trim();
    const username = document.getElementById('registerUsername').value.trim();
    const email = document.getElementById('registerEmail').value.trim();
    const studentUsername = selectedRole === 'student' ? (email.split('@')[0] || `student_${Date.now()}`) : username;
    const password = document.getElementById('registerPassword').value;
    const confirmPassword = document.getElementById('registerConfirmPassword').value;
    const category = document.getElementById('registerCategory') ? document.getElementById('registerCategory').value : '';
    const title = document.getElementById('registerTitle') ? document.getElementById('registerTitle').value : '';

    const designation = document.getElementById('regDesignation') ? document.getElementById('regDesignation').value.trim() : '';
    const company = document.getElementById('regCompany') ? document.getElementById('regCompany').value.trim() : '';
    const experience = document.getElementById('regExperience') ? document.getElementById('regExperience').value : '';
    const skills = document.getElementById('regSkills') ? document.getElementById('regSkills').value.trim() : '';
    const achievements = document.getElementById('regAchievements') ? document.getElementById('regAchievements').value.trim() : '';
    const mentoringStyle = document.getElementById('regStyle') ? document.getElementById('regStyle').value : '';
    const availability = document.getElementById('regAvailability') ? document.getElementById('regAvailability').value : '';
    const sessionType = document.getElementById('regSessionType') ? document.getElementById('regSessionType').value : '';
    const bio = document.getElementById('regBio') ? document.getElementById('regBio').value.trim() : '';
    const courseInterest = document.getElementById('studentCourseInterest') ? document.getElementById('studentCourseInterest').value.trim() : '';
    let avatarBase64 = '';
    const fileInput = document.getElementById('regAvatarFile');
    if (fileInput && fileInput.files && fileInput.files[0]) {
      const file = fileInput.files[0];
      avatarBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
      });
    }

    if (password !== confirmPassword) {
      showToast('Passwords do not match!', 'error');
      return;
    }
    if (password.length < 6) {
      showToast('Password must be at least 6 characters.', 'error');
      return;
    }
    if (selectedRole === 'faculty') {
      if (!title) {
        showToast('Faculty must select a title.', 'warning');
        currentStep = 1; showStep(1);
        return;
      }
      if (!category) {
        showToast('Faculty must select a mentor category.', 'warning');
        currentStep = 1; showStep(1);
        return;
      }
      if (!bio) {
        showToast('A short professional bio is required.', 'warning');
        currentStep = 4; showStep(4);
        return;
      }
    }

    if (selectedRole === 'student') {
      avatarBase64 = selectedStudentAvatar || '/images/professor.png';
    }

    setButtonLoading('registerBtn', true, 'Register');
    try {
      if (!supabase) throw new Error('Supabase client not initialized.');

      const regResponse = await fetch(API_BASE + '/api/supabase-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name, username: studentUsername, email, password, role: selectedRole, category, title,
          designation, company, experience, skills, achievements, 
          mentoringStyle, availability, sessionType, bio, avatarUrl: avatarBase64, courseInterest
        })
      });
      const regData = await regResponse.json();

      if (!regResponse.ok) {
        showToast(regData.error || 'Registration failed. Please try again.', 'error');
        return;
      }

      showToast('Welcome Back', 'success');
      
      // Auto-login with returned token
      authToken = regData.token;
      authUser = {
        id: regData.user.id,
        email: regData.user.email,
        name: regData.user.name,
        username: regData.user.username,
        role: regData.user.role,
        category: regData.user.category || null,
        avatar_url: normalizeAvatarUrl(regData.user.avatar_url || avatarBase64 || DEFAULT_AVATAR),
        course_interest: regData.user.course_interest || courseInterest || null
      };
      
      localStorage.setItem('authToken', authToken);
      localStorage.setItem('authUser', JSON.stringify(authUser));
      
      document.getElementById('registerFormElement').reset();
      
      // Redirect immediately
      setTimeout(() => {
        redirectAfterAuth();
      }, 1500);

    } catch (err) {
      console.error('Registration error:', err);
      showToast(err.message || 'Network error occurred during registration.', 'error');
    } finally {
      setButtonLoading('registerBtn', false, 'Register');
    }
  });

  // ── Toggle Login / Register ────────────────────────────────────────────────
  document.getElementById('showRegister').addEventListener('click', function (e) {
    e.preventDefault();
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'block';
    document.querySelector('#authPage h1').textContent = 'Create Account';
    document.getElementById('registerFormElement').reset();
  });
  document.getElementById('showLogin').addEventListener('click', function (e) {
    e.preventDefault();
    document.getElementById('registerForm').style.display = 'none';
    document.getElementById('loginForm').style.display = 'block';
    document.querySelector('#authPage h1').textContent = 'Welcome Back';
    document.getElementById('loginFormElement').reset();
  });

  // ── Logout Logic ───────────────────────────────────────────
  function handleLogout() {
    updateStatus(false);
    localStorage.removeItem('authToken');
    localStorage.removeItem('authUser');

    // Hide Navbar
    const navbar = document.getElementById('studentNavbar');
    if (navbar) navbar.style.display = 'none';
    const wrapperFixed = document.getElementById('profileWrapperFixed');
    if (wrapperFixed) wrapperFixed.style.display = 'none';
    const dropdown = document.getElementById('studentProfileDropdown');
    if (dropdown) dropdown.classList.remove('show');

    setDisplay('mentorSelection', 'none');
    setDisplay('mentorList', 'none');
    setDisplay('chatPage', 'none');
    setDisplay('reviewPage', 'none');
    
    document.getElementById('authPage').style.display = 'block';
    document.querySelector('#authPage h1').textContent = 'Welcome Back';
    document.getElementById('loginForm').style.display = 'block';
    document.getElementById('registerForm').style.display = 'none';
    document.getElementById('loginFormElement').reset();
    document.getElementById('registerFormElement').reset();
    setRole('student');
    stopChatPolling();
    stopIdleTimer();
    showToast('Logged out successfully.', 'info');
  }

  document.getElementById('backToHomeBtn')?.addEventListener('click', handleLogout);
  document.getElementById('dropLogout').addEventListener('click', handleLogout);

  // ── Back to Details from Mentor List ───────────────────────────────────────
  document.getElementById('backToDetailsListBtn').addEventListener('click', function () {
    document.getElementById('mentorList').style.display = 'none';
    document.getElementById('mentorSelection').style.display = 'block';
  });

  // ── Back to Mentor List from Chat ──────────────────────────────────────────
  document.getElementById('backToDetailsBtn').addEventListener('click', function () {
    stopChatPolling();
    stopIdleTimer();
    document.getElementById('chatContainer').innerHTML = '';
    document.getElementById('chatForm').reset();
    
    // Clear chat message tracking
    chatMessageMap = {};
    lastMessageId = null;
    
    // Return to inbox, not mentor list
    document.getElementById('inboxPage').style.display = 'block';
    document.getElementById('chatPage').style.display = 'none';
    
    // Restore inbox scroll position if available
    const inboxSessions = document.getElementById('inboxSessions');
    if (inboxSessions && inboxScrollPos > 0) {
      setTimeout(() => {
        inboxSessions.scrollTop = inboxScrollPos;
      }, 100);
    }
  });

  // ── End Chat Button ───────────────────────────────────────────────────────
  document.getElementById('endChatBtn').addEventListener('click', function () {
    endChat();
  });

  // ── Idle Prompt Buttons ───────────────────────────────────────────────────
  document.getElementById('idleContinueBtn').addEventListener('click', function () {
    hideIdlePrompt();
    resetIdleTimer();
  });
  document.getElementById('idleEndBtn').addEventListener('click', function () {
    endChat();
  });

  // ── Avatar Selection ───────────────────────────────────────────────────────
  document.querySelectorAll('.avatar-option').forEach(function (option) {
    option.addEventListener('click', function () {
      selectedMentor = this.dataset.category;
      const avatarSrc = this.querySelector('img').src;

      document.getElementById('chatAvatarImg').src = avatarSrc;

      document.getElementById('mentorSelection').style.display = 'none';
      fetchMentors(selectedMentor);
    });
  });

  // ── Sort state ─────────────────────────────────────────────────────────────
  let currentSortMode = 'default';
  let allFetchedMentors = [];

  document.getElementById('sortDefault').addEventListener('click', () => {
    currentSortMode = 'default';
    document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('sortDefault').classList.add('active');
    renderMentors(sortMentors(allFetchedMentors));
  });
  document.getElementById('sortRating').addEventListener('click', () => {
    currentSortMode = 'rating';
    document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('sortRating').classList.add('active');
    renderMentors(sortMentors(allFetchedMentors));
  });
  document.getElementById('sortResponseTime').addEventListener('click', () => {
    currentSortMode = 'responseTime';
    document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('sortResponseTime').classList.add('active');
    renderMentors(sortMentors(allFetchedMentors));
  });

  function sortMentors(mentors) {
    const arr = [...mentors];
    if (currentSortMode === 'rating') {
      return arr.sort((a, b) => (parseFloat(b.rating) || 4.5) - (parseFloat(a.rating) || 4.5));
    } else if (currentSortMode === 'responseTime') {
      // Mentors with lower avg_response_time first; nulls last
      return arr.sort((a, b) => {
        const ta = a.avg_response_time || Infinity;
        const tb = b.avg_response_time || Infinity;
        return ta - tb;
      });
    }
    // default: online first
    return arr.sort((a, b) => (b.is_online ? 1 : 0) - (a.is_online ? 1 : 0));
  }

  async function fetchMentors(role) {
    document.getElementById('mentorList').style.display = 'block';
    const container = document.getElementById('mentorContainer');
    container.innerHTML = '<p class="loading">Finding online mentors...</p>';

    try {
      const onlineResponse = await fetch(`${API_BASE}/api/mentors?role=${encodeURIComponent(role)}`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      const onlineData = await onlineResponse.json();
      console.log('Mentor List:', onlineData);
      allFetchedMentors = onlineData.mentors || [];

      // If no mentors are currently online, fall back to showing all mentors in that category.
      if (allFetchedMentors.length === 0) {
        container.innerHTML = '<p class="loading">No one is online right now. Loading all mentors...</p>';
        const fallbackResponse = await fetch(`${API_BASE}/api/mentors?role=${encodeURIComponent(role)}&includeOffline=1`, {
          headers: { 'Authorization': `Bearer ${authToken}` }
        });
        const fallbackData = await fallbackResponse.json();
        console.log('Mentor List:', fallbackData);
        allFetchedMentors = fallbackData.mentors || [];
      }

      // Reset sort
      currentSortMode = 'default';
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
      document.getElementById('sortDefault').classList.add('active');
      renderMentors(sortMentors(allFetchedMentors));
    } catch (err) {
      console.error('Fetch mentors error:', err);
      container.innerHTML = '<p class="error">Error loading mentors. Please try again.</p>';
    }
  }

  function renderMentors(mentors) {
    const container = document.getElementById('mentorContainer');
    container.innerHTML = '';

    if (mentors.length === 0) {
      container.innerHTML = `<div class="no-mentors">
        <p>No mentors are available for ${selectedMentor} at the moment.</p>
        <button onclick="location.reload()" style="max-width:200px">Back to Selection</button>
      </div>`;
      return;
    }

    mentors.forEach(m => {
      const card = document.createElement('div');
      card.className = 'mentor-card';
      const solvedBadge = (m.solved_count >= 10 && (m.rating || 4.5) >= 4.5)
        ? '<span class="top-mentor-badge-sm">🏆 Top Mentor</span>'
        : '';
      const avgRespDisplay = m.avg_response_time
        ? `<div class="stat-item"><span class="stat-label">Resp. Time</span><span class="stat-value">${(m.avg_response_time / 60000).toFixed(1)} min</span></div>`
        : '';
      const online = !!m.is_online;
      const statusClass = online ? 'online' : 'offline';
      const statusText = online ? 'Online Now' : 'Currently Offline';
      card.innerHTML = `
        <div class="mentor-card-header">
          <img src="${m.avatar_url || '/images/professor.png'}" class="mentor-card-img" alt="${m.name}">
          <div class="mentor-card-identity">
            <h3>${m.title || ''} ${m.name} ${solvedBadge}</h3>
            <p>${m.category} Mentor</p>
          </div>
        </div>
        <div class="mentor-card-stats">
          <div class="stat-item">
            <span class="stat-label">Rating</span>
            <span class="stat-value">⭐ ${m.rating || '4.5'}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Experience</span>
            <span class="stat-value">${m.experience || '5+ yrs'}</span>
          </div>
          ${avgRespDisplay}
        </div>
        <div class="online-status">
          <span class="status-dot ${statusClass}"></span> ${statusText}
        </div>
        <button class="chat-now-btn">Chat Now</button>
      `;

      const btn = card.querySelector('.chat-now-btn');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('Chat Now clicked for:', m.name);
        window.startChatWithMentor(m.id, m.name, m.avatar_url);
      });

      container.appendChild(card);
    });
  }

  async function tryOpenExistingMentorSession(mentorId) {
    if (!mentorId || !authToken) return false;
    try {
      const res = await fetch(API_BASE + '/api/inbox', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (!res.ok) return false;

      const data = await res.json();
      const sessions = (data.sessions || []).filter((s) => String(s.mentor_id) === String(mentorId) && !s.is_resolved);
      if (sessions.length === 0) return false;

      const target = sessions[0];
      if (!target || !target.id) return false;

      await openStudentChat(target.id);
      return true;
    } catch (err) {
      console.warn('Existing session lookup failed:', err);
      return false;
    }
  }

  window.startChatWithMentor = async function(mentorId, mentorName, avatarUrl, options = {}) {
    const forceNew = !!(options && options.forceNew);
    console.log('Starting chat with:', mentorName, mentorId);
    try {
      if (!forceNew) {
        const openedExisting = await tryOpenExistingMentorSession(mentorId);
        if (openedExisting) return;
      }

      const response = await fetch(`${API_BASE}/api/sessions`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}` 
        },
        body: JSON.stringify({ mentor_id: mentorId, force_new: forceNew })
      });
      const data = await response.json();
      if (data.session_id) {
        currentSessionId = data.session_id;
        selectedMentorData = { id: mentorId, name: mentorName, avatar: avatarUrl, avatar_url: avatarUrl };
        currentChatResolved = false;
        
        document.getElementById('mentorList').style.display = 'none';
        document.getElementById('chatPage').style.display = 'block';
        document.getElementById('chatAvatarImg').src = avatarUrl;
        document.querySelector('#chatPage h2').textContent = `Chat with ${mentorName}`;
        
        document.getElementById('chatContainer').innerHTML = '';
        
        // Reset message tracking for new session
        chatMessageMap = {};
        lastMessageId = null;
        
        addSystemMessage(`Welcome to the Virtual Mentor Avatar System!`);
        addSystemMessage(`Logged in as: ${(authUser && authUser.name) || 'Student'}`);
        addSystemMessage(`Session started with ${mentorName}`);
        setStudentChatLockState(false);
        loadChatHistory(currentSessionId);
        startChatPolling(currentSessionId);
        resetIdleTimer();
      }
    } catch (err) {
      console.error('Session init error:', err);
      showToast('Could not start chat session.', 'error');
    }
  };

  let chatPollInterval = null;
  let isSending = false;
  
  // Chat performance & state tracking
  let chatMessageMap = {}; // Track loaded messages by ID for deduplication
  let lastMessageId = null; // Track last message ID for efficient polling
  let chatLoadingPromise = null; // Prevent concurrent chat loads
  let inboxActiveTab = 'chats'; // Track active inbox tab (chats/completed)
  let inboxScrollPos = 0; // Track inbox scroll position

  function getReopenRemainingMs(resolvedAt) {
    if (!resolvedAt) return 0;
    const resolvedMs = new Date(resolvedAt).getTime();
    if (!Number.isFinite(resolvedMs)) return 0;
    return Math.max(0, REOPEN_WINDOW_MS - (Date.now() - resolvedMs));
  }

  function formatCountdown(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function ensureChatLockBanner() {
    const chatPage = document.getElementById('chatPage');
    if (!chatPage) return null;
    let banner = document.getElementById('chatLockBanner');
    if (banner) return banner;

    banner = document.createElement('div');
    banner.id = 'chatLockBanner';
    banner.className = 'chat-lock-banner';
    banner.style.display = 'none';
    banner.innerHTML = `
      <div class="chat-lock-content">
        <span>This query has been resolved. Reopen it or start a new conversation.</span>
        <small class="chat-lock-timer" id="chatLockTimer"></small>
      </div>
      <div class="chat-lock-actions">
        <button type="button" id="chatLockReopenBtn">Reopen Chat</button>
        <button type="button" id="chatLockStartNewBtn">Start New Chat</button>
      </div>
    `;

    const chatContainer = document.getElementById('chatContainer');
    if (chatContainer && chatContainer.parentNode) {
      chatContainer.parentNode.insertBefore(banner, chatContainer.nextSibling);
    }

    const startBtn = banner.querySelector('#chatLockStartNewBtn');
    startBtn?.addEventListener('click', async function () {
      if (!selectedMentorData || !selectedMentorData.id) {
        showToast('Please choose a mentor to start a new chat.', 'warning');
        return;
      }
      await window.startChatWithMentor(
        selectedMentorData.id,
        selectedMentorData.name || selectedMentor || 'Mentor',
        selectedMentorData.avatar || selectedMentorData.avatar_url || DEFAULT_AVATAR,
        { forceNew: true }
      );
    });

    const reopenBtn = banner.querySelector('#chatLockReopenBtn');
    reopenBtn?.addEventListener('click', reopenCurrentChatSession);

    return banner;
  }

  function setStudentChatLockState(isResolved, reason = isResolved ? 'resolved' : null) {
    currentChatResolved = !!isResolved;
    currentChatLockReason = currentChatResolved ? reason : null;
    const input = document.getElementById('questionInput');
    const sendBtn = document.getElementById('sendBtn');
    const banner = ensureChatLockBanner();
    const isEnded = currentChatLockReason === 'ended';
    const canReopen = currentChatLockReason === 'resolved';
    const lockMessage = isEnded
      ? 'This conversation has been ended. Start a new chat to continue.'
      : 'This query has been resolved. Reopen it or start a new conversation.';

    if (input) {
      input.disabled = currentChatResolved;
      input.placeholder = currentChatResolved
        ? (isEnded ? 'This conversation has been ended. Start a new chat to continue.' : 'Chat is locked because this session is resolved.')
        : 'Type your question...';
    }
    if (sendBtn) {
      sendBtn.disabled = currentChatResolved;
      sendBtn.textContent = currentChatResolved ? (isEnded ? 'Ended' : 'Resolved') : 'Send';
    }
    if (banner) {
      banner.style.display = currentChatResolved ? 'flex' : 'none';
      const textNode = banner.querySelector('span');
      if (textNode) textNode.textContent = lockMessage;
      const reopenBtn = banner.querySelector('#chatLockReopenBtn');
      const timer = banner.querySelector('#chatLockTimer');
      const session = inboxSessions.find(s => s.id === currentSessionId);
      const resolvedReference = session?.resolved_at || session?.last_message_at || null;
      const remaining = canReopen ? getReopenRemainingMs(resolvedReference) : 0;
      if (reopenBtn) {
        reopenBtn.style.display = canReopen ? 'inline-flex' : 'none';
        reopenBtn.disabled = !canReopen;
      }
      if (timer) {
        timer.textContent = canReopen && remaining > 0
          ? `Reopen available for ${formatCountdown(remaining)}`
          : (canReopen && !resolvedReference ? 'Reopen availability will be checked now.' : '');
      }
    }
  }

  async function reopenCurrentChatSession() {
    if (!currentSessionId || !authToken || currentChatLockReason !== 'resolved') return;

    const banner = ensureChatLockBanner();
    const reopenBtn = banner?.querySelector('#chatLockReopenBtn');
    if (reopenBtn) reopenBtn.disabled = true;

    try {
      const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/reopen`, {
        method: 'PATCH',
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      const data = await response.json();

      if (!response.ok) {
        showToast(data.error || 'Could not reopen this chat.', 'warning');
        setStudentChatLockState(true, 'resolved');
        return;
      }

      removeSessionCompleted(currentSessionId);
      const reopenedSessionId = currentSessionId;
      inboxSessions = inboxSessions.map((session) => (
        session.id === reopenedSessionId
          ? { ...session, is_resolved: false, resolved_at: null, last_message_at: new Date().toISOString() }
          : session
      ));
      setStudentChatLockState(false);
      showToast('Chat reopened. You can continue this session.', 'success');
      await loadChatHistory(reopenedSessionId, false);
      fetchInbox();
    } catch (err) {
      console.error('Reopen chat error:', err);
      showToast('Network error while reopening chat.', 'error');
    } finally {
      if (reopenBtn) reopenBtn.disabled = false;
    }
  }

  async function loadChatHistory(sessionId, isInitialLoad = false) {
    if (!authToken || !sessionId) return;
    
    // Prevent concurrent loads
    if (chatLoadingPromise) return chatLoadingPromise;
    
    try {
      const loadPromise = fetch(`${API_BASE}/api/messages/${sessionId}`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      
      chatLoadingPromise = loadPromise;
      const response = await loadPromise;
      
      if (!response.ok) return;
      
      const data = await response.json();
      const messages = data.messages || [];
      const serverResolved = !!(data.session && data.session.is_resolved);
      
      if (serverResolved) {
        markSessionCompleted(sessionId);
      } else if (currentChatLockReason !== 'ended') {
        removeSessionCompleted(sessionId);
      }
      if (serverResolved || currentChatLockReason !== 'ended') {
        setStudentChatLockState(serverResolved, serverResolved ? 'resolved' : currentChatLockReason || null);
      }
      
      const chatContainer = document.getElementById('chatContainer');
      if (!chatContainer) return;
      
      // Get all existing message texts for deduplication
      const existingMessages = new Set();
      document.querySelectorAll('.message').forEach(el => {
        if (el.textContent) {
          // Store a normalized version of the message for comparison
          existingMessages.add(el.textContent.trim().substring(0, 100));
        }
      });
      
      // On initial load, render all messages
      // On subsequent polls, only render new messages
      messages.forEach(msg => {
        const mId = `msg-${msg.id}`;
        
        // Skip if already rendered by ID
        if (chatMessageMap[msg.id]) return;
        if (document.getElementById(mId)) {
          chatMessageMap[msg.id] = true;
          lastMessageId = msg.id;
          return;
        }
        
        // Check if message text already exists (for messages sent locally before server confirmation)
        const msgText = msg.message || '';
        const msgTextShort = msgText.trim().substring(0, 100);
        if (existingMessages.has(msgTextShort) && (msg.sender_id === authUser.id || msg.sender_type === 'user')) {
          // This message was already added locally, just mark it as processed
          chatMessageMap[msg.id] = true;
          lastMessageId = msg.id;
          return;
        }
        
        // Mark as processed
        chatMessageMap[msg.id] = true;
        lastMessageId = msg.id;
        
        if (msg.sender_type === 'system') {
          const div = document.createElement('div');
          div.id = mId;
          div.className = 'message system';
          div.textContent = msg.message;
          const typing = document.getElementById('typingIndicator');
          if (typing) chatContainer.insertBefore(div, typing);
          else chatContainer.appendChild(div);
          chatContainer.scrollTop = chatContainer.scrollHeight;
          return;
        }
        
        const isSelf = msg.sender_id === authUser.id || msg.sender_type === 'user';
        if (isSelf) addUserMessage(msg.message, mId, msg.sender && msg.sender.avatar_url);
        else addMentorMessage(msg.message, mId, msg.sender && msg.sender.avatar_url);
      });
      
      // Auto-scroll to bottom on new messages
      if (messages.length > 0 && !isInitialLoad) {
        chatContainer.scrollTop = chatContainer.scrollHeight;
      }
    } catch (err) {
      console.error('Failed to load chat history:', err);
    } finally {
      chatLoadingPromise = null;
    }
  }

  // Append a single message from realtime events
  function appendMessage(msg) {
    if (!msg || !msg.id) return;
    
    const mId = `msg-${msg.id}`;
    
    // Skip if already rendered by ID
    if (chatMessageMap[msg.id] || document.getElementById(mId)) {
      chatMessageMap[msg.id] = true;
      return;
    }
    
    // Check if message text already exists (for messages sent locally)
    const msgText = msg.message || '';
    const msgTextShort = msgText.trim().substring(0, 100);
    const existingMessages = Array.from(document.querySelectorAll('.message')).map(el => el.textContent.trim().substring(0, 100));
    if (existingMessages.includes(msgTextShort) && (msg.sender_id === authUser.id || msg.sender_type === 'user')) {
      // Already displayed locally
      chatMessageMap[msg.id] = true;
      return;
    }
    
    chatMessageMap[msg.id] = true;
    const chatContainer = document.getElementById('chatContainer');
    if (!chatContainer) return;
    
    if (msg.sender_type === 'system') {
      const div = document.createElement('div');
      div.id = mId;
      div.className = 'message system';
      div.textContent = msg.message;
      const typing = document.getElementById('typingIndicator');
      if (typing) chatContainer.insertBefore(div, typing);
      else chatContainer.appendChild(div);
    } else {
      const isSelf = msg.sender_id === authUser.id || msg.sender_type === 'user';
      if (isSelf) addUserMessage(msg.message, mId, msg.sender?.avatar_url);
      else addMentorMessage(msg.message, mId, msg.sender?.avatar_url);
    }
    
    // Auto-scroll to bottom
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  function startChatPolling(sessionId) {
    if (chatPollInterval) clearInterval(chatPollInterval);
    // Poll every 7 seconds instead of 5 to reduce server load
    // The loadChatHistory function will only append new messages
    chatPollInterval = setInterval(() => {
      if (document.getElementById('chatPage').style.display === 'block') {
        loadChatHistory(sessionId, false);
      }
    }, 7000);
  }

  function stopChatPolling() {
    if (chatPollInterval) {
      clearInterval(chatPollInterval);
      chatPollInterval = null;
    }
  }

  // ── Chat Form ──────────────────────────────────────────────────────────────
  document.getElementById('chatForm').addEventListener('submit', async function (e) {
    e.preventDefault();

    if (currentChatResolved) {
      showToast('This query has been resolved. Start a new conversation to continue.', 'warning');
      return;
    }

    const question = document.getElementById('questionInput').value.trim();
    if (!question) return;

    isSending = true;
    resetIdleTimer();

    addUserMessage(question);
    document.getElementById('questionInput').value = '';
    document.getElementById('sendBtn').disabled = true;
    addTypingIndicator();

    try {
      const fetchBody = { chat_id: currentSessionId, message: question };
      if (selectedMentorData && selectedMentorData.id) fetchBody.mentorId = selectedMentorData.id;
      if (selectedMentorData && selectedMentorData.category) fetchBody.category = selectedMentorData.category;

      const response = await fetch(API_BASE + '/api/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify(fetchBody)
      });
      const data = await response.json();
      removeTypingIndicator();

      if (response.status === 409 && data && data.code === 'SESSION_RESOLVED') {
        setStudentChatLockState(true);
        showToast(data.error || 'This query has been resolved. Start a new conversation.', 'warning');
        return;
      }

      if (response.status === 401 || response.status === 403) {
        // ... handled existingly
        return;
      }
      
      // AI fallback or wait for mentor
      if (data.reply) {
        addMentorMessage(data.reply);
      } else {
        loadChatHistory(currentSessionId);
      }
    } catch (err) {
      removeTypingIndicator();
      console.error('Chat error:', err);
      showToast('Network error. Please check your connection and try again.', 'error');
      addMentorMessage('Sorry, there was a network error. Please try again.');
    } finally {
      if (!currentChatResolved) {
        document.getElementById('sendBtn').disabled = false;
      }
      setTimeout(() => { isSending = false; }, 2000);
    }
  });

  // ── Star Rating ────────────────────────────────────────────────────────────
  document.querySelectorAll('#starRating .star').forEach(function (star) {
    star.addEventListener('click', function () {
      currentRating = parseInt(this.dataset.value);
      document.querySelectorAll('#starRating .star').forEach(function (s) {
        s.classList.toggle('active', parseInt(s.dataset.value) <= currentRating);
      });
      document.getElementById('ratingLabel').textContent = ratingLabels[currentRating] || '';
    });

    star.addEventListener('mouseenter', function () {
      const hoverVal = parseInt(this.dataset.value);
      document.querySelectorAll('#starRating .star').forEach(function (s) {
        s.classList.toggle('hover', parseInt(s.dataset.value) <= hoverVal);
      });
    });

    star.addEventListener('mouseleave', function () {
      document.querySelectorAll('#starRating .star').forEach(function (s) {
        s.classList.remove('hover');
      });
    });
  });

  // ── Submit Review ──────────────────────────────────────────────────────────
  document.getElementById('submitReviewBtn').addEventListener('click', async function () {
    const feedback = document.getElementById('reviewFeedback').value.trim();

    if (currentRating === 0) {
      showToast('Please select a star rating before submitting.', 'warning');
      return;
    }

    // Submit rating to API to update mentor's average rating
    if (selectedMentorData && selectedMentorData.id && authToken) {
      try {
        await fetch(API_BASE + '/api/review', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
          },
          body: JSON.stringify({
            mentor_id: selectedMentorData.id,
            rating: currentRating,
            feedback,
            session_id: currentSessionId
          })
        });
      } catch (err) {
        console.warn('Review API error (non-fatal):', err);
      }
    }

    console.log('Review submitted:', {
      rating: currentRating,
      feedback: feedback,
      mentor: selectedMentor,
      user: authUser ? authUser.name : 'Unknown'
    });

    showToast(`Thanks for your ${ratingLabels[currentRating].toLowerCase()} rating!`, 'success');
    goBackToMentorSelection();
  });

  // ── Skip Review ────────────────────────────────────────────────────────────
  document.getElementById('skipReviewBtn').addEventListener('click', function () {
    goBackToMentorSelection();
  });

  function goBackToMentorSelection() {
    document.getElementById('reviewPage').style.display = 'none';
    document.getElementById('chatContainer').innerHTML = '';
    document.getElementById('chatForm').reset();
    selectedMentor = null;
    selectedMentorData = null;
    currentSessionId = null;
    setStudentChatLockState(false);
    document.getElementById('mentorSelection').style.display = 'block';
    // Refresh recommendations after a chat session
    fetchRecommendations();
    fetchPastConversations();
  }

  // ── Student Navbar & Profile Dropdown ─────────────────────────────────────
  const avatarBtn = document.getElementById('navProfileAvatar');
  const studentDropdown = document.getElementById('studentProfileDropdown');

  if (avatarBtn && studentDropdown) {
    avatarBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      studentDropdown.classList.toggle('show');
      this.classList.toggle('active');
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', function (e) {
      if (!avatarBtn.contains(e.target) && !studentDropdown.contains(e.target)) {
        studentDropdown.classList.remove('show');
        avatarBtn.classList.remove('active');
      }
    });

    document.getElementById('dropViewProfile').addEventListener('click', function () {
      studentDropdown.classList.remove('show');
      avatarBtn.classList.remove('active');
      openProfileModal();
    });
  }

  // Legacy button support (safeguard)
  document.getElementById('myProfileBtn')?.addEventListener('click', openProfileModal);

  document.getElementById('closeProfileModal').addEventListener('click', function () {
    document.getElementById('profileModal').style.display = 'none';
  });
  document.getElementById('profileModal').addEventListener('click', function (e) {
    if (e.target === this) this.style.display = 'none';
  });

  // ── Profile Modal Tab Switching ───────────────────────────────────────────
  function initProfileTabs() {
    const tabBtns = document.querySelectorAll('.profile-tab-btn');
    const tabContents = document.querySelectorAll('.profile-tab-content');

    tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.dataset.tab;

        // Update buttons
        tabBtns.forEach(b => b.classList.toggle('active', b === btn));

        // Update content
        tabContents.forEach(content => {
          const isTarget = content.id === (targetTab === 'overview' ? 'profileOverviewTab' : 'profileSupportTab');
          content.classList.toggle('active', isTarget);
        });
      });
    });
  }
  initProfileTabs();

  function resetProfileTabs() {
    const tabBtns = document.querySelectorAll('.profile-tab-btn');
    const tabContents = document.querySelectorAll('.profile-tab-content');
    
    tabBtns.forEach((btn, i) => btn.classList.toggle('active', i === 0));
    tabContents.forEach((content, i) => content.classList.toggle('active', i === 0));
  }

  async function openProfileModal() {
    const modal = document.getElementById('profileModal');
    modal.style.display = 'flex';
    resetProfileTabs();
    // Fill user info
    const { name, initial } = getUserDisplayInfo(authUser);
    document.getElementById('profileModalName').textContent = name;
    document.getElementById('profileModalEmail').textContent = authUser.email || '';
    applyAvatarToCircle(document.getElementById('profileModalInitial'), authUser && authUser.avatar_url, initial);
    
    // Set Thought of the Day
    const thoughtEl = document.getElementById('profileThoughtText');
    if (thoughtEl) thoughtEl.textContent = getThoughtOfTheDay();

    // Fetch analytics
    try {
      const res = await fetch(API_BASE + '/api/user/analytics', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();

      // Total sessions
      document.getElementById('pStatTotal').textContent = data.total || 0;
      document.getElementById('pStatTop').textContent = data.mostInteracted || '–';

      // Category bars
      const catMap = { Academics: '📚', Career: '💼', Financial: '💰', POSH: '⚖️' };
      const catColors = { Academics: '#4da3ff', Career: '#9b9bff', Financial: '#4cd964', POSH: '#ffb84d' };
      const counts = data.counts || {};
      const maxVal = Math.max(...Object.values(counts), 1);
      const catContainer = document.getElementById('profileCategories');
      catContainer.innerHTML = Object.entries(counts).map(([cat, cnt]) => `
        <div class="cat-bar-row">
          <span class="cat-bar-label">${catMap[cat] || ''} ${cat}</span>
          <div class="cat-bar-track">
            <div class="cat-bar-fill" style="width:${Math.max((cnt / maxVal) * 100, cnt > 0 ? 8 : 0)}%;background:${catColors[cat] || '#fff'};"></div>
          </div>
          <span class="cat-bar-count">${cnt}</span>
          ${data.mostInteracted === cat ? '<span class="cat-top-badge">🔥 Top</span>' : ''}
        </div>
      `).join('');

      // Recent mentors
      const recentEl = document.getElementById('profileRecentMentors');
      if (data.recentMentors && data.recentMentors.length > 0) {
        recentEl.innerHTML = data.recentMentors.map(m => `
          <div class="recent-mentor-row">
            <div class="recent-mentor-dot" style="background:${catColors[m.category] || '#777'};"></div>
            <span class="recent-mentor-name">${m.name}</span>
            <span class="recent-mentor-cat">${m.category}</span>
            <span class="recent-mentor-date">${m.date ? new Date(m.date).toLocaleDateString('en-IN', { day:'numeric', month:'short'}) : ''}</span>
          </div>
        `).join('');
      } else {
        recentEl.innerHTML = '<p style="color:rgba(255,255,255,0.4);font-size:13px;">No sessions yet.</p>';
      }
    } catch (err) {
      console.warn('Analytics fetch error:', err);
    }
  }

  // ── Smart Recommendations ─────────────────────────────────────────────────
  async function fetchRecommendations() {
    try {
      const res = await fetch(API_BASE + '/api/user/recommend', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.mentors || data.mentors.length === 0) return;

      const section = document.getElementById('recommendSection');
      const container = document.getElementById('recommendContainer');
      document.getElementById('recommendReason').textContent = data.reason || '';
      section.style.display = 'block';

      container.innerHTML = data.mentors.map(m => `
        <div class="recommend-card">
          <img src="${m.avatar_url || '/images/professor.png'}" class="recommend-avatar" alt="${m.name}">
          <div class="recommend-info">
            <strong>${m.title || ''} ${m.name}</strong>
            <span>${m.category}</span>
            <span>⭐ ${m.rating || '4.5'}</span>
          </div>
          <button class="recommend-chat-btn" onclick="window.startChatWithMentor('${m.id}', '${m.name}', '${m.avatar_url || '/images/professor.png'}')">
            Chat
          </button>
        </div>
      `).join('');
    } catch (err) {
      console.warn('Recommendations error:', err);
    }
  }

  async function fetchPastConversations() {
    const section = document.getElementById('pastConversationsSection');
    const container = document.getElementById('pastConversationsContainer');
    if (!section || !container || !authToken) return;

    try {
      const res = await fetch(API_BASE + '/api/past-conversations', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (!res.ok) {
        section.style.display = 'none';
        return;
      }

      const data = await res.json();
      pastConversations = data.conversations || [];

      if (pastConversations.length === 0) {
        section.style.display = 'none';
        container.innerHTML = '';
        return;
      }

      section.style.display = 'block';
      container.innerHTML = pastConversations.map((item) => {
        const lastAt = item.last_interaction_at
          ? new Date(item.last_interaction_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
          : '';
        const mentorLabel = `${item.mentor_title || ''} ${item.mentor_name || 'Mentor'}`.trim();
        const safeMentor = (mentorLabel || 'Mentor').replace(/"/g, '&quot;');
        const safeAvatar = (item.mentor_avatar_url || '/images/professor.png').replace(/"/g, '&quot;');
        const safeMentorId = String(item.mentor_id || '').replace(/"/g, '&quot;');
        const safeSessionId = String(item.session_id || '').replace(/"/g, '&quot;');
        return `
          <div class="past-conversation-card" data-session-id="${safeSessionId}">
            <div class="past-conversation-main" role="button" tabindex="0" data-open-session="${safeSessionId}">
              <img src="${item.mentor_avatar_url || '/images/professor.png'}" class="past-conversation-avatar" alt="${mentorLabel}">
              <div class="past-conversation-info">
                <div class="past-conversation-name">${mentorLabel}</div>
                <div class="past-conversation-view-label">View Previous Conversation</div>
                <div class="past-conversation-meta">${item.mentor_category || 'Mentor'} • ⭐ ${item.mentor_rating || '4.5'} • Last: ${lastAt || 'N/A'}</div>
              </div>
            </div>
            <button class="past-conversation-btn" data-start-new="1" data-mentor-id="${safeMentorId}" data-mentor-name="${safeMentor}" data-mentor-avatar="${safeAvatar}">Start New Chat</button>
          </div>
        `;
      }).join('');

      container.querySelectorAll('[data-open-session]').forEach((el) => {
        el.addEventListener('click', async function () {
          const sessionId = this.getAttribute('data-open-session');
          if (sessionId) await openStudentChat(sessionId);
        });
        el.addEventListener('keydown', async function (evt) {
          if (evt.key === 'Enter' || evt.key === ' ') {
            evt.preventDefault();
            const sessionId = this.getAttribute('data-open-session');
            if (sessionId) await openStudentChat(sessionId);
          }
        });
      });

      container.querySelectorAll('[data-start-new="1"]').forEach((btn) => {
        btn.addEventListener('click', async function (evt) {
          evt.preventDefault();
          evt.stopPropagation();
          const mentorId = this.getAttribute('data-mentor-id');
          const mentorName = this.getAttribute('data-mentor-name') || 'Mentor';
          const mentorAvatar = this.getAttribute('data-mentor-avatar') || '/images/professor.png';
          await window.startChatWithMentor(mentorId, mentorName, mentorAvatar, { forceNew: true });
        });
      });
    } catch (err) {
      console.error('Past conversations fetch error:', err);
    }
  }

  // ── Auth Redirect (if already logged in on page load) ──────────────────────
  if (authToken && authUser) {
    document.getElementById('welcomePage').style.display = 'none';
    if (authUser.role === 'faculty') {
      window.location.href = 'faculty.html';
    } else {
      document.getElementById('mentorSelection').style.display = 'block';
      
      // Initialize Navbar on page load
      const nav = document.getElementById('studentNavbar');
      if (nav) {
        nav.style.display = 'flex';
        const wrapperFixed = document.getElementById('profileWrapperFixed');
        if (wrapperFixed) wrapperFixed.style.display = 'block';

        const { name, initial } = getUserDisplayInfo(authUser);
        const avatar = document.getElementById('navProfileAvatar');
        if (avatar) applyAvatarToCircle(avatar, authUser && authUser.avatar_url, initial);
      }

      setTimeout(fetchRecommendations, 1000);
      setTimeout(fetchPastConversations, 1200);
    }
  }

  // ── Notification System (Student) ────────────────────────────────────────────────
  let studentNotifications = [];
  const notifBtn = document.getElementById('navNotifBtn');
  const notifDropdown = document.getElementById('notifDropdown');
  const notifBadge = document.getElementById('notifBadge');
  const notifList = document.getElementById('notifList');

  async function openStudentChat(chatId) {
    try {
      console.log(`[DEBUG] Opening Student Chat: ${chatId}`);
      
      // Save scroll position before leaving inbox
      const inboxSessions = document.getElementById('inboxSessions');
      if (inboxSessions) {
        inboxScrollPos = inboxSessions.scrollTop;
      }
      
      // Show chat UI immediately (don't wait for API calls)
      document.getElementById('mentorSelection').style.display = 'none';
      document.getElementById('mentorList').style.display = 'none';
      document.getElementById('inboxPage').style.display = 'none';
      document.getElementById('chatPage').style.display = 'block';
      document.getElementById('chatContainer').innerHTML = '<div class="message-loading">Loading messages...</div>';
      
      // Fetch session data asynchronously
      const res = await fetch(API_BASE + '/api/inbox', {
        headers: { 'Authorization': 'Bearer ' + authToken }
      });
      const data = await res.json();
      const session = (data.sessions || []).find(s => s.id === chatId);

      if (!session) {
        showToast('Session not found in inbox.', 'warning');
        return;
      }

      // Update UI with session data
      currentSessionId = chatId;
      selectedMentor = session.other_user?.name || 'Mentor';
      selectedMentorData = {
        id: session.mentor_id,
        name: session.other_user?.name || 'Mentor',
        avatar: session.other_user?.avatar_url || '/images/professor.png',
        avatar_url: session.other_user?.avatar_url || '/images/professor.png'
      };

      // Clear loading indicator and set up
      document.getElementById('chatContainer').innerHTML = '';
      document.getElementById('chatAvatarImg').src = selectedMentorData.avatar;
      document.querySelector('#chatPage h2').textContent = `Chat with ${selectedMentorData.name}`;
      setStudentChatLockState(!!isSessionCompleted(session), completedChatSessionIds.has(chatId) && !session.is_resolved ? 'ended' : 'resolved');

      // Reset message tracking for new chat
      chatMessageMap = {};
      lastMessageId = null;
      
      // Load messages asynchronously in background
      loadChatHistory(chatId, true);
      startChatPolling(chatId);
      resetIdleTimer();
    } catch (err) {
      console.error('Open chat error:', err);
      showToast('Failed to open chat', 'error');
    }
  }

  if (notifBtn) {
    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      notifDropdown.classList.toggle('show');
      if (notifDropdown.classList.contains('show')) fetchStudentNotifications();
    });
    document.addEventListener('click', () => notifDropdown.classList.remove('show'));
    notifDropdown.addEventListener('click', (e) => e.stopPropagation());
  }

  async function fetchStudentNotifications() {
    if (!authToken) return;
    try {
      const res = await fetch(API_BASE + '/api/notifications', {
        headers: { 'Authorization': 'Bearer ' + authToken }
      });
      const data = await res.json();
      studentNotifications = data.notifications || [];
      renderStudentNotifications();
    } catch (err) { console.error('Notif fetch error:', err); }
  }

  async function fetchNotifications() {
    return fetchStudentNotifications();
  }

  function renderStudentNotifications() {
    if (!notifBadge || !notifList) return;
    const unread = studentNotifications.filter(n => !n.is_read).length;
    if (unread > 0) {
      notifBadge.textContent = unread > 9 ? '9+' : unread;
      notifBadge.style.display = 'flex';
    } else { notifBadge.style.display = 'none'; }

    if (studentNotifications.length === 0) {
      notifList.innerHTML = '<p class="notif-empty">No new notifications</p>';
      return;
    }
    notifList.innerHTML = studentNotifications.map(n => {
      const notifType = String(n.type || '').toUpperCase();
      const isAssigned = notifType === 'ASSIGNED';
      const isResolved = notifType === 'RESOLVED';
      const isReopened = notifType === 'REOPENED';
      const badge = isAssigned
        ? '<span class="notif-type-badge assigned">ASSIGNED</span>'
        : (isResolved
          ? '<span class="notif-type-badge assigned" style="background:#34c759;">RESOLVED</span>'
          : (isReopened ? '<span class="notif-type-badge assigned" style="background:#007aff;">REOPENED</span>' : ''));
      const esc = (str) => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `
        <div class="notif-item ${n.is_read ? '' : 'unread'}" onclick="handleStudentNotifClick('${n.id}', '${n.chat_id || ''}', '${notifType}')">
          <div class="notif-content">
            <div class="notif-text">${badge}${esc(n.text)}</div>
            <div class="notif-time">${new Date(n.created_at).toLocaleTimeString()}</div>
          </div>
          ${n.is_read ? '' : '<div class="unread-dot"></div>'}
        </div>
      `;
    }).join('');
  }

  window.handleStudentNotifClick = async function(id, chatId, notifType) {
    if (!authToken) return;
    try {
      await markNotificationRead(id);
      studentNotifications = studentNotifications.map(n => n.id === id ? { ...n, is_read: true } : n);
      renderStudentNotifications();
      
      if (chatId) {
        if (notifType === 'REOPENED') {
          removeSessionCompleted(chatId);
          currentChatLockReason = currentSessionId === chatId ? null : currentChatLockReason;
        }
        await openStudentChat(chatId);
      }
    } catch (err) { console.error(err); }
  };

  function setupStudentRealtime() {
    if (!supabase || !authUser) return;
    
    console.log(`[DEBUG] Student Realtime listener for: ${authUser.id}`);
    
    supabase.channel('student_notifs')
      .on('postgres_changes', { 
        event: 'INSERT', 
        schema: 'public', 
        table: 'notifications', 
        filter: 'recipient_id=eq.' + authUser.id 
      }, (p) => {
        console.log('[DEBUG] Student Notification Received:', p.new);
        const notifType = String(p.new.type || '').toUpperCase();
        showToast(p.new.text, notifType === 'ASSIGNED' ? 'success' : 'info');
        if (notifType === 'REOPENED' && p.new.chat_id) {
          removeSessionCompleted(p.new.chat_id);
          if (currentSessionId === p.new.chat_id) {
            setStudentChatLockState(false);
            loadChatHistory(p.new.chat_id, false);
          }
        }
        fetchStudentNotifications();
        if (notifType === 'RESOLVED' && p.new.chat_id) {
          showResolutionReviewPopup(p.new.chat_id, p.new.id);
        }
      })
      .subscribe();
  }

  // --- Initialize extra logic ---
  if (authToken && authUser) {
    setupStudentRealtime();
    fetchStudentNotifications();
  }

  // ── Inbox System ───────────────────────────────────────────────────────────
  let inboxSessions = [];
  let currentInboxFilter = 'all';
  let currentInboxSearch = '';
  let currentInboxTab = 'primary';
  const navInboxBtn = document.getElementById('navInboxBtn');
  const inboxPage = document.getElementById('inboxPage');

  if (navInboxBtn) {
    navInboxBtn.addEventListener('click', () => {
      // Hide all other sections
      document.querySelectorAll('body > div:not(.nav-profile-wrapper):not(.toast-container)').forEach(div => div.style.display = 'none');
      inboxPage.style.display = 'block';
      document.getElementById('studentNavbar').style.display = 'flex';
      document.getElementById('profileWrapperFixed').style.display = 'block';
      fetchInbox();
    });

    document.getElementById('backFromInboxBtn')?.addEventListener('click', () => {
      inboxPage.style.display = 'none';
      document.getElementById('mentorSelection').style.display = 'block';
      fetchRecommendations();
      fetchPastConversations();
    });
  }

  async function fetchInbox() {
    try {
      const res = await fetch(API_BASE + '/api/inbox', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      const data = await res.json();
      inboxSessions = data.sessions || [];
      renderInbox(currentInboxFilter, currentInboxSearch);
    } catch (err) { console.error('Inbox fetch error:', err); }
  }

  function buildInboxItem(session) {
    const user = session.other_user || {};
    const time = session.last_message_at ? new Date(session.last_message_at).toLocaleDateString([], {hour:'2-digit', minute:'2-digit'}) : '';
    const resolvedBadge = isSessionCompleted(session) ? '<span class="inbox-unread-count inbox-completed-badge">Completed</span>' : '';
    return `
      <div class="inbox-item" onclick="window.startChatFromInbox('${session.id}', '${user.name}', '${user.avatar_url || '/images/professor.png'}')">
        <div class="inbox-avatar">
          <img src="${user.avatar_url || '/images/professor.png'}" alt="${user.name}">
          ${user.is_online ? '<div class="status-dot-online"></div>' : ''}
        </div>
        <div class="inbox-info">
          <div class="inbox-info-top">
            <span class="inbox-name">${user.name || user.username || 'Student'}</span>
            <span class="inbox-time">${time}</span>
          </div>
          <div class="inbox-message-preview">
            <span class="inbox-msg-text">${session.last_message || 'No messages yet'}</span>
            ${!isSessionCompleted(session) && session.unread_count > 0 ? `<span class="inbox-unread-count">${session.unread_count}</span>` : ''}
            ${resolvedBadge}
          </div>
        </div>
      </div>
    `;
  }

  function renderInbox(filter = 'all', search = '') {
    const list = document.getElementById('inboxList');
    if (!list) return;

    currentInboxFilter = filter;
    currentInboxSearch = search;

    let filtered = inboxSessions;
    if (filter === 'unread') filtered = filtered.filter(s => !isSessionCompleted(s) && s.unread_count > 0);
    if (search) {
      const s = search.toLowerCase();
      filtered = filtered.filter(session => 
        (session.other_user?.name || '').toLowerCase().includes(s) || 
        (session.other_user?.username || '').toLowerCase().includes(s) ||
        (session.last_message || '').toLowerCase().includes(s)
      );
    }

    let displayedSessions = filtered;
    if (currentInboxTab === 'primary') {
      displayedSessions = filtered.filter(session => !isSessionCompleted(session));
    } else if (currentInboxTab === 'completed') {
      displayedSessions = filtered.filter(session => isSessionCompleted(session));
    }

    if (displayedSessions.length === 0) {
      list.innerHTML = `<p class="notif-empty">${search ? 'No matches found' : 'No conversations yet'}</p>`;
    } else {
      list.innerHTML = displayedSessions.map(buildInboxItem).join('');
    }

    // Update unread badge in nav
    const totalUnread = inboxSessions.reduce((acc, s) => acc + (s.unread_count || 0), 0);
    const badge = document.getElementById('inboxBadge');
    if (badge) {
       badge.textContent = totalUnread > 9 ? '9+' : totalUnread;
       badge.style.display = totalUnread > 0 ? 'block' : 'none';
    }
  }

  window.startChatFromInbox = (sessionId, name, avatar) => {
    const session = inboxSessions.find(s => s.id === sessionId);
    currentSessionId = sessionId;
    selectedMentor = name;
    selectedMentorData = {
      id: session?.mentor_id,
      name,
      avatar,
      avatar_url: avatar
    };
    
    // Save inbox scroll position before leaving
    const inboxList = document.getElementById('inboxList');
    if (inboxList) {
      inboxScrollPos = inboxList.scrollTop;
    }
    
    setStudentChatLockState(!!(session && isSessionCompleted(session)), completedChatSessionIds.has(sessionId) && !session?.is_resolved ? 'ended' : 'resolved');
    
    // Reset message tracking for new chat
    chatMessageMap = {};
    lastMessageId = null;
    
    inboxPage.style.display = 'none';
    const chatPage = document.getElementById('chatPage');
    chatPage.style.display = 'block';
    document.getElementById('chatAvatarImg').src = avatar;
    document.querySelector('#chatPage h2').textContent = `Chat with ${name}`;
    document.getElementById('chatContainer').innerHTML = '<div class="message-loading">Loading messages...</div>';
    
    // Mark as read
    fetch(`${API_BASE}/api/messages/read`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
      body: JSON.stringify({ chat_id: sessionId })
    });

    // Load messages asynchronously
    loadChatHistory(sessionId, true);
    startChatPolling(sessionId);
    setupRealtime(sessionId);
  };

  document.getElementById('inboxSearchInput')?.addEventListener('input', (e) => {
    renderInbox(currentInboxFilter, e.target.value);
  });

  document.querySelectorAll('.filter-btn[data-inbox-filter]').forEach(btn => {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.filter-btn[data-inbox-filter]').forEach(b => b.classList.remove('active'));
      this.classList.add('active');
      renderInbox(this.dataset.inboxFilter || 'all', currentInboxSearch);
    });
  });

  document.querySelectorAll('.inbox-tab-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.inbox-tab-btn[data-tab]').forEach(b => b.classList.remove('active'));
      this.classList.add('active');
      currentInboxTab = this.dataset.tab || 'primary';
      renderInbox(currentInboxFilter, currentInboxSearch);
    });
  });

  // ── Supabase Realtime & Typing ──────────────────────────────────────────────
  let realtimeChannel = null;
  let typingTimeout = null;

  function setupRealtime(sessionId) {
    if (realtimeChannel) realtimeChannel.unsubscribe();
    if (!window.supabaseClient) return;

    realtimeChannel = window.supabaseClient.channel(`chat:${sessionId}`)
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload.userId !== authUser.id) {
          showTypingStatus(payload.isTyping ? `${payload.name} is typing...` : '');
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `chat_id=eq.${sessionId}` }, (payload) => {
        if (payload.new.sender_id !== authUser.id) {
          appendMessage(payload.new);
          fetchInbox(); // Refresh inbox list too
        }
      })
      .subscribe();
  }

  function showTypingStatus(text) {
    let el = document.getElementById('typingStatus');
    if (!el) {
      el = document.createElement('div');
      el.id = 'typingStatus';
      el.className = 'typing-status';
      document.getElementById('chatContainer').parentNode.insertBefore(el, document.getElementById('chatForm'));
    }
    el.textContent = text;
  }

  document.getElementById('questionInput')?.addEventListener('input', () => {
    if (!realtimeChannel) return;
    
    // Broadcast typing start
    realtimeChannel.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: authUser.id, name: authUser.name, isTyping: true }
    });

    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      realtimeChannel.send({
        type: 'broadcast',
        event: 'typing',
        payload: { userId: authUser.id, isTyping: false }
      });
    }, 2000);
  });

  // Global Notification Listener
  function setupGlobalRealtime() {
    if (!window.supabaseClient || !authUser) return;
    
    window.supabaseClient.channel('global_notifs')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${authUser.id}` }, (payload) => {
        showToast(payload.new.text, 'info');
        fetchNotifications();
      })
      .subscribe();
  }

  // Hook into auth success
  const originalInitApp = window.initApp;
  window.initApp = async function() {
        if (!authToken || !authUser) {
          window.location.href = 'index.html';
          return;
        }
        setupGlobalRealtime();
        fetchNotifications();
        fetchInbox();
  };
  
  if (authUser) {
    setupGlobalRealtime();
    fetchNotifications();
    fetchInbox();
  }

  // Renaming POSH Role
  const poshElements = document.querySelectorAll('.avatar-option[data-category="POSH"] p, #reviewMentorCategory');
  poshElements.forEach(el => {
    if (el.textContent.includes('Compliance Officer')) el.textContent = 'POSH Mentor';
    if (el.textContent === 'POSH') el.textContent = 'POSH Mentor';
  });

  // ── FAQ Accordion Logic (Shared) ──────────────────────────────────────────
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.faq-question');
    if (!btn) return;

    const faqItem = btn.closest('.faq-item');
    const answer = btn.nextElementSibling;
    const isOpen = answer.style.display === 'block';
    
    // Close others in the same list
    const parentList = btn.closest('.faq-list');
    parentList.querySelectorAll('.faq-answer').forEach(a => a.style.display = 'none');
    parentList.querySelectorAll('.faq-item').forEach(i => i.classList.remove('active'));
    
    if (!isOpen) {
      answer.style.display = 'block';
      faqItem.classList.add('active');
    }
  });

  // Periodic heartbeat for online status
  setInterval(() => {
    if (authToken) {
      fetch(API_BASE + '/api/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ is_online: true })
      });
    }
  }, 60000);

  // ── Logout Handler ──────────────────────────────────────────────
  document.getElementById('dropLogout')?.addEventListener('click', () => {
    localStorage.clear();
    window.location.reload();
  });
}

console.log('--- app.js: Logic fully enhanced ---');


