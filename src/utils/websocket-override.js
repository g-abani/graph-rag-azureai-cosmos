import { WebSocket as WS } from 'ws';

// Override the global WebSocket with the ws library for Gremlin compatibility
// This fixes the "this._ws.on is not a function" error with newer Node.js versions
if (typeof globalThis.WebSocket === 'undefined' || !globalThis.WebSocket.prototype.on) {
  globalThis.WebSocket = WS;
}

export { WS as WebSocket };
