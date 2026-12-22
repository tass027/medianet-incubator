require('dotenv').config();
const http    = require('http');
const app     = require('./app');
const connectDB = require('./config/database');
const jwt     = require('jsonwebtoken');
const { Server } = require('socket.io');
const User    = require('./models/User');
const notificationService = require('./services/notificationService');

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  // ── 1. Créer le serveur HTTP à partir d'Express ─────────────────────────
  const server = http.createServer(app);

  // ── 2. Attacher Socket.IO au serveur HTTP ────────────────────────────────
  const io = new Server(server, {
    cors: {
      origin:      process.env.CLIENT_URL || 'http://localhost:3000',
      credentials: true,
      methods:     ['GET', 'POST'],
    },
    // Reconnexion automatique côté client activée par défaut
    pingTimeout:  60000,
    pingInterval: 25000,
  });

  // ── 3. Injecter io dans notificationService ──────────────────────────────
  notificationService.setIo(io);

  // ── 4. Gestion des connexions Socket.IO ──────────────────────────────────
  // L'identité vient du token signé, jamais d'un identifiant envoyé par le client
  io.use(async (socket, next) => {
    try {
      const secret  = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
      const decoded = jwt.verify(socket.handshake.auth?.token, secret);
      const user    = await User.findById(decoded.id || decoded._id || decoded.userId || decoded.sub)
        .select('role isActive')
        .lean();
      if (!user || user.isActive === false) return next(new Error('Non autorisé'));
      socket.data.userId = user._id.toString();
      socket.data.role   = user.role;
      return next();
    } catch {
      return next(new Error('Non autorisé'));
    }
  });

  io.on('connection', (socket) => {
    const { userId, role } = socket.data;

    // Chaque user rejoint sa room personnelle (userId) + la room de son rôle
    socket.join(userId);
    if (role) socket.join(`role:${role}`); // ex: 'role:admin', 'role:mentor'

    console.log(`🔌 [Socket] ${role || 'user'} connecté — room: ${userId}`);

    socket.on('disconnect', (reason) => {
      console.log(`🔌 [Socket] ${userId} déconnecté — ${reason}`);
    });

    // Optionnel : le client peut demander ses notifs non-lues via socket
    socket.on('notifications:fetch', async () => {
      try {
        const Notification = require('./models/Notification');
        const notifs = await Notification.find({ recipientId: userId, read: false })
          .sort({ createdAt: -1 })
          .limit(20)
          .lean();
        socket.emit('notifications:list', notifs);
      } catch (err) {
        console.error('[Socket] notifications:fetch error:', err.message);
      }
    });
  });

  // ── 5. Exposer io sur app pour usage dans les controllers ────────────────
  // Permet : req.app.get('io').to(roomId).emit(...)
  app.set('io', io);

  // ── 6. Démarrer le serveur ───────────────────────────────────────────────
  server.listen(PORT, () => {
    console.log(`✅ Serveur démarré sur http://localhost:${PORT}`);
    console.log(`📦 MongoDB connecté`);
    console.log(`🔌 Socket.IO actif`);
    console.log(`🌍 Environnement : ${process.env.NODE_ENV}`);
  });

  // Timeouts pour requêtes LLM/Ollama
  server.setTimeout(15 * 60 * 1000);
  server.keepAliveTimeout = 65 * 1000;

  console.log('⏱  Timeouts configurés : 15 min pour requêtes LLM');

}).catch((err) => {
  console.error('❌ Impossible de démarrer :', err.message);
  process.exit(1);
});