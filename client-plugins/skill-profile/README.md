# A12 技能锁定配置兼容插件

部分 32 位 A12 客户端右键切换技能锁时，存档调用传入五个参数，实际绑定的写入函数只接收四个参数。长度 444 会被误读为文件名地址 0x1BC。再登录时的读取调用还混用了窄字符和宽字符路径。

可选插件通过项目现有 v4 接口初始化。仅当客户端版本、调用点和原导入项均匹配时，才在本次进程中改用 WritePrivateProfileStructW 和 GetPrivateProfileStructW。若客户端已修复、接口不兼容或特征不匹配，则不做写入。不会修改游戏可执行文件或系统 DLL。

## 编译及验证

从仓库根目录进入 client-plugins/build，在该目录中用 Zig 编译两个 32 位目标。

```sh
mkdir -p client-plugins/build
cd client-plugins/build
zig cc -std=c11 -Os -target x86-windows-gnu -Wall -Wextra -Werror -shared -Wl,-s ../skill-profile/skill_profile.c -o A12SkillConfig.dll
zig cc -std=c11 -Os -target x86-windows-gnu -Wall -Wextra -Werror -Wl,-s ../skill-profile/test.c -o TestSkillProfile.exe
```

在 Windows 同一目录运行 TestSkillProfile.exe。测试会检查导出和不支持的宿主，使用临时配置重复读写 10 轮 444 字节，核对相邻的窗口设置。它不会启动游戏，也不覆盖真实游戏进程内的绑定步骤。

## 游戏验收与回退

退出游戏后备份 DNF_CHINA.cfg，将自行编译的 A12SkillConfig.dll 放到客户端已有的 plugins 目录。进入城镇后右键切换技能锁，检查锁定状态、正常退出和重新登录后的显示。停用时退出客户端，移走该插件即可。配置文件由游戏正常保存，恢复旧备份可能覆盖此后修改的其他设置。

此前同源码版本在一台 Windows 测试机完成了技能锁定和 444 字节配置读回。尚未验证其他客户端构建、重新登录后的图标和副本中操作。该插件仅修复本地技能锁定配置，不处理服务端键位协议。
