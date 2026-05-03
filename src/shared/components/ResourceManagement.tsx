import { ArrowLeft, Search } from "lucide-react"
import type { ReactNode } from "react"

type FilterOption = {
  value: string
  label: string
  count?: number
}

export function ResourceManagementLayout({
  title,
  count,
  action,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  primaryFilters,
  activePrimary,
  onPrimaryChange,
  secondaryFilters,
  activeSecondary,
  onSecondaryChange,
  children,
}: {
  title: string
  count?: number
  action?: ReactNode
  searchValue: string
  onSearchChange: (value: string) => void
  searchPlaceholder: string
  primaryFilters?: FilterOption[]
  activePrimary?: string | null
  onPrimaryChange?: (value: string | null) => void
  secondaryFilters?: FilterOption[]
  activeSecondary?: string | null
  onSecondaryChange?: (value: string | null) => void
  children: ReactNode
}) {
  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold text-slate-100">{title}</h1>
        <div className="flex items-center gap-3">
          {typeof count === "number" && <span className="text-xs text-slate-500">{count} 个</span>}
          {action}
        </div>
      </header>
      <div className="mb-5 space-y-4">
        <div className="relative max-w-2xl">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
          <input
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-lg border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
          />
        </div>
        {primaryFilters && onPrimaryChange && (
          <FilterChips options={primaryFilters} activeValue={activePrimary ?? null} onChange={onPrimaryChange} />
        )}
        {secondaryFilters && onSecondaryChange && secondaryFilters.length > 0 && (
          <FilterChips options={secondaryFilters} activeValue={activeSecondary ?? null} onChange={onSecondaryChange} compact />
        )}
      </div>
      {children}
    </div>
  )
}

export function FilterChips({
  options,
  activeValue,
  onChange,
  compact,
}: {
  options: FilterOption[]
  activeValue: string | null
  onChange: (value: string | null) => void
  compact?: boolean
}) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {options.map((option) => {
        const active = option.value === "__all" ? activeValue === null : option.value === activeValue
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value === "__all" ? null : option.value)}
            className={[
              compact ? "text-xs" : "text-sm",
              "transition",
              active
                ? "rounded-full bg-white/15 px-4 py-1.5 text-slate-100"
                : "text-slate-400 hover:text-slate-200",
            ].join(" ")}
          >
            {option.label}{active && typeof option.count === "number" ? ` ${option.count}` : ""}
          </button>
        )
      })}
    </div>
  )
}

export function ResourceGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>
}

export function ResourceCard({
  title,
  identifier,
  description,
  badges,
  selected,
  onClick,
  actions,
}: {
  title: ReactNode
  identifier?: ReactNode
  description?: ReactNode
  badges?: ReactNode
  selected?: boolean
  onClick?: () => void
  actions?: ReactNode
}) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-slate-100">{title}</div>
          {identifier && <div className="mt-1 truncate font-mono text-xs text-slate-500">{identifier}</div>}
        </div>
        {actions && <div className="shrink-0">{actions}</div>}
      </div>
      {description && <div className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-400">{description}</div>}
      {badges && <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">{badges}</div>}
    </>
  )

  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") onClick()
        }}
        className={[
          "w-full cursor-pointer rounded-lg border p-4 text-left transition",
          selected
            ? "border-blue-500/50 bg-blue-500/10"
            : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]",
        ].join(" ")}
      >
        {content}
      </div>
    )
  }

  return <div className="rounded-lg border border-white/10 bg-white/[0.03] p-4">{content}</div>
}

export function StatusText({ isLoading, error, empty }: { isLoading: boolean; error: unknown; empty: boolean }) {
  if (isLoading) return <div className="text-sm text-slate-500">加载中…</div>
  if (error) return <div className="text-sm text-red-400">加载失败</div>
  if (empty) return <div className="rounded-lg border border-dashed border-white/10 p-5 text-sm text-slate-500">没有匹配的资源</div>
  return null
}

export function AdaptiveResourceLayout({
  list,
  detail,
}: {
  list: ReactNode
  detail: ReactNode
}) {
  return (
    <div className="flex h-full bg-[#101112]">
      <aside className="h-full w-44 shrink-0 overflow-auto border-r border-white/10 bg-[#101112] px-2 py-4">
        {list}
      </aside>
      <section className="min-w-0 flex-1 overflow-auto">{detail}</section>
    </div>
  )
}

export function CompactResourceList<TItem>({
  title,
  items,
  selectedKey,
  onSelect,
  getKey,
  getTitle,
  getSubtitle,
  onBack,
}: {
  title: string
  items: TItem[]
  selectedKey: string
  onSelect: (item: TItem) => void
  getKey: (item: TItem) => string
  getTitle: (item: TItem) => ReactNode
  getSubtitle?: (item: TItem) => ReactNode
  onBack: () => void
}) {
  return (
    <div>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300">
        <ArrowLeft size={13} />
        返回平铺列表
      </button>
      <div className="mb-3 px-1 text-xs font-medium text-slate-500">{title}</div>
      <div className="space-y-1.5">
        {items.map((item) => {
          const key = getKey(item)
          const selected = key === selectedKey
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(item)}
              className={[
                "w-full rounded-lg border px-3 py-2 text-left transition",
                selected
                  ? "border-blue-500/40 bg-blue-500/10"
                  : "border-transparent bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.05]",
              ].join(" ")}
            >
              <div className="truncate text-xs font-medium text-slate-200">{getTitle(item)}</div>
              {getSubtitle && <div className="mt-0.5 truncate font-mono text-[11px] text-slate-600">{getSubtitle(item)}</div>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function DetailLayout({
  backLabel,
  title,
  identifier,
  actions,
  children,
  onBack,
  hideBackButton,
}: {
  backLabel: string
  title: ReactNode
  identifier?: ReactNode
  actions?: ReactNode
  children: ReactNode
  onBack: () => void
  hideBackButton?: boolean
}) {
  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      {!hideBackButton && (
        <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300">
          <ArrowLeft size={13} />
          {backLabel}
        </button>
      )}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold text-slate-100">{title}</h1>
          {identifier && <div className="mt-1 font-mono text-xs text-slate-500">{identifier}</div>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

export function countBy<TItem>(items: TItem[], getValue: (item: TItem) => string) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const value = getValue(item) || "default"
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

export function filterOptionsFromCounts(counts: Map<string, number>, allCount: number) {
  return [
    { value: "__all", label: "全部", count: allCount },
    ...[...counts.entries()]
      .sort(([a], [b]) => {
        if (a === "default") return 1
        if (b === "default") return -1
        return a.localeCompare(b)
      })
      .map(([value, count]) => ({ value, label: value, count })),
  ]
}

export function matchesQuery(values: Array<unknown>, query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  return values.some((value) => String(value ?? "").toLowerCase().includes(normalized))
}

