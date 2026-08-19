"use client";

import { motion, useReducedMotion } from "motion/react";
import { Building2 } from "lucide-react";
import { CreateOrgForm } from "@/components/orgs/create-org-form";

/** Standard high-craft cubic-bezier ease curve */
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function NewOrgCard() {
  const reducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
      className="relative w-full max-w-120 select-none"
    >
      {/* Elevated Theme-Adaptive Card Chassis */}
      <div className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-8 sm:p-10 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(0,0,0,0.03)] backdrop-blur-2xl transition-[border-color,background-color,box-shadow] duration-300 hover:border-zinc-300 dark:border-white/9 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.95),0_0_1px_1px_rgba(255,255,255,0.06)] dark:hover:border-white/15">
        {/* Specular Hairline Top Highlight */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-blue-500/25 to-transparent dark:via-blue-400/30" />

        {/* Ambient Top Glow */}
        <div className="pointer-events-none absolute -top-12 left-1/2 size-36 -translate-x-1/2 rounded-full bg-blue-500/[0.07] blur-2xl dark:bg-blue-500/10" />

        {/* Centered Geometric Badge Header (No Logos) */}
        <div className="flex justify-center">
          <motion.div
            initial={reducedMotion ? false : { scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
            className="flex size-14 items-center justify-center rounded-2xl border border-zinc-200/80 bg-linear-to-b from-white to-zinc-100 text-blue-600 shadow-[0_4px_12px_-2px_rgba(0,0,0,0.06),inset_0_1px_1px_0_rgba(255,255,255,1)] ring-1 ring-black/5 dark:border-white/12 dark:from-[#161926] dark:to-[#0e1019] dark:text-blue-400 dark:shadow-[0_8px_20px_-4px_rgba(0,0,0,0.6),inset_0_1px_1px_0_rgba(255,255,255,0.12)] dark:ring-white/5"
          >
            <Building2 className="size-7 drop-shadow-[0_2px_8px_rgba(77,133,255,0.45)]" />
          </motion.div>
        </div>

        {/* Title & Context Header */}
        <div className="mt-6 text-center">
          <motion.h1
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.05, ease: EASE_OUT_EXPO }}
            className="font-sans text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
          >
            Create your organization
          </motion.h1>
          <motion.p
            initial={reducedMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1, ease: EASE_OUT_EXPO }}
            className="mt-2 font-sans text-sm text-zinc-500 dark:text-zinc-400"
          >
            Set up an organization workspace to manage autonomous developer agents, repositories,
            and team members.
          </motion.p>
        </div>

        {/* Form Section */}
        <div className="mt-8">
          <CreateOrgForm />
        </div>
      </div>

      {/* Quiet Helper Footnote */}
      <p className="mt-6 text-center font-sans text-xs text-zinc-500 dark:text-zinc-400">
        Need to join an existing organization instead? Ask an organization owner for an invite link.
      </p>
    </motion.div>
  );
}
