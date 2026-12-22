# FB & Threads Comment Assistant (Chrome extension)

Tiện ích Chrome tìm bài viết Facebook theo từ khoá và bình luận từ mẫu. Chỉ có **một nút ▶ Chạy**:
mỗi lần bấm, tiện ích bình luận tối đa "bài/lần" bài (≤ 20), cách nhau 5 phút, có giới hạn số bình luận mỗi ngày.

## Facebook Reels
- Ô chọn **📝 Bài viết / 🎬 Reels** cạnh nút **🔎 Tìm tất cả** (popup: chọn **FB Reels**): chọn Reels thì mở
  trang tìm kiếm **Video** của Facebook cho mỗi từ khoá (reel nằm trong kết quả video; bản web không có
  trang tìm riêng cho Reels). Cả **reel** lẫn **video thường** (watch / videos) khớp từ khoá đều được bình luận.
  Mỗi kết quả được nhận theo khung chứa video (kể cả kết quả hiện dạng bài viết đầy đủ); mô tả dùng để khớp
  từ khoá là phần nội dung (không lẫn tên người đăng / giờ đăng). Kết quả có nút bình luận thì bình luận ngay
  trong cửa sổ bài viết; không có thì mở trang reel / video để bình luận.
- Trên trang kết quả, danh sách lấy chú thích của từng reel để khớp từ khoá (bỏ số lượt xem, thời lượng).
- Bấm **▶ Chạy**: chờ tới lượt → **mở reel** → bấm Bình luận → điền mẫu + Enter → ở lại vài giây →
  **quay lại trang kết quả** → reel tiếp theo. Cùng khoảng cách 5 phút, số bài/lần, giới hạn ngày như bài viết;
  reel đã bình luận không bình luận lại. Hết reel khớp thì tự chuyển từ khoá tiếp theo (như bài viết).
- Không bao giờ điền vào ô chat Messenger trên trang reel.
- Reel được mở bằng cách **bấm vào reel** trên trang kết quả (như người dùng). Reel báo
  "Bạn hiện không xem được nội dung này" (bị giới hạn người xem / đã xoá) thì bỏ qua, không tính, chuyển reel kế.
- **Chạy ở bảng tin Reels**: mở `facebook.com/reel/...` (bảng tin Reels), bấm **▶**: tiện ích đọc mô tả reel đang xem;
  khớp từ khoá thì chờ tới lượt → bình luận → ở lại vài giây → bấm **reel tiếp theo**; không khớp / đã bình luận /
  không xem được thì chuyển ngay sang reel kế. Dừng khi đủ số bài/lần, hết giới hạn ngày, hoặc lướt 30 reel liên tiếp
  không phù hợp. Chỉ chạy khi bạn bấm ▶, không tự chạy lại.
- **Công tắc "Bắt buộc khớp"** (cạnh ô "Bắt buộc chứa chính xác"): tắt thì không lọc từ khoá nữa, bình luận mọi bài /
  reel (vẫn tránh bài chứa từ loại trừ). Áp dụng cho bài viết, kết quả tìm Video và bảng tin Reels.

## Threads
Chạy trên **threads.com** (và threads.net) giống hệt Facebook: cùng cửa sổ nổi (tiêu đề ghi "· Threads"),
cùng một nút **▶ Chạy**, cùng từ khoá / mẫu bình luận / khoảng cách / số bài mỗi lần.
- Nút **🔎 Tìm tất cả** trên Threads mở trang tìm kiếm Threads, tự chọn tab **Gần đây**.
  Trong popup có ô chọn **Facebook / Threads** cho nút "Tìm bài".
- Bình luận = bấm **Trả lời** của đúng bài → điền mẫu → bấm **Đăng** (Threads không gửi bằng Enter).
- **Giới hạn mỗi ngày, bài đã bình luận, thời gian nghỉ tính RIÊNG** cho Threads và Facebook
  (ví dụ giới hạn 10 = tối đa 10 trên Facebook và 10 trên Threads).
- Mỗi lúc chỉ một tab Threads (và một tab Facebook) được chạy.
- **Tìm kiếm Threads "loãng"** (nhiều kết quả chỉ dính một chữ): trong Cài đặt bật
  **Tìm cụm từ trong ngoặc kép** để tìm `"mất xe"` thay vì `mất xe`.
- **Tự chuyển từ khoá** (bật sẵn, cả Facebook và Threads): khi đang chạy trên trang tìm kiếm mà hết bài khớp,
  tiện ích tự mở trang tìm từ khoá tiếp theo trong danh sách và chạy tiếp phần còn lại của lần chạy đó
  (vẫn tính số bài/lần, giới hạn ngày; dừng khi đã tìm hết các từ khoá). Tắt trong Cài đặt.
