# Đom Audio Studio

**Từ bản thảo đến video truyện có lời đọc, phụ đề và khung kênh trên Windows.**

[![Kiểm thử](https://github.com/DoXmee/DomAudioStudio/actions/workflows/checks.yml/badge.svg)](https://github.com/DoXmee/DomAudioStudio/actions/workflows/checks.yml)
![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4)
![Electron](https://img.shields.io/badge/Electron-43-253547)
![Python](https://img.shields.io/badge/Python-3.11-3776AB)

[Tải bản Windows](https://github.com/DoXmee/DomAudioStudio/releases) · [Chạy từ mã nguồn](#chạy-từ-mã-nguồn) · [Hướng dẫn sử dụng](docs/USAGE.md) · [Cấu hình AI](docs/AI.md) · [Build và kiểm thử](docs/BUILD.md) · [Báo lỗi](https://github.com/DoXmee/DomAudioStudio/issues)

Đom Audio Studio ghép giọng đọc, SRT, video nền và đồ họa kênh thành MP4. Bạn có thể nhập bản thu có sẵn để dựng tại máy, hoặc kết nối các dịch vụ AI qua Chrome để viết truyện và tạo giọng đọc.

| Đom đóm trăng vàng | Hạc Trúc | Nguyệt Thỏ |
| :---: | :---: | :---: |
| ![Khung Đom đóm](dom_audio_desktop/runtime/assets/approved-packs/approved-dom/frame.png) | ![Khung Hạc Trúc](dom_audio_desktop/runtime/assets/approved-packs/approved-hac/frame.png) | ![Khung Nguyệt Thỏ](dom_audio_desktop/runtime/assets/approved-packs/approved-tho/frame.png) |

> **Lần đầu dùng giọng AI** — Google có thể yêu cầu đọc điều khoản và xác nhận ứng dụng từ nhà phát triển khác. Chỉ chọn **Continue / Tiếp tục** nếu bạn đồng ý và tin tưởng ứng dụng. Giữ nguyên tab để app nhận bảng giọng. Xem [các bước đăng nhập](docs/AI.md).

**ChatGPT từ Beta 2** — đăng nhập trong cửa sổ Chrome riêng, đóng cửa sổ đó rồi bấm **Kiểm tra kết nối**. App dùng lại hồ sơ đã xác nhận. Dịch vụ vẫn có thể yêu cầu xác minh lại.

## Chọn cách bắt đầu

| Bạn đang có | Chọn trong app | Cần chuẩn bị |
| --- | --- | --- |
| Giọng đọc và phụ đề | Nhập audio và SRT | Hai tệp từ cùng bản thu. Để trống lời mở và kết nếu muốn chạy hoàn toàn tại máy. |
| Truyện đã viết | Nhập truyện có sẵn | Văn bản thuần hoặc TXT và công cụ TTS tương thích |
| Ý tưởng theo thể loại | Gemini | Tài khoản Google, quyền dùng Gemini và công cụ TTS |
| Truyện ngôn tình một lượt | ChatGPT | Phiên ChatGPT, công cụ TTS để đo thời lượng và tạo giọng |

> **Dùng ngay trên Windows x64** — mở [Releases](https://github.com/DoXmee/DomAudioStudio/releases), tải **DomAudioStudio-Windows-x64.zip**, giải nén toàn bộ rồi chạy **CAP_NHAT_VA_MO_APP.exe**. Tệp *Source code* chỉ dành cho người muốn tự build. Bản Windows không yêu cầu cài Node.js, Python hay FFmpeg riêng.

Ứng dụng đã cấu hình [liên kết tạo giọng Google AI Studio](https://ai.studio/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726). Đăng nhập bằng tài khoản của bạn. Lần đầu dùng Google AI Studio, mở liên kết trong hồ sơ Chrome của tool và hoàn tất màn hình chào mừng trước khi thử giọng. Xem [cách đăng nhập từng dịch vụ](docs/AI.md). Hạn mức và quyền tài khoản do dịch vụ quyết định.

## Chạy từ mã nguồn

Dùng Windows x64, PowerShell 7, Git, Python 3.11, Node.js 24 và FFmpeg có đủ `ffmpeg.exe`, `ffprobe.exe`, `ffplay.exe` trong PATH. Xem [điều kiện build](docs/BUILD.md) nếu dùng bản FFmpeg có DLL rời hoặc muốn quay iPhone.

```powershell
git clone https://github.com/DoXmee/DomAudioStudio.git
Set-Location DomAudioStudio
py -3.11 -m venv .venv
$env:Path = "$PWD\.venv\Scripts;$env:Path"
python -m pip install -r requirements.txt
./setup.ps1 -SkipIPhone
Set-Location dom_audio_desktop
npm start
```

Muốn có cả quay và chép video qua USB, chạy `./setup.ps1` ở thư mục gốc, bỏ cờ `-SkipIPhone`. Lần chuẩn bị đầu tiên cần Internet. Những lần sau chỉ cần chạy `npm start` trong `dom_audio_desktop`.

## Thử video đầu tiên

1. Chọn nguồn audio có sẵn. Nhập bản thu dài hơn 20 giây và SRT khớp với bản thu.
2. Nhập tên truyện, để trống lời mở đầu và kết thúc. Dùng một khung có sẵn hoặc tắt khung.
3. Chọn **Video của tôi** để dùng cảnh quay của bạn. Video demo của bản mã nguồn là hình kiểm tra chuyển động được tạo tại máy.
4. Bấm **Thử 20 giây đầu**, kiểm tra căn chữ và đồng bộ. Chọn thư mục xuất rồi bấm **Render video hoàn chỉnh**.

## Khả năng chính

- **Bố cục** — nhập khung PNG trong suốt, căn video, phụ đề và tên kênh trên bản xem trước. Có thể dùng nền màu để lấp khoảng trống.
- **Gameplay** — lấy tối đa hai khoảng trên mỗi nguồn, chọn thứ tự ghép và chuyển cảnh. Tool xử lý các khoảng khi dựng video cuối.
- **Âm thanh** — tốc độ đọc, tốc độ phát, cao độ, lời dẫn và lời kết. Bộ tạo nhạc đi kèm có bảy lựa chọn.
- **Hàng chờ** — lưu từng cấu hình, chuẩn bị tác vụ tiếp theo trong lúc xuất video hiện tại. Mỗi lần chỉ một video được render.
- **Xuất video** — chế độ 720p30 hoặc 1080p60, kiểm tra giải mã và lưu báo cáo cho từng tác vụ.
- **iPhone** — ghi màn hình qua USB hoặc chép video có sẵn về PC. Khả năng nhận hình và âm thanh phụ thuộc thiết bị, driver và băng thông.

## Cấu trúc

| Thư mục | Vai trò |
| --- | --- |
| [dom_audio_desktop](dom_audio_desktop) | Electron, IPC, giao diện, điều phối hàng chờ, kết nối dịch vụ |
| [dom_audio_lab](dom_audio_lab) | Python, FFmpeg, kiểm tra lời đọc, dựng hình, thu USB |
| [dom_audio_demo](dom_audio_demo) | Đồ họa nút tương tác và mã tạo âm thanh mở đầu |
| [bundle](dom_audio_desktop/bundle) | Mã trình cập nhật Windows và công cụ đóng gói |
| [docs](docs) | Hướng dẫn sử dụng, cấu hình và xử lý sự cố |

## Đóng góp và quyền sử dụng

Đọc [hướng dẫn đóng góp](CONTRIBUTING.md) trước khi mở pull request. Xem [thành phần bên thứ ba](dom_audio_desktop/THIRD_PARTY_NOTICES.txt) và [ghi nhận nguồn tài nguyên](dom_audio_lab/vendor/gemini-watermark/ATTRIBUTION.txt). Chủ dự án chưa công bố giấy phép chung cho phần mã tự viết. Hãy kiểm tra quyền sử dụng nội dung, giọng đọc và tài nguyên trước khi phát hành video.
