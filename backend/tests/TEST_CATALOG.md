# Danh mục kiểm thử backend

Tài liệu này giải thích **mỗi bài kiểm thử tồn tại để bảo vệ hành vi nào**, lỗi hoặc rủi ro nào khiến nó cần thiết, và khi nào lập trình viên nên chạy lại. Đây không phải hướng dẫn cài đặt hay thay thế phần mô tả chi tiết trong mã nguồn.

## 1. Quy ước

- **Regression test (kiểm thử hồi quy):** giữ lại sau khi sửa lỗi để phát hiện lỗi cũ quay trở lại.
- **Unit test:** kiểm tra một đơn vị logic nhỏ, thường không cần khởi động server hoặc kết nối cơ sở dữ liệu.
- **Integration test:** kiểm tra sự phối hợp giữa nhiều thành phần, ví dụ API, middleware, Socket.IO hoặc cơ sở dữ liệu.
- Test không phải script dùng một lần. Chỉ xóa khi hành vi được kiểm tra đã bị loại bỏ hoặc test được thay thế; khi xóa phải cập nhật danh mục này.

## 2. Danh mục hiện tại

### 2.1. Messages — phân trang lịch sử tin nhắn

**File:** `messages/message-pagination.test.js`

- **Loại:** Unit test / regression test.
- **Mục đích:** bảo vệ quy tắc đọc và tạo cursor phân trang lịch sử tin nhắn.
- **Lý do tồn tại:** lỗi phân trang trước đây tạo cursor từ bản ghi lookahead (bản ghi lấy thêm để xác định còn trang sau), thay vì bản ghi cuối thực sự trả về. Trang kế tiếp vì vậy có thể bỏ qua một tin nhắn.
- **Các hành vi được kiểm tra:**
  - Chấp nhận giới hạn trang trong khoảng hỗ trợ.
  - Từ chối giới hạn không hợp lệ hoặc vượt mức.
  - Từ chối cursor sai định dạng và cursor cũ chỉ chứa timestamp.
  - Cursor mới chứa cả `createdAt` và `_id`, hỗ trợ thứ tự ổn định khi nhiều tin nhắn có cùng thời điểm.
- **Khi nên chạy:** khi sửa parser/cursor, API lấy lịch sử, điều kiện truy vấn, thứ tự sắp xếp hoặc giới hạn số tin nhắn.
- **Cách chạy riêng:** `npm run test:message-pagination` từ thư mục `backend/`. Để chạy toàn bộ nhóm tin nhắn, dùng `npm run test:messages`.

**Giới hạn:** bài test này kiểm tra logic parse/tạo cursor; nó không thay thế kiểm thử tích hợp với MongoDB hoặc kiểm tra thủ công qua Postman.

### 2.2. Messages — tính nhất quán khi gửi đồng thời

**File:** `messages/message-consistency.test.js`

- **Loại:** Unit test và integration test / regression test.
- **Mục đích:** bảo vệ việc tạo Message và cập nhật Conversation trong cùng MongoDB transaction.
- **Các hành vi được kiểm tra:**
  - Update unread count dùng phép tăng nguyên tử; sender được đặt về 0.
  - `lastMessage` chọn theo `createdAt`, sau đó dùng `_id` để phân định khi timestamp trùng.
  - Hai và mười tin nhắn nhóm gửi đồng thời không làm mất unread increment.
  - Tạo direct conversation và tin nhắn đầu tiên được commit cùng nhau.
  - Lỗi sau khi insert Message làm transaction rollback.
  - Mark-as-seen từ snapshot cũ không xóa unread của tin nhắn đến sau.
- **Cách chạy:** `npm run test:message-consistency` từ thư mục `backend/`.
- **Điều kiện integration:** biến `MESSAGE_CONSISTENCY_TEST_MONGODB_URI` phải trỏ đến database riêng có tên chứa `test`, khác database ứng dụng và chạy trên Replica Set hoặc sharded cluster.
- **Giới hạn:** khi không có URI test riêng, integration cases bị SKIP; các unit assertions vẫn chạy. Xem hướng dẫn cấu hình trong `README.md`.

### 2.3. Security — phân quyền hội thoại

