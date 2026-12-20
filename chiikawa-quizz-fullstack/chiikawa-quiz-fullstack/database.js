const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'chiikawa_quizz.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Khởi tạo bảng lưu người dùng, lịch sử đăng nhập, bộ quiz AI và lịch sử trả lời
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT,
    score INTEGER DEFAULT 0,
    google_id TEXT UNIQUE,
    github_id TEXT UNIQUE,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS login_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT NOT NULL,
    display_name TEXT,
    method TEXT DEFAULT 'Mật khẩu',
    ip_address TEXT,
    user_agent TEXT,
    status TEXT NOT NULL,
    login_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY,
    share_code TEXT UNIQUE NOT NULL,
    user_id INTEGER,
    title TEXT NOT NULL,
    topic TEXT DEFAULT 'HTML + CSS',
    level TEXT DEFAULT 'Tự động',
    created_by_ai INTEGER DEFAULT 0,
    source_summary TEXT,
    questions_json TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS answer_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT NOT NULL,
    quiz_id TEXT,
    quiz_title TEXT,
    question_text TEXT,
    selected_option TEXT,
    correct_option TEXT,
    is_correct INTEGER NOT NULL,
    points INTEGER DEFAULT 0,
    answered_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    score: row.score || 0,
    linkedGoogle: Boolean(row.google_id),
    linkedGithub: Boolean(row.github_id),
    createdAt: row.created_at
  };
}

function formatQuiz(row) {
  if (!row) return null;
  return {
    id: row.id,
    shareCode: row.share_code,
    title: row.title,
    topic: row.topic,
    level: row.level,
    createdByAi: Boolean(row.created_by_ai),
    sourceSummary: row.source_summary || '',
    createdAt: row.created_at,
    questions: JSON.parse(row.questions_json || '[]')
  };
}

// Seed bộ câu hỏi mẫu Chiikawa nếu DB trống
const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM quizzes').get().cnt;
if (existingCount === 0) {
  const seedQuiz = {
    id: 'deck-chiikawa-colors',
    share_code: 'buoi-01-mau-sac',
    title: 'Buổi 01 / Thế giới màu sắc & HTML/CSS',
    topic: 'HTML + CSS',
    level: 'Dễ',
    created_by_ai: 0,
    questions: [
      {
        type: 'intro_preview',
        title: 'Giải mã màu sắc thế giới Chiikawa 🎨',
        subtitle: 'Khám phá màu sắc đặc trưng và kiến thức nền tảng HTML/CSS!',
        code: 'body { background-color: #f7fbfd; }',
        previewTitle: 'MÀU SẮC LÀM NÊN THẾ GIỚI.',
        previewTag: '<span class="color-chiikawa">Trắng & Hồng má</span>',
        points: 0,
        explanation: 'Trang mở đầu giới thiệu bộ câu hỏi.'
      },
      {
        type: 'mcq_visual',
        title: 'Thẻ HTML5 nào chứa nội dung chính?',
        subtitle: 'Chọn đáp án đúng nhất về cấu trúc semantic.',
        labelPill: 'Chiikawa HTML',
        question: 'Thẻ HTML5 nào đại diện cho nội dung chính, duy nhất của trang web?',
        options: ['<main>', '<aside>', '<div>', '<span>'],
        correctIndex: 0,
        codeHint: '<main class="chiikawa-world">...</main>',
        points: 10,
        explanation: '<main> đánh dấu phần nội dung trọng tâm, tốt cho SEO và accessibility.'
      },
      {
        type: 'matching_lines',
        title: 'Ghép cặp thuộc tính CSS & công dụng',
        subtitle: 'Nối đúng cặp để ghi nhớ nhanh!',
        pairs: [
          { left: 'color', right: 'Đổi màu chữ', color: '#48BA8C' },
          { left: 'background-color', right: 'Đổi màu nền', color: '#5DA9E9' },
          { left: 'border-radius', right: 'Bo tròn góc khung', color: '#F0C04A' },
          { left: 'padding', right: 'Khoảng đệm bên trong', color: '#9B82E6' }
        ],
        points: 20,
        explanation: 'Đây là 4 thuộc tính CSS cơ bản dùng nhiều nhất khi tạo giao diện.'
      },
      {
        type: 'code_mcq',
        title: 'Đoán mã màu CSS của Hachiware',
        subtitle: 'Đọc đoạn CSS mẫu và chọn mã màu đúng.',
        code: '.hachiware-ears {\n  background-color: #6495ED; /* Cornflower Blue */\n  border-radius: 50%;\n}',
        hint: 'Màu tai Hachiware là xanh ngô dịu (Cornflower Blue).',
        question: 'Mã màu nào tương ứng với Cornflower Blue?',
        options: ['#6495ED (Xanh ngô)', '#FFD700 (Vàng)', '#FFC0CB (Hồng)'],
        correctIndex: 0,
        points: 15,
        explanation: '#6495ED là mã hex chuẩn của Cornflower Blue.'
      },
      {
        type: 'fill_blank',
        title: 'Điền từ: Căn chỉnh Flexbox',
        subtitle: 'Chọn chip hoặc tự nhập đáp án đúng.',
        sentenceBefore: 'Trong Flexbox, thuộc tính',
        sentenceAfter: 'dùng để căn chỉnh phần tử con theo trục chính.',
        answer: 'justify-content',
        chips: ['justify-content', 'float', 'font-size', 'border-style'],
        points: 20,
        explanation: 'justify-content căn chỉnh theo main axis (trục chính).'
      },
      {
        type: 'true_false_sort',
        title: 'Phân loại ĐÚNG / SAI HTML & CSS',
        subtitle: 'Phân loại từng nhận định vào đúng cột.',
        statements: [
          { text: 'Thẻ <img> là thẻ tự đóng', correct: true },
          { text: 'ID selector (#id) yếu hơn class (.cls)', correct: false },
          { text: 'box-sizing: border-box tính gộp padding & border vào width', correct: true },
          { text: 'Thẻ <div> chỉ được đặt trong <head>', correct: false }
        ],
        points: 20,
        explanation: 'ID selector mạnh hơn class và <div> phải đặt bên trong <body>.'
      }
    ]
  };
  db.prepare(`
    INSERT INTO quizzes (id, share_code, title, topic, level, created_by_ai, questions_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    seedQuiz.id, seedQuiz.share_code, seedQuiz.title, seedQuiz.topic,
    seedQuiz.level, seedQuiz.created_by_ai, JSON.stringify(seedQuiz.questions)
  );
}

module.exports = { db, formatUser, formatQuiz };
