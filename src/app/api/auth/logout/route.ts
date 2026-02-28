import { NextResponse } from "next/server";
import { LOCAL_GITHUB_SESSION_KEY } from "@/lib/local-client-storage";

export async function GET() {
  return new NextResponse(
    `<!doctype html>
    <html lang="en">
      <body>
        <script>
          window.localStorage.removeItem(${JSON.stringify(LOCAL_GITHUB_SESSION_KEY)});
          window.location.replace("/");
        </script>
      </body>
    </html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}
