// Aggregate the seven-day journey rows into a fixed tree for the selected cohort.
window.journeyTree = function journeyTree(data, category = '', month = '') {
  const outcomeKeys = new Map([
    ['original', 'boughtViewed'], ['other', 'boughtOther'], ['none', 'noPurchase']
  ]);
  function node(id, stage, label, children = []) {
    return {
      id, stage, label, count: 0, pctOfRoot: 0, pctOfParent: 0, children,
      outcomes: { boughtViewed: 0, boughtOther: 0, noPurchase: 0 }
    };
  }

  function cartBranch(id, label) {
    return node(id, 2, label, [
      node(id + '__again', 3, 'Carted again'),
      node(id + '__noMore', 3, 'No further cart')
    ]);
  }
  const root = node('view', 1, 'First product view', [
    cartBranch('sameCart', 'Carted viewed item'),
    cartBranch('otherCart', 'Carted another item'),
    { ...node('noCart', 2, 'No preceding cart'), isPassthrough: true }
  ]);
  const carts = new Map(root.children.map(branch => [branch.id, branch]));
  const leaves = new Map(root.children.flatMap(branch =>
    branch.children.map(leaf => [leaf.id, leaf])
  ));

  for (const row of data.rows) {
    const { cart, again, outcome, n } = row;
    if (n === 0) continue;
    if (!Number.isSafeInteger(n) || n < 0) {
      throw new Error('Invalid journey count: ' + JSON.stringify(row));
    }
    const branch = carts.get(cart);
    const leaf = cart === 'noCart' && again === 'bypass'
      ? branch : leaves.get(cart + '__' + again);
    if (!branch || !leaf || !outcomeKeys.has(outcome)) {
      throw new Error('Unexpected journey path: ' + JSON.stringify(row));
    }
    if ((category && row.category !== category) || (month && row.month !== month)) continue;
    if (!Number.isSafeInteger(root.count + n)) throw new RangeError('Journey total exceeds safe integer range');

    const path = branch === leaf ? [root, branch] : [root, branch, leaf];
    for (const step of path) {
      step.count += n;
      step.outcomes[outcomeKeys.get(outcome)] += n;
    }
  }

  function setFractions(step, parentTotal) {
    step.pctOfRoot = root.count ? step.count / root.count : 0;
    step.pctOfParent = parentTotal ? step.count / parentTotal : 0;
    for (const child of step.children) setFractions(child, step.count);
  }
  setFractions(root, root.count);
  return { filters: { category: category || 'All categories', month: month || 'All months' }, root };
};
