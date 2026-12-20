require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const { db, formatUser, formatQuiz } = require('./database');
const { generateQuizWithAI } = require('./ai-generator');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'chiikawa_dev_secret_key';

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function getBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  }
  return `${req.protocol}://${req.get('host')}`;
}

function signToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '14d' });
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Vui lòng đăng nhập trước.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token đã hết hạn hoặc không hợp lệ.' });
  }
}

function authOptional(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id) || null;
    } catch {}
  }
  next();
}

function logLogin({ userId, username, displayName, method, req, status }) {
  db.prepare(`
    INSERT INTO login_history (user_id, username, display_name, method, ip_address, user_agent, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId || null,
    username || 'unknown',
    displayName || username || 'unknown',
    method || 'Mật khẩu',
    req.ip || '',
    req.get('user-agent') || '',
    status
  );
}

// ---------- HEALTH ----------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'chiikawa-quizz', aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

// ---------- AUTH ----------
app.post('/api/auth/register', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const email = String(req.body.email || '').trim().toLowerCase();
  const displayName = String(req.body.displayName || username).trim();
  const password = String(req.body.password || '');

  if (username.length < 3 || !email || password.length < 4) {
    return res.status(400).json({ error: 'Nhập đầy đủ tên đăng nhập (>=3), email và mật khẩu (>=4).' });
  }

  const exists = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
  if (exists) return res.status(409).json({ error: 'Tên đăng nhập hoặc email đã được sử dụng.' });

  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare(`
    INSERT INTO users (username, email, display_name, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(username, email, displayName, hash);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  logLogin({ userId: user.id, username: user.username, displayName: user.display_name, method: 'Đăng ký mới', req, status: 'Thành công' });
  res.json({ token: signToken(user), user: formatUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const identifier = String(req.body.identifier || req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(identifier, identifier);

  if (!user || !user.password_hash || !bcrypt.compareSync(password, user.password_hash)) {
    logLogin({ userId: user?.id, username: identifier, displayName: user?.display_name || identifier, method: 'Mật khẩu', req, status: 'Thất bại' });
    return res.status(401).json({ error: 'Sai tên đăng nhập/email hoặc mật khẩu.' });
  }

  logLogin({ userId: user.id, username: user.username, displayName: user.display_name, method: 'Mật khẩu', req, status: 'Thành công' });
  res.json({ token: signToken(user), user: formatUser(user) });
});

// Đặt lại mật khẩu mới TRỰC TIẾP không cần xác nhận email (theo yêu cầu #4)
app.post('/api/auth/reset-password-direct', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const newPassword = String(req.body.newPassword || '');
  if (!email || newPassword.length < 4) {
    return res.status(400).json({ error: 'Vui lòng nhập email đã đăng ký và mật khẩu mới (>= 4 ký tự).' });
  }
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return res.status(404).json({ error: 'Không tìm thấy tài khoản với email này.' });

  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
  res.json({ ok: true, message: 'Đã đặt lại mật khẩu mới trực tiếp.' });
});

app.get('/api/auth/me', authRequired, (req, res) => {
  res.json({ user: formatUser(req.user) });
});

// ---------- GOOGLE / GITHUB OAUTH 2.0 ----------
app.get('/api/auth/google', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return res.status(501).json({ error: 'Chưa cấu hình GOOGLE_CLIENT_ID trong .env' });
  }
  const redirectUri = `${getBaseUrl(req)}/api/auth/google/callback`;
  const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=openid%20email%20profile`;
  res.redirect(url);
});

app.get('/api/auth/google/callback', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    const redirectUri = `${getBaseUrl(req)}/api/auth/google/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });
    const tokenJson = await tokenRes.json();
    const profRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` }
    });
    const profile = await profRes.json();
    const email = String(profile.email || '').toLowerCase();
    let user = db.prepare('SELECT * FROM users WHERE google_id = ? OR email = ?').get(profile.id, email);
    if (!user) {
      const uname = 'gg_' + (email.split('@')[0] || profile.id).replace(/[^a-z0-9_]/g, '').slice(0, 16);
      const info = db.prepare('INSERT INTO users (username, email, display_name, google_id) VALUES (?, ?, ?, ?)').run(uname, email, profile.name || uname, profile.id);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    } else if (!user.google_id) {
      db.prepare('UPDATE users SET google_id = ? WHERE id = ?').run(profile.id, user.id);
    }
    logLogin({ userId: user.id, username: user.username, displayName: user.display_name, method: 'Google OAuth', req, status: 'Thành công' });
    res.redirect(`/?token=${encodeURIComponent(signToken(user))}`);
  } catch (err) {
    res.redirect('/?oauth_error=google');
  }
});

app.get('/api/auth/github', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return res.status(501).json({ error: 'Chưa cấu hình GITHUB_CLIENT_ID trong .env' });
  }
  const redirectUri = `${getBaseUrl(req)}/api/auth/github/callback`;
  const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=read:user%20user:email`;
  res.redirect(url);
});

