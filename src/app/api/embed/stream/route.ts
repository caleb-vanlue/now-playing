import type { EmbedStreamMessage } from "../../../../../types/media";
import { sessionHub } from "../../../../../utils/sessionHub";
import { describeClient, monitor } from "../../../../../utils/monitor";
import { corsHeaders, recentForEmbed, toEmbedSessions } from "../../../../../utils/embed";

// Keeps idle connections from being dropped by proxies
const HEARTBEAT_MS = 20_000;
// How long a browser waits before reconnecting after the stream drops
const RECONNECT_MS = 5_000;

/**
 * Public, media-only Server-Sent Events feed for embedding a small live card
 * on another site (allowed by EMBED_ORIGINS). Shares the session hub with the
 * dashboard, so embeds add no load on the media servers.
 */
export async function GET(request: Request) {
  const cors = corsHeaders(request);
  if (!cors) return new Response("Not found", { status: 404 });

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // Stream already closed; the abort handler finishes cleanup
        }
      };

      send(`retry: ${RECONNECT_MS}\n\n`);
      // Recent history is fetched when idle, so a newer hub message can
      // overtake an older one; only the latest is sent
      let latest = 0;
      const unsubscribe = sessionHub.subscribe(async (message) => {
        const seq = ++latest;
        const sessions = toEmbedSessions(message.sessions);
        const recent = sessions.length > 0 ? [] : await recentForEmbed();
        if (seq !== latest) return;
        const payload: EmbedStreamMessage = { sessions, recent };
        send(`data: ${JSON.stringify(payload)}\n\n`);
      });
      const untrack = monitor.trackStream(describeClient(request), "embed");
      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);

      cleanup = () => {
        cleanup = () => {};
        latest = -1;
        clearInterval(heartbeat);
        unsubscribe();
        untrack();
      };

      request.signal.addEventListener(
        "abort",
        () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // Already closed
          }
        },
        { once: true }
      );
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      ...cors,
      "Content-Type": "text/event-stream; charset=utf-8",
      // no-transform stops compression from buffering events
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Disables response buffering in nginx-style reverse proxies
      "X-Accel-Buffering": "no",
    },
  });
}
