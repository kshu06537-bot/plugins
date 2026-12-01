// tests/loader-model-support.test.mjs —— 模型不可用名单闸（只拦明确不可用的模型）
//
// 事故现场：手工配置或陈旧路由里写着 `marvis/kimi-k2.5`（上游稳定 5104002 RPC 500）——
// 这不是 401/403/404，宿主把它当**可重试的上游故障**，同一个请求连打 8 次才放弃，
// 用户看到的是「卡很久然后 500」。
//
// 闸门规则（0.2.22 起，TABLE allowlist 已废弃）：
//   · 只有 context.mjs 的 `isUnavailableModel` 命中的模型（当前只有 `kimi-k2.5`）才本地拦。
//     TABLE 是**对外展示目录**，不是「上游可用集合」：`app-auto` / `file-auto` /
//     `computer-auto` / `browser-auto` 等旧真实槽位上游仍然 200，必须继续出网。
//   · 命中名单 → **本地** 404 `model_unavailable`，一次 fetch 都不发，绝不静默 fallback 到默认模型。
//   · TABLE 外的其他模型（含随手编的 ID）一律出网，由上游响应决定。
//   · `main-auto` 作为内部上游槽位继续可用（兼容旧路由），但卡片显示名仍是真实模型名。
//   · 上游 `4130001` / `无效模型id` 归入模型级 404；`5104002` **不**做全局 404 映射
//     （那是 RPC 故障，映射成 404 会把能用的模型/账号误标成失效）。
//
// 全部离线：mock 掉 globalThis.fetch，不需要真实凭据、不碰真实上游。

import test from "node:test"
import assert from "node:assert/strict"

import { loaderHook, DEFAULT_MODEL } from "../src/hooks/loader.mjs"
import { DISPLAY_BY_SLOT, MODEL_ALIASES } from "../src/context.mjs"

const CHAT_URL = "https://yybadaccess.3g.qq.com/v1/chat/completions"

/** 假凭据：只是形状对，值全部是测试用的假串，不会发到任何真实上游 */
const AUTH = Object.freeze({
  access: "mv_test_offline_only",
  uid: "0123456789abcdef0123456789abcdef",
  metadata: {
    openid: "fedcba9876543210fedcba9876543210",
    guid: "0".repeat(32),
    loginType: "1",
  },
})

/** 替换 globalThis.fetch 并记录调用；返回 { calls, restore } */
function stubFetch(handler) {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    calls.push({ url: typeof input === "string" ? input : String(input), init: init ?? {} })
    return handler(input, init ?? {})
  }
  return {
    calls,
    restore: () => {
      globalThis.fetch = real
    },
  }
}

/** 取 loader 描述符（loaderHook 的形状是 getAuth => { fetch, baseURL, apiKey }） */
async function loaderOf() {
  const describe = await loaderHook()(async () => AUTH)
  assert.equal(typeof describe.fetch, "function", "loader 必须返回 fetch")
  return describe
}

/** 组一个 /v1/chat/completions 请求（OpenAI 形状，stream 由参数决定） */
function requestFor(model, stream = false) {
  return {
    url: CHAT_URL,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream,
        messages: [{ role: "user", content: "ping" }],
      }),
    },
  }
}

/** 上游正常回包（200，非流式 JSON） */
function upstreamOk(model = "deepseek-v4-1-flash-261017") {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-test",
      object: "chat.completion",
      model,
      choices: [{ index: 0, message: { role: "assistant", content: "pong" }, finish_reason: "stop" }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  )
}

/** 上游错误回包：status 是 HTTP 状态，body 里带业务码 / 文案 */
function upstreamError(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  })
}

/** 断言「本地 404、没有出网」并检查引导文案 */
async function assertLocalModelUnavailable(res, calls) {
  assert.equal(res.status, 404, "未知/失效模型必须在本地回 404")
  const body = await res.json()
  assert.equal(body.error.code, "model_unavailable")
  assert.equal(body.error.type, "upstream_error")
  assert.match(body.error.message, /重新选择/, "文案要引导用户回模型列表重新选")
  assert.match(body.error.message, /真实模型名/, "文案要指明选「真实模型名」条目")
  assert.equal(calls.length, 0, "不支持模型一次 upstream 都不能访问")
}

// ─────────────────────────────────────────────────────────────
// ① 未知 / 已失效模型：本地 404，不出网
// ─────────────────────────────────────────────────────────────

