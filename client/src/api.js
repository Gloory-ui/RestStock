export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || 'Не удалось выполнить запрос');
    error.status = response.status;
    error.details = payload.details;
    throw error;
  }
  return payload;
}

export function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('ru-RU').format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function formatQuantity(value, unit = '') {
  const number = Number(value || 0);
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(number)}${unit ? ` ${unit}` : ''}`;
}

