"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown } from "lucide-react";

const EASE = [0.23, 1, 0.32, 1] as const;

const OPEN_TRANSITION = {
  type: "spring",
  stiffness: 500,
  damping: 38,
  mass: 0.6,
} as const;

const SLIDE_TRANSITION = {
  type: "spring",
  stiffness: 700,
  damping: 46,
  mass: 0.5,
} as const;

const CHECK_TRANSITION = {
  type: "spring",
  stiffness: 520,
  damping: 34,
  mass: 0.45,
} as const;

const NONE = { duration: 0 } as const;

const ROW_HEIGHT = 36;

export type DropdownItem = {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
};

export interface DropdownProps {
  items: DropdownItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function Dropdown({
  items,
  value,
  defaultValue,
  onChange,
  placeholder = "Select an option",
  disabled = false,
  className = "",
}: DropdownProps) {
  const reduced = useReducedMotion();

  const uid = useId();
  const listId = `${uid}-list`;

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const viaKeyboard = useRef(false);

  const [open, setOpen] = useState(false);
  const [internalValue, setInternalValue] = useState<string | null>(defaultValue ?? null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const selectedValue = value !== undefined ? value : internalValue;

  const selectedIndex = items.findIndex((item) => item.value === selectedValue);

  const selectedItem = selectedIndex >= 0 ? items[selectedIndex] : undefined;

  /**
   * Find the next enabled item.
   */
  const step = useCallback(
    (from: number, direction: 1 | -1) => {
      if (!items.length) return -1;

      let index = from;

      for (let i = 0; i < items.length; i++) {
        index = (index + direction + items.length) % items.length;

        if (!items[index]?.disabled) {
          return index;
        }
      }

      return from;
    },
    [items]
  );

  /**
   * First / last enabled item.
   */
  const edge = useCallback(
    (direction: 1 | -1) => {
      return step(direction === 1 ? -1 : items.length, direction);
    },
    [items.length, step]
  );

  /**
   * Open dropdown.
   */
  const openMenu = useCallback(
    (index?: number) => {
      if (disabled || !items.length) return;

      const selectedIsUsable = selectedIndex >= 0 && !items[selectedIndex]?.disabled;

      viaKeyboard.current = true;

      setActiveIndex(index ?? (selectedIsUsable ? selectedIndex : edge(1)));

      setOpen(true);
    },
    [disabled, items, selectedIndex, edge]
  );

  /**
   * Close dropdown.
   */
  const closeMenu = useCallback((restoreFocus = true) => {
    setOpen(false);
    setActiveIndex(-1);

    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  /**
   * Select item.
   */
  const selectItem = useCallback(
    (index: number) => {
      const item = items[index];

      if (!item || item.disabled) return;

      if (value === undefined) {
        setInternalValue(item.value);
      }

      onChange?.(item.value);
      closeMenu();
    },
    [items, value, onChange, closeMenu]
  );

  /**
   * Open / close on outside click.
   */
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        closeMenu(false);
      }
    };

    const handleWindowBlur = () => {
      closeMenu(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);

    window.addEventListener("blur", handleWindowBlur);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);

      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [open, closeMenu]);

  /**
   * Focus list when opened.
   */
  useEffect(() => {
    if (open) {
      listRef.current?.focus();
    }
  }, [open]);

  /**
   * Keep keyboard-selected item visible.
   */
  useEffect(() => {
    if (!open || activeIndex < 0 || !viaKeyboard.current) {
      return;
    }

    viaKeyboard.current = false;

    itemRefs.current[activeIndex]?.scrollIntoView({
      block: "nearest",
    });
  }, [open, activeIndex]);

  /**
   * Keyboard navigation.
   */
  const handleListKeyDown = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();

      const direction = event.key === "ArrowDown" ? 1 : -1;

      viaKeyboard.current = true;

      setActiveIndex((current) => step(current, direction));

      return;
    }

    if (event.key === "Home") {
      event.preventDefault();

      viaKeyboard.current = true;
      setActiveIndex(edge(1));

      return;
    }

    if (event.key === "End") {
      event.preventDefault();

      viaKeyboard.current = true;
      setActiveIndex(edge(-1));

      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();

      if (activeIndex >= 0) {
        selectItem(activeIndex);
      }

      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();

      return;
    }

