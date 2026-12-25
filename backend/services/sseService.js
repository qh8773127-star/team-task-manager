const connections = new Map();

const addConnection = (userId, sessionId, response) => {
  if (!connections.has(userId)) connections.set(userId, new Map());
  const sessions = connections.get(userId);
  if (!sessions.has(sessionId)) sessions.set(sessionId, new Set());
  sessions.get(sessionId).add(response);
};

const removeConnection = (userId, sessionId, response) => {
  const sessions = connections.get(userId);
  const sockets = sessions?.get(sessionId);
  if (!sockets) return;
  sockets.delete(response);
  if (sockets.size === 0) sessions.delete(sessionId);
  if (sessions.size === 0) connections.delete(userId);
};

const closeSession = (sessionId) => {
  for (const [userId, sessions] of connections) {
    const sockets = sessions.get(sessionId);
    if (!sockets) continue;
    for (const response of sockets) {
      try {
        response.end();
      } catch {}
    }
    sessions.delete(sessionId);
    if (sessions.size === 0) connections.delete(userId);
  }
};

const closeAll = () => {
  for (const sessions of connections.values()) {
    for (const sockets of sessions.values()) {
      for (const response of sockets) {
        try {
          response.end();
        } catch {}
      }
    }
  }
  connections.clear();
};

const publish = (userId, event, payload) => {
  const sessions = connections.get(userId);
  if (!sessions) return;
  const envelope = JSON.stringify({
    ...payload,
    timestamp: new Date().toISOString(),
  });
  for (const sockets of sessions.values()) {
    for (const response of sockets) {
      response.write(`id: ${Date.now()}\n`);
      response.write(`event: ${event}\n`);
      response.write(`data: ${envelope}\n\n`);
    }
  }
};

const closeUser = (userId) => {
  const sessions = connections.get(userId);
  if (!sessions) return;
  for (const sockets of sessions.values()) {
    for (const response of sockets) {
      try {
        response.end();
      } catch {}
    }
  }
  connections.delete(userId);
};

module.exports = { addConnection, removeConnection, closeSession, closeAll, closeUser, publish };