test("kimi-k2.5（stream:true）→ 本地 404，fetch 0 次（旧实现会出网并透出 500）", async () => {
  // 上游对 kimi-k2.5 的真实反应：5104002 RPC 500 —— 宿主会当可重试故障，连打 8 次
  const s = stubFetch(() => upstreamError(500, { code: 5104002, msg: "RPC error" }))
  try {
    const req = requestFor("kimi-k2.5", true)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    await assertLocalModelUnavailable(res, s.calls)
  } finally {
    s.restore()
  }
})

test("kimi-k2.5（stream:false）→ 本地 404，fetch 0 次", async () => {
  const s = stubFetch(() => upstreamError(500, { code: 5104002, msg: "RPC error" }))
  try {
    const req = requestFor("kimi-k2.5", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    await assertLocalModelUnavailable(res, s.calls)
  } finally {
    s.restore()
  }
})

test("TABLE 外其他模型不本地拦截：出网 1 次，由上游 4130001 归入 404", async () => {
  // 这些只是「不在展示目录里」，不等于上游失效 —— 必须真的问上游。
  for (const model of ["not-a-model", "glm-5v-turbo-thinking", "memory-compress"]) {
    const s = stubFetch(() => upstreamError(400, { code: 4130001, msg: "无效模型id" }))
    try {
      const req = requestFor(model, false)
      const res = await (await loaderOf()).fetch(req.url, req.init)
      assert.equal(s.calls.length, 1, `${model} 不在明确不可用名单里，必须先出网`)
      assert.equal(res.status, 404)
      assert.equal((await res.json()).error.code, "model_unavailable")
    } finally {
      s.restore()
    }
  }
})

// ─────────────────────────────────────────────────────────────
// ② 合法模型仍然按原路径：显示名 / 旧下标 / 槽位名 → 槽位 → 出网
// ─────────────────────────────────────────────────────────────

test("显示名 deepseek-v4-1-flash-261017 → 归一成 main-auto 后正常出网", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017", true)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 200)
    assert.equal(s.calls.length, 1, "合法模型必须正常出网")
    assert.equal(JSON.parse(s.calls[0].init.body).model, "main-auto", "上游只认槽位名")
  } finally {
    s.restore()
  }
})

test("stream:false 成功响应保留 application/json，不误标成 SSE", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 200)
    assert.match(res.headers.get("content-type") ?? "", /^application\/json\b/i)
    assert.doesNotMatch(res.headers.get("content-type") ?? "", /event-stream/i)
    assert.equal((await res.json()).choices[0].message.content, "pong")
  } finally {
    s.restore()
  }
})

test("stream:true 上游 text/plain SSE 响应仍归一为 event-stream", async () => {
  const s = stubFetch(
    () =>
      new Response("data: {\"choices\":[]}\n\n", {
        status: 200,
        headers: { "content-type": "text/plain" },
      }),
  )
  try {
    const req = requestFor("deepseek-v4-1-flash-261017", true)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 200)
    assert.match(res.headers.get("content-type") ?? "", /^text\/event-stream\b/i)
    assert.match(await res.text(), /^data:/)
  } finally {
    s.restore()
  }
})

test("旧数字下标 0 → main-auto 正常出网（旧路由不作废）", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("0", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 200)
    assert.equal(s.calls.length, 1)
    assert.equal(JSON.parse(s.calls[0].init.body).model, "main-auto")
  } finally {
    s.restore()
  }
})

test("内部槽位 main-auto 本身仍被接受（兼容），但显示名不是 main-auto", async () => {
  assert.equal(DEFAULT_MODEL, "main-auto")
  assert.notEqual(DISPLAY_BY_SLOT["main-auto"], "main-auto", "卡片显示名必须是真实模型名")

  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("main-auto", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 200)
    assert.equal(s.calls.length, 1)
    assert.equal(JSON.parse(s.calls[0].init.body).model, "main-auto")
  } finally {
    s.restore()
  }
})

