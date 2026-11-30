"use client";

import { useEffect } from "react";
import { cachePlan } from "@/lib/native";

export function CachePlan({ id, title, summary }: { id: string; title: string; summary: string }) {
  useEffect(() => {
    cachePlan(id, { id, title, summary, savedAt: new Date().toISOString() }).catch(() => undefined);
  }, [id, title, summary]);
  return null;
}
