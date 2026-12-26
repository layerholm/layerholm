// Declaration for the type check of public/sw.js (tsconfig.sw.json): types only, never delivered.
// lib.webworker knows self only as a general WorkerGlobalScope. But sw.js always runs as a service worker
// (navigator.serviceWorker.register in offline.js), and self is a ServiceWorkerGlobalScope there. Instead of adding
// casts to sw.js, WorkerGlobalScope is extended here by the service worker parts that are used.
interface WorkerGlobalScope {
  readonly clients: Clients;
  skipWaiting(): Promise<void>;
}
interface WorkerGlobalScopeEventMap {
  install: ExtendableEvent;
  activate: ExtendableEvent;
  message: ExtendableMessageEvent;
  fetch: FetchEvent;
}
