import { requireGitHubSession, unauthorizedResponse, getRepositoryStatuses } from "@/lib/github";

const encoder = new TextEncoder();

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toMessage(event: string, payload: unknown) {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

export async function GET(request: Request) {
  const session = await requireGitHubSession(request);

  if (!session) {
    return unauthorizedResponse();
  }

  let interval: ReturnType<typeof setInterval> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const close = (controller?: ReadableStreamDefaultController<Uint8Array>) => {
    if (closed) {
      return;
    }

    closed = true;

    if (interval) {
      clearInterval(interval);
    }

    if (heartbeat) {
      clearInterval(heartbeat);
    }

    if (controller) {
      controller.close();
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      const pushSnapshot = async () => {
        if (closed) {
          return;
        }

        try {
          const repos = (new URL(request.url).searchParams.get("repos") ?? "")
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);
          const items = repos.length > 0 ? await getRepositoryStatuses(session.accessToken, repos) : [];

          controller.enqueue(
            toMessage("snapshot", {
              repos,
              items,
              sentAt: new Date().toISOString(),
            }),
          );
        } catch (error) {
          controller.enqueue(
            toMessage("error", {
              message: error instanceof Error ? error.message : "Unable to stream workflow data.",
            }),
          );
        }
      };

      await pushSnapshot();

      interval = setInterval(() => {
        void pushSnapshot();
      }, 8000);

      heartbeat = setInterval(() => {
        if (!closed) {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        }
      }, 15000);

      request.signal.addEventListener("abort", () => close(controller));
    },
    cancel() {
      close();
      return undefined;
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream",
    },
  });
}
