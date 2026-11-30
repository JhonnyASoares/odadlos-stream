const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve os arquivos estáticos da pasta public
app.use(express.static(path.join(__dirname, "public")));

io.on("connection", (socket) => {
  console.log(`Usuário conectado: ${socket.id}`);

  socket.on("set-nickname", (nickname) => {
    socket.data.nickname =
      typeof nickname === "string" ? nickname.trim() : "";
  });

  // Usuário entra em uma sala específica
  socket.on("join-room", (data) => {
    const roomId = typeof data === "string" ? data : data?.roomId;
    if (typeof roomId !== "string" || !/^[A-Za-z0-9_]+$/.test(roomId)) {
      socket.emit("join-error", "O nome da sala só pode conter letras, números e _.");
      return;
    }

    if (typeof data === "object" && typeof data?.nickname === "string") {
      socket.data.nickname = data.nickname.trim();
    }
    const existingUsers = [...(io.sockets.adapter.rooms.get(roomId) || [])].map(
      (socketId) => ({
        socketId,
        nickname: io.sockets.sockets.get(socketId)?.data.nickname || "",
      }),
    );

    socket.emit("room-users", existingUsers);
    socket.join(roomId);
    console.log(`Usuário ${socket.id} entrou na sala: ${roomId}`);

    // Avisa os outros na sala que alguém chegou
    socket.to(roomId).emit("user-joined", socket.id);
    socket.to(roomId).emit("user-name", {
      socketId: socket.id,
      nickname: socket.data.nickname,
    });

    // Atualiza a contagem para todos na sala
    updateRoomCount(io, roomId);
  });

  // Repassa a oferta WebRTC (SDP)
  socket.on("offer", ({ to, offer }) => {
    io.to(to).emit("offer", { from: socket.id, offer });
  });

  // Repassa a resposta WebRTC (SDP)
  socket.on("answer", ({ to, answer }) => {
    io.to(to).emit("answer", { from: socket.id, answer });
  });

  // Repassa os ICE Candidates (caminhos de rede P2P)
  socket.on("ice-candidate", ({ to, candidate }) => {
    io.to(to).emit("ice-candidate", { from: socket.id, candidate });
  });

  // Quando alguém para de compartilhar a tela
  socket.on("stop-sharing", () => {
    // Encontra em qual sala o usuário está e avisa os outros
    for (const room of socket.rooms) {
      if (room !== socket.id) {
        socket.to(room).emit("stop-sharing", socket.id);
      }
    }
  });

  socket.on("disconnect", () => {
    console.log(`Usuário desconectado: ${socket.id}`);
    io.emit("user-disconnected", socket.id);
    for (const room of socket.rooms) {
      if (room !== socket.id) {
        updateRoomCount(io, room);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});

// Função para contar quantos usuários estão na sala
function updateRoomCount(io, room) {
  const roomClients = io.sockets.adapter.rooms.get(room);
  const count = roomClients ? roomClients.size : 0;
  io.to(room).emit("room-count", count);
}
