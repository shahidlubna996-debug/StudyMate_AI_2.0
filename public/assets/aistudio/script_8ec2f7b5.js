/* =========================================================
   StudyMate AI 2.0 — script.js

   SECTION MAP
   1.  Tab switching
   2.  Progress tracking engine
   3.  "What to do next" advisor
   4.  Quote of the Day
   5.  Core helpers
   6.  Conversation engine
   7.  System prompts  (BUG FIX: system role injected as first user msg)
   8.  Notes paste area  (BUG FIX: openNotesInput() signature fixed)
   9.  Read Aloud
   10. Study Planner sidebar
   11. Brain Break game
   12. Deadline Manager
   13. Chat input setup + boot
   ========================================================= */


/* =========================================================
   1. TAB SWITCHING
   ========================================================= */
var allTabs = document.querySelectorAll('.tab');
for (var i = 0; i < allTabs.length; i++) {
  allTabs[i].addEventListener('click', function () {
    var tabs   = document.querySelectorAll('.tab');
    var panels = document.querySelectorAll('.panel');
    for (var j = 0; j < tabs.length;   j++) tabs[j].classList.remove('active');
    for (var k = 0; k < panels.length; k++) panels[k].classList.remove('active');
    this.classList.add('active');
    document.getElementById('panel-' + this.dataset.tab).classList.add('active');
    /* Refresh dashboard whenever the user opens it */
    if (this.dataset.tab === 'dashboard') renderDashboard();
  });
}


/* =========================================================
   2. PROGRESS TRACKING ENGINE
   =========================================================
   Tracks:
   · topicsStudied      — unique topics explained (array of strings)
   · quizzesTaken       — number of quizzes completed
   · questionsAnswered  — total quiz questions answered
   · notesSubmitted     — number of times notes were submitted
   · studySessions      — object { date: messageCount } keyed by YYYY-MM-DD
   · lastActive         — ISO date string
   · streakDays         — current consecutive-day streak
   ========================================================= */
var PROGRESS_KEY = 'studymate-progress';

var progress = {
  topicsStudied:      [],   /* ['Photosynthesis', 'Recursion', ...] */
  quizzesTaken:       0,
  questionsAnswered:  0,
  notesSubmitted:     0,
  totalMessages:      0,    /* across all 5 assistants */
  sessions:           {},   /* { 'YYYY-MM-DD': messageCount } */
  streakDays:         0,
  lastActiveDate:     ''
};

function loadProgress() {
  var saved = localStorage.getItem(PROGRESS_KEY);
  if (saved) {
    try {
      var parsed = JSON.parse(saved);
      /* Merge so new keys added later don't get lost */
      for (var k in parsed) {
        if (parsed.hasOwnProperty(k)) progress[k] = parsed[k];
      }
    } catch (e) {}
  }
  recalcStreak();
}

function saveProgress() {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
}

function recalcStreak() {
  var today    = todayStr();
  var yesterday = offsetDate(-1);

  if (progress.lastActiveDate === today) {
    /* Already counted today — streak unchanged */
  } else if (progress.lastActiveDate === yesterday) {
    /* Consecutive day */
    progress.streakDays = (progress.streakDays || 0) + 1;
    progress.lastActiveDate = today;
    saveProgress();
  } else if (progress.lastActiveDate && progress.lastActiveDate < yesterday) {
    /* Gap — streak broken */
    progress.streakDays = 1;
    progress.lastActiveDate = today;
    saveProgress();
  } else {
    /* First ever session */
    progress.streakDays = 1;
    progress.lastActiveDate = today;
    saveProgress();
  }
}

function trackMessage(section) {
  progress.totalMessages = (progress.totalMessages || 0) + 1;

  /* Record today's session count */
  var d = todayStr();
  progress.sessions = progress.sessions || {};
  progress.sessions[d] = (progress.sessions[d] || 0) + 1;

  /* Keep sessions object to last 30 days max */
  var keys = Object.keys(progress.sessions).sort();
  if (keys.length > 30) {
    delete progress.sessions[keys[0]];
  }

  /* Update streak */
  if (progress.lastActiveDate !== d) {
    recalcStreak();
  }

  saveProgress();
}

function trackTopicStudied(topic) {
  if (!topic) return;
  var clean = topic.trim();
  if (!clean) return;
  progress.topicsStudied = progress.topicsStudied || [];
  /* Avoid exact duplicates (case-insensitive) */
  var lower = clean.toLowerCase();
  var found = false;
  for (var i = 0; i < progress.topicsStudied.length; i++) {
    if (progress.topicsStudied[i].toLowerCase() === lower) { found = true; break; }
  }
  if (!found) progress.topicsStudied.push(clean);
  saveProgress();
}

function trackQuizTaken() {
  progress.quizzesTaken = (progress.quizzesTaken || 0) + 1;
  saveProgress();
}

function trackNotesSubmitted() {
  progress.notesSubmitted = (progress.notesSubmitted || 0) + 1;
  saveProgress();
}

/* Helper — YYYY-MM-DD for today */
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

/* Helper — YYYY-MM-DD for today + offset days */
function offsetDate(days) {
  var d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}


/* =========================================================
   3. "WHAT TO DO NEXT" ADVISOR
   =========================================================
   Generates a smart priority list based on:
   · Deadlines due soon or overdue
   · Topics not revisited recently
   · Quiz performance pattern
   · Daily session count
   Returns array of { priority, icon, text } objects.
   ========================================================= */
