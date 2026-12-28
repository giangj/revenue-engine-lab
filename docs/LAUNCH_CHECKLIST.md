# Hướng dẫn 15 phút để Bật Kiếm tiền (2 Repo Sản phẩm Riêng)

Repo `revenue-engine-lab` dùng để nghiên cứu và cải tiến **thuật toán kiếm tiền**. Để bắt đầu nhận tiền thật, bạn chỉ cần thao tác đứng tên trên **2 repo sản phẩm độc lập** dưới đây:

---

## 1. Bật Mô hình 3 — [`giangj/apify-mcp-site-intel`](https://github.com/giangj/apify-mcp-site-intel) (~7 phút)

1. Đăng ký / đăng nhập [apify.com](https://apify.com) (miễn phí, `$0`).
2. Vào **Actors → Create new → Link a Git repository** và chọn:
   - Repository: `https://github.com/giangj/apify-mcp-site-intel`
   - Branch: `main`
   - Root directory: *(để trống — repo độc lập ở root!)*
3. Bấm **Build**, sau đó test thử 1 lần với `https://apify.com`.
4. Vào **Settings → Standby mode**: xác nhận bật (`/mcp`).
5. Vào **Publication → Monetization → Pay per event (PPE)**: xác nhận 4 mức giá từ `.actor/pay_per_event.json` (`site-audit: $0.01`, `markdown-extract: $0.005`, `b2b-signals: $0.015`, `competitor-compare: $0.03`).
6. Bấm **Publish to Apify Store** và cài đặt thông tin nhận tiền trong **Billing / Payouts**.

---

## 2. Bật Mô hình 2 — [`giangj/ai-stack-calc-web`](https://github.com/giangj/ai-stack-calc-web) (~8 phút)

1. Vào repo `https://github.com/giangj/ai-stack-calc-web` → **Settings → Pages → Source: GitHub Actions**.
   - Trang sẽ tự xuất bản tại `https://giangj.github.io/ai-stack-calc-web/`.
2. Đăng ký đối tác Affiliate miễn phí: **PartnerStack** (Make, SaaS định kỳ), **Apify Referral**, **n8n Cloud / DigitalOcean**, **Polar.sh**.
3. Mở file `src/config/affiliates.ts` trong repo `ai-stack-calc-web`, thay các URL có chữ `TODO` bằng link affiliate thật của bạn và đổi `isPlaceholder: false`.
4. Commit & push — GitHub Actions tự chạy test, build và xuất bản bản mới.

---

## 3. Quay lại `revenue-engine-lab` để Cải tiến Liên tục

Sau khi có số liệu thật (lượt chạy, phí, doanh thu, giờ công bảo trì), cập nhật vào `experiments/portfolio.json` và chạy:
```powershell
npm run analyze
npm run simulate
npm run allocate
npm run scan:apify
```
để thuật toán chỉ ra kênh nào nên **SCALE**, **ITERATE** hay **KILL**.
