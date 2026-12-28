# Roadmap Tiến hóa Thuật toán (`revenue-engine-lab`)

## `v1.0` — Quantitative Baseline (Hiện tại)
- [x] `opportunityScorer`: Chấm điểm EV 0–100 + Hard-Veto `tosSafetyScore < 80`.
- [x] `apifyPpeOptimizer`: Tối ưu giá PPE có tính phí sàn 20%, chi phí compute và tỷ lệ loại trừ free-plan.
- [x] `affiliateFunnelModel`: Mô phỏng MRR cộng dồn 12 tháng có phạt `Scaled Content Abuse`.
- [x] `portfolioAllocator`: Phân bổ nguồn lực UCB1 (`SCALE` / `ITERATE` / `KILL`).
- [x] `apifyStoreScanner`: Quét live API công khai Apify Store để tìm khoảng trống ngách.
- [x] Liên kết danh mục 2 repo sản phẩm độc lập trong `experiments/portfolio.json`.

## `v1.1` — Vòng lặp Dữ liệu Thực tế & Tự động Quét Ngách (Hoàn thành)
- [x] Thêm GitHub Action `.github/workflows/daily-market-scan.yml` chạy `npm run snapshot:daily` hằng ngày (`cron: '0 2 * * *'`), lưu snapshot vào `data/snapshots/` và xuất báo cáo `reports/latest-daily-report.md`.
- [x] Bổ sung `src/storage/snapshotStore.ts` và `src/models/velocityTracker.ts` để theo dõi tốc độ tăng trưởng user & động lượng ngách (`ACCELERATING` / `STABLE` / `COOLING`).
- [x] Bổ sung **Sensitivity Analysis (Monte Carlo xác định)** trong `src/models/sensitivity.ts` cho `apifyPpeOptimizer` và `affiliateFunnelModel` để xuất khoảng tin cậy `P10 / P50 / P90`.
- [x] Bổ sung `revenue-engine.code-workspace` cho multi-root workspace (`revenue-engine-lab`, `apify-mcp-site-intel`, `ai-stack-calc-web`).

## `v1.2` — Tích hợp Số liệu Sau Phát hành & Đề xuất Tự động (Hoàn thành)
- [x] Retry + timeout `20s` trong `apifyStoreScanner.ts` và cô lập lỗi theo từng từ khóa trong `snapshot:daily`.
- [x] Live telemetry (`src/scanners/liveAssetsScanner.ts`) cho `maroon_jumpstart/apify-mcp-site-intel` và `https://giangj.github.io/ai-stack-calc-web/`.
- [x] Import CSV báo cáo doanh thu thực từ Apify Console / PartnerStack (`src/importers/revenueCsvImporter.ts`, CLI `import:revenue`).
- [x] Bộ sinh đề xuất nâng cấp tự động (`src/models/upgradeProposer.ts`, CLI `propose:upgrades`, `reports/upgrade-proposals.json`).
- [x] GitHub Action `.github/workflows/weekly-upgrade-issue.yml` tạo/cập nhật Issue nhãn `auto-upgrade-proposal` khi có đề xuất `HIGH`.
- [ ] Thêm bộ quét từ khóa so sánh SaaS & kiểm tra độ khó SEO công khai để tìm ý tưởng micro-tool thứ 2 cho `ai-stack-calc-web`.

## `v2.0` — Tự động hóa Vòng lặp Cải tiến
- [ ] Thompson Sampling (Bayesian Bandit) thay thế/song hành với UCB1 cho dữ liệu thử nghiệm cỡ mẫu nhỏ.
- [ ] Bộ cảnh báo tự động tạo GitHub Issue khi một sản phẩm chạm ngưỡng dừng lỗ (`KILL`) hoặc xuất hiện ngách `opportunityGapScore >= 80`.
