# MineSweeper Reborn

Game Dò Mìn React + TypeScript được đóng gói thành ứng dụng Android bằng Capacitor. Logic game, hiệu ứng và âm thanh Web Audio của bản gốc được giữ lại.

## Tính năng

- Ba mức: Cơ bản 9×9, Trung bình 16×16 và Chuyên gia 16×30.
- Lượt mở đầu an toàn, mở loang, cắm cờ, mở theo số đã đánh dấu, đồng hồ và hiệu ứng thắng/thua.
- Trên điện thoại, chạm để mở ô; nhấn giữ khoảng nửa giây hoặc bật chế độ **Cắm cờ** để đánh dấu.
- Hỗ trợ rung nhẹ trên Android, giao diện sáng/tối và âm thanh có thể bật/tắt.
- Lưu ván đang chơi, tùy chọn và kỷ lục theo từng mức khó trên thiết bị. Đồng hồ dừng khi ứng dụng xuống nền.
- Chạy offline: giao diện, âm thanh và icon được đóng gói cùng ứng dụng; APK không yêu cầu quyền Internet.
- Android khóa hướng ngang và hỗ trợ xoay ngang 180 độ. Nếu thiết bị không cho khóa hướng, ứng dụng yêu cầu xoay ngang trước khi chơi.
- Bố cục ngang đặt điều khiển bên trái và bàn cờ bên phải. Dùng nút thu phóng để phóng to tối đa 200%, sau đó kéo bàn cờ để xem các ô ngoài vùng hiển thị. Chạm vào tỷ lệ để trở về 100%.
- Trên máy tính bảng như Galaxy Tab S10 FE, giao diện mở rộng vùng bàn cờ và đo vùng hiển thị thực tế sau khi tính thanh hệ thống. Có thể chạm bằng S Pen, dùng chuột phải để cắm cờ hoặc dùng bàn phím với phím mũi tên, Enter và F.
- Bàn cờ được giữ nguyên khi đồng hồ cập nhật. Chế độ giảm chuyển động của hệ thống cũng được áp dụng cho hiệu ứng.
- Giao diện tính vùng an toàn quanh tai thỏ và thanh điều hướng.

## Chạy bản web

Cần Node.js 22 trở lên.

```bash
npm ci
npm run dev
```

Mở `http://localhost:3000`. Kiểm tra kiểu và tạo bản web production bằng:

```bash
npm run lint
npm run build
npm run preview
```

## Build APK Android

Cần Node.js 22, JDK 21, Android SDK Platform 36 và Android Build-Tools 35/36. Android Studio có thể dùng JDK đi kèm. Mã ứng dụng là `com.ducquanghuy51.minesweeperreborn`, `versionCode` 1, `versionName` 1.0.0.

### Android Studio

1. Cài Android Studio, JDK 21 và Android SDK Platform 36 cùng Build-Tools 35/36 trong SDK Manager.
2. Từ thư mục repository, chạy:

   ```bash
   npm ci
   npm run android:sync
   npm run android:open
   ```

3. Trong Android Studio, chờ Gradle sync rồi chọn **Build > Build Bundle(s) / APK(s) > Build APK(s)**. Có thể chạy ứng dụng trực tiếp từ Android Studio nếu đã kết nối điện thoại hoặc tạo emulator.

### Dòng lệnh

Windows PowerShell:

```powershell
npm ci
npm run lint
npm run android:sync
cd android
.\gradlew.bat assembleDebug
```

macOS/Linux thay lệnh cuối bằng `./gradlew assembleDebug`. APK debug nằm tại:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Để tạo Android App Bundle, chạy `bundleRelease` thay cho `assembleDebug`:

```powershell
.\gradlew.bat bundleRelease
```

Bản release cần được ký trước khi phát hành. Trong Android Studio, chọn **Build > Generate Signed Bundle / APK** để tạo hoặc chọn keystore và xuất AAB đã ký. Project không lưu khóa ký trong repository.

## GitHub Actions

Workflow `.github/workflows/android-build.yml` chạy lint, build web và APK debug khi push hoặc mở Pull Request. Tải APK từ mục **Artifacts** của lần chạy workflow.

