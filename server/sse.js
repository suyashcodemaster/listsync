const HEARTBEAT_MS = 25_000;
const clients = new Map();

function removeClient(slug, res) {
  const group = clients.get(slug);
  if (!group) return;

  group.delete(res);
  if (group.size === 0) {
    clients.delete(slug);
  }
}

function safeWrite(slug, res, chunk) {
  if (res.writableEnded || res.destroyed) {
    removeClient(slug, res);
    return false;
  }

  try {
    res.write(chunk);
    return true;
  } catch {
    removeClient(slug, res);
    return false;
  }
}

const heartbeatTimer = setInterval(() => {
  for (const [slug, group] of clients) {
    for (const res of Array.from(group)) {
      safeWrite(slug, res, ': ping\n\n');
    }
  }
}, HEARTBEAT_MS);
heartbeatTimer.unref();

export function subscribe(slug, req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  try {
    res.write(': connected\n\n');
  } catch {
    return;
  }

  let group = clients.get(slug);
  if (!group) {
    group = new Set();
    clients.set(slug, group);
  }
  group.add(res);

  const onClose = () => removeClient(slug, res);
  req.on('close', onClose);
  res.on('close', onClose);
  res.on('error', onClose);
}

export function broadcast(slug, payload) {
  const group = clients.get(slug);
  if (!group || group.size === 0) return;

  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(group)) {
    safeWrite(slug, res, frame);
  }
}
