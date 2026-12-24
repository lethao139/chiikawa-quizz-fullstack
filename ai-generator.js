const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

/**
 * Fallback phân tích kiến thức HTML/CSS cục bộ khi chưa cấu hình GEMINI_API_KEY
 */
function fallbackParse({ title, content, images = [], videoUrl = '', videoFile = null }) {
  const lines = String(content || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length >= 6);

  const facts = [];
  for (const line of lines) {
    const clean = line.replace(/^[-*•\d.)\s]+/, '').trim();
    const m = clean.match(/^(.{2,44}?)\s*(?::|—|–| - )\s*(.{5,})$/);
    if (m) facts.push({ term: m[1].trim(), desc: m[2].trim() });
    else {
      const tag = clean.match(/<([a-zA-Z0-9-]+)>/);
      if (tag) facts.push({ term: `<${tag[1]}>`, desc: clean });
    }
  }

  const questions = [{
    type: 'intro_preview',
    title: title || 'Khởi động bộ câu hỏi HTML & CSS',
    subtitle: `Tổng hợp từ ${facts.length} ý văn bản${images.length ? `, ${images.length} ảnh chụp` : ''}${videoUrl || videoFile ? ' và video' : ''}.`,
    code: '/* CSS cơ bản */\nbody { background: #E3F3FD; font-family: sans-serif; }',
    previewTitle: 'BẮT ĐẦU ÔN TẬP NGAY',
    previewTag: '<span>Chiikawa Quizz</span>',
    points: 0,
    explanation: 'Giới thiệu bộ kiến thức trước khi làm bài.'
  }];

  const descs = facts.map(f => f.desc).concat(['Chỉ dùng trong thẻ <head>', 'Xóa toàn bộ CSS mặc định', 'Ẩn khỏi trình duyệt']);
  const terms = facts.map(f => f.term).concat(['<span>', 'float', 'z-index', '<meta>']);

  facts.forEach((f, idx) => {
    if (idx % 2 === 0) {
      const wrong = descs.filter(d => d !== f.desc).sort(() => Math.random() - 0.5).slice(0, 3);
      const options = [f.desc, ...wrong].sort(() => Math.random() - 0.5);
      questions.push({
        type: f.term.includes('#') || f.term.includes(':') ? 'code_mcq' : 'mcq_visual',
        title: `Kiến thức về ${f.term}`,
        subtitle: 'Trắc nghiệm chi tiết từ tài liệu bạn gửi.',
        labelPill: 'Chi tiết',
        code: `${f.term} /* áp dụng trong HTML/CSS */`,
        hint: `Chú ý định nghĩa của ${f.term}`,
        question: `Theo tài liệu, "${f.term}" dùng để làm gì?`,
        options,
        correctIndex: options.indexOf(f.desc),
        points: 10,
        explanation: `${f.term}: ${f.desc}`
      });
    } else {
      const chips = [f.term, ...terms.filter(t => t !== f.term).sort(() => Math.random() - 0.5).slice(0, 3)].sort(() => Math.random() - 0.5);
      questions.push({
        type: 'fill_blank',
        title: 'Điền khái niệm đúng',
        subtitle: 'Chọn chip hoặc tự nhập đáp án.',
        sentenceBefore: `Thuật ngữ / thẻ khớp với "${f.desc}" là`,
        sentenceAfter: '.',
        answer: f.term,
        chips,
        points: 15,
        explanation: `Đáp án đúng là ${f.term}.`
      });
    }
  });

  if (facts.length >= 3) {
    const colors = ['#48BA8C', '#5DA9E9', '#F0C04A', '#9B82E6', '#C68663'];
    questions.push({
      type: 'matching_lines',
      title: 'Ghép cặp toàn bộ kiến thức',
      subtitle: 'Nối từng mục bên trái với giải thích tương ứng bên phải.',
      pairs: facts.slice(0, 5).map((f, i) => ({
        left: f.term,
        right: f.desc.slice(0, 56),
        color: colors[i % colors.length]
      })),
      points: 20,
      explanation: 'Ghi nhớ liên kết trực quan giữa cú pháp và ý nghĩa.'
    });
  }

  return {
    title: title || 'Bộ Quiz HTML/CSS AI',
    topic: 'HTML + CSS',
    engine: 'Fallback Parser (chưa đặt GEMINI_API_KEY)',
    questions
  };
}