    if (event.key === "Tab") {
      closeMenu(false);
    }
  };

  const openAnimation = reduced ? NONE : OPEN_TRANSITION;

  const slideAnimation = reduced ? NONE : SLIDE_TRANSITION;

  return (
    <div ref={rootRef} className={`relative inline-block w-full ${className}`}>
      {/* Trigger */}
      <motion.button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (open) {
            closeMenu();
          } else {
            openMenu();
          }
        }}
        animate={{
          borderBottomLeftRadius: open ? 10 : 12,
          borderBottomRightRadius: open ? 10 : 12,
        }}
        transition={
          reduced
            ? NONE
            : {
                duration: 0.2,
                ease: EASE,
              }
        }
        className="
          relative z-10
          flex h-10 w-full
          items-center justify-between
          gap-2
          rounded-xl
          border border-border
          bg-background
          px-3
          text-sm
          font-medium
          text-foreground
          outline-none
          transition-colors
          hover:border-foreground/20
          focus-visible:ring-2
          focus-visible:ring-foreground/15
          disabled:pointer-events-none
          disabled:opacity-50
        "
      >
        <span className="truncate">{selectedItem?.label ?? placeholder}</span>

        <motion.span
          aria-hidden
          animate={{
            rotate: open ? 180 : 0,
          }}
          transition={
            reduced
              ? NONE
              : {
                  type: "spring",
                  stiffness: 500,
                  damping: 30,
                }
          }
          className="shrink-0 text-muted-foreground"
        >
          <ChevronDown className="size-4" />
        </motion.span>
      </motion.button>

      {/* Dropdown */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={
              reduced
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    y: -5,
                    scale: 0.98,
                  }
            }
            animate={{
              opacity: 1,
              y: 0,
              scale: 1,
            }}
            exit={
              reduced
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    y: -4,
                    scale: 0.98,
                  }
            }
            transition={{
              ...openAnimation,
              opacity: {
                duration: 0.14,
                ease: EASE,
              },
            }}
            style={{
              transformOrigin: "top center",
            }}
            className="
              absolute
              left-0
              right-0
              top-[calc(100%+6px)]
              z-50
              overflow-hidden
              rounded-xl
              border
              border-border
              bg-background
              p-1
              shadow-[0_12px_32px_-12px_rgba(0,0,0,0.22)]
            "
          >
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-activedescendant={activeIndex >= 0 ? `${uid}-item-${activeIndex}` : undefined}
              onKeyDown={handleListKeyDown}
              className="
                relative
                max-h-64
                overflow-y-auto
                outline-none
              "
            >
              {/* 
                THE IMPORTANT PART

                One shared highlight moves between items.
                It does NOT belong to individual items.
              */}
              <motion.div
                aria-hidden
                className="
                  pointer-events-none
                  absolute
                  left-0
                  right-0
                  top-0
                  h-9
                  rounded-lg
                  bg-muted
                "
                initial={false}
                animate={{
                  y: activeIndex >= 0 ? activeIndex * ROW_HEIGHT : 0,
                  opacity: activeIndex >= 0 ? 1 : 0,
                }}
                transition={{
                  ...slideAnimation,
                  opacity: {
                    duration: 0.1,
                    ease: EASE,
                  },
                }}
              />

              {items.map((item, index) => {
                const active = index === activeIndex && !item.disabled;

                const selected = index === selectedIndex;

                return (
                  <li
                    key={item.value}
                    id={`${uid}-item-${index}`}
                    ref={(element) => {
                      itemRefs.current[index] = element;
                    }}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={item.disabled || undefined}
                    onPointerMove={() => {
                      if (item.disabled) return;

                      /*
                       * Important:
                       * Mouse movement updates the same
                       * shared slider instead of creating
                       * a new animation for each item.
                       */
                      viaKeyboard.current = false;
                      setActiveIndex(index);
                    }}
                    onClick={() => selectItem(index)}
                    className={`
                      relative
                      flex
                      h-9
                      cursor-default
                      select-none
                      items-center
                      rounded-lg
                      px-2.5
                      text-sm
                      outline-none

                      ${
                        item.disabled
                          ? "text-muted-foreground/50"
                          : active
                            ? "text-foreground"
                            : "text-muted-foreground"
                      }
                    `}
                  >
                    <span className="relative flex min-w-0 flex-1 items-center gap-3">
                      <span className="truncate">{item.label}</span>

                      {item.hint && (
                        <span
                          className="
                            ml-auto
                            shrink-0
                            font-mono
                            text-[10px]
                            text-muted-foreground
                          "
                        >
                          {item.hint}
                        </span>
                      )}
                    </span>

                    {/* Selected indicator */}
                    <motion.span
                      aria-hidden
                      initial={false}
                      animate={{
                        opacity: selected ? 1 : 0,
                        scale: selected ? 1 : 0.7,
                      }}
                      transition={reduced ? NONE : CHECK_TRANSITION}
                      className="
                        relative
                        ml-2
                        flex
                        size-4
                        shrink-0
                        items-center
                        justify-center
                        text-foreground
                      "
                    >
                      <Check className="size-3.5" />
                    </motion.span>
                  </li>
                );
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
