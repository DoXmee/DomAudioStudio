# Kết nối dịch vụ AI

[Trang dự án](../README.md) · [Sử dụng](USAGE.md) · [Lỗi thường gặp](USAGE.md#7-xử-lý-sự-cố)

## Cần đăng nhập ở đâu?

| Tính năng | Tài khoản |
| --- | --- |
| Dựng từ audio, SRT và khung có sẵn, không lời dẫn mới | Không yêu cầu tài khoản AI |
| Nhập văn bản và tạo giọng | Google có quyền truy cập ứng dụng voice trên AI Studio |
| Viết truyện bằng Gemini và tạo giọng | Google dùng được cả Gemini và AI Studio |
| Viết truyện bằng ChatGPT và tạo giọng | ChatGPT cho phần truyện, Google cho phần voice |
| Tạo khung mới bằng AI | Google có quyền tạo ảnh trong Gemini |

Gemini và Voice dùng chung một hồ sơ Chrome của Đom Audio Studio. ChatGPT có hồ sơ riêng để bạn đăng nhập thủ công trước khi app điều khiển trình duyệt. Việc đã đăng nhập vào Chrome cá nhân không có nghĩa là bạn đã đăng nhập trong hồ sơ này. Không sao chép thư mục trình duyệt giữa các máy.

1. Dùng nút đăng nhập Google trong app. Hoàn tất đăng nhập trong Chrome và làm theo thông báo kết nối lại.
2. Khi Google AI Studio hiện **Welcome to AI Studio**, hãy đọc thông tin, chọn các tùy chọn bạn muốn và bấm **Continue** nếu đồng ý. Nếu có thông báo mở app được chia sẻ, hãy kiểm tra tên ứng dụng trước khi tiếp tục. Đợi bảng chọn giọng hiện ra. Nếu tác vụ đã hết thời gian chờ, thử lại sau khi hoàn tất bước này.
3. Nếu dùng ChatGPT, bấm đăng nhập ChatGPT. Trong cửa sổ Chrome thường vừa mở, kiểm tra đúng tài khoản và hoàn tất xác minh nếu được hỏi. Khi thấy ô nhập, đóng riêng cửa sổ đó rồi bấm **Kiểm tra kết nối**. Nếu tác vụ đã tạm dừng, chọn **Xác minh và tiếp tục** ở đúng tác vụ. App kiểm tra lại hồ sơ trước khi gửi. Nếu vẫn thấy màn hình xác minh sau khoảng 24 giây, app dừng để tránh gửi trùng. Kiểm tra lịch sử trước khi thử lại hoặc dán phản hồi vào tác vụ.
4. Dùng **Mở Chrome chung · ChatGPT, Gemini, Voice** để kiểm tra lần lượt ba dịch vụ. Nếu chỉ dùng một phần, kiểm tra riêng phần đó.
5. Chọn giọng và bấm **Nghe thử giọng** trước khi gửi truyện dài. Thao tác có thể sử dụng hạn mức dịch vụ.

## Nguồn giọng đọc

[Ứng dụng chuyển văn bản và SRT trên Google AI Studio](https://ai.studio/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726) đã được cấu hình trong [voice.mjs](../dom_audio_desktop/voice.mjs). Không cần nhập URL. Đây là liên kết đến ứng dụng trực tuyến do chủ dự án chia sẻ. Mã nguồn của dịch vụ đó không nằm trong repo.

| Giọng | Giọng |
| --- | --- |
| Cô Gái Hoạt Ngôn | Nhỏ Ngọt Ngào |
| Thi Sĩ Dịu Dàng | Giọng Nữ Phổ Thông |
| Anh Dũng | Thanh Niên Tự Tin |
| Cô Nàng Nũng Nịu | Google Nữ |

Tool chọn giọng, đưa văn bản vào khung nhập, đối chiếu nội dung, chờ đồng hồ ước tính ổn định và nhận MP3 cùng SRT. Thời lượng cuối được đo lại từ âm thanh. Nếu Google yêu cầu cấp quyền, hết hạn mức hoặc tài khoản chưa được hỗ trợ, hãy đọc thông báo trong tab AI Studio trước khi thử lại. Đăng nhập ChatGPT không cấp quyền cho Google AI Studio.

## Khi nào nên tạm dừng?

- **Trang xác minh lặp** — không bấm gửi nhiều lần. Kiểm tra đúng hồ sơ Chrome, xác minh thủ công nếu được yêu cầu và dùng nút kiểm tra lại. Có thể dán phản hồi vào tác vụ đã dừng.
- **Không rõ lần gửi trước có thành công** — kiểm tra cuộc trò chuyện trước khi gửi lại. Với câu lệnh viết tiếp, chỉ dán nội dung mới.
- **Giọng đọc chưa sẵn sàng** — mở liên kết ở trên bằng đúng tài khoản. Kiểm tra quyền dùng app và xem các nút tạo giọng, tải MP3 và tải SRT có hiển thị không.
- **Lỗi sau khi đã có voice** — giữ nguyên thư mục tác vụ. Kiểm tra nguồn hình, ổ đĩa và thời lượng trước khi bấm tiếp tục.

## Quyền riêng tư

Dùng AI trực tuyến đồng nghĩa với gửi nội dung liên quan đến nhà cung cấp được chọn. Không gửi bản thảo nhạy cảm nếu bạn chưa có quyền làm việc đó. Các tệp dự án, bản thu và hồ sơ đăng nhập được lưu trên máy. Không gửi chúng kèm báo lỗi. Không chia sẻ mật khẩu, cookie, khóa API hoặc mã xác minh cho người hỗ trợ.


### Nếu Google hỏi lại khi mở bảng giọng

Google có thể hiện **Welcome to AI Studio**, sau đó hiện **This app is from another developer**. Đọc điều khoản, chỉ tích các ô bắt buộc nếu bạn đồng ý và chỉ bấm **Continue / Tiếp tục** nếu tin tưởng ứng dụng. Đom Audio Studio hiện lời nhắc và chờ tối đa 10 phút. Giữ tab mở để ứng dụng nhận bảng giọng và tự tiếp tục. Nếu đóng tab hoặc hết thời gian, mở lại Chrome chung rồi thử lại. Không cung cấp mật khẩu hay thông tin thanh toán cho ứng dụng voice.

### Khi Voice không mở được

Từ Beta 3, Voice mở trực tiếp Google AI Studio. Nếu hồ sơ Chrome của Gemini và Voice đang được dùng trong cửa sổ đăng nhập, app chờ một lúc để cửa sổ đóng. Nếu vẫn bận, hãy lưu thay đổi, đóng riêng cửa sổ Chrome đăng nhập Google của Đom Audio Studio rồi tiếp tục tác vụ đã dừng. Không cần đóng Chrome cá nhân hoặc ChatGPT.

Nhật ký trên máy nằm ở `data/logs/voice.jsonl` bên trong thư mục cài app. Khi tệp đạt 512 KiB, app chuyển sang tệp mới và giữ một bản trước đó. Tìm sự kiện `open_failed` hoặc `input_failed` để xem bước lỗi, mã nguyên nhân và số lần thử. Ví dụ, `PROFILE_BUSY` báo hồ sơ đang bận và `GOOGLE_LOGIN` báo cần đăng nhập. Nhật ký mới không ghi nội dung truyện, mật khẩu hay cookie.
