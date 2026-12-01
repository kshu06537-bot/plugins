## 改动

说明这个 PR 解决的问题和最终行为。

## 验证

- [ ] `node scripts/check.mjs`
- [ ] `npm test`
- [ ] `npm pack --dry-run`
- [ ] 如涉及真实网关，已执行 live 测试并说明结果

## 兼容性

- [ ] provider id 仍为 `marvis`
- [ ] 没有删除上游 MIT 归属
- [ ] 没有修改无关的登录、刷新、模型路由或重试语义
- [ ] 行为变化已写入 `CHANGELOG.md`

## 安全

- [ ] 没有包含 token、Cookie、openid、完整登录回调、真实账号信息或本机绝对路径
- [ ] 新增外部请求、依赖或文件访问已说明理由和边界
