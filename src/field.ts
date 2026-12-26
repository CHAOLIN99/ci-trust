export function field(node: unknown, name: string): unknown {
  return node instanceof Object && Object.hasOwn(node, name) ? (node as Record<string, unknown>)[name] : undefined;
}
