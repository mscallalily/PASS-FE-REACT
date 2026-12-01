const allowed = (query: URLSearchParams, key: string, values: string[], fallback = '') => {
  const value = query.get(key); return value !== null && values.includes(value) ? value : fallback;
};
export function accessDashboardFilters(search: string) {
  const query = new URLSearchParams(search);
  return {
    method: query.get('method') === 'all' ? '' : allowed(query, 'method', ['rfid', 'qr', 'manual', ''], 'rfid'),
    direction: allowed(query, 'direction', ['in', 'out']),
    result: allowed(query, 'result', ['granted', 'denied']),
    date: allowed(query, 'date', ['today']),
  };
}
export function transactionDashboardFilters(search: string) {
  const query = new URLSearchParams(search);
  return { status: allowed(query, 'status', ['active', 'completed']), category: allowed(query, 'category', ['student', 'faculty', 'employee', 'visitor']) };
}
