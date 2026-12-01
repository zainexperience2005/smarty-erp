"use client";

import { motion } from "framer-motion";

/** Full-screen boot splash: the Smarty ERP logo blinking in the centre (CLAUDE.md §1: keep it). */
export function Splash({ label = "Loading Smarty ERP" }: { label?: string }) {
  return (
    <motion.div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-[26px] bg-[radial-gradient(circle_at_50%_42%,#1d1a36_0,#0f0e1e_58%)]"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
      aria-busy="true"
      aria-label={label}
      role="status"
    >
      <motion.div
        className="size-[140px] overflow-hidden rounded-[32px]"
        initial={{ scale: 0.86, opacity: 0 }}
        animate={{
          scale: [0.96, 1.02, 0.96],
          opacity: [1, 0.35, 1],
          boxShadow: ["0 0 0 1px #ffffff10, 0 20px 60px #6366f130", "0 0 0 1px #ffffff18, 0 30px 110px #6366f188", "0 0 0 1px #ffffff10, 0 20px 60px #6366f130"],
        }}
        transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/smarty-mark-512.png" alt="Smarty ERP" width={140} height={140} className="block size-full object-cover" />
      </motion.div>
      <div className="relative h-[3px] w-40 overflow-hidden rounded-[3px] bg-white/[0.08]">
        <motion.span
          className="absolute inset-y-0 left-0 w-2/5 rounded-[3px] bg-[linear-gradient(90deg,transparent,#818cf8,transparent)]"
          animate={{ x: ["-100%", "250%"] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>
      <small className="text-[11px] tracking-[2.4px] text-[#a9a4bd] uppercase">{label}</small>
    </motion.div>
  );
}