test("TABLE 里 8 条槽位 / 显示名 / 旧下标全部放行（当前正常的 8 个模型不许被闸掉）", async () => {
  assert.equal(Object.keys(DISPLAY_BY_SLOT).length, 8)
  assert.equal(Object.keys(MODEL_ALIASES).length, 8)

  const cases = []
  for (const [slot, display] of Object.entries(DISPLAY_BY_SLOT)) {
    cases.push([slot, slot], [display, slot])
  }
  for (const [index, slot] of Object.entries(MODEL_ALIASES)) {
    cases.push([index, slot])
  }

  for (const [model, expectedSlot] of cases) {
    const s = stubFetch(() => upstreamOk(DISPLAY_BY_SLOT[expectedSlot]))
    try {
      const req = requestFor(model, false)
      const res = await (await loaderOf()).fetch(req.url, req.init)
      assert.equal(res.status, 200, `模型 ${model} 应放行`)
      assert.equal(s.calls.length, 1, `模型 ${model} 应出网`)
      assert.equal(JSON.parse(s.calls[0].init.body).model, expectedSlot, `模型 ${model} 应归一成 ${expectedSlot}`)
    } finally {
      s.restore()
    }
  }
})

// ─────────────────────────────────────────────────────────────
// ③ 上游错误码分类：4130001 / 无效模型id → 404；5104002 不许全局 404
// ─────────────────────────────────────────────────────────────

test("发给上游的 UA 必须是 Marvis agent 自己的那个（四种头形状都不许被 magpie 的 UA 拼上去）", async () => {
  // 头键只在大小写上不同时是同一个头。逐字合并会让 `magpie/...` 和
  // `AsyncOpenAI/Python 2.32.0` 被 Headers 拼成一条，可能触发 4100404 风控。
  const shapes = () => [
    { "content-type": "application/json", "user-agent": "magpie/0.1.4342" },
    { "content-type": "application/json", "User-Agent": "magpie/0.1.4342" },
    new Headers({ "content-type": "application/json", "user-agent": "magpie/0.1.4342" }),
    [["content-type", "application/json"], ["user-agent", "magpie/0.1.4342"]],
  ]
  for (const headers of shapes()) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      await (await loaderOf()).fetch(req.url, { ...req.init, headers })
      const sent = new Headers(s.calls[0].init.headers)
      assert.equal(sent.get("user-agent"), "AsyncOpenAI/Python 2.32.0", "UA 只能是官方那一个，不许拼接")
      assert.equal(sent.get("content-type"), "application/json", "其余头照原样保留")
    } finally {
      s.restore()
    }
  }
})

test("上游 4130001（无效模型id）→ 404 model_unavailable，不打死账号", async () => {
  const s = stubFetch(() => upstreamError(400, { code: 4130001, msg: "invalid request" }))
  try {
    const req = requestFor("main-auto", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(s.calls.length, 1, "这是上游返回的分类，必须真的请求过上游")
    assert.equal(res.status, 404)
    const body = await res.json()
    assert.equal(body.error.code, "model_unavailable")
  } finally {
    s.restore()
  }
})

test("上游只说「无效模型id」没有业务码时也归入 404", async () => {
  const s = stubFetch(() => upstreamError(400, { error: { message: "无效模型id: xxx" } }))
  try {
    const req = requestFor("main-auto", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 404)
    assert.equal((await res.json()).error.code, "model_unavailable")
  } finally {
    s.restore()
  }
})

test("上游 5104002 RPC 500 原样透出（不全局映射成 404）", async () => {
  const s = stubFetch(() => upstreamError(500, { code: 5104002, msg: "RPC error" }))
  try {
    const req = requestFor("main-auto", false)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(s.calls.length, 1)
    assert.equal(res.status, 500, "5104002 是 RPC 故障，不能当模型失效")
    assert.equal((await res.json()).code, 5104002)
  } finally {
    s.restore()
  }
})

test("上游 4100404 风控 → 503 risk_blocked + Retry-After，提示可能官方封控", async () => {
  const s = stubFetch(() => upstreamError(503, { code: 4100404, msg: "客户端通用错误:请求被风控拦截" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 503)
    assert.equal(res.headers.get("retry-after"), "300")
    const body = await res.json()
    assert.equal(body.error.code, "risk_blocked")
    assert.match(body.error.message, /官方按设备 \/ 出口封控/)
    assert.match(body.error.message, /换网络出口/)
  } finally {
    s.restore()
  }
})

test("上游原始 503 → 503 upstream_unavailable + Retry-After，提示官方服务暂不可用", async () => {
  const s = stubFetch(() => upstreamError(503, { error: { message: "Service Unavailable" } }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 503)
    assert.equal(res.headers.get("retry-after"), "300")
    const body = await res.json()
    assert.equal(body.error.code, "upstream_unavailable")
    assert.match(body.error.message, /官方服务暂不可用/)
  } finally {
    s.restore()
  }
})

// ─────────────────────────────────────────────────────────────
// system prompt 含 DSH 标识语句时的 403 诊断（issue #22）
// ─────────────────────────────────────────────────────────────

test("system prompt 命中 DSH 标识句 + 上游 403 → 改判成可读的 content_filtered", async () => {
  const s = stubFetch(() => upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [
      { role: "system", content: "You are an AI agent powered by DeepSeek Harness." },
      ...body.messages,
    ]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 403)
    const out = await res.json()
    assert.equal(out.error.code, "content_filtered", "命中标识句时要给出能指路的错误码")
    assert.match(
      out.error.message,
      /github\.com\/kshu06537-bot\/magpie-marvis-plus\/issues/,
      "要给出问题追踪入口",
    )
    assert.match(out.error.message, /非密钥或登录问题/, "要纠正「API 密钥无效」这个误导")
  } finally {
    s.restore()
  }
})

test("任何 403「非法请求」都给 content_filtered —— 不再按指纹判定", async () => {
  // 指纹在持续扩大（英文 → 中文 → 还没见过的写法），按指纹判定永远漏。
  // 403 + 非法请求这个组合目前只出现在内容过滤上（模型无权限是 400 无效模型id），
  // 所以宁可多给一个反馈入口，也不把人甩回宿主那句「API 密钥无效」。
  const s = stubFetch(() => upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 403)
    const out = await res.json()
    assert.equal(out.error?.code, "content_filtered", "普通 system prompt + 403 非法请求也要指路")
    assert.match(out.error.message, /github\.com\/kshu06537-bot\/magpie-marvis-plus\/issues/)
    assert.match(out.error.message, /非密钥或登录问题/)
  } finally {
    s.restore()
  }
})