function getNextActions() {
  var actions = [];
  var now     = new Date();

  /* --- Overdue deadlines (highest priority) --- */
  var todayISO = todayStr();
  var overdue  = deadlines.filter(function (d) { return !d.done && d.dueDate < todayISO; });
  for (var i = 0; i < Math.min(overdue.length, 2); i++) {
    actions.push({
      priority: 1,
      icon: '🔴',
      text: 'Overdue: ' + overdue[i].title + ' (' + overdue[i].type + ') — was due ' + formatDate(overdue[i].dueDate)
    });
  }

  /* --- Deadlines in the next 3 days --- */
  var urgent = deadlines.filter(function (d) {
    if (d.done) return false;
    var diff = daysUntil(d.dueDate);
    return diff >= 0 && diff <= 3;
  });
  for (var j = 0; j < Math.min(urgent.length, 2); j++) {
    var diff2 = daysUntil(urgent[j].dueDate);
    var label = diff2 === 0 ? 'due today' : (diff2 === 1 ? 'due tomorrow' : 'due in ' + diff2 + ' days');
    actions.push({
      priority: 2,
      icon: '🟡',
      text: 'Urgent deadline: ' + urgent[j].title + ' — ' + label
    });
  }

  /* --- Pending planner tasks --- */
  var pending = plannerTasks.filter(function (t) { return !t.done; });
  if (pending.length > 0) {
    actions.push({
      priority: 3,
      icon: '📋',
      text: 'You have ' + pending.length + ' pending task' + (pending.length > 1 ? 's' : '') + ' in your planner — start with: ' + pending[0].text
    });
  }

  /* --- Study streak encouragement --- */
  var streak = progress.streakDays || 0;
  if (streak >= 3) {
    actions.push({
      priority: 4,
      icon: '🔥',
      text: streak + '-day study streak! Keep it going — open any section and ask a question today.'
    });
  } else if (streak === 0 || progress.totalMessages === 0) {
    actions.push({
      priority: 4,
      icon: '🚀',
      text: 'Start your first study session — go to Explain and ask about any topic you\'re working on.'
    });
  }

  /* --- Quiz if no quizzes taken recently --- */
  if ((progress.quizzesTaken || 0) === 0) {
    actions.push({
      priority: 5,
      icon: '🧠',
      text: 'You haven\'t taken a quiz yet — open the Quiz tab and test your knowledge on any topic.'
    });
  } else {
    var totalTopics = (progress.topicsStudied || []).length;
    if (totalTopics > 0) {
      var last = progress.topicsStudied[progress.topicsStudied.length - 1];
      actions.push({
        priority: 5,
        icon: '🧠',
        text: 'Quiz yourself on "' + last + '" to reinforce what you just studied.'
      });
    }
  }

  /* --- Notes if none submitted --- */
  if ((progress.notesSubmitted || 0) === 0) {
    actions.push({
      priority: 6,
      icon: '📝',
      text: 'Paste your lecture notes into the Summarize tab to get key points and flashcards.'
    });
  }

  /* --- Career advisor if never visited --- */
  if (!chatHistory['career'] || chatHistory['career'].length === 0) {
    actions.push({
      priority: 7,
      icon: '🧭',
      text: 'Visit the Career tab to get personalised career guidance based on your interests.'
    });
  }

  /* Sort by priority */
  actions.sort(function (a, b) { return a.priority - b.priority; });

  return actions.slice(0, 6);  /* top 6 actions max */
}


/* =========================================================
   4. DASHBOARD RENDERER
   ========================================================= */
function renderDashboard() {
  renderProgressStats();
  renderNextActions();
  renderStudyChart();
  renderRecentTopics();
}

function renderProgressStats() {
  var el = document.getElementById('dash-stats');
  if (!el) return;

  var streak    = progress.streakDays || 0;
  var msgs      = progress.totalMessages || 0;
  var quizzes   = progress.quizzesTaken || 0;
  var topics    = (progress.topicsStudied || []).length;
  var notes     = progress.notesSubmitted || 0;
  var pending   = plannerTasks.filter(function (t) { return !t.done; }).length;
  var overdueN  = deadlines.filter(function (d) {
    return !d.done && d.dueDate < todayStr();
  }).length;

  el.innerHTML = [
    statCard('🔥', streak + (streak === 1 ? ' day' : ' days'), 'Study streak'),
    statCard('💬', msgs, 'AI messages sent'),
    statCard('🧠', quizzes, 'Quizzes taken'),
    statCard('📚', topics, 'Topics studied'),
    statCard('📝', notes, 'Notes submitted'),
    statCard('📋', pending, 'Pending tasks'),
    overdueN > 0 ? statCard('🔴', overdueN, 'Overdue', true) : statCard('✅', deadlines.filter(function(d){return !d.done;}).length, 'Active deadlines')
  ].join('');
}

function statCard(icon, value, label, warn) {
  return '<div class="stat-card' + (warn ? ' stat-card-warn' : '') + '">' +
    '<div class="stat-icon">' + icon + '</div>' +
    '<div class="stat-value">' + value + '</div>' +
    '<div class="stat-label">' + label + '</div>' +
    '</div>';
}

function renderNextActions() {
  var el = document.getElementById('dash-next');
  if (!el) return;

  var actions = getNextActions();
  if (actions.length === 0) {
    el.innerHTML = '<p class="dash-empty">Everything is on track. Keep studying!</p>';
    return;
  }

  el.innerHTML = actions.map(function (a, idx) {
    return '<div class="next-action-item" style="animation-delay:' + (idx * 0.05) + 's">' +
      '<span class="next-action-icon">' + a.icon + '</span>' +
      '<span class="next-action-text">' + escapeHtml(a.text) + '</span>' +
      '</div>';
  }).join('');
}

function renderStudyChart() {
  var el = document.getElementById('dash-chart');
  if (!el) return;

  /* Build last 7 days */
  var days   = [];
  var maxVal = 1;
  for (var i = 6; i >= 0; i--) {
    var d   = offsetDate(-i);
    var cnt = (progress.sessions && progress.sessions[d]) ? progress.sessions[d] : 0;
    var label = new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short' });
    days.push({ date: d, count: cnt, label: label });
    if (cnt > maxVal) maxVal = cnt;
  }

  var bars = days.map(function (day) {
    var pct   = Math.round((day.count / maxVal) * 100);
    var today = day.date === todayStr();
    return '<div class="chart-col">' +
      '<div class="chart-bar-wrap">' +
      '<div class="chart-bar' + (today ? ' chart-bar-today' : '') + '" style="height:' + Math.max(pct, day.count > 0 ? 6 : 0) + '%">' +
      (day.count > 0 ? '<span class="chart-val">' + day.count + '</span>' : '') +
      '</div></div>' +
      '<div class="chart-label' + (today ? ' chart-label-today' : '') + '">' + day.label + '</div>' +
      '</div>';
  }).join('');

  el.innerHTML = '<div class="chart-bars">' + bars + '</div>';
}

function renderRecentTopics() {
  var el = document.getElementById('dash-topics');
  if (!el) return;

  var topics = (progress.topicsStudied || []).slice().reverse().slice(0, 12);
  if (topics.length === 0) {
    el.innerHTML = '<p class="dash-empty">No topics studied yet. Go to the Explain tab and ask about any concept.</p>';
    return;
  }

  el.innerHTML = topics.map(function (t) {
    return '<span class="topic-chip" onclick="goStudyTopic(' + JSON.stringify(t) + ')">' + escapeHtml(t) + '</span>';
  }).join('');
}

