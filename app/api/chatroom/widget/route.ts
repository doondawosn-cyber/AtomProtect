// app/api/chatroom/widget/route.ts
// Serves the client-side Chatroom & Developer Direct Messages Widget.
// Automatically loaded after successful authentication for every script.

import { NextRequest, NextResponse } from "next/server";
import { requestBaseUrl } from "@/lib/ip";
import { getCustomizedChatroomWidget } from "@/lib/chatroom-widget-source";

export async function GET(req: NextRequest) {
  const baseUrl = requestBaseUrl(req);

  const customizedSrc = getCustomizedChatroomWidget(baseUrl);

  return new NextResponse(customizedSrc, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
