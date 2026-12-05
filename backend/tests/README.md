# Hướng dẫn làm việc với thư mục Tests

Tài liệu này là hướng dẫn sử dụng: cách chuẩn bị môi trường, chọn lệnh chạy, đọc kết quả và bảo trì test. Danh sách chi tiết từng test và rủi ro được bảo vệ nằm trong `TEST_CATALOG.md`.

## 1. Mục đích và phạm vi

Thư mục `tests/` lưu các kiểm thử tự động có thể chạy lại để bảo vệ hành vi backend và ngăn lỗi cũ tái xuất hiện. Test nên tập trung vào hành vi quan sát được từ API hoặc nghiệp vụ, không chỉ kiểm tra chi tiết cài đặt nội bộ.

Khi thêm hoặc thay đổi test, cập nhật `TEST_CATALOG.md` để người bảo trì biết test đó bảo vệ hành vi nào.

## 2. Cấu trúc

```text
backend/
├── scripts/
│   ├── prepare-security-test.js
│   └── migrate-friend-request-pair-key.js
└── tests/
    ├── README.md
    ├── TEST_CATALOG.md
    ├── friendship/
    │   └── friend-request-race.test.js
    ├── images/
    │   ├── image-cleanup-worker.test.js
    │   ├── image-upload-api.test.js
    │   └── image-upload-proof.test.js
    ├── messages/
    │   ├── message-pagination.test.js
    │   ├── message-consistency.test.js
    │   ├── message-socket-image.test.js
    │   └── message-image-cleanup.test.js
    └── security/
        ├── conversation-authorization.test.js
        ├── friendship-authorization.test.js
        └── socket-room-authorization.test.js
```

Quy ước:

- `tests/**/*.test.js`: bài kiểm thử tự động.
- `tests/README.md`: cách chuẩn bị và sử dụng.
- `tests/TEST_CATALOG.md`: danh mục test, mục đích, loại test và giới hạn.
- `scripts/prepare-security-test.js`: công cụ chuẩn bị dữ liệu đầu vào/token cho Security; không phải test.
- `scripts/migrate-friend-request-pair-key.js`: công cụ migration dữ liệu; không phải test và không nằm trong lệnh chạy test.

## 3. Công nghệ

- Node.js built-in test runner (`node:test`).
- Node.js assertions (`node:assert/strict`).
- Fetch API và `socket.io-client` cho integration test API/Socket.IO.
- Mongoose model mocks và Promise barrier cho unit/regression test đồng thời.

Không cần cài thêm test framework riêng.

## 4. Chuẩn bị môi trường

Backend dùng Node.js 18 trở lên. Cài dependency tại thư mục `backend/` nếu máy chưa có `node_modules`.

### 4.1. Test độc lập không cần backend/MongoDB thật

Các test sau chạy độc lập; riêng `test:message-socket-image` tự khởi tạo Socket.IO server/client cục bộ:

```powershell
npm run test:message-pagination
npm run test:message-socket-image
npm run test:friendship-authorization
npm run test:friendship-race
```

Race test dùng Promise barrier để điều phối request và mock model. Nó kiểm tra logic Controller và khai báo schema/index, không kết nối MongoDB thật.

### 4.2. Integration test tính nhất quán tin nhắn

File `tests/messages/message-consistency.test.js` có unit test và integration test transaction thật. Integration test cần database riêng có tên chứa từ `test` trên Replica Set hoặc sharded cluster; không dùng URI database ứng dụng hoặc production.

```powershell
$env:MESSAGE_CONSISTENCY_TEST_MONGODB_URI = "mongodb+srv://<USER>:<PASSWORD>@<CLUSTER>/chatrealtime_test?retryWrites=true&w=majority"
npm run test:message-consistency
Remove-Item Env:MESSAGE_CONSISTENCY_TEST_MONGODB_URI
```

Nếu thiếu URI test riêng, integration cases bị SKIP; unit assertions vẫn chạy. Không đưa URI hoặc thông tin xác thực thật vào mã nguồn, tài liệu hoặc Git.

### 4.3. Integration test bảo mật API/Socket.IO

