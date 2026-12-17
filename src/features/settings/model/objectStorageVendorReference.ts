export type ObjectStorageVendorSupportStatus =
  | "supported"
  | "unsupported"
  | "official_only_local_base64"
  | "model_dependent"

export type ObjectStorageVendorReference = {
  id: string
  vendorName: string
  protocolTag: string
  imageUrlStatus: ObjectStorageVendorSupportStatus
  imageUrlSummary: string
  imageUrlLocalNote?: string
  pdfUrlStatus: ObjectStorageVendorSupportStatus
  pdfUrlSummary: string
  pdfUrlLocalNote?: string
  base64Limit: string
  notes: string
}

export const OBJECT_STORAGE_VENDOR_REFERENCE_VERIFIED_DATE = "2026-12-17"

export const OBJECT_STORAGE_VENDOR_REFERENCES: readonly ObjectStorageVendorReference[] = [
  {
    id: "openai_responses",
    vendorName: "OpenAI Responses",
    protocolTag: "openai_responses",
    imageUrlStatus: "supported",
    imageUrlSummary: "单图 ≤ 20 MB",
    pdfUrlStatus: "supported",
    pdfUrlSummary: "单文件 < 50 MB",
    base64Limit: "单 PDF < 50 MB；整次请求 PDF 合计 ≤ 50 MB",
    notes: "图片 ≤ 1,500 张/请求（部分旧档 500 张）；PDF 无论 URL 或 Base64，整次请求全部消息合计均 ≤ 50 MB",
  },
  {
    id: "openai_chat_completions",
    vendorName: "OpenAI Chat",
    protocolTag: "openai_chat_completions",
    imageUrlStatus: "supported",
    imageUrlSummary: "单图 ≤ 20 MB",
    pdfUrlStatus: "unsupported",
    pdfUrlSummary: "自动走 Base64",
    base64Limit: "单 PDF < 50 MB；整次请求 PDF 合计 ≤ 50 MB",
    notes: "Chat 端点 PDF 不支持普通外链 URL；开启开关时图片走 URL、PDF 自动走 Base64",
  },
  {
    id: "gemini_generate_content",
    vendorName: "Google Gemini",
    protocolTag: "gemini_generate_content",
    imageUrlStatus: "official_only_local_base64",
    imageUrlSummary: "官方支持 · 单文件 ≤ 15 MB",
    imageUrlLocalNote: "当前走 Base64",
    pdfUrlStatus: "official_only_local_base64",
    pdfUrlSummary: "官方支持 · 单文件 ≤ 15 MB",
    pdfUrlLocalNote: "当前走 Base64",
    base64Limit: "整次请求载荷合计 ≤ 100 MB（其中 PDF ≤ 50 MB）",
    notes: "图片 ≤ 3,600 张/请求，单 PDF ≤ 1,000 页；本系统当前仅原生 URI 走链接，OSS 链接走 Base64",
  },
  {
    id: "deepseek",
    vendorName: "DeepSeek",
    protocolTag: "OpenAI Chat 兼容",
    imageUrlStatus: "supported",
    imageUrlSummary: "单图 ≤ 32 MiB",
    pdfUrlStatus: "unsupported",
    pdfUrlSummary: "不支持外链与 Base64",
    base64Limit: "单图 ≤ 32 MiB；整次请求 HTTP 体 ≤ 48 MiB",
    notes: "图片 ≤ 600 张/请求，单边 ≤ 8,192 px（单请求 ≥ 15 张降至 ≤ 4,096 px）；PDF 仅官方 Files API 支持",
  },
  {
    id: "anthropic_messages",
    vendorName: "Anthropic Claude",
    protocolTag: "anthropic_messages",
    imageUrlStatus: "supported",
    imageUrlSummary: "单图 ≤ 10 MB",
    pdfUrlStatus: "supported",
    pdfUrlSummary: "计入整次请求上限",
    base64Limit: "整次请求载荷常规上限 ≤ 32 MB（直连新档更高，中转多按 32 MB）",
    notes: "200K 上下文图片 ≤ 100 张/请求、PDF ≤ 100 页/请求（1M 上下文均 ≤ 600），图片单边 ≤ 8,000 px",
  },
  {
    id: "zhipu_chat_completions",
    vendorName: "智谱 GLM",
    protocolTag: "zhipu_chat_completions",
    imageUrlStatus: "supported",
    imageUrlSummary: "常见单图 ≤ 5–10 MB",
    pdfUrlStatus: "model_dependent",
    pdfUrlSummary: "如 GLM-OCR 单文件 ≤ 50 MB",
    base64Limit: "视具体视觉 / OCR 接口而定",
    notes: "不同视觉与文档模型限制差异较大（如 GLM-OCR ≤ 100 页/请求），以对应模型文档为准",
  },
]
