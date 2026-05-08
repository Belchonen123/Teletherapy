"use client";

import { usePathname } from "next/navigation";

import { SiteChatbot } from "@/components/site-chatbot";

const chatEnabledPaths = new Set(["/", "/account"]);

export function SiteChatbotGate() {
  const pathname = usePathname();

  if (!chatEnabledPaths.has(pathname)) {
    return null;
  }

  return <SiteChatbot />;
}
