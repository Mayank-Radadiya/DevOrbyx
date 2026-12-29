"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  createContext,
  type AriaAttributes,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

interface SelectContextValue {
  value?: string;
  label?: string;
  disabled: boolean;
  triggerId: string;
  listId: string;
  open: boolean;
  activeId?: string;
  show: (key?: string) => void;
  close: () => void;
  select: (value: string) => void;
  setLabel: (label: string | undefined) => void;
}

const SelectContext = createContext<SelectContextValue | null>(null);

function useSelectContext(component: string) {
  const ctx = useContext(SelectContext);
  if (!ctx) throw new Error(`${component} must be used within <Select>`);
  return ctx;
}

export interface SelectProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}

/** A select-only combobox with controlled or local selection and a separate active option. */
export function Select({
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  className,
  children,
}: SelectProps) {
  const triggerId = useId();
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [internal, setInternal] = useState(defaultValue);
  const current = value ?? internal;
  const [label, setLabel] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const open = expanded && !disabled;
  const [activeId, setActiveId] = useState<string>();
  const search = useRef({ text: "", time: 0 });

  const close = useCallback(() => {
    setExpanded(false);
    setActiveId(undefined);
    search.current.text = "";
  }, []);

  useEffect(() => {
    if (!expanded) return;
    if (disabled) return close();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [close, disabled, expanded]);

  function select(next: string) {
    if (disabled) return;
    if (value === undefined) setInternal(next);
    close();
    document.getElementById(triggerId)?.focus();
    onValueChange?.(next);
  }

  // DOM order includes grouped options and stays correct after filtering or reordering.
  function show(key?: string) {
    const options = Array.from(
      root.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not([disabled])') ?? []
    );
    const index = options.findIndex((option) =>
      open ? option.id === activeId : option.dataset.value === current
    );
    const last = options.length - 1;
    let next = Math.max(0, index);
    if (key?.length !== 1) search.current.text = "";
    if (key === "Home") next = 0;
    else if (key === "End") next = last;
    else if (key === "ArrowDown" && open) next = Math.min(last, index + 1);
    else if (key === "ArrowUp" && open) next = Math.max(0, index - 1);
    else if (key === "ArrowUp" && index < 0) next = last;
    else if (key?.length === 1 && key !== " ") {
      const now = Date.now();
      const prefix = now - search.current.time < 600 ? search.current.text : "";
      const text = prefix + key.toLowerCase();
      search.current = { text, time: now };
      const match = options.findIndex((option) =>
        option.textContent?.trim().toLowerCase().startsWith(text)
      );
      if (match < 0) return;
      next = match;
    }
    setActiveId(options[next]?.id);
    setExpanded(true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey)
      return;
    const { key } = event;
    if (key === "Escape" && open) {
      event.stopPropagation();
      close();
      document.getElementById(triggerId)?.focus();
    } else if (key === "Enter" || key === " ") {
      if (!open) show();
      else if (activeId) document.getElementById(activeId)?.click();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key) || key.length === 1) {
      show(key);
    } else return;
    event.preventDefault();
  }

  return (
    <SelectContext.Provider
      value={{
        value: current,
        label,
        setLabel,
        open,
        show,
        close,
        select,
        activeId,
        triggerId,
        listId,
        disabled,
      }}
    >
      <div
        ref={root}
        className={cn("relative", className)}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) close();
        }}
      >
        {children}
      </div>
    </SelectContext.Provider>
  );
}

export interface SelectTriggerProps extends AriaAttributes {
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}

