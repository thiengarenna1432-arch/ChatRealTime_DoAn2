# Danh mục kiểm thử backend

Tài liệu này giải thích **mỗi bài kiểm thử tồn tại để bảo vệ hành vi nào**, rủi ro nào khiến nó cần thiết, giới hạn của nó và khi nào nên chạy lại.

Hướng dẫn chuẩn bị môi trường và sử dụng lệnh nằm trong `README.md`. Tài liệu này tập trung vào nội dung kỹ thuật của từng test.

## 1. Quy ước

- **Regression test:** giữ lại sau khi sửa lỗi để phát hiện lỗi cũ quay trở lại.
- **Unit test:** kiểm tra logic cô lập, không cần backend hoặc MongoDB thật.
- **Integration test:** kiểm tra sự phối hợp giữa nhiều thành phần thật, ví dụ API, Socket.IO hoặc MongoDB.
- Test không phải script dùng một lần. Chỉ xóa khi hành vi được kiểm tra đã bị loại bỏ hoặc test được thay thế.
- **PASS** nghĩa là assertion chạy và đạt; **FAIL** nghĩa là assertion không đạt; **SKIP** nghĩa là test không được thực thi và không được tính là PASS.

## 2. Danh mục hiện tại

### 2.1. Production — health check và CORS

**File:** `production-readiness.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** bảo vệ trạng thái readiness của `/healthz` và allowlist CORS dùng chung cho HTTP/Express và Socket.IO.
- **Hành vi:** chỉ báo healthy khi MongoDB đã kết nối; cho phép origin frontend cấu hình và hai origin local; từ chối origin không khớp chính xác.
- **Cách chạy:** `npm run test:production-readiness`.
- **Giới hạn:** kiểm tra logic cấu hình độc lập; không mở server thật, không kết nối MongoDB và không thay thế smoke test sau deploy.

### 2.2. Images — kiểm tra upload ảnh chat

**File:** `image-upload.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** bảo vệ danh sách MIME được phép, nhận diện chữ ký JPEG/PNG/WebP/GIF, từ chối file không phải ảnh hoặc MIME khai báo không khớp nội dung.
- **Kiểm tra thêm:** chuẩn hóa lỗi Multer; ảnh chat dùng thư mục Cloudinary riêng và không áp dụng crop avatar; xóa ảnh theo public ID chỉ trong thư mục ảnh chat; luồng upload avatar giữ nguyên thư mục và transformation hiện tại.
- **Cách chạy:** `npm run test:image-upload`.
- **Giới hạn:** test chữ ký file không thay thế kiểm thử upload end-to-end với Cloudinary thật. API và kiểm tra quyền upload được kiểm tra riêng trong `images/image-upload-api.test.js`.

### 2.2. Images — API upload ảnh chat

**File:** `images/image-upload-api.test.js`

- **Loại:** Integration test ở tầng Express route với Conversation và Cloudinary được mock.
- **Mục đích:** bảo vệ endpoint `POST /api/images/chat/:conversationId`, xác minh quyền participant trước khi Multer nhận file và chỉ trả URL ảnh sau upload thành công.
- **Hành vi:** thành viên direct/group được upload; người ngoài, conversation không hợp lệ/không tồn tại, thiếu file, file giả, MIME không hỗ trợ, file quá 5 MB và lỗi Cloudinary đều được xử lý đúng. Không chấp nhận URL tùy ý trong body.
- **Cách chạy:** `npm run test:image-upload-api`.
- **Giới hạn:** test không gọi Cloudinary thật hoặc xác minh JWT; lớp `protectedRoute` được gắn toàn cục trong `server.js` trước các private routes.

### 2.3. Messages — phân trang lịch sử tin nhắn

