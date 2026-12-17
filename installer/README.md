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
android\build.ps1          # 生成 android\dist\SlideKit.apk（需要 ANDROID_HOME 和 JDK 17+，不用 Gradle、不联网）
```

安装 APK 后，在文件管理器或聊天软件里点开 `.html`，选「SlideKit」：

- SlideKit 工程 → 编辑器界面，导出、保存、PDF 都通过系统「另存为」保存。
- 其他 HTML → 全屏放映（网页里的外部链接交给手机浏览器）。
- 应用首页可以选择文件，或新建空白演示。

签名密钥在第一次构建时生成于 `android\keystore\`（不提交到仓库）。正式发布前请换成自己的密钥并妥善保管，否则以后无法覆盖升级。