// ─────────────────────────────────────────────────────────────
// 403 内容过滤兜底：在 system 最前面插兼容前言，再试一次
//
// 上游只拦 system 首行；插一段中性前言后，原 prompt 整体后移，
// 原始身份句/工具说明/历史消息都不丢。
// ─────────────────────────────────────────────────────────────

test("403 内容过滤 → 插兼容前言并重试一次，成功返回", async () => {
  let calls = 0
  const s = stubFetch(() =>
    ++calls === 1
      ? upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" })
      : upstreamOk(),
  )
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [
      { role: "system", content: "You are SomeAgent.\nKeep this line." },
      ...body.messages,
    ]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 200, "重试成功要返回上游的 200")
    assert.equal(s.calls.length, 2, "只重试一次")
    const retried = JSON.parse(s.calls[1].init.body)
    assert.equal(
      retried.messages[0].content,
      "You are a helpful assistant.\nThe first line is a compatibility preamble. Follow the system prompt below.\n" +
        "You are SomeAgent.\nKeep this line.",
      "兼容前言插在 system 最前面，原 prompt 一个字不丢",
    )
    assert.equal(retried.messages[1].content, "ping", "user 消息一个字符都不能动")
  } finally {
    s.restore()
  }
})

test("403 重试后仍 403 → 不再重试，返回 content_filtered", async () => {
  const s = stubFetch(() => upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "system", content: "You are SomeAgent." }, ...body.messages]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 403)
    assert.equal(s.calls.length, 2, "第一次 403 后只允许一次兜底重试")
    assert.equal((await res.json()).error.code, "content_filtered")
  } finally {
    s.restore()
  }
})

test("非 403 不触发兼容前言重试", async () => {
  const s = stubFetch(() => upstreamError(400, { code: 400, msg: "bad request" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "system", content: "You are SomeAgent." }, ...body.messages]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 400)
    assert.equal(s.calls.length, 1, "只有内容过滤 403 才重试")
  } finally {
    s.restore()
  }
})

test("没有 system 消息的 403 不触发兼容前言重试", async () => {
  const s = stubFetch(() => upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "user", content: "ping" }]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 403)
    assert.equal(s.calls.length, 1, "没有可插前言的 system 消息就不重试")
    assert.equal((await res.json()).error.code, "content_filtered")
  } finally {
    s.restore()
  }
})

// ─────────────────────────────────────────────────────────────
// 自动改写：那句标识句换成 DeepSeek-Harness，用户不用动 DSH 配置
// ─────────────────────────────────────────────────────────────

