# Hướng dẫn làm việc với thư mục Tests

Tài liệu này hướng dẫn cách tổ chức, viết, chạy và bảo trì các bài kiểm thử trong backend của dự án **ChatRealTime**.

## 1. Mục đích của thư mục

Thư mục `tests/` chứa các bài kiểm thử tự động cho backend. Mục tiêu là kiểm tra hành vi của hệ thống, phát hiện lỗi sớm và bảo đảm những lỗi đã sửa không xuất hiện trở lại sau này.

Các bài kiểm thử nên tập trung vào hành vi mà người dùng hoặc API có thể quan sát được, thay vì chỉ kiểm tra cách một hàm được viết bên trong.

Ví dụ, với kiểm thử bảo mật hội thoại, cần xác minh cả hai tình huống:

- Người không thuộc cuộc trò chuyện phải bị từ chối.
- Thành viên hợp lệ vẫn sử dụng được chức năng bình thường.

> Nguyên tắc: Một thay đổi quan trọng trong backend nên có kiểm thử tương ứng để bảo vệ hành vi đó trong những lần sửa code tiếp theo.

## 2. Cấu trúc thư mục hiện tại

```text
backend/
└── tests/
    ├── README.md
    ├── TEST_CATALOG.md
    ├── messages/
    │   ├── message-pagination.test.js
    │   └── message-consistency.test.js
    └── security/
        ├── friendship-authorization.test.js
        ├── conversation-authorization.test.js
        └── socket-room-authorization.test.js
```

Ý nghĩa:

| Đường dẫn | Trách nhiệm |
|---|---|
| `tests/README.md` | Hướng dẫn chuẩn bị môi trường và chạy kiểm thử |
| `tests/TEST_CATALOG.md` | Danh mục giải thích mục đích, phạm vi và thời điểm nên chạy từng bài test |
| `tests/messages/message-pagination.test.js` | Kiểm tra logic tạo và phân tích cursor phân trang tin nhắn |
| `tests/messages/message-consistency.test.js` | Kiểm tra cập nhật Message/Conversation trong transaction và các tình huống đồng thời |
| `tests/messages/` | Các bài kiểm thử thuộc nghiệp vụ tin nhắn: phân trang và tính nhất quán |
| `tests/security/` | Các bài kiểm thử liên quan đến bảo mật và phân quyền |
| `friendship-authorization.test.js` | Unit/regression test kiểm tra toàn bộ ID khi kiểm tra tình bạn và tạo nhóm |
| `conversation-authorization.test.js` | Kiểm tra quyền đọc lịch sử, đánh dấu đã xem và gửi tin nhắn nhóm |
| `socket-room-authorization.test.js` | Kiểm tra quyền tham gia phòng Socket.IO |

Khi thêm hoặc thay đổi bài test, cập nhật `TEST_CATALOG.md` để người bảo trì biết test đó bảo vệ hành vi nào.

Trong cấu trúc hiện tại, các bài kiểm thử đã được phân nhóm theo chức năng. Khi bổ sung kiểm thử cho chức năng mới, hãy tạo thư mục tương ứng khi đã có bài test thực sự thuộc nhóm đó; không cần tạo sẵn các thư mục rỗng.

## 3. Công nghệ kiểm thử đang sử dụng

Backend hiện sử dụng:

- **Node.js built-in test runner** (`node:test`) để tổ chức và thực thi test.
- **Node.js assertions** (`node:assert/strict`) để so sánh kết quả thực tế với kết quả mong đợi.
- **Fetch API** để gửi request HTTP đến backend.
- **socket.io-client** để kết nối và kiểm tra các sự kiện Socket.IO.

Không cần cài thêm một test framework riêng cho các bài kiểm thử hiện tại.

Các file kiểm thử sử dụng phần mở rộng `.test.js` để dễ nhận diện và chạy bằng Node.js test runner.

## 4. Chuẩn bị môi trường trước khi chạy

Các bài kiểm thử bảo mật hiện tại là **integration test**: chúng gửi request đến một backend đang chạy và kiểm tra phản hồi thực tế.

Cần chuẩn bị:

