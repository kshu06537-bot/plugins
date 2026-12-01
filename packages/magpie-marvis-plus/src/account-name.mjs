// 卡片上的账号名只用于展示；真正区分账号的是 uid。

/** 手机号打码成 `138****8000`，无法可靠识别时返回空串。 */
function maskPhone(raw) {
  const text = String(raw ?? "").trim()
  const compact = text.replace(/\s+/g, "")
  const stripped = compact.replace(/^(?:\+?86|0086)/, "")
  if (/^\d{3}\*{4}\d{4}$/.test(stripped)) return stripped

  let digits = text.replace(/\D/g, "")
  if (digits.startsWith("0086")) {
    if (digits.length !== 15) return ""
    digits = digits.slice(4)
  } else if (digits.startsWith("86") && digits.length === 13) {
    digits = digits.slice(2)
  }
  if (digits.length < 11) return ""
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`
}

const IDENTIFIER_PATTERNS = [
  /::/,
  /^urn:/i,
  /^hw[0-9a-z]{8,}$/i,
  /^[0-9a-f]{8}-[0-9a-f]{4}-/i,
  /^[0-9a-f]{16,}$/i,
]

function looksLikeIdentifier(value) {
  const text = String(value ?? "").trim()
  return Boolean(text) && IDENTIFIER_PATTERNS.some((pattern) => pattern.test(text))
}

/** 生成宿主账号卡片需要的人读名称和身份键。 */
export function resolveAccount({ phone, name, urn } = {}) {
  const phoneLabel = maskPhone(phone)
  const rawName = String(name ?? "").trim()
  const nameLabel = rawName && !looksLikeIdentifier(rawName) ? rawName : ""
  const accountId = phoneLabel || nameLabel
  const uid = String(urn ?? "").trim()
  return { ...(accountId ? { accountId } : {}), ...(uid ? { uid } : {}) }
}
