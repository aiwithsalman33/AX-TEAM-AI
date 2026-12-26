import { createServer } from "node:net";

/** A minimal mail server that keeps what it receives. */
export async function startSmtp(port = 0) {
  const messages: string[] = [];
  const server = createServer((socket) => {
    let data = false;
    let buffer = "";
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      if (data) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        // Undo quoted-printable line breaks so that links are whole.
        messages.push(buffer.slice(0, end).replaceAll("=\r\n", "").replaceAll("=3D", "="));
        buffer = buffer.slice(end + 5);
        data = false;
        socket.write("250 ok\r\n");
      }
      for (let i = buffer.indexOf("\r\n"); i >= 0 && !data; i = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, i).toUpperCase();
        buffer = buffer.slice(i + 2);
        if (line === "DATA") data = true;
        socket.write(line === "DATA" ? "354 go\r\n" : line === "QUIT" ? "221 bye\r\n" : "250 ok\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address();
  return { messages, port: typeof address === "object" ? address!.port : port, close: () => server.close() };
}