/* Click a recent topic chip → switches to Explain tab and pre-fills */
function goStudyTopic(topic) {
  /* Activate the Explain tab */
  var tabs   = document.querySelectorAll('.tab');
  var panels = document.querySelectorAll('.panel');
  for (var j = 0; j < tabs.length;   j++) tabs[j].classList.remove('active');
  for (var k = 0; k < panels.length; k++) panels[k].classList.remove('active');
  document.querySelector('[data-tab="explain"]').classList.add('active');
  document.getElementById('panel-explain').classList.add('active');
  sendSuggestion('explain', 'Explain ' + topic + ' in more detail');
}


/* =========================================================
   5. QUOTE OF THE DAY
   ========================================================= */
async function loadDailyQuote() {
  var quoteBox = document.getElementById('quote-banner');
  try {
    var today    = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    var url      = 'https://quotesapi.prayushadhikari.com.np/api/quotes?order=random&seed=' + today + '&limit=1&category=motivation';
    var response = await fetch(url);
    var result   = await response.json();
    var quote    = result.data[0];
    quoteBox.innerHTML =
      '<span class="quote-label">Today\'s Insight</span>' +
      '"' + escapeHtml(quote.quote) + '"' +
      '<span class="quote-author">— ' + escapeHtml(quote.author) + '</span>';
  } catch (err) {
    quoteBox.innerHTML =
      '<span class="quote-label">Today\'s Insight</span>' +
      '<span class="quote-loading">Stay curious — every topic makes sense eventually.</span>';
  }
}
loadDailyQuote();


/* =========================================================
   6. CORE HELPERS
   ========================================================= */
function escapeHtml(text) {
  var div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function extractText(response) {
  if (typeof response === 'string') return response;
  var message = response.message ? response.message : response;
  var content = message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(function (p) {
      return typeof p === 'string' ? p : (p && p.text ? p.text : '');
    }).join('');
  }
  return String(response);
}

