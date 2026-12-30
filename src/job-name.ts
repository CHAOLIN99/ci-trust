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
 * Whether GitHub may show the job `listed` as `name`. It adds the matrix values, `test (3.12)`, and the job of a called
 * workflow, `test / unit`. It lists a skipped job once without them, and with expressions not filled in.
 */
export function standsFor(listed: string, name: string, mayHaveMatrix = true, mayCallWorkflow = true): boolean {
  const own = mayHaveMatrix ? [listed, `${listed} (\${{}})`] : [listed];
  const called = mayCallWorkflow ? own.map((template) => `${template} / \${{}}`) : [];
  return [...own, ...called].some((template) => fits(template, name));
}
