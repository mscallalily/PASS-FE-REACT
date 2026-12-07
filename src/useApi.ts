import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';

/** Loads a GET endpoint; `reload` fetches it again (after a change). */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this page.');
    }
  }, [path]);

  useEffect(() => { reload(); }, [reload]);

  return { data, error, reload };
}
