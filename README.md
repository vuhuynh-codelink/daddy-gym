# Daddy Gym / VU TRAIN

Mã nguồn bản web v8, commit `2ea9340`. Đây là ứng dụng tĩnh viết bằng HTML, CSS và JavaScript modules. Thư mục `dist/` chứa mã nguồn trực tiếp và ảnh, có thể chỉnh ngay, không cần chạy build.

## Chạy local trên Windows

Mở PowerShell tại thư mục chứa README và chạy:

```powershell
py -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Mở [http://127.0.0.1:8000](http://127.0.0.1:8000). Nếu máy dùng lệnh `python`, thay `py` bằng `python`. Dùng Ctrl+C để dừng server. Mở trang qua HTTP để trình duyệt tải được các JavaScript module.

## Mở dự án bằng Codex

Mở thư mục `daddy-gym` làm workspace. Các file chính:

| File | Vai trò |
| --- | --- |
| `dist/index.html` | Khung trang và hai dropdown chọn hồ sơ, chọn trang |
| `dist/style.css` | Giao diện và các breakpoint |
| `dist/app.js` | Điều hướng, hồ sơ, lịch tập, nhật ký, dinh dưỡng, lưu và khôi phục |
| `dist/model.mjs` | Dữ liệu mặc định, kiểm tra dữ liệu, tính macro và volume |

## Đồng bộ với Supabase

Dự án [Daddy Gym](https://supabase.com/dashboard/project/eeiyiauexcerdzdwcjjc) có hai hồ sơ dùng chung là **Vũ** và **Hiệp**. Chọn hồ sơ ở đầu trang để xem hoặc sửa. Thay đổi về nhật ký tập, dinh dưỡng, lịch tập và mục tiêu được lưu vào Supabase. Ai mở website cũng có thể xem và sửa hai hồ sơ.

### Ảnh Tổng quan theo hồ sơ

Mở **Cài đặt → Ảnh Tổng quan** để chọn ảnh cho Ngực, Lưng, Chân và Mặc định. Mỗi vị trí dùng một ảnh JPG, PNG hoặc WebP tối đa 5 MB. Các vị trí chưa đặt ảnh dùng ảnh có sẵn. Bấm **Dùng ảnh có sẵn** để bỏ ảnh đã chọn. Supabase Storage lưu ảnh ở thư mục riêng của từng hồ sơ trong bucket `gym-thumbnails`; quyền truy cập hai hồ sơ là công khai.

## Dữ liệu hiện có và Git

Nếu đã có bản sao lưu JSON từ phiên bản cũ, vào **Cài đặt → Khôi phục bản sao lưu** sau khi chọn đúng hồ sơ. Khôi phục sẽ thay dữ liệu tập và ăn của hồ sơ đang chọn; ảnh Tổng quan vẫn lưu riêng trong Supabase Storage.

Bản ZIP dành cho local và repo mới, gồm source và ảnh. Cấu hình hosting của site cũ, lịch sử Git, dữ liệu trình duyệt và thông tin truy cập không nằm trong bản xuất. Khi đưa lên dịch vụ hosting tĩnh, dùng `dist/` làm thư mục publish.

## GitHub Pages

Daddy Gym được xuất bản tại [vuhuynh-codelink.github.io/daddy-gym](https://vuhuynh-codelink.github.io/daddy-gym/). Workflow **Deploy Daddy Gym** tạo cấu hình, kiểm tra JavaScript và triển khai `dist/` khi đẩy lên `main` hoặc chạy thủ công trên GitHub Actions.

Workflow dùng hai **Actions repository variables** là `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY`. Khi clone repo và chạy local, đặt hai biến môi trường cùng tên rồi chạy `node scripts/prepare-pages.mjs` trước khi khởi động server. Git bỏ qua file cấu hình sinh ra `dist/gym-config.mjs`. Khóa publishable được gửi tới trình duyệt khi website hoạt động. Frontend và CI không dùng khóa `service_role`, mật khẩu database hay token quản trị.
