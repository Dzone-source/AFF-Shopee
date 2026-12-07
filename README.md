# FB Comment Assistant (Chrome extension)

Tiện ích Chrome tìm bài viết Facebook theo từ khoá. Bấm **Điền & gửi** trên bảng nổi để tiện ích
điền bình luận từ mẫu và tự nhấn Enter. Mỗi bình luận cần một lần bấm, có giới hạn tần suất và số lượng mỗi ngày.

## Cài đặt (lần đầu)
1. Tải ZIP rồi giải nén vào **một thư mục cố định** (ví dụ `C:\FB-Comment-Assistant`):
   https://github.com/dzone-source/aff-shopee/archive/refs/heads/claude/kind-hypatia-mrt2cw.zip
2. Mở `chrome://extensions`, bật **Developer mode**.
3. Bấm **Load unpacked**, chọn thư mục **`extension`** bên trong (thư mục có file `manifest.json`).

## Cập nhật (không cần xoá / cài lại)
Nút ↻ trong `chrome://extensions` chỉ đọc lại **đúng thư mục đã chọn lúc cài**. Nếu giải nén ZIP mới ra
thư mục khác thì ↻ không có tác dụng. Thay vào đó:
1. Bấm đúp **`update.bat`** (Windows) hoặc chạy `./update.sh` (macOS/Linux) trong thư mục `extension`.
   Script tự tải bản mới và ghi đè vào chính thư mục đó.
2. Bấm ↻ ở plugin trong `chrome://extensions`, hoặc nút **🔄 Tải lại plugin** trong popup.
   Các tab Facebook đang mở tự nạp bản mới, không cần F5.

Popup hiện số phiên bản và báo **🆕 Có bản mới** khi trên GitHub có bản mới hơn.

## Sử dụng
- **Popup** (biểu tượng trên thanh công cụ): bật/tắt, chọn từ khoá rồi bấm "Tìm bài" để mở trang tìm kiếm bài viết.
- Cửa sổ nổi **💬 Comment Assistant** (góc dưới bên phải, kéo thả được, thu nhỏ thành bong bóng 💬):
  - Ô **Từ khoá khớp**: gõ nhiều từ khoá cách nhau dấu phẩy rồi Enter (lưu ngay). Bài chứa chính xác bất kỳ
    từ khoá nào đều được tính; danh sách ghi rõ bài khớp từ nào.
  - Ô **Bắt buộc chứa chính xác** (viền cam): nếu điền, CHỈ bình luận bài chứa nguyên văn một trong các cụm này
    (cách nhau dấu phẩy). Ví dụ ô trên "mất xe" để tìm, ô này "mất xe máy" để lọc. Để trống = dùng ô từ khoá ở trên.
  - **Tương tác cao**: mỗi bài hiện 👍 cảm xúc · 💬 bình luận · ↗ chia sẻ (đọc được 1,2K / 3,4 N / 1,5 Tr).
    Chọn **🔥 Tương tác cao** để bình luận bài nhiều tương tác nhất trước (khi đó "Tìm tất cả" dùng "Kết quả hàng đầu"
    thay vì "Bài viết gần đây"). Ô **👍≥ / 💬≥** lọc bài dưới ngưỡng (đạt bất kỳ ngưỡng nào khác 0 là được; 0 = không lọc).
    Ngưỡng chia sẻ ↗ chỉnh trong Cài đặt.
  - Nút **🔎 Tìm tất cả**: mở mỗi từ khoá một tab tìm kiếm "Bài viết gần đây" (tối đa 10 tab).
    Mỗi lúc chỉ MỘT tab được chạy đợt bình luận (khoá dùng chung), nên khoảng cách & giới hạn ngày vẫn đúng.
  - Nút lớn **▶ Bình luận 5 bài (cách 60s)**: một lần bấm chạy một đợt, lần lượt điền & gửi vào 5 bài khớp,
    mỗi bài cách nhau **5 phút** (mặc định, +0–8s ngẫu nhiên). Chỉnh nhanh trên cửa sổ nổi:
    **⏱ Cách [5] phút/bài · [5] bài/lần**. Bình luận bài đầu tiên ngay, rồi cuộn xuống bài kế tiếp bên dưới;
    chỉ khi bên dưới chưa có bài mới cuộn thêm để Facebook tải.
    Bấm lại (**■ Dừng**) để dừng giữa chừng. Đợt dừng giữa chừng (hoặc hết bài) thì lần bấm sau
    **chạy tiếp số bài còn lại** ngay; chỉ khi đợt chạy đủ mới phải nghỉ theo "Nghỉ giữa 2 đợt".
  - Khi bình luận bài nào, trang được **kéo tới đúng bài đó** (đầu bài ngay dưới thanh trên cùng, chờ tới khi
    bài đứng yên — nếu Facebook tải thêm nội dung làm xô lệch thì kéo lại), bài được **viền xanh**; sau khi gửi
    (kể cả khi bình luận trong cửa sổ bài viết) trang vẫn ở lại bài đó. Nút **Xem** cũng kéo tới bài theo cách này.
  - Chỉ đọc bài viết trong cột nội dung chính; bỏ qua cửa sổ chat/Messenger, thanh bên, thông báo.
    Chỉ điền vào ô có nhãn "bình luận/comment", không bao giờ điền vào ô nhắn tin.
  - **Tự cuộn** (bật sẵn, ô ☑ cạnh nút cuộn): khi chưa đủ bài cho một đợt, tiện ích tự cuộn tải bài — không cần bấm.
    Bạn tự lăn chuột / vuốt / bấm phím thì nó nhường, chờ bạn ngừng tay ~6 giây mới cuộn tiếp. Hết trang thì nghỉ 2 phút.
    Chỉ chạy ở tab đang xem, và chỉ khi tiện ích sẵn sàng bình luận: không chạy trong lúc đang chạy đợt,
    trong thời gian nghỉ giữa 2 đợt, khi đã đủ số bình luận trong ngày, hay ngay sau khi vừa bình luận
    (để trang ở lại bài vừa bình luận).
  - Khi chưa có bài phù hợp, danh sách ghi rõ **bài bị loại ở bước nào** (không chứa từ khoá, chưa đủ tương tác,
    đã bình luận...) và có nút **📋 Chép thông tin chẩn đoán** (không chứa nội dung bài) để gửi người hỗ trợ.
  - Nút **⬇ Cuộn tìm bài**: tự cuộn trang để Facebook tải thêm bài, dừng khi đủ số bài cho một đợt
    hoặc khi hết bài. Bấm lại để dừng. (Không bắt buộc: đợt bình luận tự cuộn dần khi cần.)
  - Ô chọn mẫu: "🎲 Mẫu ngẫu nhiên" hoặc một mẫu cụ thể.
  - Danh sách bài khớp, mỗi bài có nút Xem / Điền & gửi riêng.

