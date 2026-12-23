/**
 * Join SQL boolean terms with `OR` as a balanced binary tree instead of a flat left-deep chain.
 *
 * GreptimeDB v1.3 lowered the maximum expression depth to 128. A left-associative `a OR b OR ...`
 * chain of ~123 terms exceeds that once wrapped in outer `AND` / `EXISTS` predicates and fails with
 * "Expression depth exceeds the maximum supported depth of 128". Balancing the tree keeps the OR
 * nesting at ceil(log2(n)) regardless of list length. Terms themselves are passed through verbatim
 * (wrap any multi-operator term in parens before passing it in).
 */
export const joinBalancedOr = (parts: readonly string[]): string => {
  let level = [...parts];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(
        i + 1 < level.length ? `(${level[i]} OR ${level[i + 1]})` : level[i],
      );
    }
    level = next;
  }
  return level[0] ?? "";
};
