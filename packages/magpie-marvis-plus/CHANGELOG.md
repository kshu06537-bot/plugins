# 更新记录

只记录 `magpie-marvis-plus` 自身的变化；上游来源与许可证见
[UPSTREAM.md](./UPSTREAM.md) 和 [NOTICE.md](./NOTICE.md)。

## 0.3.7 — 2026-12-01

- 修复 IPv4-mapped IPv6 的十六进制写法绕过图片私网检查
- 非流式成功响应保留 `application/json`，不再误标成 SSE
- 从本机 Marvis 导入时，普通 `guid=` 值可以正确复用
- 增加三项回归测试，避免安全与协议修复回退

## 0.3.6 — 2026-11-17

- 修复请求头大小写合并：magpie 传入的 `user-agent` 不再与 Marvis 官方 UA 拼成一条，
  避免由此触发的 4100404 风控
- 上游 503 / 4100404 明确标注为官方风控或服务不可用，附 `Retry-After: 300`，
  避免宿主把持续封控当成可立即重试的偶发 uskey 问题
- 增加 UA 合并、上游 503 与风控 503 的回归测试

## 0.3.5 — 2026-11-16

- 修复用量读取失败诊断在 Node ESM 下静默失效的问题
- 增加诊断文件写入回归测试
- 真实账号验收覆盖 8 个模型、图片输入和一次续期；上游未开通的模型单独归类为不可用

## 0.3.4 — 2026-11-16

**仓库瘦身**

- 删除上游通用钩子文档，运行时模块注释与测试作为唯一技术说明
- CHANGELOG 只保留 Plus 的 0.3.x 历史，不再重复上游 0.2.x 记录
- 403 内容过滤提示改为指向本仓库 GitHub Issues
- 修正 package 与插件市场摘要里已不存在的「DeepSeek V4 Pro」模型名
- 删除未使用的账号辅助导出和指纹诊断导出，保留现有登录、刷新与请求行为
- 安装包只携带运行时、README、归属与 registry 元数据
- CI 不再运行上游脚手架的复合 action，Release 流程去掉 npm registry 与模板检查残留
- 合规检查收敛为 Plus 专用规则，删除模板模式和占位符分支
- 删除不会随插件分发的 `native/` Beacon SDK 兼容层，设备指纹统一本地生成
- 增加 Issue Forms、PR 模板和安全报告说明，公开维护流程
- 启用私密漏洞报告、维护标签和 `main` 分支保护，只允许通过受测 PR squash merge
- 项目规则改为 AI-first：验证通过后由 AI 自主完成分支、PR、合并、tag 和 Release

## 0.3.3 — 2026-11-16

- 新仓库以单次初始提交发布，不再包含上游提交历史和 Contributors 列表
- 功能与 0.3.2 相同；上游归属保留在 `LICENSE`、`NOTICE.md`、`UPSTREAM.md`
- GitHub topic 只保留 `magpie-plugin`

## 0.3.2 — 2026-11-16

- 新增 `UPSTREAM.md`，记录上游仓库、MIT 版权、fork 关系和同步方式
- README、CONTRIBUTING 增加上游归属说明

## 0.3.1 — 2026-11-16

- 删除模板生成、评分、维护脚本和大批上游模板文档
- 只保留插件运行时、测试、合规检查、贡献说明
- npm 发布脚本与 npm release job 移除，只通过 GitHub Release 分发
- GPT-6 身份句归一与 403 兼容前言重试保留

## 0.3.0 — 2026-11-16

- 从 `MYCF711/magpie-marvis` 分叉为独立维护的 `magpie-marvis-plus`
- provider id 保持 `marvis`，与原插件互斥
- 保留 GPT-6 身份句改写、分隔符与全角变体归一
- 保留 403 内容过滤兼容前言和单次重试
- 通过 `magpie plugin add kshu06537-bot/magpie-marvis-plus` 安装

