# FB Comment Assistant (Chrome extension)

Tiện ích Chrome hỗ trợ tìm bài viết Facebook theo từ khoá và **điền sẵn** bình luận từ mẫu.
Người dùng luôn tự xem lại và nhấn Enter để gửi. Tiện ích không tự gửi bình luận.

## Cài đặt
1. Mở `chrome://extensions`, bật **Developer mode**.
2. Bấm **Load unpacked**, chọn thư mục `extension/`.
3. Đăng nhập Facebook như bình thường. Tiện ích dùng phiên đăng nhập sẵn có của trình duyệt.

## Sử dụng
- **Popup** (biểu tượng trên thanh công cụ): bật/tắt, chọn từ khoá rồi bấm "Tìm bài" để mở trang tìm kiếm bài viết.
- Bài viết khớp từ khoá được viền cam và có thanh **💬 Điền bình luận** / **Bỏ qua**.
- Bấm "Điền bình luận": tiện ích mở ô bình luận và điền một mẫu ngẫu nhiên (đã xử lý spintax). Xem lại, sửa nếu cần, rồi nhấn Enter.
- **Cài đặt**: từ khoá, từ khoá loại trừ, mẫu bình luận (spintax `{a|b}`), khoảng cách tối thiểu giữa 2 lần (phút), số lần tối đa mỗi ngày, bỏ qua bài đã bình luận.

## Cấu trúc
- `manifest.json`: khai báo quyền (MV3).
- `shared.js`: cài đặt mặc định, lưu trữ, spintax, tính thời gian chờ.
- `content.js` / `content.css`: chạy trong trang Facebook để quét `div[role="article"]`, đánh dấu và điền bình luận.
- `popup.*`, `options.*`: giao diện.

## Lưu ý
- Giao diện Facebook thay đổi thường xuyên. Nếu không tìm thấy ô bình luận, hãy mở ô thủ công rồi bấm lại.
- Bình luận lặp lại nhiều lần, nhất là kèm link, dễ bị Facebook đánh dấu spam. Nên dùng mẫu đa dạng, đặt giới hạn thấp và chỉ bình luận khi thật sự liên quan.
