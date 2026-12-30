// Follows one of the server's streams (lib/live.js) and connects again when it drops.

const RETRY_MS = 1000;

export function live(path, onMessage, onDrop = () => {}) {
  const socket = new WebSocket(`ws://${location.host}${path}`);
  socket.onmessage = (e) => onMessage(JSON.parse(e.data));
  socket.onclose = () => {
    onDrop();
    setTimeout(() => live(path, onMessage, onDrop), RETRY_MS);
  };
}