app.get('/api/auth/github/callback', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code
      })
    });
    const tokenJson = await tokenRes.json();
    const profRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}`, 'User-Agent': 'ChiikawaQuizz' }
    });
    const profile = await profRes.json();
    const ghId = String(profile.id);
    let user = db.prepare('SELECT * FROM users WHERE github_id = ?').get(ghId);
    if (!user) {
      const uname = 'gh_' + String(profile.login || ghId).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16);
      const email = profile.email ? String(profile.email).toLowerCase() : `${uname}@github.local`;
      const info = db.prepare('INSERT INTO users (username, email, display_name, github_id) VALUES (?, ?, ?, ?)').run(uname, email, profile.name || profile.login || uname, ghId);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    }
    logLogin({ userId: user.id, username: user.username, displayName: user.display_name, method: 'GitHub OAuth', req, status: 'Thành công' });
    res.redirect(`/?token=${encodeURIComponent(signToken(user))}`);
  } catch (err) {
    res.redirect('/?oauth_error=github');
  }
});

// ---------- QUIZZES & DYNAMIC SHARE ----------
app.get('/api/quizzes', (_req, res) => {
  const rows = db.prepare('SELECT * FROM quizzes ORDER BY created_at DESC').all();
  res.json({ quizzes: rows.map(formatQuiz) });
});

app.get('/api/quizzes/share/:code', (req, res) => {
  const row = db.prepare('SELECT * FROM quizzes WHERE share_code = ?').get(req.params.code);
  if (!row) return res.status(404).json({ error: 'Không tìm thấy bộ quiz với mã này.' });
  res.json({ quiz: formatQuiz(row) });
});

// ---------- AI MULTIMODAL GENERATOR ----------
app.post('/api/ai/generate-quiz', authOptional, async (req, res) => {
  try {
    const { title, content, targetCount, deepDetail, images, videoUrl, videoFile } = req.body || {};
    const generated = await generateQuizWithAI({
      title,
      content,
      targetCount: parseInt(targetCount, 10) || 0,
      deepDetail: deepDetail !== false,
      images: Array.isArray(images) ? images : [],
      videoUrl: String(videoUrl || ''),
      videoFile: videoFile || null
    });

    const id = 'ai-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex');
    const shareCode = 'ck-' + crypto.randomBytes(3).toString('hex');
    db.prepare(`
      INSERT INTO quizzes (id, share_code, user_id, title, topic, level, created_by_ai, source_summary, questions_json)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      shareCode,
      req.user?.id || null,
      generated.title,
      generated.topic,
      targetCount > 0 ? `${generated.questions.length} câu` : 'Đầy đủ (Không giới hạn)',
      String(content || '').slice(0, 240),
      JSON.stringify(generated.questions)
    );

    const saved = formatQuiz(db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id));
    res.json({
      quiz: saved,
      engine: generated.engine,
      shareUrl: `${getBaseUrl(req)}/quiz/${shareCode}`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- HISTORY & LEADERBOARD ----------
app.post('/api/history/answer', authRequired, (req, res) => {
  const { quizId, quizTitle, questionText, selectedOption, correctOption, isCorrect, points } = req.body || {};
  const earned = isCorrect ? Math.max(0, parseInt(points, 10) || 10) : 0;

  db.prepare(`
    INSERT INTO answer_history (user_id, username, quiz_id, quiz_title, question_text, selected_option, correct_option, is_correct, points)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id, req.user.username, quizId || '', quizTitle || '',
    questionText || '', selectedOption || '', correctOption || '',
    isCorrect ? 1 : 0, earned
  );

  if (earned > 0) {
    db.prepare('UPDATE users SET score = score + ? WHERE id = ?').run(earned, req.user.id);
  }
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ ok: true, user: formatUser(updated) });
});

app.get('/api/history', authRequired, (req, res) => {
  const answerHistory = db.prepare(`
    SELECT quiz_id AS quizId, quiz_title AS quizTitle, question_text AS questionText,
           selected_option AS selectedOption, correct_option AS correctOption,
           is_correct AS isCorrect, points, answered_at AS answeredAt
    FROM answer_history
    WHERE user_id = ?
    ORDER BY answered_at DESC
    LIMIT 200
  `).all(req.user.id).map(r => Object.assign({}, r, { isCorrect: Boolean(r.isCorrect) }));

  const loginHistory = db.prepare(`
    SELECT username, display_name AS displayName, method, ip_address AS ipAddress,
           status, login_at AS loginAt
    FROM login_history
    WHERE user_id = ?
    ORDER BY login_at DESC
    LIMIT 100
  `).all(req.user.id);

  res.json({ answerHistory, loginHistory });
});

app.get('/api/leaderboard', (_req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY score DESC, created_at ASC LIMIT 50').all();
  res.json({ leaderboard: rows.map(formatUser) });
});

// ---------- DYNAMIC SPA ROUTE (/quiz/:shareCode & fallback) ----------
app.get(['/quiz/:shareCode', '*'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Chiikawa Quizz server running at http://localhost:${PORT}`);
});
