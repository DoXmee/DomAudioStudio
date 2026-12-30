# Hướng dẫn sử dụng Đom Audio Studio

[Trang dự án](../README.md) · [Kết nối AI](AI.md) · [Build](BUILD.md)

## 1. Bắt đầu với bản Windows

Tải bản Windows x64 từ [Releases](https://github.com/DoXmee/DomAudioStudio/releases), không chọn gói mã nguồn tự động của GitHub. Giải nén toàn bộ vào một thư mục có quyền ghi, trên ổ đĩa đủ chỗ cho video và tệp tạm. Không mở EXE trực tiếp trong trình xem ZIP.

Nếu gói có **CAP_NHAT_VA_MO_APP.exe**, chạy tệp đó và giữ nguyên thư mục He_thong bên cạnh. Nếu dùng bản portable, mở **DomAudioStudio.exe** bên trong thư mục đã giải nén. Đừng chép riêng EXE sang máy khác.

Trước lần đầu xuất video dài, hãy thử đoạn 20 giây. Kiểm tra âm lượng nhạc, dấu tiếng Việt, vùng phụ đề và khoảng trống quanh khung. Nếu có sẵn MP3 và SRT thì không cần đăng nhập AI để thử tính năng dựng hình. Hãy tắt các chức năng cần AI, dùng khung có sẵn và để trống lời mở, lời kết.

## 2. Chọn nguồn và độ dài

| Nguồn | Cách dùng |
| --- | --- |
| Nhập truyện | Dán văn bản hoặc nhập TXT. Nội dung còn trong ô, kể cả tiêu đề và số chương, có thể được đọc thành tiếng. Bỏ ghi chú biên tập trước khi tạo giọng. |
| Gemini | Chọn thể loại, thêm ý tưởng hoặc điều kiện riêng. Tool kiểm tra cấu trúc trước khi dựng. |
| ChatGPT | Dùng nhánh ngôn tình. Tool đo độ dài ước tính bằng công cụ voice, yêu cầu nối tiếp nếu thiếu hoặc viết lại nếu quá dài. |
| Audio có sẵn | Chọn tệp âm thanh và SRT xuất từ đúng bản thu. Không thay tốc độ một tệp riêng lẻ sau khi tạo phụ đề. |

Mốc 15, 30, 45, 60, 90 và 120 phút là mục tiêu. Khi chọn khớp gameplay, thời lượng sau khi cắt ghép là giới hạn. Một video nguồn dài 60 phút nhưng chỉ giữ phút 2 đến 42 sẽ có 40 phút hình để tính thời lượng.

Trong nhánh ChatGPT khớp nguồn, hệ thống trừ thời lượng mở và kết. Biên dưới của phần ước tính thường cách mốc nguồn 3 phút với nguồn tối đa 45 phút, hoặc 5 phút với nguồn dài hơn. Nếu bản thu thực ngắn hơn dự báo đã duyệt, tool còn kiểm tra chênh lệch với **dự báo**. Đây không phải cam kết rằng video cuối luôn lệch tối đa 5 phút so với nguồn. Bản thu vượt nguồn khi đã bật giới hạn có thể khiến tác vụ dừng để bảo toàn kết truyện.

## 3. Giọng đọc, nhạc và chữ

1. Chọn giọng và bấm **Nghe thử giọng**. Bắt đầu với tốc độ đọc, tốc độ âm thanh và cao độ đều bằng 1.
2. Tốc độ đọc điều khiển công cụ tạo voice. Tốc độ âm thanh thay đổi nhịp phát sau khi tổng hợp. Tăng cả hai có thể khiến lời đọc quá nhanh.
3. Nhập lời mở đầu và kết thúc nếu muốn dùng giọng đọc giới thiệu kênh. Nội dung nhập được lưu cho lần sau. Để trống nếu không cần.
4. Chọn nhạc có sẵn hoặc tệp âm thanh mà bạn có quyền dùng. Để giọng kể nổi hơn nhạc nền.
5. Với phụ đề ngoài, kiểm tra dòng đầu, giữa và cuối trên bản thu thật. Kiểm tra văn bản tự động không chứng minh từng âm tiết đã đồng bộ chính xác.

## 4. Khung và video nền

- **Không dùng khung** khi muốn chỉ giữ video, lời đọc và phụ đề.
- **Khung có sẵn** cho phép xem mẫu trước khi chọn. Dùng lại mẫu sẽ không tạo thêm một bộ mới.
- **Tạo mới** dùng Gemini. Nhập tên kênh và mô tả tùy chọn. Nên thử trước khi đưa vào tác vụ dài.
- **Tự nhập** cần PNG có kênh alpha thật ở vùng hình. Nền đen hoặc hình ô caro vẽ sẵn vẫn che video. Dùng bản xem trước để căn khung, đổi kích thước video, kéo phụ đề, đặt tên kênh và chọn màu nền bù khe hở.

Trong **Video của tôi**, nhập một hoặc nhiều video. Chuyển giữa các nguồn để đặt khoảng phát riêng. Ví dụ, nhập 000200 và 001300 để dùng phút 2 đến phút 13. Khoảng thứ hai nếu có phải sau khoảng thứ nhất và không chồng lên nhau. Kiểm tra tổng thời lượng sau khi xếp thứ tự ghép.

Nếu thiếu hình, có thể thêm nguồn hoặc chọn khớp thời lượng khi chế độ cho phép. Nếu không chọn, tool lặp nguồn để phủ lời kể. Khi thừa hình, video chính dừng theo lời đọc. Không cần xuất tệp cắt ghép trung gian.

## 5. Hàng chờ và xuất video

| Thao tác | Tác dụng |
| --- | --- |
| Thêm vào hàng chờ | Lưu cấu hình hiện tại và đợi lệnh chạy |
| Chạy hàng chờ | Cho phép chạy các mục đã xếp hàng. Có thể chuẩn bị mục kế tiếp trong lúc đang xuất video. |
| Tạm dừng | Giữ phần đã lưu. Chỉ chạy lại khi bấm tiếp tục. |
| Xác minh và tiếp tục | Kiểm tra lại Chrome sau khi bạn xử lý yêu cầu đăng nhập hoặc xác minh. |
| Xóa | Xóa dữ liệu nội bộ của tác vụ được chọn. Kiểm tra nơi lưu MP4 trước khi xóa. |

Khi mở lại, hàng chờ đang chạy được khôi phục theo thứ tự. Tác vụ chưa cho chạy, đã tạm dừng hoặc chưa rõ lần gửi prompt trước vẫn cần bạn kiểm tra. Khôi phục sử dụng các bước đã lưu. Bước mã hóa dở có thể phải chạy lại từ đầu.

Chọn thư mục xuất trong **Render video**. Mặc định là Downloads. Tool ghi nhớ thư mục đã chọn. Tên MP4 lấy theo tên truyện và được chuẩn hóa cho Windows. Nếu trùng tên, tool chọn tên khác. Khi có văn án hợp lệ, tệp TXT đi kèm chứa tên truyện và văn án. Kiểm tra trạng thái xuất và thử mở tệp trước khi dọn dữ liệu.

## 6. Quay và chép video iPhone

Dùng cáp truyền dữ liệu, mở khóa iPhone, xác nhận **Tin cậy** khi iOS yêu cầu. Cần có dịch vụ thiết bị Apple và driver phù hợp. Nếu Windows hỏi quyền cài driver, hãy đọc tên nhà phát hành trước khi đồng ý.

- Để quay, chọn thiết bị, bắt đầu nhận hình rồi bấm quay. Bạn vẫn chơi game trên iPhone.
- Chọn thu âm qua USB nếu muốn tiếng trong video. Một số máy chuyển âm thanh khỏi loa điện thoại. Chế độ giữ tiếng trên điện thoại có thể tạo video không âm thanh.
- Dừng và chờ lưu hoàn tất rồi mới rút cáp. Nếu ngắt bất ngờ, giữ lại tệp tạm cho đến khi app thử phục hồi.
- Để chép video đã có, dừng phiên nhận hình trước khi chuyển sang đọc bộ nhớ. Tệp mới được quản lý trong `data/iphone/videos`. Xóa bản trên máy tính không xóa bản gốc trên iPhone.

## 7. Xử lý sự cố

| Hiện tượng | Nên kiểm tra |
| --- | --- |
| ChatGPT yêu cầu xác minh | Hoàn tất trong Chrome của app. Nếu trang lặp, dừng lại và dùng mục dán phản hồi. Kiểm tra lịch sử trước khi gửi lại. |
| Không đo được voice | Kiểm tra tài khoản, quyền truy cập ứng dụng giọng đọc, nhãn ước tính và hạn mức. Xem [hướng dẫn AI](AI.md). |
| Khung che kín video | Kiểm tra alpha của PNG và xem lại bố cục. |
| Hàng chờ không chạy | Xem mục đang chờ lệnh chạy, đã tạm dừng hay cần xác minh. |
| Có video nội bộ nhưng chưa thấy tệp xuất | Kiểm tra ổ đĩa, thư mục đích và quyền ghi. Chọn lại thư mục và dùng chức năng xuất từ tác vụ đã lưu. |
| Video bị giật | Kiểm tra FPS thật của nguồn, thử 720p30. Xuất 60 FPS không tạo thêm chuyển động thật cho nguồn 30 FPS. |

Khi báo lỗi, chỉ gửi phiên bản, bước gặp lỗi, thời điểm và thông báo đã ẩn thông tin cá nhân. Không đính kèm thư mục data, cookie, hồ sơ Chrome hoặc nội dung truyện riêng.
