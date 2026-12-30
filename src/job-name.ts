// A quoted part may hold `}}`, as in `${{ '}}' }}`.
const EXPRESSION = /\$\{\{(?:'[^']*'|[^'])*?\}\}/;

/** Whether `name` can come from `template`, where an expression stands for any text. */
export function fits(template: string, name: string): boolean {
  const [first = '', ...rest] = template.split(EXPRESSION);
  const last = rest.pop();
  if (last === undefined) return name === first;
  if (!name.startsWith(first)) return false;
  let end = first.length;
  for (const text of rest) {
    const found = name.indexOf(text, end);
    if (found < 0) return false;
    end = found + text.length;
  }
  return name.endsWith(last) && name.length - last.length >= end;
}

/**
 * Whether the skipped job `listed` can stand for the job `name`. GitHub lists a skipped matrix or called workflow
 * once, without what it adds when they run, `test (3.12)` and `test / unit`, and with expressions not filled in.
 */
export function standsFor(listed: string, name: string): boolean {
  return [listed, `${listed} (\${{}})`, `${listed} / \${{}}`, `${listed} (\${{}}) / \${{}}`].some((template) => fits(template, name));
}
