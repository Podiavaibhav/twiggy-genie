import { EventEmitter } from "node:events";

export interface OrderStreamEvent {
  orderId: string;
  type: "created" | "status";
}

const bus = new EventEmitter();
bus.setMaxListeners(500);

export function publishOrderEvent(event: OrderStreamEvent): void {
  bus.emit(`order:${event.orderId}`, event);
}

export function subscribeOrderEvents(
  orderId: string,
  listener: (event: OrderStreamEvent) => void,
): () => void {
  const key = `order:${orderId}`;
  bus.on(key, listener);
  return () => {
    bus.off(key, listener);
  };
}