1. Node.js phiên bản 18 trở lên.
2. Cài các dependency của backend bằng `npm install` nếu máy chưa có `node_modules`.
3. MongoDB và backend đang hoạt động.
4. Một tài khoản thử nghiệm **không thuộc nhóm chat**.
5. Một tài khoản thử nghiệm **là thành viên của nhóm chat**.
6. ID của nhóm chat thử nghiệm mà tài khoản thành viên có quyền truy cập.

Không nên dùng tài khoản hoặc cuộc trò chuyện chứa dữ liệu cá nhân thật. Ưu tiên tạo dữ liệu mô phỏng riêng cho kiểm thử.

### Lấy access token

Gửi request đăng nhập đến endpoint:

```http
POST http://localhost:5001/api/auth/signin
Content-Type: application/json
```

Ví dụ body:

```json
{
  "username": "TEN_TAI_KHOAN_TEST",
  "password": "MAT_KHAU_TEST"
}
```

Sử dụng giá trị `accessToken` trong response. Cần lấy hai token riêng: một cho tài khoản ngoài nhóm và một cho thành viên.

**Không ghi access token, mật khẩu hoặc nội dung file `.env` vào source code, README, báo cáo, ảnh chụp công khai hay Git.** Token chỉ nên được truyền qua biến môi trường trong phiên terminal dùng để kiểm thử.

### Chạy unit test phân trang tin nhắn

Bài kiểm thử phân trang là unit test, không cần khởi động backend hoặc MongoDB. Tại thư mục `backend/`, chạy:

```powershell
npm run test:messages
```

Lệnh này chạy toàn bộ test thuộc nhóm tin nhắn trong `tests/messages/`, gồm phân trang và tính nhất quán. Để chỉ chạy unit test phân trang, dùng `npm run test:message-pagination`. Danh mục `TEST_CATALOG.md` giải thích phạm vi của từng bài test.

### Kiểm thử transaction và tính nhất quán tin nhắn

File `tests/messages/message-consistency.test.js` có hai nhóm kiểm tra:

- Unit test cho cách tạo update bộ đếm unread và điều kiện chọn `lastMessage`; không cần kết nối MongoDB.
- Integration test chạy transaction thật, kiểm tra gửi đồng thời 2/10 tin nhắn, tạo direct conversation cùng tin nhắn đầu tiên, rollback khi transaction thất bại và race giữa gửi tin với mark-as-seen.

Integration test **không sử dụng URI MongoDB thông thường của ứng dụng**. Hãy tạo một database riêng, có tên chứa từ `test` (ví dụ `chatrealtime_test`) trên MongoDB Replica Set hoặc sharded cluster. Bộ test từ chối URI trùng database ứng dụng và từ chối database không có chữ `test`.

Tại terminal thứ hai, chuyển đến `backend/` và thiết lập URI riêng:

```powershell
$env:MESSAGE_CONSISTENCY_TEST_MONGODB_URI = "mongodb+srv://<USER>:<PASSWORD>@<CLUSTER>/chatrealtime_test?retryWrites=true&w=majority"
npm run test:message-consistency
```

Sau khi chạy xong:

```powershell
Remove-Item Env:MESSAGE_CONSISTENCY_TEST_MONGODB_URI
```

Nếu chưa thiết lập `MESSAGE_CONSISTENCY_TEST_MONGODB_URI`, các integration test sẽ được đánh dấu **SKIP**; hai unit test thuần vẫn chạy. Không chạy bộ test này trên database production hoặc database đang chứa dữ liệu người dùng thật.

## 5. Cách chạy toàn bộ kiểm thử bảo mật

Mở hai cửa sổ terminal:

- Terminal thứ nhất: chạy backend tại thư mục `backend/`.
- Terminal thứ hai: chạy các bài kiểm thử.

Trong terminal thứ nhất:

```powershell
cd D:\Projects\personal\ChatRealTime\backend
npm run dev
```

Trong terminal thứ hai, tại thư mục `backend/`, thiết lập bốn biến môi trường cơ bản:

```powershell
$env:SECURITY_TEST_BASE_URL = "http://localhost:5001"
$env:SECURITY_TEST_OUTSIDER_TOKEN = "ACCESS_TOKEN_CUA_NGUOI_NGOAI_NHOM"
$env:SECURITY_TEST_MEMBER_TOKEN = "ACCESS_TOKEN_CUA_THANH_VIEN"
$env:SECURITY_TEST_CONVERSATION_ID = "ID_CUOC_TRO_CHUYEN_TEST"
```

