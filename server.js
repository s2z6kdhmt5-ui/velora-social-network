const http = require("http");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT) || 8080;
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ status: "ok", service: "SocialSpace WebSocket" }));
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

const wss = new WebSocketServer({ server, maxPayload: 2048 });

wss.on("connection", (socket) => {
  console.log("Новый клиент подключился!");
  socket.on("message", (data) => {
    const message = data.toString();
    if (!message.trim() || message.length > 2000) return;
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) client.send(message);
    });
  });
  socket.on("close", () => console.log("Клиент отключился"));
  socket.on("error", (error) => console.error("Ошибка WebSocket:", error.message));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SocialSpace HTTP + WebSocket server listening on port ${PORT}`);
});

server.on("error", (error) => console.error("Ошибка сервера:", error));