**File:** `messages/message-pagination.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** bảo vệ parser và cách tạo cursor phân trang ổn định theo `createdAt` và `_id`.
- **Khi nên chạy:** khi sửa parser/cursor, truy vấn lịch sử, thứ tự sắp xếp hoặc giới hạn số tin nhắn.
- **Cách chạy:** `npm run test:message-pagination`; toàn nhóm: `npm run test:messages`.

### 2.4. Messages — tính nhất quán khi gửi đồng thời

**File:** `messages/message-consistency.test.js`

- **Loại:** Unit test và MongoDB integration test.
- **Mục đích:** bảo vệ transaction tạo Message/Conversation, unread counter, lastMessage và mark-as-seen khi có thao tác đồng thời.
- **Ảnh đính kèm:** kiểm tra tin nhắn chỉ có ảnh hoặc có cả văn bản và ảnh ở Direct/Group; imgUrl được lưu trong Message và lastMessage preview.
- **Điều kiện integration:** `MESSAGE_CONSISTENCY_TEST_MONGODB_URI` phải trỏ đến database riêng có tên chứa `test`, trên Replica Set hoặc sharded cluster.
- **Cách chạy:** `npm run test:message-consistency`; toàn nhóm: `npm run test:messages`.
- **Giới hạn:** nếu thiếu URI test riêng, integration cases bị SKIP; unit assertions vẫn chạy.

### 2.5. Messages — phát ảnh qua Socket.IO

**File:** `messages/message-socket-image.test.js`

- **Loại:** Integration test Socket.IO cục bộ.
- **Mục đích:** bảo vệ payload sự kiện `new-message` khi gửi ảnh ở Direct và Group.
- **Hành vi:** kiểm tra bốn trường hợp: Direct chỉ có ảnh, Direct có văn bản và ảnh, Group chỉ có ảnh, Group có văn bản và ảnh. Client tham gia room nhận đúng `message.imgUrl`, `conversation.lastMessage.imgUrl` và `unreadCounts`.
- **Cách chạy:** `npm run test:message-socket-image`; toàn nhóm: `npm run test:messages`.
- **Giới hạn:** test tạo Socket.IO server/client độc lập và gọi emitter thật; không khởi chạy backend production, không xác thực JWT, không kết nối MongoDB và không thay thế kiểm thử end-to-end qua API. Thứ tự controller chỉ emit sau khi `persistMessageTransaction()` resolve được xác nhận trong mã nguồn; transaction rollback được kiểm tra riêng trong `message-consistency.test.js`.

### 2.6. Security — phân quyền hội thoại

**File:** `security/conversation-authorization.test.js`

- **Loại:** Integration test.
- **Mục đích:** người ngoài hội thoại không thể đọc lịch sử, đánh dấu đã xem hoặc gửi tin nhắn trái phép; thành viên hợp lệ vẫn sử dụng được API.
- **Điều kiện:** backend local và database test đang chạy; cần token và ID hội thoại thử nghiệm.
- **Cách chạy local:** `npm run test:security:local` tự chuẩn bị tài khoản, token và fixture.
- **Cách chạy mức thấp:** `npm run test:security` khi các biến `SECURITY_TEST_*` đã được chuẩn bị trước.

### 2.7. Security — phân quyền Socket.IO room

**File:** `security/socket-room-authorization.test.js`

- **Loại:** Integration test.
- **Mục đích:** chỉ thành viên hợp lệ mới được tham gia phòng Socket.IO; server khôi phục room của thành viên sau khi kết nối.
- **Điều kiện:** backend local đang chạy với token và hội thoại thử nghiệm.
- **Cách chạy:** `npm run test:security:local`; hoặc `npm run test:security` khi đã tự chuẩn bị biến môi trường.

### 2.8. Security — kiểm tra tình bạn khi thêm thành viên nhóm

**File:** `security/friendship-authorization.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** middleware `checkFriendship()` xác minh toàn bộ ID trong `recipientId` và `memberIds`.
- **Hành vi:** từ chối người không phải bạn, cho phép thành viên hợp lệ, giữ luồng direct-message hợp lệ, từ chối `memberIds` sai kiểu và từ chối tự thêm chính mình.
- **Điều kiện:** không cần server hoặc MongoDB; mock `Friend.findOne`.
- **Cách chạy riêng:** `npm run test:friendship-authorization`; cũng được gọi trong nhóm Security.

