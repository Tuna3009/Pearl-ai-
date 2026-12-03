# Pearl Pulse — Trợ lý AI & Bảng điều khiển đào coin Pearl (PRL)

Ứng dụng web theo dõi dàn đào Peryn, giá `PEARL/USDT` (Gate.io + P2P VND), so sánh lợi nhuận Đào Pearl vs Thuê AI (4x RTX 5070 Ti trên Clore.ai & Vast.ai), tiến độ GitHub/Hardfork FP8, tin tức X (`@prlnet`) và **Trợ lý AI Agent Chat**.

## 1. Chạy trên máy cá nhân (Localhost)

**Yêu cầu:** Cài sẵn [Node.js 20+ / 22 LTS](https://nodejs.org/).

1. Cài đặt thư viện:
   ```bash
   npm install
   ```
2. Tạo file `.env.local` (copy từ `.env.example`) và điền Gemini API Key của bạn (lấy miễn phí tại https://aistudio.google.com/apikey):
   ```env
   GEMINI_API_KEY=AIza...
   GEMINI_MODEL=gemini-2.5-flash
   ```
   *(Hoặc để trống và nhập trực tiếp API Key ngay trên giao diện web trong mục **Hỏi AI Agent -> Cài đặt AI**.)*
3. Chạy chế độ phát triển:
   ```bash
   npm run dev
   ```
   Mở trình duyệt tại `http://localhost:3000`.
4. Hoặc build bản production và chạy thử:
   ```bash
   npm run build
   npm run start
   ```

## 2. Đẩy lên GitHub & Deploy lên Render (Docker)

Dự án đã có sẵn `Dockerfile` và `render.yaml`:

1. Đẩy mã nguồn lên repository GitHub của bạn (`.gitignore` đã tự bỏ qua `.env*`, `node_modules/`, `dist/`, `.aistudio/`).
2. Vào [Render Dashboard](https://dashboard.render.com/) -> **New + -> Blueprint** (hoặc **Web Service** chọn Runtime **Docker**), kết nối repo GitHub.
3. Trong mục **Environment** của dịch vụ trên Render, thêm biến:
   - `GEMINI_API_KEY`: mã bắt đầu bằng `AIza...`
   - `GEMINI_MODEL` *(tùy chọn)*: `gemini-2.5-flash`
   - `GITHUB_TOKEN` *(tùy chọn)*: tăng giới hạn quét GitHub API lên 5.000 lượt/giờ.
