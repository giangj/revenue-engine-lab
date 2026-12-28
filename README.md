# Revenue Engine Lab

Repository chuyên biệt cho **thuật toán và mô hình tối ưu kiếm tiền online (2026)** — tách riêng hoàn toàn khỏi mã nguồn sản phẩm để liên tục nghiên cứu, chấm điểm ngách, mô phỏng biên lợi nhuận, phân bổ tài nguyên và cập nhật dữ liệu thị trường thật.

## Liên kết tới các Repo Sản phẩm Độc lập

| Sản phẩm | Mô hình | Repo GitHub riêng | Trạng thái |
| :--- | :--- | :--- | :---: |
| **AI Site Intelligence MCP** | Apify Actor + MCP Server (`Pay-Per-Event`) | [giangj/apify-mcp-site-intel](https://github.com/giangj/apify-mcp-site-intel) | `v1.0` sẵn sàng đẩy lên Apify Store |
| **AI Stack Cost & ROI Calc** | Free Web Micro-Tool + SaaS Recurring Affiliate | [giangj/ai-stack-calc-web](https://github.com/giangj/ai-stack-calc-web) | `v1.0` sẵn sàng bật GitHub Pages |

## 5 Mô-đun Thuật toán Cốt lõi

1. **`src/models/opportunityScorer.ts`** — Chấm điểm cơ hội `0–100` theo giá trị kỳ vọng (EV), **có chốt chặn pháp lý cứng (`Compliance Hard-Veto`)**: bất kỳ ý tưởng nào có `tosSafetyScore < 80` (spam, reup, vượt CAPTCHA, fake review) đều bị loại thẳng (`REJECT_UNSAFE`, điểm `0`).
2. **`src/models/apifyPpeOptimizer.ts`** — Tối ưu mức giá `Pay-Per-Event` theo đúng công thức thật của Apify: `profit = (0.8 * paidRevenue) - platformCosts`, mô phỏng cả **tỷ lệ loại trừ user gói miễn phí** và độ co giãn cầu theo giá.
3. **`src/models/affiliateFunnelModel.ts`** — Mô phỏng `12 tháng` MRR cộng dồn cho **Micro-Tool SEO + SaaS Recurring Affiliate**, tự động áp hệ số phạt `0.15x` khi `proprietaryUtilityScore < 50` (mô phỏng án phạt Google `Scaled Content Abuse`).
4. **`src/models/portfolioAllocator.ts`** — Thuật toán **Multi-Armed Bandit (UCB1)** điều chỉnh theo lợi nhuận ròng/giờ công để ra quyết định `SCALE`, `ITERATE` hoặc `KILL` cho từng kênh đang thử nghiệm.
5. **`src/scanners/apifyStoreScanner.ts`** — Bộ quét read-only dữ liệu công khai trực tiếp từ `https://api.apify.com/v2/store` để đo mật độ cạnh tranh, tổng user, tỷ lệ PPE và tính `opportunityGapScore` cho từng từ khóa ngách.

## Mở rộng `v1.1` (Snapshots, Velocity, Monte Carlo & Daily Cron)

- **`src/storage/snapshotStore.ts`** — Lưu và nạp snapshot hàng ngày theo chuẩn `data/snapshots/YYYY-MM-DD.json` với kiểm tra lịch UTC và chặn path traversal.
- **`src/models/velocityTracker.ts`** — Đo tốc độ tăng trưởng user theo ngày (`topUsersVelocityPerDay`), biến động `opportunityGapScore` và tín hiệu động lượng (`ACCELERATING` / `STABLE` / `COOLING` / `BASELINE_ONLY`).
- **`src/models/sensitivity.ts`** — Mô phỏng Monte Carlo xác định (`mulberry32`, seed cố định) xuất phân vị rủi ro `P10 / P50 / P90` cho Apify PPE và SaaS Affiliate.
- **`src/reports/dailyReport.ts`** — Tạo báo cáo Markdown tổng hợp tại `reports/latest-daily-report.md`.
- **`.github/workflows/daily-market-scan.yml`** — GitHub Action chạy tự động hằng ngày (`cron: '0 2 * * *'`, tức 09:00 GMT+7) và hỗ trợ `workflow_dispatch`, chạy `npm test` trước khi `npm run snapshot:daily` và chỉ commit `data/snapshots/` cùng `reports/latest-daily-report.md`.
- **`revenue-engine.code-workspace`** — Multi-root workspace gộp `revenue-engine-lab`, `apify-mcp-site-intel` và `ai-stack-calc-web`.

## Mở rộng `v1.2` (Resilient Scanner, Live Telemetry, Upgrade Proposer & CSV Importer)

- **`src/scanners/apifyStoreScanner.ts`** — Timeout mặc định `20s`, retry với linear backoff (`maxRetries`, `retryDelayMs`) và cô lập lỗi theo từng từ khóa trong `snapshot:daily`.
- **`src/scanners/liveAssetsScanner.ts`** — Thu thập telemetry read-only từ Apify Actor API (`maroon_jumpstart/apify-mcp-site-intel`) và kiểm tra HTTP health (`https://giangj.github.io/ai-stack-calc-web/`) không throw lỗi.
- **`src/models/upgradeProposer.ts`** — Sinh đề xuất nâng cấp tự động theo độ ưu tiên (`HIGH` / `MEDIUM` / `LOW`) cho `INFRA_HEALTH`, `STOP_LOSS`, `NEW_NICHE`, `PRICING_TUNE` và `DATA_PIPELINE`.
- **`src/importers/revenueCsvImporter.ts`** — Đọc CSV doanh thu chuẩn RFC-4180 từ Apify / PartnerStack và cập nhật bất biến vào `experiments/portfolio.json`.
- **`.github/workflows/weekly-upgrade-issue.yml`** — GitHub Action chạy sáng thứ Hai (`cron: '30 2 * * 1'`) để xuất `reports/upgrade-proposals.json` và tạo/cập nhật Issue nhãn `auto-upgrade-proposal` khi có đề xuất `HIGH`.

## Chạy Nhanh tại Local

```powershell
npm install
npm run build
npm test

# Xếp hạng danh sách giả thuyết kiếm tiền (experiments/hypotheses.json)
npm run analyze

# Mô phỏng tối ưu giá Apify PPE & đường cong Affiliate SaaS 12 tháng
npm run simulate

# Phân tích độ nhạy Monte Carlo P10 / P50 / P90
npm run sensitivity

# Chạy bộ phân bổ UCB1 trên danh mục thực tế (experiments/portfolio.json)
npm run allocate

# Quét trực tiếp khoảng trống ngách trên Apify Store API
npm run scan:apify -- llms mcp sitemap "b2b directory"

# Quét theo experiments/keywords.json, lưu snapshot ngày và xuất báo cáo Markdown + proposals
npm run snapshot:daily

# Sinh đề xuất nâng cấp tự động (reports/upgrade-proposals.json)
npm run propose:upgrades

# Import CSV doanh thu (dry-run mặc định; thêm --apply để ghi vào experiments/portfolio.json)
npm run import:revenue -- ./payout.csv apify apify-mcp-site-intel 1.5
```

## Tài liệu

- [docs/REFERENCE_AUDIT.md](./docs/REFERENCE_AUDIT.md) — Kiểm toán paper nền tảng (`SWE-Lancer`, `Vending-Bench`, `IMDEA Polymarket`) & repo mở đã tham khảo.
- [docs/LAUNCH_CHECKLIST.md](./docs/LAUNCH_CHECKLIST.md) — Checklist 15 phút bật kiếm tiền cho 2 repo sản phẩm riêng.
- [ROADMAP.md](./ROADMAP.md) — Lộ trình nâng cấp thuật toán `v1.0` → `v1.1` → `v1.2` → `v2.0`.

## Ranh giới An toàn & Pháp lý

- 0 runtime dependencies, không lưu khóa API/tài khoản ngân hàng.
- Mọi ý tưởng vi phạm ToS hoặc pháp luật đều bị chặn tự động ngay trong `opportunityScorer.ts`.
- Dữ liệu thị trường chỉ đọc HTTP `GET` từ API công khai.

## License

[MIT](./LICENSE) © 2026 `giangj`
