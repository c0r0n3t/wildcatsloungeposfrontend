import { BACKEND_BASE } from "./posApi";

const connections = new Map();
const CLOSE_DELAY_MS = 1000;

export function subscribeToServerEvents(path, eventName, handler) {
  const url = `${BACKEND_BASE}${path}`;
  let connection = connections.get(url);

  if (!connection) {
    connection = {
      source: new EventSource(url),
      listeners: 0,
      closeTimer: null,
    };
    connections.set(url, connection);
  }

  if (connection.closeTimer) {
    clearTimeout(connection.closeTimer);
    connection.closeTimer = null;
  }

  connection.listeners += 1;
  connection.source.addEventListener(eventName, handler);

  let active = true;
  return () => {
    if (!active) return;
    active = false;

    connection.source.removeEventListener(eventName, handler);
    connection.listeners -= 1;

    if (connection.listeners === 0) {
      connection.closeTimer = setTimeout(() => {
        if (connection.listeners === 0) {
          connection.source.close();
          if (connections.get(url) === connection) {
            connections.delete(url);
          }
        }
      }, CLOSE_DELAY_MS);
    }
  };
}
