# SlideKit 打开器

双击 HTML 文件时：**SlideKit 导出的工程**直接进入编辑器；**其他网页**仍用原来的浏览器打开。
判断方法：文件前 8 MB 里有没有工程数据块 `id="slidekit-project-v1"`。进入编辑器靠在地址后加 `#sk-edit`，页面打开后会自动去掉。
「仅放映」导出的文件不含编辑器，双击后正常放映。

## Windows

```powershell
installer\build.ps1        # 生成 installer\dist\SlideKit安装.exe（用 Windows 自带的 .NET 编译器）
```

双击 `SlideKit安装.exe` → 确定。只写当前用户设置，不需要管理员权限。最后在弹出的「默认应用」里把 `.html`、`.htm` 设为「SlideKit 打开器」（Windows 不允许程序自己改）。
卸载：「设置 → 应用」里卸载，或再双击安装包选「否」。

## Linux

```sh
sh installer/linux/install.sh              # 安装并设为 .html 默认程序
sh installer/linux/install.sh --uninstall  # 卸载并恢复原来的默认浏览器
sh installer/linux/test.sh                 # 自检（临时 HOME，不改系统设置）
```

需要 `xdg-utils`（大多数桌面发行版自带）。

## macOS

```sh
sh installer/macos/install.sh              # 生成 ~/Applications/SlideKit Opener.app 并设为 .html 默认程序
sh installer/macos/install.sh --uninstall
```

只用系统自带工具（osacompile、PlistBuddy、lsregister）。第一次双击 HTML 时 macOS 可能会确认一次是否允许。

## Android

```powershell
android\build.ps1          # 测试版：android\dist\SlideKit-debug.apk（需要 ANDROID_HOME 和 JDK 17+，不用 Gradle、不联网）
android\build.ps1 -Release # 正式版：用发布密钥签名，见下方「发布」
```

测试版用自动生成的调试密钥（`android\keystore\debug.jks`），只适合自己手机上试，不能覆盖安装正式版。

安装 APK 后，在文件管理器或聊天软件里点开 `.html`，选「SlideKit」：

- SlideKit 工程 → 编辑器界面，导出、保存、PDF 都通过系统「另存为」保存。
- 其他 HTML → 全屏放映（网页里的外部链接交给手机浏览器）。
- 应用首页可以选择文件，或新建空白演示。

## 发布

推送版本标签（例如 `git tag v1.0.0 && git push origin v1.0.0`）后，GitHub Actions 会跑测试，构建 APK、Windows 安装包和 Linux / macOS 脚本，发布到 GitHub Releases（`.github/workflows/release.yml`）。

Windows 和 macOS 不购买商业证书：用户第一次打开时会看到系统提示，`RELEASE_NOTES.md` 里写了怎么点过去。Android 必须签名，但用的是你自己生成的密钥，不需要任何账号。

### 第一次：生成 Android 发布密钥（只做一次）

```sh
keytool -genkeypair -v -keystore slidekit-release.jks -alias slidekit -keyalg RSA -keysize 4096 -validity 10000
```

按提示设置一个强密码。然后：

1. **备份**：把 `slidekit-release.jks` 和密码存进密码管理器，再拷一份到加密 U 盘。**不要放进项目文件夹，不要提交。**
   丢了密钥，已安装的用户就不能直接升级，只能卸载重装（应用里的数据会丢）。
2. **存进 GitHub**：仓库 → Settings → Secrets and variables → Actions → New repository secret：

   | Secret | 内容 |
   |---|---|
   | `SLIDEKIT_KEYSTORE_BASE64` | 密钥文件的 base64：PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes('slidekit-release.jks')) \| Set-Clipboard`，macOS/Linux `base64 -i slidekit-release.jks` |
   | `SLIDEKIT_STORE_PASSWORD` | 密钥库密码 |
   | `SLIDEKIT_KEY_ALIAS` | `slidekit` |
   | `SLIDEKIT_KEY_PASSWORD` | 密钥密码（keytool 没单独问的话与上面相同） |

3. **第一次发布后**，构建日志会打印证书指纹（`CertSHA256`）。把它存为 Secret `SLIDEKIT_CERT_SHA256`。
   以后如果不小心换了密钥，构建会直接失败，不会发出用户没法升级的 APK。指纹是公开信息，可以写进 README 供用户核对。

缺少任何一个 Secret，正式构建都会报错退出，不会自动生成新密钥。

### 本地签正式版（可选）

```powershell
$env:SLIDEKIT_KEYSTORE = 'D:\安全位置\slidekit-release.jks'
$env:SLIDEKIT_KEY_ALIAS = 'slidekit'
$env:SLIDEKIT_STORE_PASSWORD = Read-Host '密钥库密码'
$env:SLIDEKIT_KEY_PASSWORD = $env:SLIDEKIT_STORE_PASSWORD
android\build.ps1 -Release
```
