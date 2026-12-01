# AGENTS.md

这是独立维护的 magpie 供应商插件 `magpie-marvis-plus`。

## AI 自主维护

本项目按 AI-first 模式维护。AI 在用户任务范围内可以直接创建分支、提交、推送、
创建并合并 PR、打 tag、创建 GitHub Release，不需要逐步请求确认。

仍须遵守以下硬边界：

- `main` 必须通过受保护的 PR 流程合入，禁止直接推送、强推或删除分支
- 合并前必须通过 `node scripts/check.mjs`、`npm test` 和 `npm pack --dry-run`
- 禁止提交 token、Cookie、openid、guid、登录回调、真实账号或其他凭据
- 不得删除许可证、上游归属或安全声明
- 不得用「让 CI 变绿」为理由降低断言、跳过核心测试或绕过分支保护

## 先读

- [README.md](./README.md)：安装、模型、登录、边界
- [CONTRIBUTING.md](./CONTRIBUTING.md)：开发、分支、发版

## 不可破坏的规则

- `src/context.mjs` 的 `PROVIDER` 必须保持 `"marvis"`。改了会断登录态、模型名和路由。
- 身份句改写只作用于 **system 消息第一行**；user / assistant / 第二行不要动。
- 已知身份句只做最小改写，保留其余字节；403 兜底只在
  `403 + 非法请求` 时插入兼容前言，并且**只重试一次**。
- 403 兜底不能整段替换 prompt；原 prompt、工具定义和历史消息必须保留。
- 不发布 npm。分发只走 GitHub tag / Release；不要恢复 `publish:npm`。

## 结构

| 路径 | 作用 |
|---|---|
| `index.mjs` | 插件装配 |
| `src/hooks/` | config / auth / loader / refresh / usage / models |
| `src/marvis/` | 登录、协议、图片、设备指纹、工具 schema |
| `tests/` | 离线测试；live 测试需要环境变量 |
| `scripts/check.mjs` | 合规检查 |

## 改动流程

```bash
node scripts/check.mjs
node --test
```

新增身份句规则时，至少补三类测试：

1. 原句会被改写
2. 已修形态一个字节都不改
3. 非 system / 非首行不动

## 发版

PR 合并后从 `main` 打 `vX.Y.Z` tag，GitHub Release 为分发渠道；不得恢复 npm 发布。
发版由 AI 执行，但 tag 必须对应 `package.json` 版本且 CI 已通过。
