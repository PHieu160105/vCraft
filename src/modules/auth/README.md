# auth

Đăng ký, đăng nhập, JWT, tài khoản hiện tại và guard.

Frontend dùng chung một lần khởi tạo phiên cho toàn ứng dụng. Trang callback Google chờ kết quả này rồi chuyển về trang chủ, không tự gọi refresh lần nữa. Trong cùng tab, các yêu cầu refresh trùng nhau dùng chung một Promise; giữa các tab cùng origin, Web Locks tuần tự hóa việc xoay cookie HttpOnly. Trình duyệt không hỗ trợ Web Locks vẫn dùng cơ chế gộp yêu cầu trong một tab. Access token chỉ được giữ trong bộ nhớ.

Backend tiếp tục từ chối refresh token đã dùng và thu hồi toàn bộ family khi phát hiện replay. Không có khoảng thời gian cho phép tái sử dụng token cũ. `test/auth-refresh.test.cjs` kiểm tra callback Google, nhiều tab với cookie chung, gộp yêu cầu trong một tab, phục hồi sau lỗi và thu hồi family khi replay thật. Test dùng database riêng; chỉ bước trao đổi với Google được giả lập.

Xem [kiến trúc backend](../../../docs/ARCHITECTURE.md).