### 2.9. Friendship — race condition FriendRequest/Friend

**File:** `friendship/friend-request-race.test.js`

- **Loại:** Unit/regression test có điều phối đồng thời bằng Promise barrier; không kết nối MongoDB thật.
- **Mục đích:** bảo vệ tính duy nhất của lời mời kết bạn không phụ thuộc chiều gửi và cách Controller phản hồi khi hai thao tác cùng tranh chấp.
- **Các hành vi được kiểm tra:**
  - Schema tự tạo `pairKey` chuẩn hóa và khai báo unique partial index.
  - **RC01:** A→B và B→A đồng thời chỉ lưu một lời mời; request thắng trả 201, request thua trả 409.
  - **RC02:** hai request cùng chiều đồng thời chỉ lưu một lời mời; request thua trả 409 thay vì 500.
  - **RC03:** hai lần chấp nhận đồng thời chỉ tạo một quan hệ bạn bè; request thua trả 409 thay vì 500.
  - **RC04:** không tạo lời mời nếu hai người đã là bạn.
  - **RC05:** không cho phép gửi lời mời cho chính mình.
  - **RC06:** lời mời bình thường lưu đúng `from`, `to` và `pairKey`.
- **Cách chạy riêng:** `npm run test:friendship-race`.
- **Giới hạn:** barrier và mock mô phỏng tranh chấp ở tầng Controller; test schema kiểm tra khai báo index, nhưng không chứng minh MongoDB mục tiêu đã có index. Cần chạy migration và xác minh index trên database triển khai.
- **Khi nên chạy:** khi sửa FriendRequest model, friendController, xử lý duplicate key hoặc luồng chấp nhận lời mời.

### 2.10. Images — proof upload và vòng đời ảnh chat

**File:** `images/image-upload-proof.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** bảo vệ token ngẫu nhiên do server cấp, chỉ lưu SHA-256 hash trong MongoDB, gắn ảnh với URL, người upload và conversation; token hết hạn sau 15 phút.
- **Hành vi:** token chỉ được claim một lần bằng cập nhật nguyên tử `pending → processing`; token thiếu/ngắn hoặc đã dùng/hết hạn không thể claim lại.
- **Cách chạy:** `npm run test:image-upload`.
- **Giới hạn:** mock thao tác MongoDB; không cần Cloudinary thật hoặc MongoDB đang chạy. Thời hạn 15 phút chỉ áp dụng cho ảnh chưa gửi; worker dọn ảnh Cloudinary và không dùng TTL index để xóa proof.

### 2.11. Messages — cleanup ảnh khi gửi tin nhắn thất bại

**File:** `messages/message-image-cleanup.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** tránh ảnh Cloudinary mồ côi khi transaction lưu tin nhắn thất bại.
- **Hành vi:** Direct/Group dọn ảnh đã được server xác thực khi persistence lỗi; không dọn ảnh khi persistence thành công; cleanup lỗi không che mất lỗi persistence; proof không hợp lệ bị từ chối trước khi lưu và không được dùng để xóa ảnh.
- **Cách chạy:** `npm run test:messages`.
- **Giới hạn:** persistence và Cloudinary được mock; không thay thế kiểm thử MongoDB/Cloudinary thật.

### 2.12. Images — worker cleanup ảnh upload chưa gửi

**File:** `images/image-cleanup-worker.test.js`

- **Loại:** Unit/regression test.
- **Mục đích:** bảo vệ vòng đời cleanup ảnh chưa gửi thành công, tránh ảnh Cloudinary mồ côi và tránh xóa nhầm ảnh đã gửi.
- **Hành vi:** không có TTL index tự xóa proof; worker claim `pending` đã hết hạn, `cleanup_pending` đến hạn retry hoặc `cleanup_processing` hết lease; xóa Cloudinary trước rồi mới xóa MongoDB; lỗi được retry theo exponential backoff. Ảnh `consumed` không bao giờ bị cleanup. Trạng thái `processing` có lease dài; khi lease hết, worker đối soát `Message` theo conversation/người gửi/URL: nếu tin nhắn đã tồn tại thì chuyển về `consumed`, nếu chưa tồn tại mới đưa vào hàng đợi cleanup. Việc chuyển `processing → consumed` được commit cùng transaction tạo Message.
- **Cách chạy:** `npm run test:image-cleanup-worker`.
- **Giới hạn:** Cloudinary và MongoDB được mock; test không thay thế kiểm thử triển khai nhiều backend instance với database thật.