Bốn biến trên dùng cho các kiểm thử đọc lịch sử, đánh dấu đã xem, gửi tin nhắn nhóm và tham gia Socket.IO room.

Để chạy thêm **ba kiểm thử direct-message** (tránh gửi tin nhắn vào cuộc trò chuyện của cặp khác, gửi tin nhắn trong cặp hợp lệ và từ chối dùng group endpoint cho direct conversation), cần cấu hình bổ sung cả bốn biến sau:

```powershell
$env:SECURITY_TEST_DIRECT_SENDER_TOKEN = "ACCESS_TOKEN_CUA_NGUOI_GUI"
$env:SECURITY_TEST_DIRECT_RECIPIENT_ID = "OBJECT_ID_CUA_NGUOI_NHAN"
$env:SECURITY_TEST_FOREIGN_DIRECT_CONVERSATION_ID = "ID_DIRECT_CONVERSATION_CUA_CAP_KHAC"
$env:SECURITY_TEST_VALID_DIRECT_CONVERSATION_ID = "ID_DIRECT_CONVERSATION_GIUA_NGUOI_GUI_VA_NGUOI_NHAN"
```

**Chuẩn bị dữ liệu trước khi chạy:**

- `SECURITY_TEST_DIRECT_SENDER_TOKEN`: access token còn hiệu lực của người gửi.
- `SECURITY_TEST_DIRECT_RECIPIENT_ID`: MongoDB ObjectId của người nhận.
- `SECURITY_TEST_FOREIGN_DIRECT_CONVERSATION_ID`: ID một direct conversation khác, không phải cuộc trò chuyện giữa người gửi và người nhận ở trên.
- `SECURITY_TEST_VALID_DIRECT_CONVERSATION_ID`: ID direct conversation có đúng người gửi và người nhận là hai thành viên.

Nếu thiếu biến, test tương ứng sẽ được đánh dấu **SKIP**, không phải PASS. Điều kiện cụ thể:

| Kiểm thử | Các biến bổ sung cần có |
|---|---|
| Người gửi không thể gửi vào direct conversation của cặp khác | `DIRECT_SENDER_TOKEN`, `DIRECT_RECIPIENT_ID`, `FOREIGN_DIRECT_CONVERSATION_ID` |
| Hai thành viên hợp lệ vẫn gửi được direct message | `DIRECT_SENDER_TOKEN`, `DIRECT_RECIPIENT_ID`, `VALID_DIRECT_CONVERSATION_ID` |
| Direct conversation không được gửi qua group endpoint | `DIRECT_SENDER_TOKEN`, `VALID_DIRECT_CONVERSATION_ID` |

Các tên viết tắt trong bảng tương ứng với tiền tố đầy đủ `SECURITY_TEST_` trong PowerShell.

**Lưu ý dữ liệu:** Kiểm thử gửi direct message hợp lệ sẽ tạo một tin nhắn mới trong database mỗi lần chạy. Hãy dùng tài khoản và database kiểm thử riêng, không dùng production hoặc dữ liệu người dùng thật. Các test từ chối gửi tin nhắn không được kỳ vọng tạo tin nhắn.

Chạy bộ kiểm thử:

```powershell
npm run test:security
```

Lệnh này được khai báo trong `backend/package.json`; nó chạy các integration test API/Socket.IO và unit/regression test kiểm tra middleware tình bạn. Khi chỉ cấu hình bốn biến cơ bản, ba test direct-message sẽ bị **SKIP**. Khi cấu hình đủ cả tám biến, cả 16 test sẽ được thực thi (giả sử backend và dữ liệu kiểm thử hợp lệ).

Sau khi chạy xong, có thể xóa các biến môi trường khỏi phiên PowerShell hiện tại:

