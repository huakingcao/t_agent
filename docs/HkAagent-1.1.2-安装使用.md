# HkAagent 1.1.2：手机重启 Ubuntu / Windows 电脑

本页说明 1.1.2 新增操作；完整安装、配对、多电脑、键盘、分辨率与画质见 [安装使用指南](HkAagent-1.0-安装使用.md)。验收完成并正式发布前，请勿将候选包作为正式版本部署。

## 首次升级

手机和每台需要重启的电脑都需要升级到 1.1.2。只升级手机不会为旧电脑增加电源管理服务。保留原安装路径，用原渠道签名包升级；不要删除数据目录，不需要重新创建私有网络身份或重新配对。

Windows 使用图形安装向导并允许管理员权限。Ubuntu 按完整安装指南安装系统服务。安装后，电源管理服务由 SYSTEM/root 在开机时启动，独立于远程桌面采集、桌面网关和用户任务服务。

## 从手机重启电脑

1. 选择需要操作的电脑，核对名称与 HTTPS 地址。
2. 在首页或设置中打开“电脑电源与重启”。即使桌面画面无法连接，仍可从这里访问独立管理服务。
3. 查看电脑状态，选择整机重启，并在确认页再次核对目标。重启会终止正在运行的程序，未保存内容可能丢失。
4. 确认后等待。电脑断开连接属于重启过程；应用只在确认系统开机身份变化后显示重启完成。
5. 恢复后进入远程桌面。系统未登录时，系统管理服务仍可用；完成原有首次配置的电脑无需重新配置，即可再次发起重启。

“重启工作服务”只恢复任务服务，与“整机重启”不同。请根据目的选择。

## 网络中断与未知结果

请求提交后超时不代表未执行。应用保存该电脑的原请求，只查询执行回执，不自动重复发送重启。手机应用被关闭后，重新进入该电脑的电源管理页可继续查询。

等待期间不要反复提交新请求。结束等待仅停止本地跟踪，不能撤销已提交给操作系统的重启。服务限制频繁操作，遇到限制时等待后再尝试。

切换电脑会切换对应的状态与请求记录；确认页不会沿用另一台电脑的目标。原设备、配对、任务和手机本地模型配置继续分别保存。

## 可恢复范围

桌面采集、桌面网关或用户任务进程失效时，只要操作系统、私有网络和独立电源服务仍可达，就可以请求整机重启。整机完全断电、网络完全中断或内核死锁时，软件无法收到指令，需要现场操作或带外电源管理。此时应用会报告不可达，不会把“已发送”当作重启成功。

Ubuntu 的登录画面远程操作继续遵循安装指南的 Xorg/GDM 配置要求。磁盘解密或固件口令等发生在操作系统服务启动之前的画面，需要另行配置带外管理。

## Ubuntu 从 1.0 升级到 1.1.2

旧版的更新恢复助手缺少一项依赖。首次从 1.0 升级时，使用新包内的更新助手进行签名升级；不要直接覆盖正在运行的安装，也不要删除配对目录。此流程仍由原安装内的信任策略验证签名、序号和完整包哈希。

先从同一个正式发布页下载 Ubuntu 完整包、`HkAagent-ubuntu-x64.update.json` 和 `SHA256SUMS.txt`，在下载目录核对校验值。以下命令在原工作用户的图形终端执行，将下载目录及原安装目录换成实际路径；`installation` 必须指向原程序，不能改成新目录。不要在 root 登录会话执行。

```bash
archive="$HOME/Downloads/HkAagent-1.1.2-ubuntu-x64.tar.gz"
manifest="$HOME/Downloads/HkAagent-ubuntu-x64.update.json"
installation=/opt/tars-agent/HkAagent
upgrade_helper=/opt/tars-agent/HkAagent-update-1.1.2

(cd "$(dirname "$archive")" && sha256sum --ignore-missing -c SHA256SUMS.txt)
sudo install -d -o root -g root -m 0755 "$upgrade_helper"
sudo tar -xzf "$archive" -C "$upgrade_helper" \
  ./resources/tars-install ./resources/tars-service
sudo chown -R root:root "$upgrade_helper"
sudo env ELECTRON_RUN_AS_NODE=1 "$installation/tars-agent-desktop" \
  "$upgrade_helper/resources/tars-install/linux-update.mjs" update-signed \
  "$installation" "$archive" "$manifest" "$(id -u)" "$HOME" "$DISPLAY" \
  "${XAUTHORITY:-$HOME/.Xauthority}" "$HOME/.local/share/tars-agent/workstation"
```

成功结果包含 `updated:true`、`authenticatedReady:true`、`identityPreserved:true`。该电脑原私有网络和配对保留，新增 `tars-agent-power.service`。后续可从手机的“电脑电源与重启”查询。升级失败时保留原日志及恢复目录，不通过删除配置来重试。