![Cửa sổ nổi](screenshot-panel.png)
- Bấm **Điền & gửi**: tiện ích cuộn tới bài, mở ô bình luận, điền mẫu ngẫu nhiên (spintax) và nhấn Enter.
  Nếu Enter không gửi được thì thử bấm nút gửi. Nếu vẫn chưa gửi được, bảng báo để bạn nhấn tay.
- Không thấy cửa sổ nổi? Bấm biểu tượng tiện ích → popup cho biết tiện ích có đang chạy trên tab không;
  bấm **🪟 Hiện cửa sổ nổi trên tab này** để nạp ngay. Chạy được trên www./web./m.facebook.com.
- Ở trang tìm kiếm (`/search/posts/?q=...`), từ khoá đang tìm được dùng tự động.
- **Khớp chính xác** (mặc định): chỉ bài có nội dung chứa NGUYÊN cụm từ khoá — đúng dấu, đúng thứ tự, đứng thành
  từ riêng, không phân biệt hoa/thường. "mất xe" khớp "bị mất xe tối qua", không khớp "xe bị mất", "mat xe", "mất xem".
  Bài Facebook gợi ý "gần liên quan" nhưng không chứa cụm từ sẽ bị bỏ qua. Tắt trong Cài đặt để dùng kiểu gần đúng.
- **Bài mới nhất trước**: trang tìm kiếm tự bật bộ lọc "Bài viết gần đây", trang nhóm tự chuyển sang "Mới nhất".
  Danh sách và đợt bình luận đi từ trên xuống (mới nhất trước). Tắt được trong Cài đặt.
- **Cửa sổ bài viết**: khi Facebook mở bài trong cửa sổ nổi để bình luận, tiện ích chỉ dùng cửa sổ vừa mở cho đúng bài đó
  (kiểm tra nội dung khớp), gửi xong thì đóng lại. Nếu không đóng được, hoặc gặp lại ô bình luận đã dùng, đợt sẽ dừng ngay
  để không bình luận lặp vào một bài.
- **Không bình luận lại**: tiện ích nhớ link + nội dung các bài đã bình luận (lưu trong trình duyệt);
  những bài đó bị bỏ qua (viền xanh nét đứt) kể cả sau khi tải lại trang.
- Danh sách hiển thị "Tên người đăng: nội dung bài", đã lọc chữ ẩn/chữ chống bot của Facebook.
- **Cài đặt**: từ khoá, từ khoá loại trừ, mẫu bình luận (spintax `{a|b}`), khoảng cách tối thiểu giữa 2 lần (phút), số bài mỗi đợt, khoảng cách giữa các bài (giây), nghỉ giữa 2 đợt (phút), số lần tối đa mỗi ngày, bỏ qua bài đã bình luận.

## Cấu trúc
- `manifest.json`: khai báo quyền (MV3).
- `shared.js`: cài đặt mặc định, lưu trữ, spintax, tính thời gian chờ.
- `content.js` / `content.css`: chạy trong trang Facebook để quét `div[role="article"]`, hiện bảng nổi, điền và gửi bình luận.
- `popup.*`, `options.*`: giao diện.

## Lưu ý
- Giao diện Facebook thay đổi thường xuyên. Nếu không tìm thấy ô bình luận, hãy mở ô thủ công rồi bấm lại.
- Bình luận lặp lại nhiều lần, nhất là kèm link, dễ bị Facebook đánh dấu spam. Nên dùng mẫu đa dạng, đặt giới hạn thấp và chỉ bình luận khi thật sự liên quan.