Mở terminal thứ nhất tại `backend/`:

```powershell
npm run dev
```

Trong terminal thứ hai, cũng tại `backend/`, chạy:

```powershell
npm run test:security:local
```

Script yêu cầu nhập mật khẩu chung của tài khoản test (ký tự nhập không hiển thị), tìm tài khoản có mật khẩu khớp trong database cấu hình ở `.env`, đăng nhập qua API local để lấy access token, rồi tự chọn Member, Outsider và hội thoại phù hợp. Token chỉ được truyền vào tiến trình test con; không ghi ra terminal hoặc file.

**Điều kiện và tác động cần biết:**

- Backend URL chỉ được phép là `localhost`, `127.0.0.1` hoặc `::1`.
- Chỉ dùng database local/dev/test hoặc Atlas database test chuyên dụng đã được xác nhận rõ ràng.
- Script đọc User và Conversation để tìm fixture. Tuy nhiên, đăng nhập qua API có thể tạo Session/refresh-token record.
- Các Security tests có thể gửi tin nhắn thử nghiệm và cập nhật trạng thái đã xem.
- Vì có side effect, chỉ chạy trên database test chuyên dụng có thể chấp nhận những thay đổi này. Không dùng dữ liệu production hoặc dữ liệu người dùng thật.
- Nếu không tìm được đúng vai trò/hội thoại, script dừng; không tự chọn dữ liệu gần đúng.
- Nếu thiếu fixture direct-message, các test direct tương ứng có thể SKIP. Phải kiểm tra tổng kết.

Không cần tự gán các biến `SECURITY_TEST_*` bằng PowerShell khi dùng `test:security:local`.

## 5. Các lệnh chạy test

Chạy các lệnh tại thư mục `backend/`.

| Lệnh | Phạm vi | Điều kiện |
|---|---|---|
| `npm run test:image-upload` | Kiểm tra upload middleware, chữ ký file, thao tác xóa Cloudinary và proof ảnh | Không cần server, Cloudinary thật hoặc MongoDB |
| `npm run test:image-cleanup-worker` | Kiểm tra worker dọn ảnh chưa gửi, retry, lease và đối soát ảnh gửi dở | Mock MongoDB/Cloudinary; không cần server hoặc database thật |
| `npm run test:image-upload-api` | Kiểm tra API upload ảnh chat, phân quyền participant và response proof | Express route; mock Conversation/Cloudinary; không cần server/MongoDB thật |
| `npm run test:message-pagination` | Chỉ test phân trang | Không cần server/MongoDB |
| `npm run test:message-consistency` | Test tính nhất quán tin nhắn văn bản/ảnh Direct và Group, transaction, unread counter và lastMessage preview | Unit chạy độc lập; MongoDB integration cần URI test riêng |
| `npm run test:message-socket-image` | Kiểm tra `new-message` phát `imgUrl` cho Direct/Group, ảnh đơn và văn bản kèm ảnh | Socket.IO server/client cục bộ trong test; không cần MongoDB hoặc backend đang chạy |
| `npm run test:message-image-cleanup` | Kiểm tra cleanup ảnh khi lưu tin nhắn lỗi và không xóa ảnh khi lưu thành công | Mock persistence/Cloudinary; không cần MongoDB |
| `npm run test:messages` | Toàn bộ nhóm Messages, gồm cleanup ảnh | Integration có thể SKIP nếu thiếu URI |
| `npm run test:friendship-authorization` | Middleware kiểm tra tình bạn | Không cần server/MongoDB |
| `npm run test:friendship-race` | Race condition FriendRequest/Friend | Không cần server/MongoDB |
| `npm run test:security:local` | Tự chuẩn bị fixture/token rồi chạy Security | Backend local và database test; cần nhập mật khẩu |
| `npm run test:security` | Chạy trực tiếp các file Security | Phải tự chuẩn bị đủ biến `SECURITY_TEST_*` |
| `npm run test:all` | Messages → Security local → Friendship race | Backend local; nhập mật khẩu; MongoDB integration Messages cần URI riêng |

### Chạy toàn bộ

```powershell
npm run test:all
```

Lệnh chạy tuần tự:

1. `test:messages`
2. `test:security:local`
3. `test:friendship-race`

Các lệnh được nối bằng `&&`; nhóm sau chỉ chạy khi nhóm trước thành công. `test:all` có tương tác nhập mật khẩu và cần backend local đang chạy, do đó đây là lệnh dành cho local, không phải lệnh CI/headless. Với CI, cần thiết kế fixture và biến môi trường không tương tác riêng.

Lệnh `test:security` là lệnh mức thấp dành cho trường hợp người chạy đã tự chuẩn bị các biến `SECURITY_TEST_*`. Khi kiểm thử local thông thường, ưu tiên `test:security:local`.

## 6. Migration pairKey cho FriendRequest

Migration không phải bài test và không được gọi bởi `test:all`.

Phiên bản mới sử dụng `pairKey` chuẩn hóa để ngăn A→B và B→A cùng tồn tại. Database cũ cần backfill trước khi bật luồng ghi mới.

Trước khi chạy:

- Sao lưu database.
- Thực hiện trong maintenance window hoặc dừng ghi FriendRequest.
- Chạy thử trên database staging/test trước.
- Đảm bảo URI trong `.env` trỏ đúng database cần migration.

Lệnh:

```powershell
npm run migrate:friend-request-pair-key
```

Script kiểm tra cặp trùng trước khi cập nhật. Nếu phát hiện hai lời mời thuộc cùng một cặp (kể cả ngược chiều), script in các request ID và dừng; nó **không tự xóa hoặc tự chọn bản ghi**. Sau khi người vận hành xử lý dữ liệu trùng, chạy lại migration. Chỉ mở traffic sau khi script tạo thành công unique index `friendrequest_pair_unique` và index được xác minh trong MongoDB.

Không bỏ qua migration trên database đã có dữ liệu FriendRequest cũ. Không chạy migration chỉ để kiểm thử test suite.

## 7. Đọc kết quả

- **PASS:** assertion khớp kết quả mong đợi.
- **FAIL:** ít nhất một assertion sai; đọc tên test và stack trace.
- **SKIP:** test không được thực thi do thiếu cấu hình hoặc điều kiện; không tính là PASS.
- **Connection refused/timeout:** kiểm tra backend, port và Socket.IO.
- **401/403 ngoài dự kiến:** kiểm tra token, tài khoản và dữ liệu test trước khi kết luận lỗi.

Sau mỗi lần chạy, xem các dòng tổng kết `tests`, `pass`, `fail`, `skipped`. Một lệnh kết thúc mà có test SKIP không chứng minh toàn bộ hành vi đã được kiểm tra.

## 8. Quy ước viết và bảo trì test

1. Tên file và tên test mô tả rõ hành vi.
2. Có cả trường hợp hợp lệ và không hợp lệ.
3. Ưu tiên kiểm tra status, response body, dữ liệu được lưu và side effect quan sát được.
4. Mỗi test tự chuẩn bị dữ liệu/mocks, không phụ thuộc thứ tự chạy.
5. Dọn dẹp socket, timer, server hoặc dữ liệu tạm.
6. Không hardcode token, mật khẩu, URI có credential hoặc dữ liệu cá nhân.
7. Ghi rõ giới hạn: mock không thay thế integration test với MongoDB thật.
8. Khi thêm/sửa/xóa test, cập nhật `TEST_CATALOG.md` và lệnh chạy tương ứng trong `package.json`.

## 9. Quy trình sửa lỗi

1. Xác định hành vi cần bảo vệ.
2. Viết hoặc cập nhật test trước khi sửa code.
3. Xác nhận test mô tả đúng kết quả mong đợi.
4. Sửa code backend.
5. Chạy lại test liên quan và bộ test phù hợp.
6. Xem `git diff`, kiểm tra không đưa secret hoặc dữ liệu thật vào repo.
7. Chỉ commit khi đã xem xét kết quả và hiểu rõ thay đổi.

**Nguyên tắc:** thư mục `tests/` lưu các kiểm tra có thể chạy lại, có kết quả rõ ràng và bảo vệ chất lượng ChatRealTime lâu dài.
