import { ArrowLeft, Search } from "lucide-react"
import { useState, type ReactNode } from "react"

type FilterOption = {
  value: string
  label: string
  count?: number
}

export function ResourceManagementLayout({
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
      <div className="mb-5 grid grid-cols-[minmax(18rem,26rem)_minmax(0,1fr)_auto] items-start gap-2.5">
        <div className="relative min-w-0">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
          <input
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
          />
        </div>
        <div className="min-w-0 pt-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {primaryFilters && onPrimaryChange && (
              <FilterChips options={primaryFilters} activeValue={activePrimary ?? null} onChange={onPrimaryChange} maxVisible={3} />
            )}
            {secondaryFilters && onSecondaryChange && secondaryFilters.length > 0 && (
              <FilterChips options={secondaryFilters} activeValue={activeSecondary ?? null} onChange={onSecondaryChange} compact maxVisible={4} />
            )}
          </div>
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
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
  maxVisible,
}: {
  options: FilterOption[]
  activeValue: string | null
  onChange: (value: string | null) => void
  compact?: boolean
  maxVisible?: number
}) {
  const [open, setOpen] = useState(false)
  const maxVisibleCount = maxVisible ?? (compact ? 7 : 5)
  const activeOption = options.find((option) => (option.value === "__all" ? activeValue === null : option.value === activeValue))
  const visibleOptions = uniqueFilterOptions([...options.slice(0, maxVisibleCount), ...(activeOption ? [activeOption] : [])])
  const visibleValues = new Set(visibleOptions.map((option) => option.value))
  const hiddenOptions = options.filter((option) => !visibleValues.has(option.value))

  return (
    <div className="relative flex min-w-0 shrink-0 items-center gap-1.5">
      {visibleOptions.map((option) => {
        const active = option.value === "__all" ? activeValue === null : option.value === activeValue
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              onChange(option.value === "__all" ? null : option.value)
              setOpen(false)
            }}
            title={option.label}
            className={[
              "inline-flex h-7 max-w-28 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs",
              "transition",
              active
                ? "bg-white/15 text-slate-100"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200",
            ].join(" ")}
          >
            <span className="min-w-0 truncate">{option.label}</span>
            {active && typeof option.count === "number" ? <span className="shrink-0">{option.count}</span> : null}
          </button>
        )
      })}
      {hiddenOptions.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-xs text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-300"
        >
          更多
        </button>
      )}
      {open && hiddenOptions.length > 0 && (
        <div className="absolute left-0 top-8 z-30 max-h-64 w-80 overflow-auto rounded-xl border border-white/10 bg-[#18191b] p-2 shadow-2xl shadow-black/40">
          <div className="flex flex-wrap items-center gap-1.5">
            {hiddenOptions.map((option) => {
              const active = option.value === "__all" ? activeValue === null : option.value === activeValue
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onChange(option.value === "__all" ? null : option.value)
                    setOpen(false)
                  }}
                  title={option.label}
                  className={[
                    "inline-flex h-7 max-w-[18rem] items-center gap-1 rounded-full px-2.5 text-xs transition",
                    active ? "bg-white/15 text-slate-100" : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200",
                  ].join(" ")}
                >
                  <span className="min-w-0 truncate">{option.label}</span>
                  {active && typeof option.count === "number" ? <span className="shrink-0">{option.count}</span> : null}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function uniqueFilterOptions(options: FilterOption[]) {
  const seen = new Set<string>()
  return options.filter((option) => {
    if (seen.has(option.value)) return false
    seen.add(option.value)
    return true
  })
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

