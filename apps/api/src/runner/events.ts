import { get, type RequestOptions } from "node:http";
import { createInterface } from "node:readline";

export function watchEventStream(options: RequestOptions, onConnect: () => void, onLine: (line: string) => void, onUnavailable?: () => void) {
  let stopped = false;
  let reconnectDelay = 1_000;
  let reconnect: NodeJS.Timeout | undefined;
  let connection: ReturnType<typeof get> | undefined;

  function connect() {
    const req = get(options, (res) => {
      clearTimeout(handshakeTimeout);
      if (res.statusCode !== 200) {
        req.destroy();
        return;
      }

      reconnectDelay = 1_000;
      const lines = createInterface({ input: res });
      lines.on("line", onLine);
      lines.on("error", () => req.destroy());
      onConnect();
    });
    connection = req;
    const handshakeTimeout = setTimeout(() => req.destroy(), 6_000).unref();
    req.on("error", (error: NodeJS.ErrnoException) => {
      req.destroy();
      if (!stopped && (error.code === "ENOENT" || error.code === "ECONNREFUSED")) onUnavailable?.();
    });
    req.once("close", () => {
      clearTimeout(handshakeTimeout);
      if (stopped) return;
      reconnect = setTimeout(connect, reconnectDelay).unref();
      reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
    });
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(reconnect);
    connection?.destroy();
  };
}
