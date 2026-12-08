import 'fake-indexeddb/auto';

if (typeof globalThis.CustomEvent === 'undefined') {
  class NodeCustomEvent<T = unknown> extends Event {
    readonly detail: T;
    constructor(type: string, params?: CustomEventInit<T>) {
      super(type, params);
      this.detail = (params?.detail ?? null) as T;
    }
  }
  (globalThis as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent =
    NodeCustomEvent as unknown as typeof CustomEvent;
}
