import { memo } from "react"

import { localImageFileContentUrl } from "@/features/chat/api/fileResourceApi"
import type { TextFormat } from "@/features/chat/model/agentEvents"
import {
  HtmlDocumentContent as SharedHtmlDocumentContent,
  resolveLocalFilePath,
  resolveLocalImageSrc as resolveSharedLocalImageSrc,
  RichMessageContent,
  transformHtmlDocumentImages as transformSharedHtmlDocumentImages,
} from "@/shared/components/RichMessageContent"

type MessageContentProps = {
  text: string
  format: TextFormat
  inverted?: boolean
  markdownCacheKey?: string | null
  markdownCacheScopeId?: string | null
}

/**
 * 业务聊天域消息内容适配器：委托给共享 `RichMessageContent`，并注入主聊 `fileResourceApi` 本地图片代理地址解析。
 */
export const MessageContent = memo(function MessageContent({
  text,
  format,
  inverted = false,
  markdownCacheKey = null,
  markdownCacheScopeId = null,
}: MessageContentProps) {
  return (
    <RichMessageContent
      text={text}
      format={format}
      inverted={inverted}
      markdownCacheKey={markdownCacheKey}
      markdownCacheScopeId={markdownCacheScopeId}
      plainTextVariant="block"
      resolveLocalImageUrl={localImageFileContentUrl}
    />
  )
})

export const HtmlDocumentContent = memo(function HtmlDocumentContent({
  html,
  className = "html-document",
}: {
  html: string
  className?: string
}) {
  return (
    <SharedHtmlDocumentContent
      html={html}
      className={className}
      resolveLocalImageUrl={localImageFileContentUrl}
    />
  )
})

export function transformHtmlDocumentImages(html: string): string {
  return transformSharedHtmlDocumentImages(html, localImageFileContentUrl)
}

export function resolveLocalImageSrc(src: string | null | undefined): string | null {
  return resolveSharedLocalImageSrc(src, localImageFileContentUrl)
}

export { resolveLocalFilePath }