/** Keeps DOM focus on the trigger while exposing the highlighted option to assistive technology. */
/** Opens the available field options. */
export function SelectTrigger({ className, children, ...props }: SelectTriggerProps) {
  const ctx = useSelectContext("SelectTrigger");
  return (
    <button
      {...props}
      type="button"
      role="combobox"
      id={ctx.triggerId}
      disabled={ctx.disabled}
      aria-haspopup="listbox"
      aria-expanded={ctx.open}
      aria-controls={ctx.listId}
      aria-activedescendant={ctx.open ? ctx.activeId : undefined}
      aria-labelledby={
        props["aria-labelledby"] ?? (props["aria-label"] ? undefined : ctx.triggerId + "-value")
      }
      onClick={(event) => {
        event.currentTarget.focus();
        if (ctx.open) ctx.close();
        else ctx.show();
      }}
      className={cn(
        "relative z-10 flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border-control bg-bg px-3 py-2 text-sm text-foreground outline-hidden",
        "hover:border-foreground aria-invalid:border-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:text-muted-foreground",
        className
      )}
    >
      <span id={ctx.triggerId + "-value"} className="truncate">
        {children}
      </span>
      <ChevronDown
        aria-hidden
        className={cn(
          "size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-menu)",
          ctx.open && "rotate-180"
        )}
      />
    </button>
  );
}

export interface SelectValueProps {
  placeholder?: string;
  className?: string;
}

/** Shows the selected item's label or the caller's placeholder. */
export function SelectValue({ placeholder, className }: SelectValueProps) {
  const { label } = useSelectContext("SelectValue");
  return (
    <span className={cn("truncate", !label && "text-muted-foreground", className)}>
      {label ?? placeholder ?? "Select"}
    </span>
  );
}

export interface SelectContentProps {
  className?: string;
  children: ReactNode;
}

/** Keeps option labels mounted while the closed popup is inert and hidden. */
/** Positions the options below the select trigger. */
export function SelectContent({ className, children }: SelectContentProps) {
  const { open, activeId, listId, triggerId } = useSelectContext("SelectContent");
  const list = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  useLayoutEffect(() => {
    const trigger = document.getElementById(triggerId);
    if (!open || !trigger || !list.current) return;
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    setAbove(below < list.current.offsetHeight + 16 && rect.top > below);
  }, [open, triggerId]);

  useLayoutEffect(() => {
    const popup = list.current;
    const option = activeId && document.getElementById(activeId);
    if (!open || !popup || !option) return;
    // Scroll only the list, never a surrounding dialog or the document.
    const bounds = popup.getBoundingClientRect();
    const item = option.getBoundingClientRect();
    if (item.top < bounds.top) popup.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) popup.scrollTop += item.bottom - bounds.bottom;
  }, [activeId, open, above]);

  return (
    <div
      ref={list}
      id={listId}
      role="listbox"
      aria-labelledby={triggerId}
      aria-hidden={!open}
      inert={!open}
      hidden={!open}
      className={cn(
        "absolute inset-x-0 z-20 max-h-64 overflow-y-auto rounded-xl border border-hairline bg-surface-raised p-1 text-popover-foreground shadow-[var(--shadow-float)] transition-opacity duration-(--duration-menu)",
        above ? "bottom-full mb-2" : "top-full mt-2",
        "starting:opacity-0 ease-(--ease-enter)",
        className
      )}
    >
      {children}
    </div>
  );
}

export interface SelectItemProps {
  value: string;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}

/** A selectable option that stays outside the document tab order. */
export function SelectItem({
  value,
  disabled = false,
  className,
  children,
  ...props
}: SelectItemProps) {
  const { value: current, activeId, select, setLabel } = useSelectContext("SelectItem");
  const id = useId();
  const selected = current === value;
  const label = typeof children === "string" ? children : value;
  useLayoutEffect(() => {
    if (!selected) return;
    setLabel(label);
    return () => setLabel(undefined);
  }, [selected, label, setLabel]);

  return (
    <button
      {...props}
      id={id}
      type="button"
      role="option"
      tabIndex={-1}
      data-value={value}
      aria-selected={selected}
      aria-disabled={disabled}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => select(value)}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-muted disabled:text-muted-foreground",
        selected && "font-medium",
        activeId === id && "bg-primary text-primary-foreground hover:bg-primary",
        className
      )}
    >
      {children}
      {selected && <Check aria-hidden className="size-4 shrink-0" />}
    </button>
  );
}