**File:** `security/conversation-authorization.test.js`

- **Loại:** Integration test.
- **Mục đích:** bảo đảm người không thuộc hội thoại không thể đọc lịch sử, đánh dấu đã xem hoặc gửi tin nhắn trái phép; đồng thời thành viên hợp lệ vẫn dùng được API.
- **Khi nên chạy:** khi sửa middleware xác thực, kiểm tra thành viên, API lịch sử tin nhắn, API đánh dấu đã xem hoặc gửi tin nhắn.
- **Cách chạy:** `npm run test:security` từ thư mục `backend/`.
- **Điều kiện:** backend và MongoDB test/local đang chạy; cần token của tài khoản thành viên và người ngoài cùng ID hội thoại thử nghiệm theo hướng dẫn trong `README.md`.

### 2.4. Security — phân quyền Socket.IO room

**File:** `security/socket-room-authorization.test.js`

- **Loại:** Integration test.
- **Mục đích:** xác minh chỉ thành viên hợp lệ mới được tham gia phòng Socket.IO của hội thoại.
- **Khi nên chạy:** khi sửa xác thực socket, logic tham gia/rời phòng hoặc kiểm tra quyền thành viên.
- **Cách chạy:** `npm run test:security` từ thư mục `backend/`.
- **Điều kiện:** backend đang chạy; dùng token và hội thoại thử nghiệm theo cấu hình trong `README.md`.

### 2.5. Security — kiểm tra tình bạn khi thêm thành viên nhóm

**File:** `security/friendship-authorization.test.js`

- **Loại:** Unit test / regression test.
- **Mục đích:** bảo đảm middleware `checkFriendship()` xác minh toàn bộ ID mà request cung cấp, bao gồm `recipientId` và từng phần tử của `memberIds`.
- **Lý do tồn tại:** trước đây, khi `recipientId` là bạn bè, middleware có thể cho request đi tiếp mà không kiểm tra danh sách `memberIds`. Request tạo nhóm vì vậy có thể chứa người không phải bạn bè.
- **Các hành vi được kiểm tra:**
  - Từ chối người không phải bạn bè trong `memberIds` ngay cả khi `recipientId` là bạn bè.
  - Cho phép tạo nhóm khi mọi thành viên đều là bạn bè.
  - Giữ nguyên trường hợp tin nhắn trực tiếp hợp lệ chỉ cung cấp `recipientId`.
  - Từ chối `memberIds` không phải mảng trước khi truy vấn tình bạn.
  - Từ chối tự thêm chính người gửi, kể cả khi ID có khác biệt chữ hoa/thường.
- **Cách chạy riêng:** `npm run test:friendship-authorization` từ thư mục `backend/`.
- **Điều kiện:** không cần backend đang chạy hoặc MongoDB; test dùng `node:test` để mock `Friend.findOne`.
- **Giới hạn:** test kiểm tra trực tiếp middleware, không gọi endpoint tạo nhóm hoặc xác minh tích hợp với MongoDB.
- **Khi nên chạy:** khi sửa `checkFriendship()`, middleware tạo nhóm hoặc cách chuẩn hóa/kiểm tra ID thành viên.

Lệnh `npm run test:security` bao gồm hai integration test phân quyền hiện có và unit/regression test này. Hai integration test vẫn cần cấu hình môi trường theo `README.md`.

## 3. Quy tắc cập nhật danh mục

Khi thêm, đổi tên, di chuyển hoặc xóa một file test:

1. Ghi tên file và nhóm chức năng tương ứng.
2. Giải thích ngắn gọn mục đích và lý do cần test.
3. Nêu loại test, hành vi được kiểm tra và khi nào nên chạy.
4. Ghi lệnh chạy cùng điều kiện môi trường nếu có.
5. Nếu test chỉ kiểm tra một phần (ví dụ unit test không kết nối database), ghi rõ giới hạn để tránh hiểu nhầm rằng toàn bộ luồng đã được xác minh.

Không tạo tài liệu Markdown riêng cho từng test theo mặc định. Chỉ tách riêng khi một bộ test có quy trình phức tạp hoặc cần hướng dẫn độc lập.
