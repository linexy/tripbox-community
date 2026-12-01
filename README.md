# TripBox 社区版

TripBox 用来收藏火车票和机票、查看近期行程，并按年份统计去过的城市和路线。Android 安装后即可在本机使用，也可以与自建的 TripBox 后端同步。

## Android 本地使用

在「车票」页点右下角的加号即可录入车票。火车票的「更多详情」可手动填写车型，也可留空或清空。车票列表、搜索、统计、足迹地图和 CSV 导入导出都可以离线使用。站点和机场坐标随安装包提供。

车票保存在应用内。换机或卸载前，可以在「设置 → 数据管理」导出 CSV。导入 CSV 会覆盖本机现有车票。社区版的 Android 包名为 `com.tripbox.community`。

### Android 联网服务

- 在「设置 → 关联 12306 账号 → 本机 12306 账号」保存用户名、密码和证件号码后四位，返回上一页发送短信验证码。验证成功即可导入近 30 天订单，也可以按乘客姓名筛选。
- 在「设置 → 截图 OCR」填写兼容 Chat Completions 的 API 地址、视觉模型和服务商要求的 API Key。录票或分享截图时，手机将图片直接发给该服务商。
- 时刻表、检票口和列车实时状态由手机直接查询，无需填写服务器地址。结果取决于上游是否提供当次列车的数据。

账号、登录会话及 OCR 配置通过 Android Keystore 加密保存在应用私有目录，车票同步和 CSV 导出均不包含这些配置。清除一项本机配置后，如已连接配置了该功能的 TripBox 服务器，可继续使用其服务。

### 从源码构建 APK

准备 Node.js 22.13 或更高版本、pnpm、JDK 21 和 Android SDK Platform 35。设置好 `ANDROID_HOME` 后，在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm run android:sync
cd packages/app/android
./gradlew assembleDebug
```

调试安装包位于 `packages/app/android/app/build/outputs/apk/debug/app-debug.apk`。本地使用和车票同步均可使用此构建。

## 连接自建服务器

后端提供 Web/PWA、车票同步和可选联网功能。每个实例使用一份共享票库，持有该实例认证 Token 的设备可以读写其中的车票。

1. 在仓库根目录执行 `cp .env.production.example .env.production`，将 `AUTH_TOKEN` 替换为自行生成的随机值，例如用 `openssl rand -hex 32` 生成。
2. 执行以下命令从源码构建并启动服务。

   ```sh
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
   ```

3. 在服务器本机打开 `http://127.0.0.1:3100`。Compose 默认只监听回环地址。手机访问时，用反向代理提供可达的 HTTPS 地址，或将 Compose 的端口绑定改为服务器的局域网地址。SQLite 数据存放在 Compose 命名卷中。
4. 在 Android 的「设置 → 数据管理 → 数据同步设置」填写服务器地址和 `AUTH_TOKEN`。点「立即同步一次」即可上传本机已有车票，并拉取服务器上的记录。之后应用启动、恢复联网或回到前台时会按同步策略更新。清空地址和 Token 即可回到本地使用，已保存的车票会保留在设备上。

### 需要联网的功能

| 功能 | 所需配置 |
| --- | --- |
| 时刻表、检票口、列车实时状态 | Android 直连数据源；Web/PWA 通过后端查询 |
| 截图 OCR、从 Android 分享图片识别车票 | Android 可使用本机 OCR 配置；Web/PWA 使用后端配置 |
| 12306 订单导入 | Android 可使用本机账号；Web/PWA 使用后端配置的账号 |
| 开售提醒、列车出发推送 | 后端负责调度。Android 推送还需在构建前将自己 Firebase 项目的 `google-services.json` 放到 `packages/app/android/app/`，并在服务端配置对应服务账号。Web Push 使用 VAPID 密钥 |
| iCal 订阅 | 后端配置 `ICAL_TOKEN`。使用设置页生成的订阅地址时，将其配置为客户端使用的订阅令牌，默认是同步 Token |

各项配置见 [.env.production.example](.env.production.example)。

## 本地开发

```sh
pnpm install --frozen-lockfile
pnpm run build:shared
pnpm dev
```

前端默认地址为 `http://localhost:5174`，开发 API 地址为 `http://localhost:3100`。在开发环境中可用 `.env` 覆盖 [.env.example](.env.example) 的配置。运行 `pnpm verify` 检查类型并构建前后端。

## 许可

项目原创代码采用 [MIT License](LICENSE)。车型图片、航空公司标识、地图与站点资料及第三方软件的权利归各自权利人所有，沿用各自的授权条件。