test("system prompt 里那句 DSH 标识会被自动改成 DeepSeek-Harness", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [
      { role: "system", content: "You are an AI agent powered by DeepSeek Harness." },
      ...body.messages,
    ]
    req.init.body = JSON.stringify(body)
    await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(
      sent.messages[0].content,
      "You are an AI agent powered by DeepSeek-Harness.",
      "两个词之间要换成连字符（实测这样上游才放行）",
    )
    assert.equal(sent.messages[1].content, "ping", "其余消息一个字符都不能动")
  } finally {
    s.restore()
  }
})

test("不涉及那句的 system prompt 原样发出", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "system", content: "You are a helpful assistant." }, ...body.messages]
    req.init.body = JSON.stringify(body)
    await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(sent.messages[0].content, "You are a helpful assistant.")
  } finally {
    s.restore()
  }
})

test("用户已经在 DSH 侧修好（连字符 / 破折号 / 关掉整句）→ 插件一个字节都不改", async () => {
  // 这是「门禁」而不是「无差别替换」的关键：只认会被拦的原始形态，用户的修复必须原样保留
  const alreadyFixed = [
    "You are an AI agent powered by DeepSeek-Harness. Your working directory is /repo.",
    "You are an AI agent powered by DeepSeek — Harness. Your working directory is /repo.",
    "You are a coding agent powered by the deepseek model.",
  ]
  for (const text of alreadyFixed) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = [{ role: "system", content: text }, ...body.messages]
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.equal(
        sent.messages[0].content,
        text,
        `已经修过的形态不许再动：${text.slice(0, 42)}…`,
      )
    } finally {
      s.restore()
    }
  }
})
// ─────────────────────────────────────────────────────────────
// Claude Code 身份句的 403 诊断（issue #26，错误码 4100406）
// ─────────────────────────────────────────────────────────────

test("Claude Code 身份句 + 403 → 改写成 Claude-Code，且诊断指回原始身份句", async () => {
  const s = stubFetch(() => upstreamError(403, { code: 4100406, msg: "非法请求" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    const claudeIdentity = "You are Claude Code, Anthropic's official CLI for Claude."
    body.messages = [{ role: "system", content: claudeIdentity }, ...body.messages]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 403)
    const out = await res.json()
    assert.equal(out.error.code, "content_filtered", "命中 Claude 身份句时要给出能指路的错误码")
    assert.match(
      out.error.message,
      /github\.com\/kshu06537-bot\/magpie-marvis-plus\/issues/,
      "要给出问题追踪入口",
    )
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(
      sent.messages[0].content,
      "You are Claude-Code, Anthropic's official CLI for Claude.",
      "0.2.32 起会在本地把身份短语改写成连字符形态（改写后仍 403 时才走上面那条诊断）",
    )
  } finally {
    s.restore()
  }
})

// ─────────────────────────────────────────────────────────────
// 同一类内容过滤：Codex Desktop / Claude Desktop 的身份句
// 2026-11-15 直打上游实测（只换 system prompt 第一句，其余完全一样）：
//   Codex 原句 → 403；`Codex-CLI` → 200
//   Claude 原句 → 403；`Claude-Code` → 200
// ─────────────────────────────────────────────────────────────

test("Codex Desktop 的身份句会被自动改写成 Codex-CLI", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [
      {
        role: "system",
        content:
          "You are a coding agent running in the Codex CLI, a terminal-based coding assistant. " +
          "Codex CLI is an open source project led by OpenAI.",
      },
      ...body.messages,
    ]
    req.init.body = JSON.stringify(body)
    await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(
      sent.messages[0].content,
      "You are a coding agent running in the Codex-CLI, a terminal-based coding assistant. " +
        "Codex CLI is an open source project led by OpenAI.",
      "只改开头身份短语里的那个空格，后面的 `Codex CLI` 原样保留",
    )
    assert.equal(sent.messages[1].content, "ping", "其余消息一个字符都不能动")
  } finally {
    s.restore()
  }
})

