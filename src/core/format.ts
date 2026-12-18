export function fmtRss(kb: number): string {
  const mb = kb / 1024;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)}G`;
  if (mb >= 100) return `${mb.toFixed(0)}M`;
  if (mb >= 10) return `${mb.toFixed(1)}M`;
  return `${Math.max(0, kb).toFixed(0)}K`;
}

export function fmtPct(value: number): string {
  return `${value.toFixed(1)}%`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function ago(ms: number): string {
  if (ms < 900) return "just now";
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}