/**
 * Gọi Gemini 2.5 Flash đọc văn bản + ảnh chụp (inlineData) + video (link / file)
 * và tự sinh KHÔNG GIỚI HẠN câu hỏi từ tổng quát đến từng chi tiết nhỏ nhất.
 */
async function generateQuizWithAI({ title, content, targetCount = 0, deepDetail = true, images = [], videoUrl = '', videoFile = null }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return fallbackParse({ title, content, images, videoUrl, videoFile });
  }

  const countInstruction = targetCount > 0
    ? `Tạo ít nhất ${targetCount} câu hỏi (hoặc nhiều hơn nếu kiến thức rộng).`
    : 'KHÔNG GIỚI HẠN SỐ LƯỢNG CÂU HỎI — hãy bao quát toàn bộ lượng kiến thức từ tổng quát đến từng chi tiết nhỏ nhất.';

  const promptText = `Bạn là giáo viên HTML, CSS & UI/UX thân thiện theo phong cách Chiikawa.
Nhiệm vụ:
1. Đọc kỹ TOÀN BỘ kiến thức bên dưới (bao gồm văn bản, mã code, các ảnh chụp đính kèm${videoUrl ? `, và ngữ cảnh video public: ${videoUrl}` : ''}${videoFile ? `, và video record: ${videoFile.name}` : ''}).
2. ${countInstruction}
3. ${deepDetail ? 'Đưa ra câu hỏi thật ứng dụng, gồm cả câu hỏi tổng quát lẫn câu hỏi đi sâu vào từng chi tiết nhỏ nhất.' : 'Tập trung vào các ý chính.'}
4. Mỗi câu phải có ví dụ minh họa/gợi ý, đáp án đúng và giải thích rõ ràng bằng tiếng Việt.
5. Tự chọn trường "type" phù hợp nhất trong 7 dạng trang giao diện Chiikawa Quizz:
   - "intro_preview": (1 câu mở đầu) { type, title, subtitle, code, previewTitle, previewTag, points: 0, explanation }
   - "mcq_visual": (trắc nghiệm A/B/C/D) { type, title, subtitle, labelPill, question, options[4], correctIndex, codeHint, points, explanation }
   - "code_mcq": (phân tích code editor tối màu) { type, title, subtitle, code, hint, question, options[3-4], correctIndex, points, explanation }
   - "matching_lines": (nối dây SVG 2 cột) { type, title, subtitle, pairs:[{left, right, color}], points, explanation }
   - "fill_blank": (điền từ + chip gợi ý) { type, title, subtitle, sentenceBefore, sentenceAfter, answer, chips[4], points, explanation }
   - "true_false_sort": (phân loại Đúng/Sai) { type, title, subtitle, statements:[{text, correct}], points, explanation }
   - "live_preview": (thực hành HTML/CSS trực tiếp trên iframe) { type, title, subtitle, code, points, explanation }

Trả về DUY NHẤT JSON hợp lệ theo schema:
{ "title": "Tên bộ quiz", "topic": "HTML + CSS", "questions": [ ... ] }

NỘI DUNG KIẾN THỨC:
${content || '(Chỉ gửi ảnh/video)'}`;

  const parts = [{ text: promptText }];

  for (const img of images.slice(0, 8)) {
    if (img && img.data) {
      parts.push({
        inlineData: {
          mimeType: img.mime || 'image/jpeg',
          data: img.data
        }
      });
    }
  }

  if (videoFile && videoFile.data && videoFile.mime) {
    parts.push({
      inlineData: {
        mimeType: videoFile.mime,
        data: videoFile.data
      }
    });
  }

  const response = await fetch(`${GEMINI_API_URL}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4
      }
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || `Gemini API lỗi HTTP ${response.status}`);
  }

  const json = await response.json();
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(rawText);

  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error('Gemini không trả về danh sách câu hỏi hợp lệ.');
  }

  return {
    title: title || parsed.title || 'Bộ Quiz HTML/CSS AI',
    topic: parsed.topic || 'HTML + CSS',
    engine: 'Gemini 2.5 Flash (Đa phương thức)',
    questions: parsed.questions
  };
}

module.exports = { generateQuizWithAI };
