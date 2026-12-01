// Marvis 模型网关要求每次请求携带一个新 uskey。

import { randomBytes } from "node:crypto"

const USKEY_BYTES = 376

/**
 * 生成与上游格式一致的本地设备密钥。
 *
 * 参数保留是为了兼容调用方签名；当前所有业务都使用 `marvis_client`。
 *
 * @param {string} [_businessId]
 * @returns {string}
 */
export function uskeyOf(_businessId = "marvis_client") {
  return randomBytes(USKEY_BYTES).toString("base64")
}