## 3. Lệnh chạy và lựa chọn test

Chạy tại thư mục `backend/`:

| Lệnh | Phạm vi | Điều kiện |
|---|---|---|
| `npm run test:image-upload` | Upload middleware, xóa Cloudinary và proof ảnh chat | Không cần server/Cloudinary thật/MongoDB |
| `npm run test:image-upload-api` | API upload ảnh chat và phân quyền | Express route; mock Conversation/Cloudinary |
| `npm run test:message-pagination` | Chỉ test phân trang | Không cần server/MongoDB |
| `npm run test:message-consistency` | Test tính nhất quán tin nhắn | Unit chạy độc lập; MongoDB integration cần URI test riêng |
| `npm run test:message-socket-image` | Payload `new-message` có ảnh ở Direct/Group | Socket.IO server/client cục bộ; không cần MongoDB |
| `npm run test:messages` | Toàn bộ nhóm Messages, gồm cleanup ảnh | Integration có thể SKIP nếu thiếu URI |
| `npm run test:friendship-authorization` | Middleware kiểm tra tình bạn | Không cần server/MongoDB |
| `npm run test:friendship-race` | Race condition FriendRequest/Friend | Không cần server/MongoDB |
| `npm run test:security:local` | Tự chuẩn bị fixture/token rồi chạy Security | Backend local và database test; cần nhập mật khẩu |
| `npm run test:security` | Chạy trực tiếp các file Security | Phải tự chuẩn bị đủ biến `SECURITY_TEST_*` |
| `npm run test:all` | Messages → Security local → Friendship race | Backend local; nhập mật khẩu; MongoDB integration Messages cần URI riêng |

`test:all` chạy tuần tự bằng `&&`; nhóm sau không chạy nếu nhóm trước thất bại. Đây là lệnh tương tác dành cho local, không phải lệnh CI/headless. Chi tiết chuẩn bị môi trường và tác động dữ liệu xem `README.md`.

Test SKIP không được tính là PASS; cần xem số lượng `skipped` trong tổng kết.

## 4. Công cụ migration FriendRequest pairKey

Migration không phải bài test và không nằm trong `test:all`.

Trước khi triển khai phiên bản có unique pairKey lên database đã có dữ liệu:

1. Sao lưu database và chạy migration trong môi trường kiểm thử trước.
2. Đảm bảo ứng dụng không tiếp tục ghi FriendRequest trong thời gian migration.
3. Chạy `npm run migrate:friend-request-pair-key` từ thư mục `backend/`.
4. Migration kiểm tra các cặp trùng trước. Nếu có A→B và B→A hoặc nhiều bản ghi cùng cặp, script báo ID và dừng; **không tự xóa hoặc chọn bản ghi**.
5. Chỉ khi không có cặp trùng, script mới backfill `pairKey` và tạo unique partial index `friendrequest_pair_unique`.
6. Xác minh index trong MongoDB trước khi mở lại traffic.

Không bỏ qua migration khi triển khai lên database có FriendRequest cũ. Unique index trong schema chỉ là khai báo; dữ liệu cũ phải được backfill và index phải tồn tại thực tế.

## 5. Quy tắc cập nhật danh mục

Khi thêm, đổi tên, di chuyển hoặc xóa test, cập nhật file này với tên file, loại test, mục đích, hành vi được kiểm tra, lệnh chạy và giới hạn môi trường. Không tạo tài liệu Markdown riêng cho từng test theo mặc định.
