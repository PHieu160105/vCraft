const transient = new Set([502, 503, 504]);
const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const timer = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', abort); resolve(); }
  function abort() { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(signal.reason); }
  signal?.addEventListener('abort', abort, { once: true });
});

export async function fetchApi(url, options = {}, {
  timeoutMs = 90000, retryDelayMs = 500, fetcher = globalThis.fetch,
} = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const retries = ['GET', 'HEAD'].includes(method) ? 2 : 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    options.signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    try {
      const response = await fetcher(url, { ...options, signal });
      if (!transient.has(response.status) || attempt === retries) return response;
      await response.body?.cancel();
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (attempt === retries)
        throw new Error('Chưa kết nối được máy chủ. Vui lòng thử lại sau.');
    }
    await wait(retryDelayMs * (attempt + 1), options.signal);
  }
}
