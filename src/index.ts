import { createServer } from "./server.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
const mode = process.env.CLEARBUY_MODE === "live" ? "live" : "fixture";

const app = createServer({ mode, liveEnabled: mode === "live" });

app.listen({ port, host }).then(
  (address) => {
    process.stdout.write(
      JSON.stringify({ event: "server_started", address, mode }) + "\n"
    );
  },
  (err) => {
    process.stderr.write(`Failed to start ClearBuy: ${err instanceof Error ? err.message : "unknown error"}\n`);
    process.exit(1);
  }
);
