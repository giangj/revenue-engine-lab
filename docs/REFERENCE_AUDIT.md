# Reference Audit — Nguồn Sơ cấp & Repo Mã nguồn Mở

Tài liệu đối chiếu các nghiên cứu thực nghiệm và repo mở làm nền tảng thiết kế thuật toán trong `revenue-engine-lab` cùng 2 repo sản phẩm riêng.

## 1. Bằng chứng thực nghiệm chi phối thuật toán

| Nguồn sơ cấp | Phát hiện cốt lõi | Ảnh hưởng trực tiếp tới thuật toán |
| :--- | :--- | :--- |
| **Anthropic Project Vend 1 & 2** (`2025-06`, `2025-12-18`) | Thả rông AI tự vận hành dễ lỗ và bị thao túng xã hội; cải thiện khi thêm công cụ + giám sát. | Ưu tiên mô hình `Human-in-the-Loop` + sản phẩm phần mềm tĩnh/API thay vì agent tự chi tiền. |
| **Vending-Bench** (`arXiv:2502.15840`) | Chạy dài hạn có xác suất trượt `"meltdown"`. | Thêm cơ chế `KILL` / `STOP-LOSS` trong `portfolioAllocator.ts` để cắt lỗ sớm. |
| **SWE-Lancer** (`arXiv:2502.12115`) | Mô hình tiên tiến chưa giải quyết nổi đa số task freelance phức tạp tự động. | Tập trung ngách hẹp có phạm vi rõ (`apify-mcp-site-intel`, calculator cụ thể). |
| **IMDEA Polymarket** (`arXiv:2508.03474`) | `\$40M` lợi nhuận arbitrage đến từ toán học độ trễ thấp, không phải LLM đoán hướng. | Đánh điểm thấp các giả thuyết bot LLM đoán hướng; tập trung phần mềm tạo giá trị thật. |
| **Apify Docs** (`pricing-and-costs`) | `profit = (0.8 * revenue) - platform costs`, **loại trừ doanh thu từ user free plan**. | Mô hình hóa trực tiếp hệ số `paidUserShare` trong `apifyPpeOptimizer.ts`. |
| **Google Spam Policy & YouTube Inauthentic Content** (`2025-07-15`) | Phạt nặng nội dung rác/programmatic mỏng không có giá trị độc đáo. | Áp hệ số phạt `0.15x` khi `proprietaryUtilityScore < 50` trong `affiliateFunnelModel.ts` và `Hard-Veto` ToS trong `opportunityScorer.ts`. |

## 2. Repo mã nguồn mở tham khảo cho 2 sản phẩm độc lập

- **`giangj/apify-mcp-site-intel`** (Mô hình 3): tham khảo kiến trúc `apify/actor-templates` (`ts-mcp-empty`) và `apify/apify-mcp-server` (`MIT`), cải tiến với 4 công cụ thực chiến, SSRF guard, dual-mode Standby/Batch và zero-charge-on-error.
- **`giangj/ai-stack-calc-web`** (Mô hình 2): tham khảo `gfargo/token-tally` (`MIT`), `Turtles-AI-Lab/llm-cost-calculator` (`MIT`), `Phantom-VK/NoRefund` (`MIT`), cải tiến với Caching/Batch discount, Automation ROI (`n8n`/`Make`/`Zapier`/`Apify`), Unit Economics MoR hỗ trợ VN, JSON-LD và Shareable URL State.