- Khi đang cuộn tìm, bảng hiện "đã xem N bài, M bài khớp" để biết trang tìm kiếm có hiệu quả không.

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
  - **Một nút duy nhất ▶ Chạy** — mỗi lần bấm chạy vòng lặp:
    1. **Tìm bài**: tự cuộn trang tới bài khớp đầu tiên, dừng ở đó (viền xanh).
    2. **Bình luận** bài đó (điền mẫu ngẫu nhiên + Enter).
    3. Ở lại bài vừa bình luận ~15 giây, rồi **tìm bài mới** và **dừng ở bài mới**.
    4. Chờ đủ **5 phút** kể từ bình luận trước (nút hiện "bình luận bài này sau m:ss"), rồi bình luận.
    5. Lặp lại tới khi đủ số **bài/lần**, hết bài trên trang, đủ giới hạn ngày, hoặc bạn bấm **■ Dừng**.
    **Trạng thái bình luận**: gửi xong, tiện ích theo dõi ~10 giây xem Facebook có báo bình luận
    **⏳ đang chờ duyệt** hoặc **🚫 bị ẩn / không đăng được** không (ghi cạnh bài trong danh sách và trên dòng "Hôm nay").
    - Chờ duyệt: bỏ qua bài đó, **sau 60 giây** chuyển sang bình luận bài tiếp theo (không đợi hết 5 phút).
    - Bị ẩn: vẫn giữ giãn cách bình thường; **2 bình luận liên tiếp bị ẩn thì tự dừng** (dấu hiệu Facebook đang hạn chế).
    - Bình luận chờ duyệt / bị ẩn vẫn tính vào giới hạn mỗi ngày.
    Chỉnh nhanh trên cửa sổ nổi: **⏱ Cách [5] phút/bài · [5] bài/lần**. Dừng giữa chừng (hoặc hết bài) thì
    lần bấm sau **chạy tiếp số bài còn lại**; chạy đủ thì nghỉ theo "Nghỉ giữa 2 đợt" rồi mới bấm chạy lại được.
  - Khi bình luận bài nào, trang được **kéo tới đúng bài đó** (đầu bài ngay dưới thanh trên cùng, chờ tới khi
    bài đứng yên — nếu Facebook tải thêm nội dung làm xô lệch thì kéo lại), bài được **viền xanh**; sau khi gửi
    (kể cả khi bình luận trong cửa sổ bài viết) trang vẫn ở lại bài đó. Nút **Xem** cũng kéo tới bài theo cách này.
  - Chỉ đọc bài viết trong cột nội dung chính; bỏ qua cửa sổ chat/Messenger, thanh bên, thông báo.
    Chỉ điền vào ô có nhãn "bình luận/comment", không bao giờ điền vào ô nhắn tin.
  - Khi chưa có bài phù hợp, danh sách ghi rõ **bài bị loại ở bước nào** (không chứa từ khoá, chưa đủ tương tác,
    đã bình luận...) và có nút **📋 Chép thông tin chẩn đoán** (không chứa nội dung bài) để gửi người hỗ trợ.
  - Ô chọn mẫu: "🎲 Mẫu ngẫu nhiên" hoặc một mẫu cụ thể.
  - Danh sách bài khớp, mỗi bài có nút **Xem** (kéo tới bài), ghi ✓ khi đã bình luận.

![Cửa sổ nổi](screenshot-panel.png)
- Khi bình luận: tiện ích mở ô bình luận của bài, điền mẫu ngẫu nhiên (spintax) và nhấn Enter.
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
- **Bài đã bình luận ở lần trước**: mặc định **vẫn bình luận tiếp** (ô "Bình luận cả bài đã bình luận trước đó" trong khung
  đang bật). Tiện ích chỉ tránh bình luận 2 lần vào cùng một bài trong cùng một tab (danh sách riêng của tab, mất khi đóng tab).
  Bỏ chọn ô đó để quay lại cách cũ: nhớ link + người đăng + nội dung các bài đã bình luận và bỏ qua chúng (viền xanh nét đứt),
  danh sách bỏ qua ghi rõ trùng với bài nào.
- **Bài chia sẻ lại**: đọc cả lời của người chia sẻ lẫn nội dung bài gốc bên trong (tự mở "Xem thêm" của cả hai).
- Đọc được cả bài viết bằng **chữ kiểu** (𝐌𝐚̂́𝐭 𝐱𝐞, 𝘮𝘢̂́𝘵 𝘹𝘦) và bài có ký tự ẩn.
- Mục **Bài bị bỏ qua (n) — xem lý do** dưới danh sách: những bài có từ khoá (hoặc gần giống) nhưng không được chọn,
  kèm lý do (đã bình luận, chưa đủ tương tác, chứa từ loại trừ, sai dấu / đảo chữ như "xe bị mất", "mat xe"…) và nút Xem.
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