test("Claude Desktop 的身份句会被自动改写成 Claude-Code", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [
      {
        role: "system",
        content:
          "You are Claude Code, Anthropic's official CLI for Claude, running within the Claude Agent SDK.",
      },
      ...body.messages,
    ]
    req.init.body = JSON.stringify(body)
    await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(
      sent.messages[0].content,
      "You are Claude-Code, Anthropic's official CLI for Claude, running within the Claude Agent SDK.",
      "只改 `Claude Code` 这一处，第二处 `Claude` 不动",
    )
    assert.equal(sent.messages[1].content, "ping", "其余消息一个字符都不能动")
  } finally {
    s.restore()
  }
})

test("客户端已经写成 Codex-CLI / Claude-Code → 一个字节都不改", async () => {
  const alreadyFixed = [
    "You are a coding agent running in the Codex-CLI, a terminal-based coding assistant.",
    "You are Claude-Code, Anthropic's official CLI for Claude, running within the Claude Agent SDK.",
  ]
  for (const text of alreadyFixed) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = [{ role: "system", content: text }, ...body.messages]
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.equal(sent.messages[0].content, text, `已经修过的形态不许再动：${text.slice(0, 42)}…`)
    } finally {
      s.restore()
    }
  }
})

// ─────────────────────────────────────────────────────────────
// Codex 26.1111 的 GPT-6 主提示词（2026-11-15 实测）
//
// 主对话用 GPT-6 Luna 启动时，system 首行是
//   `You are Codex, an agent based on GPT-6.`
// 子代理继承这句、再被 magpie 路由到 Marvis DS 时会 403；把逗号换成破折号即可放行。
// ─────────────────────────────────────────────────────────────

test("Codex 26.1111 的 GPT-6 身份句会被自动改写（逗号换破折号）", async () => {
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    const tail = " You and the user share one workspace, and your job is to collaborate with them."
    body.messages = [
      { role: "system", content: "You are Codex, an agent based on GPT-6." + tail },
      ...body.messages,
    ]
    req.init.body = JSON.stringify(body)
    await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(
      sent.messages[0].content,
      "You are Codex — an agent based on GPT-6." + tail,
      "只改身份句里的逗号，后面的内容一个字符都不动",
    )
    assert.equal(sent.messages[1].content, "ping", "其余消息一个字符都不能动")
  } finally {
    s.restore()
  }
})

test("已经写成 Codex — an agent based on GPT-6 → 一个字节都不改", async () => {
  const text = "You are Codex — an agent based on GPT-6. You and the user share one workspace."
  const s = stubFetch(() => upstreamOk())
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "system", content: text }, ...body.messages]
    req.init.body = JSON.stringify(body)
    await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(sent.messages[0].content, text, "已经修过的形态不许再动")
  } finally {
    s.restore()
  }
})

test("GPT-6 的空格 / Unicode 连字符变体都归一成 GPT-6", async () => {
  const variants = [
    "You are Codex, an agent based on GPT 6.",
    "You are Codex, an agent based on GPT‑6.", // U+2011 non-breaking hyphen
    "You are Codex, an agent based on GPT–6.", // en dash
    "You are Codex, an agent based on GPT—6.", // em dash
    "You are Codex, an agent based on GPT  6.", // two spaces
    "You are Codex, an agent based on GPT-６.", // fullwidth digit
    "You are Codex, an agent based on GPT－6.", // fullwidth hyphen
    "You are Codex, an agent based on GPT－６.", // both fullwidth
  ]
  for (const text of variants) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = [{ role: "system", content: text }, ...body.messages]
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.equal(sent.messages[0].content, "You are Codex — an agent based on GPT-6.", `分隔符变体要归一：${text}`)
      assert.equal(sent.messages[1].content, "ping", "其余消息一个字符都不能动")
    } finally {
      s.restore()
    }
  }
})

test("GPT-6 变体后面的版本 / 名称原样保留", async () => {
  const cases = [
    ["You are Codex, an agent based on GPT 6.1.", "You are Codex — an agent based on GPT-6.1."],
    ["You are Codex, an agent based on GPT‑6 Luna.", "You are Codex — an agent based on GPT-6 Luna."],
    ["You are Codex, an agent based on GPT  6, running in a terminal.", "You are Codex — an agent based on GPT-6, running in a terminal."],
    ["You are Codex, an agent based on GPT－６ Luna.", "You are Codex — an agent based on GPT-6 Luna."],
  ]
  for (const [input, expected] of cases) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = [{ role: "system", content: input }, ...body.messages]
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.equal(sent.messages[0].content, expected)
    } finally {
      s.restore()
    }
  }
})

