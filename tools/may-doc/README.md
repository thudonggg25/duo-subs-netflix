# Máy đọc thuyết minh

Chương trình nhỏ chạy trên một máy có card NVIDIA, đọc lời phụ đề tiếng Việt cho mục **Thuyết minh** của DUO SUBS. Giọng dùng [VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS) v3 Turbo (Apache 2.0), đổi tốc độ bằng [pedalboard](https://github.com/spotify/pedalboard) (GPLv3, chỉ cài ở máy đọc, không nằm trong tiện ích).

Đo trên RTX 3090: mỗi câu tạo mất 0,1–0,3 giây, dùng hơn 1 GB bộ nhớ card. Chạy bằng CPU thì chậm gần bằng thời gian đọc, không kịp phim.

## Cài (Linux)

```bash
mkdir -p ~/projects/duo-subs-giong && cd ~/projects/duo-subs-giong
python3 -m venv .venv
.venv/bin/pip install "vieneu[cuda]==3.9.2" pedalboard      # khoảng 7,5 GB
cp <repo>/tools/may-doc/may_doc.py .
.venv/bin/python may_doc.py --host <địa chỉ máy> --port 5252   # lần đầu tự tải model
```

Chạy sẵn cùng máy: sửa địa chỉ trong `duo-subs-giong.service`, chép vào `~/.config/systemd/user/`, rồi `systemctl --user enable --now duo-subs-giong`. Tệp này đặt `HF_HUB_OFFLINE=1`, nên phải chạy tay một lần cho tải xong model trước.

## Cần biết

- Không có mật khẩu: ai vào được địa chỉ đó đều gọi được. Chỉ nghe trên địa chỉ nội bộ (Tailscale, mạng nhà), không mở ra internet. Trang web khác thì bị từ chối, chỉ tiện ích Chrome gọi được.
- Model chỉ nạp khi có người bật thuyết minh (khoảng 4 giây). Nghỉ 30 phút thì tự trả bộ nhớ card.
- Lời đọc chỉ giữ trong bộ nhớ (400 câu gần nhất), không ghi ra ổ.
