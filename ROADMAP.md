# Roadmap Tiến hóa Thuật toán (`revenue-engine-lab`)

## `v1.0` — Quantitative Baseline (Hiện tại)
- [x] `opportunityScorer`: Chấm điểm EV 0–100 + Hard-Veto `tosSafetyScore < 80`.
- [x] `apifyPpeOptimizer`: Tối ưu giá PPE có tính phí sàn 20%, chi phí compute và tỷ lệ loại trừ free-plan.
- [x] `affiliateFunnelModel`: Mô phỏng MRR cộng dồn 12 tháng có phạt `Scaled Content Abuse`.
- [x] `portfolioAllocator`: Phân bổ nguồn lực UCB1 (`SCALE` / `ITERATE` / `KILL`).
- [x] `apifyStoreScanner`: Quét live API công khai Apify Store để tìm khoảng trống ngách.
- [x] Liên kết danh mục 2 repo sản phẩm độc lập trong `experiments/portfolio.json`.

## `v1.1` — Vòng lặp Dữ liệu Thực tế & Tự động Quét Ngách
- [ ] Thêm GitHub Action chạy `scan:apify` hàng tuần, lưu snapshot lịch sử vào `data/snapshots/` để theo dõi tốc độ tăng trưởng user của từng ngách (`velocity`).
- [ ] Nâng cấp `opportunityScorer` dùng trực tiếp `velocity` thay vì chỉ điểm ước lượng thủ công.
- [ ] Bổ sung **Sensitivity Analysis (Monte Carlo đơn giản)** cho `apifyPpeOptimizer` và `affiliateFunnelModel` để xuất khoảng tin cậy P10 / P50 / P90 thay vì chỉ 1 con số trung bình.

## `v1.2` — Tích hợp Số liệu Sau Phát hành
- [ ] Import CSV báo cáo doanh thu thực từ Apify Console / PartnerStack vào `experiments/portfolio.json` để UCB1 cập nhật lại phân bổ `SCALE / ITERATE / KILL`.
- [ ] Thêm bộ quét từ khóa so sánh SaaS & kiểm tra độ khó SEO công khai để tìm ý tưởng micro-tool thứ 2 cho `ai-stack-calc-web`.
- [ ] Mở rộng đề xuất tự động ngách cho Actor thứ 2 (dùng chung nền tảng `apify-mcp-site-intel`).

## `v2.0` — Tự động hóa Vòng lặp Cải tiến
- [ ] Thompson Sampling (Bayesian Bandit) thay thế/song hành với UCB1 cho dữ liệu thử nghiệm cỡ mẫu nhỏ.
- [ ] Bộ cảnh báo tự động tạo GitHub Issue khi một sản phẩm chạm ngưỡng dừng lỗ (`KILL`) hoặc xuất hiện ngách `opportunityGapScore >= 80`.
