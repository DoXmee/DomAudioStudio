# Build và kiểm thử trên Windows

Nếu chỉ muốn dùng app, tải [bản Windows đã đóng gói](https://github.com/DoXmee/DomAudioStudio/releases). Các bước dưới đây dành cho người phát triển.

## Môi trường

Dùng Windows x64, PowerShell 7, Git, Node.js 24, Python 3.11 x64 và Chrome. Chuẩn bị một bộ FFmpeg x64 có libx264, libmp3lame, libass, ffprobe và ffplay. Đặt ba tệp EXE cùng các DLL đi kèm trong cùng thư mục. Dùng Windows có .NET Framework 4.x và trình biên dịch C# để tạo launcher và tiện ích USB. Cần kết nối mạng khi lấy các phụ thuộc lần đầu.

## Từ một bản clone sạch

```powershell
git clone https://github.com/DoXmee/DomAudioStudio.git
Set-Location DomAudioStudio
py -3.11 -m venv .venv
./.venv/Scripts/Activate.ps1
python -m pip install -r requirements.txt
./setup.ps1 -FFmpegBin 'C:\ffmpeg\bin'
Set-Location dom_audio_desktop
npm start
```

Nếu FFmpeg đã có trong PATH, bỏ đối số -FFmpegBin. Script tạo video thử tổng hợp, âm thanh mẫu và tài nguyên, cài thư viện Node theo lockfile, xác minh SHA-256 của phụ thuộc USB và dựng DomRenderer bằng PyInstaller. Dùng -SkipIPhone khi chỉ phát triển phần dựng phim. Muốn đóng gói đầy đủ, chạy lại không có cờ này.

## Kiểm thử

Tại dom_audio_desktop, đóng phiên phát triển trước khi thử trình duyệt. Dùng tài khoản thử riêng nếu kiểm tra dịch vụ trực tuyến.

```powershell
npm test
npm run test:browser
python ../dom_audio_lab/test_motion.py
python -X utf8 ../dom_audio_lab/test_watermark.py
python ../dom_audio_lab/test_gameplay_timeline.py
```

Bộ kiểm thử cục bộ dùng dữ liệu giả lập cho nhiều dịch vụ. Trước khi phát hành hãy thử thêm trên máy Windows sạch, kiểm tra giọng qua tài khoản khác, xuất MP4 kèm SRT, xem lại đầu và cuối video, cập nhật từ bản trước và kiểm tra tác vụ cùng shortcut. Quay USB thực cần iPhone và cáp truyền dữ liệu.

## Đóng gói

Kiểm tra giấy phép và mã nguồn tương ứng của bản FFmpeg bạn phân phối. Đặt thông tin build, giấy phép và các DLL phụ thuộc còn thiếu vào runtime/bin trước khi chạy lệnh sau. Dùng một checkout sạch, tuyệt đối không chép thư mục data vào runtime.

```powershell
npm run dist
python bundle/build_bundle.py prepare
python bundle/compile_launcher.py
$env:DOM_BUNDLE_TARGET = Join-Path $PWD 'DomAudioStudio-Windows-x64.zip'
python bundle/build_bundle.py outer
Get-FileHash -Algorithm SHA256 $env:DOM_BUNDLE_TARGET
```

Launcher gắn với manifest của chính bản build. Sau khi thay đổi mã, chạy lại cả bốn bước theo thứ tự. So sánh mã băm bản tải xuống với SHA256SUMS.txt. Không công bố thư mục build, evidence, hồ sơ Chrome, tài khoản hay nội dung tác vụ. Bản ZIP không được ký số.
