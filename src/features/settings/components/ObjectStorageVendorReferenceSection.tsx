import { useState } from "react"
import { Calendar, ChevronDown, ChevronUp, Info } from "lucide-react"

import {
  OBJECT_STORAGE_VENDOR_REFERENCES,
  OBJECT_STORAGE_VENDOR_REFERENCE_VERIFIED_DATE,
  type ObjectStorageVendorSupportStatus,
} from "@/features/settings/model/objectStorageVendorReference"

/**
 * 在对象存储用户设置卡片底部展示各 LLM 厂商对外链 URL 与 Base64 的支持及官方限制说明。
 */
export function ObjectStorageVendorReferenceSection() {
  const [expanded, setExpanded] = useState(true)

  return (
    <div className="border-t border-app-border/80 bg-app-shell/70 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Info size={15} className="shrink-0 text-app-secondary" />
          <h3 className="text-sm font-semibold text-app-primary">各厂商图片与文件传输支持及限制说明</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-app-border/80 bg-app-surface px-2.5 py-0.5 text-xs font-medium text-app-secondary tabular-nums"
            title="各厂商官方文档最近核对日期，实际限额可能随厂商规则变化"
          >
            <Calendar size={12} className="text-app-muted" />
            核对时间：{OBJECT_STORAGE_VENDOR_REFERENCE_VERIFIED_DATE}
          </span>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
            className="inline-flex items-center gap-1 rounded-lg border border-app-border/80 bg-app-surface px-2.5 py-1 text-xs font-medium text-app-secondary transition hover:bg-app-surface-muted hover:text-app-primary"
          >
            <span>{expanded ? "收起" : `展开查看（${OBJECT_STORAGE_VENDOR_REFERENCES.length} 个厂商）`}</span>
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      <div className="mt-1.5 space-y-0.5 text-xs leading-5 text-app-muted">
        <p>
          系统不在本地校验图片或文件的大小与数量限制，实际限额由各模型厂商（及中转商）在请求时判定；不同协议与中转网关规则可能随时调整，下表仅按核对日期供参考。
        </p>
        <p>
          口径说明：表中「单图 / 单文件」指单个文件上限；「合计 / 整包 / 张数 / 页数」均指单次 API 请求携带的全部消息列表（含历史消息 + 当前消息）累计，并非仅限最新一条消息。
        </p>
      </div>

      {expanded ? (
        <div className="mt-3.5 space-y-2.5">
          <div className="overflow-x-auto rounded-xl border border-app-border/80 bg-app-surface">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-app-border/80 bg-app-surface-muted/80 text-app-secondary">
                  <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">厂商 / 协议</th>
                  <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">图片（外链 URL）</th>
                  <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">PDF（外链 URL）</th>
                  <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">Base64 内联限制</th>
                  <th className="px-3.5 py-2.5 font-semibold">数量 / 页数 / 关键备注</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-app-border/60 text-app-primary tabular-nums">
                {OBJECT_STORAGE_VENDOR_REFERENCES.map((item) => (
                  <tr key={item.id} className="hover:bg-app-shell/50">
                    <td className="whitespace-nowrap px-3.5 py-2.5 align-top">
                      <div className="font-medium text-app-primary">{item.vendorName}</div>
                      <div className="mt-0.5 font-mono text-xs text-app-muted">{item.protocolTag}</div>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 align-top">
                      <SupportCell
                        status={item.imageUrlStatus}
                        summary={item.imageUrlSummary}
                        localNote={item.imageUrlLocalNote}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 align-top">
                      <SupportCell
                        status={item.pdfUrlStatus}
                        summary={item.pdfUrlSummary}
                        localNote={item.pdfUrlLocalNote}
                      />
                    </td>
                    <td className="px-3.5 py-2.5 align-top leading-5 text-app-secondary">
                      {item.base64Limit}
                    </td>
                    <td className="px-3.5 py-2.5 align-top leading-5 text-app-secondary">
                      {item.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs leading-5 text-app-muted">
            注：各平台官方 Files API 需按厂商账号与 API Key 隔离且跨平台不通用，本系统采用「OSS 公网 URL + 本地 Base64 兜底」；如通过第三方中转商调用，中转网关可能施加更严格的体积或外链限制。
          </p>
        </div>
      ) : null}
    </div>
  )
}

function SupportCell({
  status,
  summary,
  localNote,
}: {
  status: ObjectStorageVendorSupportStatus
  summary: string
  localNote?: string
}) {
  if (status === "supported") {
    return (
      <>
        <div className="font-medium text-emerald-700">✓ 支持</div>
        <div className="mt-0.5 text-app-secondary">{summary}</div>
      </>
    )
  }
  if (status === "unsupported") {
    return (
      <>
        <div className="font-medium text-app-muted">— 不支持</div>
        <div className="mt-0.5 text-app-muted">{summary}</div>
      </>
    )
  }
  if (status === "model_dependent") {
    return (
      <>
        <div className="font-medium text-app-accent">◐ 视具体模型</div>
        <div className="mt-0.5 text-app-secondary">{summary}</div>
      </>
    )
  }
  return (
    <>
      <div className="font-medium text-app-accent">{summary}</div>
      {localNote ? (
        <div className="mt-1 inline-block rounded border border-app-border/80 bg-app-shell px-1.5 py-0.5 text-xs text-app-secondary">
          {localNote}
        </div>
      ) : null}
    </>
  )
}