```powershell
@(
  "SECURITY_TEST_BASE_URL",
  "SECURITY_TEST_OUTSIDER_TOKEN",
  "SECURITY_TEST_MEMBER_TOKEN",
  "SECURITY_TEST_CONVERSATION_ID",
  "SECURITY_TEST_DIRECT_SENDER_TOKEN",
  "SECURITY_TEST_DIRECT_RECIPIENT_ID",
  "SECURITY_TEST_FOREIGN_DIRECT_CONVERSATION_ID",
  "SECURITY_TEST_VALID_DIRECT_CONVERSATION_ID"
) | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue }
```

### Chạy riêng từng nhóm kiểm thử

Tại thư mục `backend/`:

```powershell
node --test tests/security/conversation-authorization.test.js
```

Hoặc:

```powershell
node --test tests/security/socket-room-authorization.test.js
```

Unit/regression test kiểm tra middleware tình bạn không cần khởi động backend hoặc MongoDB. Có thể chạy riêng bằng:

```powershell
npm run test:friendship-authorization
```

## 6. Các kiểm tra bảo mật hiện có

### 6.1. Kiểm tra API hội thoại

File: `security/conversation-authorization.test.js`

| Tình huống | Kết quả mong đợi |
|---|---|
| Người ngoài nhóm đọc lịch sử tin nhắn | HTTP 404; không trả về danh sách tin nhắn |
| Người ngoài nhóm đánh dấu đã xem | HTTP 404 |
| Người ngoài nhóm gửi tin nhắn nhóm | HTTP 403 |
| Thành viên đọc lịch sử tin nhắn | HTTP 200 và trường `messages` là một mảng |
| Thành viên gọi API đánh dấu đã xem | HTTP 200 |

### 6.2. Kiểm tra Socket.IO

File: `security/socket-room-authorization.test.js`

| Tình huống | Kết quả mong đợi |
|---|---|
| Người ngoài nhóm yêu cầu tham gia phòng | Acknowledgment có `ok: false` |
| Thành viên hợp lệ yêu cầu tham gia phòng | Acknowledgment có `ok: true` và đúng `conversationId` |

Khi thêm kiểm thử Socket.IO, cần bảo đảm socket được ngắt kết nối sau khi test kết thúc. Điều này tránh để lại kết nối mở và làm ảnh hưởng các lần chạy sau.

### 6.3. Kiểm tra quyền thêm thành viên nhóm

File: `security/friendship-authorization.test.js`

Đây là unit/regression test gọi trực tiếp middleware `checkFriendship()` và mock truy vấn `Friend.findOne`; test không khởi động API server hoặc kết nối MongoDB.

| Tình huống | Kết quả mong đợi |
|---|---|
| `recipientId` là bạn nhưng `memberIds` chứa người không phải bạn | HTTP 403; middleware không gọi `next()` |
| Tất cả thành viên được yêu cầu đều là bạn | Middleware gọi `next()` |
| Tạo cuộc trò chuyện trực tiếp với `recipientId` là bạn | Middleware gọi `next()` |
| `memberIds` không phải mảng | HTTP 400; không truy vấn tình bạn |
| Danh sách thành viên có ID của chính người gửi, kể cả khác chữ hoa/thường | HTTP 400; không truy vấn tình bạn |

Chạy riêng bằng `npm run test:friendship-authorization`. Test này tập trung vào logic middleware; nó không thay thế integration test gọi endpoint tạo nhóm với MongoDB thật.

## 7. Cách đọc kết quả kiểm thử

- **PASS:** kết quả thực tế khớp với điều kiện mong đợi.
- **FAIL:** có ít nhất một assertion không đúng; cần xem tên test và thông báo lỗi để xác định nguyên nhân.
- **Configuration missing:** chưa thiết lập đủ biến môi trường. Đây không phải bằng chứng hệ thống bị lỗi bảo mật; hãy bổ sung các biến còn thiếu rồi chạy lại.
- **Connection refused / timeout:** backend chưa chạy, sai địa chỉ/port, hoặc Socket.IO chưa thể kết nối.
- **401 / 403 ngoài dự kiến:** kiểm tra token có hợp lệ và đúng tài khoản hay không trước khi kết luận lỗi phân quyền.

Không được xem một lượt chạy thất bại do thiếu cấu hình là một lượt kiểm thử đã PASS.

## 8. Quy tắc khi viết bài kiểm thử mới

Khi bổ sung một test, hãy tuân thủ các quy tắc sau:

