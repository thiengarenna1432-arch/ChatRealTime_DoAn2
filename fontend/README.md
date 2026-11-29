# React + TypeScript + Vite

Mẫu này cung cấp cấu hình tối giản để giúp React hoạt động trong Vite với tính năng HMR và một số quy tắc của Oxlint.

Hiện tại có hai plugin chính thức:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) sử dụng [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) sử dụng [SWC](https://swc.rs/)

## Trình biên dịch React

Trình biên dịch React chưa được bật trong mẫu này do ảnh hưởng đến hiệu suất khi phát triển và xây dựng. Để thêm nó, hãy xem [tài liệu này](https://react.dev/learn/react-compiler/installation).

## Mở rộng cấu hình Oxlint

Nếu bạn đang phát triển ứng dụng cho môi trường production, chúng tôi khuyên bạn nên bật các quy tắc lint nhận biết kiểu dữ liệu bằng cách cài đặt `oxlint-tsgolint` và chỉnh sửa `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
