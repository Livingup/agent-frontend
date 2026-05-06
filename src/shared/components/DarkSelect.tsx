import { useState } from "react"

export type DarkSelectOption = {
  value: string
  label: string
}

export function DarkSelect({
  value,
  options,
  onChange,
  placeholder = "未选择",
  className = "",
  containerClassName = "",
  mono = false,
  disabled = false,
  invalid = false,
}: {
  value: string
  options: DarkSelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  containerClassName?: string
  mono?: boolean
  disabled?: boolean
  invalid?: boolean
}) {
  const [open, setOpen] = useState(false)
  const displayOptions = options.some((option) => option.value === value) ? options : value ? [{ value, label: value }, ...options] : options
  const selectedLabel = displayOptions.find((option) => option.value === value)?.label ?? ""
  const hasValue = Boolean(value)

  return (
    <div
      className={["relative", containerClassName].join(" ")}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget as Node | null
        if (!nextTarget || !event.currentTarget.contains(nextTarget)) setOpen(false)
      }}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className={[
          "flex w-full items-center justify-between gap-2 rounded-lg border bg-white/[0.04] px-3 py-2 text-left text-sm outline-none transition",
          mono ? "font-mono" : "",
          invalid ? "border-red-400/70 focus:border-red-400" : "border-white/10 focus:border-white/25",
          disabled ? "cursor-not-allowed text-slate-600 opacity-70" : hasValue ? "text-slate-100 hover:border-white/20" : "text-slate-500 hover:border-white/20",
          className,
        ].join(" ")}
        aria-expanded={open}
        aria-invalid={invalid || undefined}
      >
        <span className="min-w-0 truncate">{selectedLabel || placeholder}</span>
        <span className="shrink-0 text-slate-500">⌄</span>
      </button>
      {open && !disabled && (
        <div className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-white/10 bg-[#141719] p-1 shadow-lg shadow-black/30">
          {displayOptions.map((option) => {
            const selected = option.value === value
            return (
              <button
                key={option.value || "__empty"}
                type="button"
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
                className={[
                  "block w-full truncate rounded px-2.5 py-2 text-left text-sm transition",
                  mono ? "font-mono" : "",
                  selected ? "bg-white/[0.08] text-slate-100" : "text-slate-300 hover:bg-white/[0.06] hover:text-slate-100",
                  option.value ? "" : "text-slate-500",
                ].join(" ")}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
