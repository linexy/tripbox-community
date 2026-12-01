type CacheEntry<TResult> = {
  expiresAt: number;
  /** 是否缓存了成功结果（value 本身可能合法地为 undefined，不能用 value !== undefined 判断） */
  hasValue?: boolean;
  value?: TResult;
  error?: Error;
  promise?: Promise<TResult>;
};

interface CachedRequestOptions<TArgs extends unknown[], TResult> {
  getKey: (...args: TArgs) => string;
  execute: (...args: TArgs) => Promise<TResult>;
  ttlMs: number;
  failureTtlMs?: number;
  maxConcurrency?: number;
}

export function createCachedRequest<TArgs extends unknown[], TResult>({
  getKey,
  execute,
  ttlMs,
  failureTtlMs = 30_000,
  maxConcurrency = Infinity,
}: CachedRequestOptions<TArgs, TResult>) {
  const cache = new Map<string, CacheEntry<TResult>>();
  let activeCount = 0;
  const queue: Array<() => void> = [];

  const schedule = (task: () => Promise<TResult>) => new Promise<TResult>((resolve, reject) => {
    const run = () => {
      activeCount += 1;

      task()
        .then(resolve, reject)
        .finally(() => {
          activeCount -= 1;
          const next = queue.shift();
          if (next) next();
        });
    };

    if (activeCount < maxConcurrency) {
      run();
      return;
    }

    queue.push(run);
  });

  return (...args: TArgs): Promise<TResult> => {
    const key = getKey(...args);
    const now = Date.now();

    // 清理已过期的条目，避免长期占用内存
    for (const [entryKey, entry] of cache) {
      if (entry.expiresAt <= now && !entry.promise) {
        cache.delete(entryKey);
      }
    }

    const cached = cache.get(key);

    if (cached && cached.expiresAt > now) {
      if (cached.promise) return cached.promise;
      if (cached.error) return Promise.reject(cached.error);
      if (cached.hasValue) return Promise.resolve(cached.value as TResult);
    }

    const promise = schedule(() => execute(...args))
      .then((value) => {
        cache.set(key, {
          value,
          hasValue: true,
          expiresAt: Date.now() + ttlMs,
        });
        return value;
      })
      .catch((error: unknown) => {
        const normalizedError = error instanceof Error ? error : new Error(String(error));
        cache.set(key, {
          error: normalizedError,
          expiresAt: Date.now() + failureTtlMs,
        });
        throw normalizedError;
      });

    cache.set(key, {
      promise,
      expiresAt: now + Math.max(ttlMs, failureTtlMs),
    });

    return promise;
  };
}