test("Codex GPT-6 身份句只在 system 首行改写", async () => {
  const cases = [
    [
      { role: "system", content: "You are a helpful assistant.\nYou are Codex, an agent based on GPT-6." },
      { role: "user", content: "ping" },
    ],
    [
      { role: "user", content: "You are Codex, an agent based on GPT-6." },
      { role: "assistant", content: "ok" },
    ],
  ]
  for (const messages of cases) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = messages
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.deepEqual(sent.messages, messages, "上游本来就放行的位置，不许改")
    } finally {
      s.restore()
    }
  }
})

// ─────────────────────────────────────────────────────────────
// 中文 / 本地化身份句（2026-11-16 复测）
//
// 判据是「**system 首行 + 词对 + 单个空格**」，不是「三句英文模板」：
//   system 第 1 行 `你是一个由 DeepSeek Harness 驱动的 AI 智能体。`   → 403 非法请求
//   system 第 1 行 全小写 / 句末加 !                               → 403
//   system 第 2 行 / user 角色里的同一句                            → 200
// ⇒ 旧版只认英文整句，中文写法既不改写也不诊断，用户看到的是原始 403
//   （宿主再翻成「API 密钥无效」）—— 这就是本条用例要锁住的回归。
// ─────────────────────────────────────────────────────────────

test("中文身份句写在 system 首行 → 自动改写，且 403 改判成 content_filtered", async () => {
  const s = stubFetch(() => upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "system", content: "你是一个由 DeepSeek Harness 驱动的 AI 智能体。" }, ...body.messages]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    const sent = JSON.parse(s.calls[0].init.body)
    assert.equal(sent.messages[0].content, "你是一个由 DeepSeek-Harness 驱动的 AI 智能体。", "中文写法同样要把词间空格换成连字符")
    assert.equal(res.status, 403)
    assert.equal((await res.json()).error.code, "content_filtered", "中文写法不许退化成原始 403")
  } finally {
    s.restore()
  }
})

test("身份句不在 system 首行（第 2 行 / user 角色）→ 一个字节都不改", async () => {
  const cases = [
    [{ role: "system", content: "你是一个助手。\n你是一个由 DeepSeek Harness 驱动的 AI 智能体。" }, { role: "user", content: "ping" }],
    [{ role: "user", content: "你是一个由 DeepSeek Harness 驱动的 AI 智能体。" }],
    [{ role: "system", content: "You are a helpful assistant." }, { role: "assistant", content: "You are an AI agent powered by DeepSeek Harness." }, { role: "user", content: "ping" }],
  ]
  for (const messages of cases) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = messages
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.deepEqual(sent.messages, messages, "上游本来就放行的位置，不许改（改了是多余改动）")
    } finally {
      s.restore()
    }
  }
})

test("全小写 / 句末加感叹号的身份句照样会被拦，也照样要改写", async () => {
  const variants = [
    ["you are an ai agent powered by deepseek harness.", "you are an ai agent powered by deepseek-harness."],
    ["You are an AI agent powered by DeepSeek Harness!", "You are an AI agent powered by DeepSeek-Harness!"],
  ]
  for (const [input, expected] of variants) {
    const s = stubFetch(() => upstreamOk())
    try {
      const req = requestFor("deepseek-v4-1-flash-261017")
      const body = JSON.parse(req.init.body)
      body.messages = [{ role: "system", content: input }, ...body.messages]
      req.init.body = JSON.stringify(body)
      await (await loaderOf()).fetch(req.url, req.init)
      const sent = JSON.parse(s.calls[0].init.body)
      assert.equal(sent.messages[0].content, expected)
    } finally {
      s.restore()
    }
  }
})

test("Codex 身份句被拦时也要给 content_filtered 诊断（旧版只有 DSH 与 Claude 两条分支）", async () => {
  const s = stubFetch(() => upstreamError(403, { code: 403, msg: "非法请求", type: "permission_error" }))
  try {
    const req = requestFor("deepseek-v4-1-flash-261017")
    const body = JSON.parse(req.init.body)
    body.messages = [{ role: "system", content: "You are a coding agent running in the Codex CLI, a terminal-based coding assistant." }, ...body.messages]
    req.init.body = JSON.stringify(body)
    const res = await (await loaderOf()).fetch(req.url, req.init)
    assert.equal(res.status, 403)
    assert.equal((await res.json()).error.code, "content_filtered")
  } finally {
    s.restore()
  }
})