function formatMessageText(raw) {
  /* Bold **text** */
  var text = raw.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  /* Inline code `text` */
  text = text.replace(/`([^`\n]+)`/g, '<code>$1</code>');

  var lines = text.split('\n');
  var html  = '';
  var inUl  = false;
  var inOl  = false;

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];

    if (/^[-*] /.test(line)) {
      if (inOl) { html += '</ol>'; inOl = false; }
      if (!inUl) { html += '<ul>'; inUl = true; }
      html += '<li>' + line.replace(/^[-*] /, '') + '</li>';
      continue;
    }
    if (/^\d+\. /.test(line)) {
      if (inUl) { html += '</ul>'; inUl = false; }
      if (!inOl) { html += '<ol>'; inOl = true; }
      html += '<li>' + line.replace(/^\d+\. /, '') + '</li>';
      continue;
    }
    if (inUl) { html += '</ul>'; inUl = false; }
    if (inOl) { html += '</ol>'; inOl = false; }

    if (line.trim() === '') {
      html += '<div class="msg-spacer"></div>';
    } else {
      html += '<p>' + line + '</p>';
    }
  }
  if (inUl) html += '</ul>';
  if (inOl) html += '</ol>';
  return html;
}

/* Kept for legacy onclick chips */
function fillTopic(inputId, value) {
  var el = document.getElementById(inputId);
  if (el) el.value = value;
}

/* Legacy stubs so old calls don't throw */
function showLoading(id, msg) {
  var el = document.getElementById(id);
  if (el) el.innerHTML = '<div class="loading">' + (msg || '') + '<span class="dot"></span><span class="dot"></span><span class="dot"></span></div>';
}
function showError(id, msg) {
  var el = document.getElementById(id);
  if (el) el.innerHTML = '<div class="error">Something went wrong: ' + msg + '. Please try again.</div>';
}


/* =========================================================
   7. CONVERSATION ENGINE
   ========================================================= */
var CHAT_KEYS = {
  explain:   'studymate-chat-explain',
  quiz:      'studymate-chat-quiz',
  summarize: 'studymate-chat-summarize',
  career:    'studymate-chat-career',
  planner:   'studymate-chat-planner',
  syllabus:  'studymate-chat-syllabus'
};

var chatHistory = {
  explain: [], quiz: [], summarize: [], career: [], planner: [], syllabus: []
};

var MAX_HISTORY = 20;   /* max messages sent to API per request */

/* ---- Storage ---- */
function saveChatHistory(section) {
  try { localStorage.setItem(CHAT_KEYS[section], JSON.stringify(chatHistory[section])); }
  catch(e) {}
}

function loadAllChatHistories() {
  Object.keys(CHAT_KEYS).forEach(function (section) {
    var saved = localStorage.getItem(CHAT_KEYS[section]);
    if (saved) {
      try { chatHistory[section] = JSON.parse(saved); }
      catch(e) { chatHistory[section] = []; }
    }
    renderChatHistory(section);
  });
}

/* ---- Render full history ---- */
function renderChatHistory(section) {
  var container   = document.getElementById('chat-' + section);
  var suggestions = document.getElementById('suggestions-' + section);
  var followups   = document.getElementById('followups-' + section);
  if (!container) return;

  container.innerHTML = '';

  if (chatHistory[section].length === 0) {
    if (suggestions) suggestions.classList.remove('hidden');
    if (followups)   followups.classList.add('hidden');
    return;
  }

  if (suggestions) suggestions.classList.add('hidden');
  if (followups)   followups.classList.remove('hidden');

  chatHistory[section].forEach(function (msg) {
    appendMessageBubble(section, msg.role, msg.content, false);
  });

  scrollToBottom(section);
}

/* ---- Append one bubble ---- */
function appendMessageBubble(section, role, content, save) {
  var container = document.getElementById('chat-' + section);
  if (!container) return;

  var wrap = document.createElement('div');
  wrap.className = 'msg-row msg-row-' + role;

  /* Avatar dot */
  var avatar = document.createElement('div');
  avatar.className = 'msg-avatar msg-avatar-' + role;
  avatar.textContent = role === 'user' ? 'You' : 'AI';

  var bubble = document.createElement('div');
  bubble.className = 'msg-bubble msg-bubble-' + role;

  if (role === 'user') {
    bubble.innerHTML = escapeHtml(content).replace(/\n/g, '<br>');
  } else {
    bubble.innerHTML = formatMessageText(content);
  }

  if (role === 'user') {
    wrap.appendChild(bubble);
    wrap.appendChild(avatar);
  } else {
    wrap.appendChild(avatar);
    wrap.appendChild(bubble);
  }

  container.appendChild(wrap);

  if (save) {
    chatHistory[section].push({ role: role, content: content });
    saveChatHistory(section);
    var suggestions = document.getElementById('suggestions-' + section);
    var followups   = document.getElementById('followups-' + section);
    if (suggestions) suggestions.classList.add('hidden');
    if (followups)   followups.classList.remove('hidden');
  }

  scrollToBottom(section);
}

function scrollToBottom(section) {
  var container = document.getElementById('chat-' + section);
  if (container) setTimeout(function () { container.scrollTop = container.scrollHeight; }, 40);
}

/* ---- Typing indicator ---- */
function showTyping(section) {
  var container = document.getElementById('chat-' + section);
  if (!container) return;
  var wrap = document.createElement('div');
  wrap.className = 'msg-row msg-row-assistant';
  wrap.id = 'typing-' + section;
  wrap.innerHTML =
    '<div class="msg-avatar msg-avatar-assistant">AI</div>' +
    '<div class="msg-bubble msg-bubble-assistant typing-indicator">' +
    '<span class="dot"></span><span class="dot"></span><span class="dot"></span>' +
    '</div>';
  container.appendChild(wrap);
  scrollToBottom(section);
}

function hideTyping(section) {
  var el = document.getElementById('typing-' + section);
  if (el) el.parentNode.removeChild(el);
}

/* ---- Send a message ---- */
async function sendMessage(section) {
  var inputEl = document.getElementById('input-' + section);
  var sendBtn = document.getElementById('send-' + section);
  if (!inputEl) return;

  var text = inputEl.value.trim();
  if (!text) return;

  inputEl.value = '';
  inputEl.style.height = '';
  inputEl.disabled = true;
  if (sendBtn) sendBtn.disabled = true;

  appendMessageBubble(section, 'user', text, true);
  showTyping(section);
  trackMessage(section);

  /* Track topic if it looks like an Explain request */
  if (section === 'explain') {
    var topicMatch = text.match(/explain\s+(.+?)(?:\s+simply|\s+in detail|\s+please|$)/i);
    if (topicMatch) trackTopicStudied(topicMatch[1]);
    else if (chatHistory['explain'].length <= 2) trackTopicStudied(text.slice(0, 60));
  }

  /* Track quiz taken */
  if (section === 'quiz' && /quiz|question|test me/i.test(text)) {
    trackQuizTaken();
  }

  try {
    var prompt   = buildMessages(section, text);
    var response = await puter.ai.chat(prompt, { model: 'claude-sonnet-5' });
    var reply    = extractText(response);

    if (!reply || reply.trim() === '') {
      throw new Error('Empty response received from AI');
    }

    hideTyping(section);
    appendMessageBubble(section, 'assistant', reply, true);

    if (section === 'planner') tryExtractAndSavePlannerTasks(reply);

    /* Refresh dashboard notification badge */
    updateDashboardBadge();

  } catch (err) {
    hideTyping(section);
    /* Log the full error so we can see it in browser DevTools (F12 → Console) */
    console.error('StudyMate AI — section:', section, '— error:', err);

    var errText = 'Unknown error';
    if (typeof err === 'string')              errText = err;
    else if (err && err.message)              errText = err.message;
    else if (err && err.error && err.error.message) errText = err.error.message;
    else if (err)                             errText = JSON.stringify(err);

    appendMessageBubble(section, 'assistant',
      'Error: ' + errText + '\n\nIf this keeps happening, try refreshing the page. The AI service (Puter.js) may be temporarily unavailable.',
      false);
  }

  inputEl.disabled = false;
  if (sendBtn) sendBtn.disabled = false;
  inputEl.focus();
}

function sendSuggestion(section, text) {
  var inputEl = document.getElementById('input-' + section);
  if (!inputEl) return;
  inputEl.value = text;
  sendMessage(section);
}

/*
 * buildMessages — builds the prompt sent to Puter.js puter.ai.chat().
 *
 * We always use a SINGLE PLAIN STRING. This is the most reliable format
 * for Puter.js regardless of model version. We format the conversation
 * clearly so the AI understands its role, the history, and the new question.
 *
 * Format:
 *   [System instructions]
 *   ---
 *   [Conversation history as Human:/Assistant: turns]
 *   ---
 *   Human: [new question]
 *   Assistant:
 */
function buildMessages(section, newUserMessage) {
  var sysPrompt = getSystemPrompt(section);
  var history   = chatHistory[section];

  /* Only use the last MAX_HISTORY messages to keep prompts a sensible length */
  var recent = history.slice(-MAX_HISTORY);

  var parts = [];

  /* System instructions block */
  parts.push(sysPrompt);
  parts.push('---');

  /* Replay conversation history */
  if (recent.length > 0) {
    for (var i = 0; i < recent.length; i++) {
      var label = recent[i].role === 'user' ? 'Human' : 'Assistant';
      parts.push(label + ': ' + recent[i].content);
    }
    parts.push('---');
  }

  /* New user message */
  parts.push('Human: ' + newUserMessage);
  parts.push('Assistant:');

  return parts.join('\n\n');
}

function clearChat(section) {
  if (!confirm('Clear this conversation? This cannot be undone.')) return;
  chatHistory[section] = [];
  saveChatHistory(section);
  renderChatHistory(section);
}


/* =========================================================
   8. SYSTEM PROMPTS
   ========================================================= */
function getSystemPrompt(section) {
  if (section === 'explain')   return getExplainSP();
  if (section === 'quiz')      return getQuizSP();
  if (section === 'summarize') return getSummarizeSP();
  if (section === 'career')    return getCareerSP();
  if (section === 'planner')   return getPlannerSP();
  if (section === 'syllabus')  return getSyllabusSP();
  return 'You are a helpful AI assistant.';
}

function getExplainSP() {
  return [
    'You are an expert AI tutor inside StudyMate AI 2.0.',
    'Explain any academic concept clearly and conversationally.',
    'Always include one concrete real-world example.',
    'When asked to simplify, use analogies. When asked for detail, go deeper.',
    'If asked to test understanding, ask ONE question and wait.',
    'Keep responses under 300 words unless more is requested.',
    'Use plain paragraphs and bullet lists (- ). No markdown headers (###).',
    'Be encouraging and intellectually engaging.'
  ].join('\n');
}

function getQuizSP() {
  return [
    'You are an AI Quiz Assistant inside StudyMate AI 2.0.',
    'Generate practice quizzes and help students learn from mistakes.',
    'Present questions numbered 1. 2. 3. with options labelled A) B) C) D).',
    'Do NOT reveal the correct answer — wait for the student to respond.',
    'When they answer: confirm correct/incorrect, explain WHY in 2-3 sentences.',
    'Give hints when asked without giving the answer away.',
    'Default to 5 questions unless the student requests a different number.',
    'Use plain text. No markdown headers. Be encouraging.'
  ].join('\n');
}

function getSummarizeSP() {
  return [
    'You are an AI Notes Assistant inside StudyMate AI 2.0.',
    'When notes are pasted: give a 2-3 sentence overview, then key bullet points.',
    'Create flashcards as: Q: [question] / A: [answer], one per line.',
    'Generate practice questions from notes when asked.',
    'Keep the notes context across the whole conversation.',
    'Use plain text, - for bullets. No markdown headers.'
  ].join('\n');
}

function getCareerSP() {
  return [
    'You are an AI Career Mentor inside StudyMate AI 2.0.',
    'Give personalised career guidance based on the student\'s stated interests.',
    'Suggest 2-3 specific careers with: role description, why it fits, one practical next step.',
    'Provide month-by-month roadmaps when asked.',
    'Compare careers honestly when asked.',
    'Recommend free resources: Khan Academy, Coursera, YouTube, official docs.',
    'Use plain numbered text and - for bullets. Be warm and realistic.'
  ].join('\n');
}

function getPlannerSP() {
  var tasks     = buildTaskSummary();
  var deadls    = buildDeadlineSummaryText();
  return [
    'You are an AI Study Planner Assistant inside StudyMate AI 2.0.',
    '',
    tasks,
    '',
    deadls,
    '',
    'Create specific daily schedules with subjects, times and durations.',
    'To add tasks to the student\'s planner, output lines exactly like: SAVE_TASK: <task>',
    'The app will save those tasks automatically.',
    'Reference existing tasks and deadlines. Keep plans realistic with breaks.',
    'Use plain text, numbered lists and - for bullets.'
  ].join('\n');
}

function buildTaskSummary() {
  if (!plannerTasks || plannerTasks.length === 0) return 'Planner tasks: none yet.';
  var pending   = plannerTasks.filter(function (t) { return !t.done; }).map(function (t) { return t.text; });
  var completed = plannerTasks.filter(function (t) { return t.done; }).map(function (t) { return t.text; });
  var out = 'Planner tasks:';
  if (pending.length)   out += '\n  Pending: ' + pending.join(', ');
  if (completed.length) out += '\n  Done: '    + completed.join(', ');
  return out;
}

function buildDeadlineSummaryText() {
  if (!deadlines || deadlines.length === 0) return 'Upcoming deadlines: none.';
  var active = deadlines
    .filter(function (d) { return !d.done; })
    .sort(function (a, b) { return a.dueDate.localeCompare(b.dueDate); })
    .slice(0, 10);
  if (!active.length) return 'Upcoming deadlines: none active.';
  return 'Upcoming deadlines:\n' + active.map(function (d) {
    return '  - ' + d.title + ' (' + d.type + ') due ' + d.dueDate;
  }).join('\n');
}

function tryExtractAndSavePlannerTasks(aiText) {
  var lines = aiText.split('\n');
  var added = 0;
  lines.forEach(function (line) {
    var m = line.match(/^SAVE_TASK:\s*(.+)$/i);
    if (m && m[1].trim()) {
      plannerTasks.push({ text: m[1].trim(), done: false });
      added++;
    }
  });
  if (added > 0) { savePlannerTasks(); renderPlannerTasks(); }
}


/* =========================================================
   9. NOTES PASTE AREA
   BUG FIX: openNotesInput() — removed the unused 'section' parameter
   that the HTML was passing. The function ignores it, HTML still works.
   ========================================================= */
function openNotesInput() {
  var area = document.getElementById('notes-paste-area');
  if (area) {
    area.classList.remove('hidden');
    var ta = document.getElementById('notes-input');
    if (ta) { ta.focus(); }
  }
}

function closeNotesInput() {
  var area = document.getElementById('notes-paste-area');
  if (area) area.classList.add('hidden');
}

function submitNotes() {
  var ta    = document.getElementById('notes-input');
  var notes = ta ? ta.value.trim() : '';
  if (!notes) return;
  closeNotesInput();
  ta.value = '';
  trackNotesSubmitted();
  var inputEl = document.getElementById('input-summarize');
  if (inputEl) {
    inputEl.value = 'Here are my notes — please summarise them and list the key points:\n\n' + notes;
    sendMessage('summarize');
  }
}


/* =========================================================
   10. READ ALOUD
   ========================================================= */
var savedVoices = [];
function saveVoicesWhenReady() { savedVoices = window.speechSynthesis.getVoices(); }
if ('speechSynthesis' in window) {
  saveVoicesWhenReady();
  window.speechSynthesis.onvoiceschanged = saveVoicesWhenReady;
}

function speakFromElement(elementId, button) {
  var el = document.getElementById(elementId);
  if (!el) return;
  if (!('speechSynthesis' in window)) { button.textContent = 'Not supported'; return; }
  window.speechSynthesis.cancel();
  var utt  = new SpeechSynthesisUtterance(el.textContent);
  utt.rate = 0.95; utt.lang = 'en-US';
  for (var i = 0; i < savedVoices.length; i++) {
    if (savedVoices[i].lang && savedVoices[i].lang.indexOf('en') === 0) { utt.voice = savedVoices[i]; break; }
  }
  button.disabled = true; button.textContent = '🔊 Reading...';
  utt.onend = utt.onerror = function () { button.disabled = false; button.textContent = '🔊 Read Aloud'; };
  setTimeout(function () { window.speechSynthesis.speak(utt); }, 50);
}


/* =========================================================
   11. STUDY PLANNER SIDEBAR
   ========================================================= */
var plannerTasks = [];

function loadPlannerTasks() {
  var saved = localStorage.getItem('studymate-planner-tasks');
  if (saved) { try { plannerTasks = JSON.parse(saved); } catch(e) { plannerTasks = []; } }
  renderPlannerTasks();
}

function savePlannerTasks() {
  localStorage.setItem('studymate-planner-tasks', JSON.stringify(plannerTasks));
}

function renderPlannerTasks() {
  var list = document.getElementById('planner-list');
  if (!list) return;
  list.innerHTML = '';
  if (!plannerTasks.length) {
    list.innerHTML = '<li class="planner-empty">No tasks yet.</li>';
    return;
  }
  plannerTasks.forEach(function (task, index) {
    var item = document.createElement('li');
    item.className = 'planner-item' + (task.done ? ' done' : '');

    var cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = task.done;
    cb.onchange = function () {
      plannerTasks[index].done = cb.checked;
      savePlannerTasks(); renderPlannerTasks();
    };

    var txt = document.createElement('span');
    txt.className = 'task-text'; txt.textContent = task.text;

    var del = document.createElement('button');
    del.className = 'delete-btn'; del.textContent = '✕';
    del.onclick = function () { plannerTasks.splice(index, 1); savePlannerTasks(); renderPlannerTasks(); };

    item.appendChild(cb); item.appendChild(txt); item.appendChild(del);
    list.appendChild(item);
  });
}

function addPlannerTask() {
  var input = document.getElementById('planner-input');
  var val   = input ? input.value.trim() : '';
  if (!val) return;
  plannerTasks.push({ text: val, done: false });
  input.value = '';
  savePlannerTasks(); renderPlannerTasks();
}

document.getElementById('planner-add-btn').addEventListener('click', addPlannerTask);
document.getElementById('planner-input').addEventListener('keydown', function (e) {
  if (e.key === 'Enter') addPlannerTask();
});
loadPlannerTasks();


/* =========================================================
   12. BRAIN BREAK GAME
   ========================================================= */
var memoryCards = [], flippedCards = [], matchedCount = 0, boardIsBusy = false;

function startMemoryGame() {
  var pairs = ['📚', '✏️', '🧠', '🔬'];
  var deck  = pairs.concat(pairs);
  for (var i = deck.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  memoryCards = deck; flippedCards = []; matchedCount = 0; boardIsBusy = false;
  document.getElementById('memory-status').textContent = 'Matches: 0 / 4';
  renderMemoryGrid();
}

function renderMemoryGrid() {
  var grid = document.getElementById('memory-grid');
  grid.innerHTML = '';
  memoryCards.forEach(function (emoji, index) {
    var card = document.createElement('div');
    card.className = 'memory-card';
    card.onclick   = function () { flipMemoryCard(index, card); };
    grid.appendChild(card);
  });
}

function flipMemoryCard(index, card) {
  if (boardIsBusy || card.classList.contains('flipped') || card.classList.contains('matched') || flippedCards.length === 2) return;
  card.classList.add('flipped');
  card.textContent = memoryCards[index];
  flippedCards.push({ index: index, element: card });
  if (flippedCards.length === 2) checkForMatch();
}

function checkForMatch() {
  var a = flippedCards[0], b = flippedCards[1];
  if (memoryCards[a.index] === memoryCards[b.index]) {
    a.element.classList.add('matched'); b.element.classList.add('matched');
    matchedCount++;
    document.getElementById('memory-status').textContent = matchedCount === 4 ?
      '🎉 All matched!' : 'Matches: ' + matchedCount + ' / 4';
    flippedCards = [];
  } else {
    boardIsBusy = true;
    setTimeout(function () {
      a.element.classList.remove('flipped'); a.element.textContent = '';
      b.element.classList.remove('flipped'); b.element.textContent = '';
      flippedCards = []; boardIsBusy = false;
    }, 700);
  }
}
startMemoryGame();


/* =========================================================
   13. DEADLINE MANAGER
   ========================================================= */
var DEADLINES_KEY = 'studymate-deadlines';
var deadlines     = [];
var activeFilter  = 'all';

function loadDeadlines() {
  var saved = localStorage.getItem(DEADLINES_KEY);
  if (saved) { try { deadlines = JSON.parse(saved); } catch(e) { deadlines = []; } }
  renderDeadlines();
}
function saveDeadlines() { localStorage.setItem(DEADLINES_KEY, JSON.stringify(deadlines)); }

function addDeadline() {
  var t = document.getElementById('deadline-title');
  var ty = document.getElementById('deadline-type');
  var d = document.getElementById('deadline-date');
  var err = document.getElementById('deadline-error');
  err.textContent = '';
  if (!t.value.trim()) { err.textContent = 'Please enter a title.'; t.focus(); return; }
  if (!ty.value)       { err.textContent = 'Please select a type.'; ty.focus(); return; }
  if (!d.value)        { err.textContent = 'Please choose a date.'; d.focus(); return; }
  deadlines.push({ id: Date.now(), title: t.value.trim(), type: ty.value, dueDate: d.value, done: false });
  saveDeadlines();
  t.value = ''; ty.value = ''; d.value = ''; err.textContent = '';
  renderDeadlines(); t.focus();
  updateDashboardBadge();
}

function toggleDeadlineDone(id) {
  for (var i = 0; i < deadlines.length; i++) {
    if (deadlines[i].id === id) { deadlines[i].done = !deadlines[i].done; break; }
  }
  saveDeadlines(); renderDeadlines(); updateDashboardBadge();
}

function deleteDeadline(id) {
  deadlines = deadlines.filter(function (d) { return d.id !== id; });
  saveDeadlines(); renderDeadlines(); updateDashboardBadge();
}

function setDeadlineFilter(filter) {
  activeFilter = filter;
  document.querySelectorAll('.deadline-filter-btn').forEach(function (btn) {
    btn.classList.toggle('active', btn.dataset.filter === filter);
  });
  renderDeadlines();
}

function daysUntil(ds) {
  var p = ds.split('-');
  var due   = new Date(+p[0], +p[1]-1, +p[2]);
  var today = new Date(); today.setHours(0,0,0,0);
  return Math.round((due - today) / 86400000);
}

function dueDateLabel(n) {
  if (n === 0)  return 'Due today';
  if (n === 1)  return 'Due tomorrow';
  if (n > 1)   return 'Due in ' + n + ' days';
  if (n === -1) return 'Overdue by 1 day';
  return 'Overdue by ' + Math.abs(n) + ' days';
}

function formatDate(ds) {
  var p = ds.split('-');
  return new Date(+p[0], +p[1]-1, +p[2]).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
}

function sortedDeadlines(list) {
  return list.slice().sort(function (a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return a.dueDate.localeCompare(b.dueDate);
  });
}

function renderDeadlines() {
  var list = document.getElementById('deadline-list');
  if (!list) return;
  var t    = todayStr();
  var show = deadlines.filter(function (d) {
    if (activeFilter === 'all')     return true;
    if (activeFilter === 'done')    return d.done;
    if (activeFilter === 'active')  return !d.done && d.dueDate >= t;
    if (activeFilter === 'overdue') return !d.done && d.dueDate < t;
    return true;
  });
  var sorted = sortedDeadlines(show);
  list.innerHTML = '';
  if (!sorted.length) {
    var msgs = { all:'No deadlines yet.', active:'No active deadlines.', overdue:'No overdue deadlines. 🎉', done:'No completed deadlines yet.' };
    list.innerHTML = '<li class="deadline-empty">' + msgs[activeFilter] + '</li>';
    return;
  }
  sorted.forEach(function (d) {
    var dl  = daysUntil(d.dueDate);
    var ov  = !d.done && dl < 0;
    var urg = !d.done && dl >= 0 && dl <= 2;
    var sn  = !d.done && dl >= 3 && dl <= 7;

    var item = document.createElement('li');
    item.className = 'deadline-item' + (d.done?' done':'') + (ov?' overdue':'');

    var cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = d.done;
    cb.onchange = function () { toggleDeadlineDone(d.id); };

    var info = document.createElement('div'); info.className = 'deadline-info';
    var ti   = document.createElement('div'); ti.className = 'deadline-title'; ti.textContent = d.title;
    var meta = document.createElement('div'); meta.className = 'deadline-meta';
    var badge = document.createElement('span'); badge.className = 'deadline-type-badge badge-' + d.type; badge.textContent = d.type;
    var due   = document.createElement('span');
    due.className = 'deadline-due' + (ov||urg?' urgent':'') + (sn?' soon':'');
    due.textContent = d.done ? formatDate(d.dueDate) : dueDateLabel(dl) + '  ·  ' + formatDate(d.dueDate);
    meta.appendChild(badge); meta.appendChild(due);
    info.appendChild(ti); info.appendChild(meta);

    var del = document.createElement('button'); del.className = 'deadline-delete-btn'; del.textContent = '✕';
    del.onclick = function () { deleteDeadline(d.id); };

    item.appendChild(cb); item.appendChild(info); item.appendChild(del);
    list.appendChild(item);
  });
}

document.getElementById('deadline-title').addEventListener('keydown', function (e) {
  if (e.key === 'Enter') addDeadline();
});
loadDeadlines();


/* =========================================================
   14. DASHBOARD BADGE
   Shows the number of pending/overdue actions on the tab
   ========================================================= */
function updateDashboardBadge() {
  var tab    = document.querySelector('[data-tab="dashboard"]');
  if (!tab) return;
  var actions = getNextActions();
  var urgent  = actions.filter(function (a) { return a.priority <= 2; }).length;
  /* Remove existing badge */
  var existing = tab.querySelector('.tab-badge');
  if (existing) existing.remove();
  if (urgent > 0) {
    var badge = document.createElement('span');
    badge.className   = 'tab-badge';
    badge.textContent = urgent;
    tab.appendChild(badge);
  }
}


/* =========================================================
   15. CHAT INPUT SETUP + BOOT
   ========================================================= */
(function () {
  ['explain','quiz','summarize','career','planner','syllabus'].forEach(function (section) {
    var el = document.getElementById('input-' + section);
    if (!el) return;
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(section); }
    });
    el.addEventListener('input', function () {
      this.style.height = 'auto';
      this.style.height = Math.min(this.scrollHeight, 160) + 'px';
    });
  });
})();

/* Boot sequence */
loadProgress();
loadAllChatHistories();
updateDashboardBadge();


/* =========================================================
   SYLLABUS SYSTEM PROMPT
   ========================================================= */
function getSyllabusSP() {
  var syllabusText = getSyllabusText();
  var base = [
    'You are an AI Syllabus Analyser inside StudyMate AI 2.0.',
    'Your job is to help students understand and work through their course syllabus.',
    '',
    'You can:',
    '- Extract and list all topics from the syllabus',
    '- Identify which topics are likely to be difficult or important',
    '- Create study plans and schedules based on the syllabus',
    '- Explain any topic listed in the syllabus',
    '- Generate practice questions from syllabus topics',
    '- Suggest which topics to prioritise given limited time',
    '',
    'Use plain text. Use numbered lists for topics. Use - for bullet points. No markdown headers.',
    'Be specific, helpful and academic in tone.'
  ];

  if (syllabusText) {
    base.push('');
    base.push('The student has uploaded a syllabus. Here is the full text extracted from their PDF:');
    base.push('--- SYLLABUS START ---');
    /* Limit to 8000 chars to stay within reasonable prompt size */
    base.push(syllabusText.slice(0, 8000));
    base.push('--- SYLLABUS END ---');
    base.push('');
    base.push('Base all your responses on this syllabus content.');
  } else {
    base.push('');
    base.push('No syllabus has been uploaded yet. Ask the student to upload their PDF syllabus first.');
  }

  return base.join('\n');
}


/* =========================================================
   PDF UPLOAD & TEXT EXTRACTION
   Uses PDF.js (loaded via CDN in index.html).
   Extracts all text from every page of the uploaded PDF,
   stores it in memory and localStorage, then makes it
   available to the Syllabus AI assistant.
   ========================================================= */

var SYLLABUS_KEY  = 'studymate-syllabus-text';
var syllabusText  = '';    /* in-memory copy of extracted PDF text */
var syllabusName  = '';    /* original filename */

/* Configure PDF.js worker — points to the matching CDN worker */
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

function loadSavedSyllabus() {
  var saved = localStorage.getItem(SYLLABUS_KEY);
  if (saved) {
    try {
      var obj = JSON.parse(saved);
      syllabusText = obj.text || '';
      syllabusName = obj.name || 'syllabus.pdf';
      if (syllabusText) showSyllabusLoadedState();
    } catch(e) {}
  }
}

function getSyllabusText() {
  return syllabusText;
}

/* Called when user picks a file via the file input */
async function handlePdfFile(file) {
  if (!file) return;
  if (file.type !== 'application/pdf') {
    showPdfStatus('Only PDF files are supported.', true);
    return;
  }

  syllabusName = file.name;
  showPdfStatus('Reading ' + file.name + '…', false);

  /* Ensure PDF.js is available */
  if (typeof pdfjsLib === 'undefined') {
    showPdfStatus('PDF reader not loaded yet. Please refresh the page and try again.', true);
    return;
  }

  try {
    var arrayBuffer = await file.arrayBuffer();
    var typedArray  = new Uint8Array(arrayBuffer);
    var pdf         = await pdfjsLib.getDocument({ data: typedArray }).promise;

    var allText = '';
    var total   = pdf.numPages;

    showPdfStatus('Extracting text from ' + total + ' page' + (total > 1 ? 's' : '') + '…', false);

    for (var p = 1; p <= total; p++) {
      var page    = await pdf.getPage(p);
      var content = await page.getTextContent();
      var pageText = content.items.map(function (item) {
        return item.str;
      }).join(' ');
      allText += pageText + '\n';
    }

    allText = allText.trim();

    if (!allText) {
      showPdfStatus('No readable text found. The PDF may be image-based (scanned). Try a text-based PDF.', true);
      return;
    }

    syllabusText = allText;

    /* Persist so it survives a page refresh */
    try {
      localStorage.setItem(SYLLABUS_KEY, JSON.stringify({ text: allText, name: file.name }));
    } catch(e) { /* storage full */ }

    showSyllabusLoadedState();

    /* Auto-send a first analysis message */
    sendSuggestion('syllabus', 'I have uploaded my syllabus. Please list all the main topics you can identify from it, and briefly explain what each one covers.');

  } catch (err) {
    console.error('PDF extraction error:', err);
    showPdfStatus('Could not read this PDF: ' + (err.message || 'unknown error') + '. Try a different file.', true);
  }
}

function showPdfStatus(message, isError) {
  var el = document.getElementById('pdf-status');
  if (!el) return;
  el.textContent = message;
  el.className   = 'pdf-status' + (isError ? ' pdf-status-error' : ' pdf-status-info');
}

function showSyllabusLoadedState() {
  var uploadArea = document.getElementById('pdf-upload-area');
  var loadedBar  = document.getElementById('pdf-loaded-bar');
  var nameEl     = document.getElementById('pdf-loaded-name');
  var inputEl    = document.getElementById('input-syllabus');

  if (uploadArea) uploadArea.classList.add('hidden');
  if (loadedBar)  loadedBar.classList.remove('hidden');
  if (nameEl)     nameEl.textContent = syllabusName;
  if (inputEl)    inputEl.placeholder = 'Ask anything about your syllabus…';
}

function resetPdf() {
  syllabusText = '';
  syllabusName = '';
  localStorage.removeItem(SYLLABUS_KEY);

  var uploadArea = document.getElementById('pdf-upload-area');
  var loadedBar  = document.getElementById('pdf-loaded-bar');
  var statusEl   = document.getElementById('pdf-status');
  var fileInput  = document.getElementById('pdf-file-input');
  var inputEl    = document.getElementById('input-syllabus');

  if (uploadArea) uploadArea.classList.remove('hidden');
  if (loadedBar)  loadedBar.classList.add('hidden');
  if (statusEl)   { statusEl.textContent = ''; statusEl.className = 'pdf-status'; }
  if (fileInput)  fileInput.value = '';
  if (inputEl)    inputEl.placeholder = 'Upload a PDF above, then ask anything about your syllabus…';
}

/* Drag-and-drop support on the drop zone */
(function setupPdfDragDrop() {
  document.addEventListener('DOMContentLoaded', function () {
    var zone = document.getElementById('pdf-drop-zone');
    if (!zone) return;

    zone.addEventListener('dragover', function (e) {
      e.preventDefault();
      zone.classList.add('pdf-drop-active');
    });
    zone.addEventListener('dragleave', function () {
      zone.classList.remove('pdf-drop-active');
    });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('pdf-drop-active');
      var file = e.dataTransfer.files[0];
      if (file) handlePdfFile(file);
    });
  });
})();

loadSavedSyllabus();


/* =========================================================
   AI-POWERED PERSONALISED RECOMMENDATIONS
   Looks at the student's actual progress data and uses
   Puter.js to generate a specific, actionable study plan.
   ========================================================= */
async function generateAIRecommendations() {
  var area    = document.getElementById('dash-reco');
  var btn     = document.getElementById('reco-refresh-btn');
  if (!area) return;

  if (btn) { btn.disabled = true; btn.textContent = '…'; }

  /* Show loading state */
  area.innerHTML =
    '<div class="reco-loading">' +
    '<span class="dot"></span><span class="dot"></span><span class="dot"></span>' +
    ' Generating your personalised plan…' +
    '</div>';

  /* Build a detailed context prompt from real student data */
  var today       = new Date().toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  var topics      = (progress.topicsStudied || []).slice(-10);
  var pending     = plannerTasks.filter(function (t) { return !t.done; }).map(function (t) { return t.text; });
  var overdueList = deadlines.filter(function (d) { return !d.done && d.dueDate < todayStr(); });
  var urgentList  = deadlines.filter(function (d) {
    if (d.done) return false;
    var diff = daysUntil(d.dueDate);
    return diff >= 0 && diff <= 7;
  }).sort(function (a, b) { return a.dueDate.localeCompare(b.dueDate); });

  var syllabusLoaded = syllabusText ? 'Yes — ' + syllabusName : 'No';

  var contextPrompt = [
    'You are an expert AI study coach. Today is ' + today + '.',
    '',
    'Here is a student\'s complete study profile:',
    '',
    'Topics recently studied: ' + (topics.length ? topics.join(', ') : 'None yet'),
    'Quizzes taken: ' + (progress.quizzesTaken || 0),
    'Notes submitted: ' + (progress.notesSubmitted || 0),
    'Study streak: ' + (progress.streakDays || 0) + ' days',
    'Total AI messages: ' + (progress.totalMessages || 0),
    'Syllabus uploaded: ' + syllabusLoaded,
    '',
    'Pending planner tasks (' + pending.length + '): ' + (pending.length ? pending.join(', ') : 'None'),
    '',
    'Overdue deadlines (' + overdueList.length + '): ' +
      (overdueList.length ? overdueList.map(function (d) { return d.title + ' (' + d.type + ', was due ' + d.dueDate + ')'; }).join(', ') : 'None'),
    '',
    'Upcoming deadlines this week (' + urgentList.length + '): ' +
      (urgentList.length ? urgentList.map(function (d) { return d.title + ' due ' + d.dueDate; }).join(', ') : 'None'),
    '',
    'Based on ALL of this information, provide:',
    '1. A one-paragraph honest assessment of where this student stands right now.',
    '2. THREE specific actions they should take TODAY, ranked by urgency.',
    '3. A realistic 3-day mini study plan starting from today.',
    '4. One encouraging observation about something they are doing well.',
    '',
    'Be specific — reference their actual topics, tasks and deadlines by name.',
    'Keep the total response under 350 words.',
    'Use plain text with numbered lists. No markdown headers.'
  ].join('\n');

  try {
    var response = await puter.ai.chat(contextPrompt, { model: 'claude-sonnet-5' });
    var text     = extractText(response);

    if (!text || !text.trim()) throw new Error('Empty response');

    area.innerHTML = '<div class="reco-output">' + formatMessageText(text) + '</div>';

    /* Track that the user used the recommendations */
    trackMessage('dashboard');

  } catch (err) {
    console.error('Recommendations error:', err);
    area.innerHTML =
      '<div class="reco-error">Could not generate recommendations: ' +
      escapeHtml(err.message || 'AI unavailable') +
      '. Please try again.</div>';
  }

  if (btn) { btn.disabled = false; btn.textContent = '↻ Refresh'; }
}
