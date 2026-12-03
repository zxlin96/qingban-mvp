export function estimateTokens(text) {
  const nonAscii = (text.match(/[^\x00-\x7F]/g) || []).length;
  return Math.ceil((text.length - nonAscii) / 3 + nonAscii * 1.5);
}

export function fitText(text, budget) {
  if (budget <= 0) return '';
  if (estimateTokens(text) <= budget) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (estimateTokens(text.slice(0, middle)) <= budget) low = middle;
    else high = middle - 1;
  }
  return text.slice(0, low).replace(/[\uD800-\uDBFF]$/, '');
}

export function historyBudget() {
  const configured = Number(window.QINGBAN_SETTINGS?.onDemandTokenBudget ?? 2000);
  return Number.isFinite(configured) ? Math.max(0, Math.floor(configured)) : 2000;
}

export function budgetHistory(files, indexLines, budget) {
  const pieces = [];
  const sources = [];
  const remaining = () => budget - estimateTokens(pieces.join('\n\n'));
  const add = text => {
    if (estimateTokens([...pieces, text].join('\n\n')) > budget) return false;
    pieces.push(text);
    return true;
  };
  const omitted = [];
  const pageHint = '\n（片段。可用 read_file 继续查看。）';
  const perFile = Math.floor(Math.max(0, budget - 80) / Math.max(1, Math.min(files.length, 5)));
  for (const file of files) {
    const header = '### ' + file.path + '\n';
    const cost = Math.min(perFile, remaining() - 66);
    if (cost <= estimateTokens(header) + estimateTokens(pageHint)) {
      omitted.push(file.path);
      continue;
    }
    const full = header + file.content;
    const excerpt = estimateTokens(full) <= cost
      ? full : header + fitText(file.content, cost - estimateTokens(header + pageHint)) + pageHint;
    if (add(excerpt)) {
      sources.push({
        path: file.path, excerpt: Boolean(file.excerpt || excerpt !== full),
        ...(file.experience && { experience: true }),
      });
    }
    else omitted.push(file.path);
  }
  for (const line of indexLines) {
    if (add(line)) sources.push({ path: line.split(' — ')[0].slice(2), index: true });
  }
  if (omitted.length > 0) {
    const notice = '另有 ' + omitted.length + ' 个相关文件，可用 read_file / search_files 查阅。';
    if (add(notice)) {
      for (const path of omitted) {
        if (!add('- ' + path)) break;
        sources.push({ path, index: true });
      }
    }
  }
  const text = pieces.join('\n\n');
  return { text, sources, estimatedTokens: estimateTokens(text), budget, omittedCount: omitted.length };
}
