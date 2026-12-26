// Stand-in for https.request, shared by the shop tests: a shop page is { status, body, headers, timeout }.
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

/** https.request that answers from `pageOf(url)`. @param {(url: URL) => any} pageOf the page of an address @returns {(...args: any[]) => any} */
export const requestStub = (pageOf) => (url, _options, onResponse) => {
  const request = Object.assign(new EventEmitter(), {
    end: () => setImmediate(() => {
      const page = pageOf(url) || { status: 404 };
      if (page.timeout) return request.emit('timeout');
      return onResponse(Object.assign(Readable.from([Buffer.from(page.body || '')]), { statusCode: page.status || 200, headers: page.headers || {} }));
    }),
    /** @param {Error} e reported like a real request */
    destroy: (e) => { request.emit('error', e); },
  });
  return request;
};
