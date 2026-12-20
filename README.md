# Chiikawa Quizz — Full-stack HTML & CSS AI Platform

Dự án trọn bộ **Frontend + Backend (Node.js/Express + SQLite) + AI Đa phương thức (Gemini 2.5 Flash) + OAuth Google/GitHub + Link động theo tên miền**.

## Tính năng chính
1. **Tài khoản & Bảo mật**: Đăng ký, đăng nhập, **đặt lại mật khẩu mới trực tiếp** (không cần xác nhận email theo yêu cầu) — *lưu ý: khi mở public cho nhiều người dùng thực tế, nên bổ sung xác thực email/OTP để tránh người khác biết email đặt lại mật khẩu.*
2. **Liên kết Google / GitHub**: Hỗ trợ OAuth 2.0 callback (`/api/auth/google`, `/api/auth/github`).
3. **AI đọc đa phương thức**: Văn bản/code HTML & CSS, nhiều ảnh chụp slide/mã nguồn, link video public hoặc file video record.
4. **Không giới hạn số lượng câu hỏi**: Tự quét từ tổng quát đến từng chi tiết nhỏ nhất và chọn đúng khung câu hỏi (`intro_preview`, `mcq_visual`, `matching_lines`, `code_mcq`, `fill_blank`, `live_preview`, `true_false_sort`).
5. **Lưu lịch sử & Bảng xếp hạng**: SQLite lưu `users`, `login_history`, `quizzes`, `answer_history`; tự động cộng điểm và cập nhật Bảng vàng cao thủ.
6. **Link động chia sẻ công khai**: Mọi bộ quiz tạo ra đều có route `/quiz/:shareCode` để bất kỳ ai có link đều vào làm bài ngay.

## Chạy thử trên máy tính (Local)
```bash
npm install
cp .env.example .env
# Mở .env và điền GEMINI_API_KEY (tùy chọn Google/GitHub OAuth)
npm start
```
Mở trình duyệt tại `http://localhost:3000`.

## Triển khai ra tên miền động công khai (Render — Free)
1. Đẩy thư mục này lên một kho GitHub mới.
2. Đăng nhập [Render](https://render.com) → **New + → Blueprint** (hoặc **Web Service**) và chọn repo GitHub (đã có sẵn `render.yaml` và `Dockerfile`).
3. Trong mục **Environment Variables**, thêm:
   - `GEMINI_API_KEY`: API key Gemini của bạn (tạo tại Google AI Studio).
   - `PUBLIC_BASE_URL`: Tên miền Render cấp cho bạn, ví dụ `https://chiikawa-quizz-ai.onrender.com` (có thể gắn tên miền riêng trong **Settings → Custom Domains**).
   - Nếu bật đăng nhập Google/GitHub, thêm `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` và khai báo Callback URL tương ứng:
     - `https://<ten-mien>/api/auth/google/callback`
     - `https://<ten-mien>/api/auth/github/callback`
4. Nhấn **Deploy** → chia sẻ link `https://<ten-mien>/quiz/<shareCode>` cho mọi người.
