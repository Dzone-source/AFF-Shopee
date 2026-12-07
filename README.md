# FB Comment Assistant (Chrome extension)

Tiện ích Chrome tìm bài viết Facebook theo từ khoá. Bấm **Điền & gửi** trên bảng nổi để tiện ích
điền bình luận từ mẫu và tự nhấn Enter. Mỗi bình luận cần một lần bấm, có giới hạn tần suất và số lượng mỗi ngày.

## Cài đặt
1. Tải code: `git pull`, hoặc tải ZIP nhánh này rồi giải nén:
   https://github.com/dzone-source/aff-shopee/archive/refs/heads/claude/kind-hypatia-mrt2cw.zip
2. Mở `chrome://extensions`, bật **Developer mode**.
3. Bấm **Load unpacked**, chọn đúng thư mục **`extension`** (thư mục có file `manifest.json`).
   Nếu trước đó đã cài bản cũ: bấm **Remove** bản cũ rồi Load unpacked lại.
3. Đăng nhập Facebook như bình thường. Tiện ích dùng phiên đăng nhập sẵn có của trình duyệt.

## Sử dụng
- **Popup** (biểu tượng trên thanh công cụ): bật/tắt, chọn từ khoá rồi bấm "Tìm bài" để mở trang tìm kiếm bài viết.
- Cửa sổ nổi **💬 Comment Assistant** (góc dưới bên phải, kéo thả được, thu nhỏ thành bong bóng 💬):
  - Nút lớn **▶ Bình luận 5 bài (cách 60s)**: một lần bấm chạy một đợt, lần lượt điền & gửi vào 5 bài khớp,
    mỗi bài cách nhau ~1 phút (+0–8s ngẫu nhiên). Hết bài trên màn hình thì tự cuộn xuống tìm thêm.
    Bấm lại (**■ Dừng**) để dừng giữa chừng. Sau một đợt phải nghỉ theo "Nghỉ giữa 2 đợt".
  - Chỉ đọc bài viết trong cột nội dung chính; bỏ qua cửa sổ chat/Messenger, thanh bên, thông báo.
    Chỉ điền vào ô có nhãn "bình luận/comment", không bao giờ điền vào ô nhắn tin.
  - Ô chọn mẫu: "🎲 Mẫu ngẫu nhiên" hoặc một mẫu cụ thể.
  - Danh sách bài khớp, mỗi bài có nút Xem / Điền & gửi riêng.

![Cửa sổ nổi](screenshot-panel.png)
- Bấm **Điền & gửi**: tiện ích cuộn tới bài, mở ô bình luận, điền mẫu ngẫu nhiên (spintax) và nhấn Enter.
  Nếu Enter không gửi được thì thử bấm nút gửi. Nếu vẫn chưa gửi được, bảng báo để bạn nhấn tay.
- Không thấy cửa sổ nổi? Bấm biểu tượng tiện ích → popup cho biết tiện ích có đang chạy trên tab không;
  bấm **🪟 Hiện cửa sổ nổi trên tab này** để nạp ngay. Chạy được trên www./web./m.facebook.com.
- Ở trang tìm kiếm (`/search/posts/?q=...`), từ khoá đang tìm được dùng tự động.
- **Cài đặt**: từ khoá, từ khoá loại trừ, mẫu bình luận (spintax `{a|b}`), khoảng cách tối thiểu giữa 2 lần (phút), số bài mỗi đợt, khoảng cách giữa các bài (giây), nghỉ giữa 2 đợt (phút), số lần tối đa mỗi ngày, bỏ qua bài đã bình luận.

## Cấu trúc
- `manifest.json`: khai báo quyền (MV3).
- `shared.js`: cài đặt mặc định, lưu trữ, spintax, tính thời gian chờ.
- `content.js` / `content.css`: chạy trong trang Facebook để quét `div[role="article"]`, hiện bảng nổi, điền và gửi bình luận.
- `popup.*`, `options.*`: giao diện.

## Lưu ý
- Giao diện Facebook thay đổi thường xuyên. Nếu không tìm thấy ô bình luận, hãy mở ô thủ công rồi bấm lại.
- Bình luận lặp lại nhiều lần, nhất là kèm link, dễ bị Facebook đánh dấu spam. Nên dùng mẫu đa dạng, đặt giới hạn thấp và chỉ bình luận khi thật sự liên quan.
