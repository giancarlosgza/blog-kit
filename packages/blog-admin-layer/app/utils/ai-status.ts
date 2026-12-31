/** Next message to show from the running ones, continuing after the current one in the given order. */
export function getNextStatusLabel(current: string, running: string[], order: string[] = running): string {
  const start = order.indexOf(current) + 1
  return [
    ...order.slice(start),
    ...order.slice(0, start)
  ].find(label => running.includes(label))
  ?? running[0]
  ?? current
}