1. **Tên file mô tả rõ phạm vi:** dùng tên dạng `<feature>-<behavior>.test.js`.
2. **Tên test mô tả hành vi:** ví dụ `outsider cannot read private conversation history`.
3. **Có cả trường hợp được phép và bị từ chối:** không chỉ kiểm tra người dùng trái phép; phải bảo đảm người dùng hợp lệ không bị khóa nhầm.
4. **Kiểm tra kết quả quan sát được:** status HTTP, response body, Socket.IO acknowledgment hoặc sự kiện nhận được.
5. **Dùng dữ liệu test có thể kiểm soát:** không hardcode token, mật khẩu hoặc dữ liệu cá nhân.
6. **Dọn dẹp tài nguyên:** đóng socket, timer, server hoặc dữ liệu tạm mà test đã tạo.
7. **Không phụ thuộc thứ tự chạy:** mỗi test cần chuẩn bị điều kiện của nó và không giả định test trước đã chạy thành công.
8. **Không dùng dữ liệu production:** chỉ chạy trên local/test environment được phép.

Ví dụ khung test HTTP:

```js
import assert from "node:assert/strict";
import test from "node:test";

test("mô tả hành vi cần kiểm tra", async () => {
  const response = await fetch("http://localhost:5001/api/...");
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.ok(body);
});
```

Ví dụ khung test Socket.IO cần dùng `socket.io-client`:

```js
import assert from "node:assert/strict";
import test from "node:test";
import { io } from "socket.io-client";

test("mô tả quyền tham gia phòng", async (t) => {
  const socket = io("http://localhost:5001", {
    auth: { token: process.env.TEST_ACCESS_TOKEN },
    transports: ["websocket"],
    reconnection: false,
  });

  t.after(() => socket.disconnect());

  // Chờ socket kết nối, gửi event và kiểm tra acknowledgment.
  // Dùng timeout để test không treo vô thời hạn.
  assert.ok(socket);
});
```

Đây chỉ là ví dụ cấu trúc. Khi triển khai test thực tế, cần kiểm tra đầy đủ sự kiện kết nối, timeout, response và dọn dẹp socket.

## 9. Lưu ý về tác động dữ liệu

Một số bài kiểm thử là request có thay đổi trạng thái:

- Test thành viên gọi API `PATCH .../seen`, có thể cập nhật `seenBy` và `unreadCounts`.
- Test gửi tin nhắn có thể tạo bản ghi mới nếu sau này bổ sung kịch bản gửi thành công.
- Test Socket.IO hiện tại chỉ kiểm tra acknowledgment tham gia phòng.

Vì vậy hãy dùng cuộc trò chuyện mô phỏng riêng. Không chạy các bài test làm thay đổi dữ liệu trên nhóm chat hoặc tài khoản thật khi chưa hiểu rõ tác động.

## 10. Quy trình làm việc đề xuất

Khi phát triển một tính năng hoặc sửa lỗi backend:

1. Xác định hành vi cần bảo vệ và các trường hợp hợp lệ/không hợp lệ.
2. Tạo hoặc cập nhật test trong thư mục phù hợp.
3. Chạy test để ghi nhận trạng thái trước khi sửa (nếu có thể tái hiện lỗi).
4. Sửa code backend.
5. Chạy lại test và kiểm tra tất cả assertion.
6. Chạy các kiểm tra chất lượng khác của dự án.
7. Xem lại `git diff`, bảo đảm không có token, mật khẩu hoặc dữ liệu nhạy cảm.
8. Chỉ commit khi đã xem xét kết quả và hiểu rõ các thay đổi.

## 11. Tài liệu liên quan

Báo cáo về đợt phát hiện và sửa lỗi phân quyền hội thoại nằm tại:

`docs/security/chat-authorization-security-report.md`

Báo cáo ghi lại phạm vi, bằng chứng trước/sau khi sửa, các file đã thay đổi và giới hạn kiểm thử.

---

**Nguyên tắc chung:** Thư mục `tests/` không phải nơi lưu script dùng một lần. Đây là nơi duy trì các kiểm tra có thể chạy lại, có kết quả rõ ràng và giúp bảo vệ chất lượng của ChatRealTime trong suốt quá trình phát triển.
