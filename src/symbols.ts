// ponytail: regex + brace/indent matching, not a parser. Misses `end`-delimited languages (ruby, lua) and
// exotic declarations; swap for tree-sitter if that matters.
const DECL = /\b(function|class|def|fn|func|fun|const|let|var|interface|type|enum|struct|trait|impl|sub|module|object)\b/;

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function declares(line: string, name: string): boolean {
  const n = escape(name);
  if (!new RegExp('(^|[^\\w.$])' + n + '(?![\\w$])').test(line)) return false;
  if (new RegExp('\\b(' + DECL.source.slice(3, -3) + ')\\s+(\\*\\s*)?(\\w+\\s+)?' + n + '(?![\\w$])').test(line)) return true;
  // method: [modifiers] name(args) [: type] {
  return new RegExp('^\\s*(?:(?:public|private|protected|static|async|get|set|override|abstract)\\s+)*' + n + '\\s*(<[^>]*>)?\\s*\\([^)]*\\)\\s*(:[^{]+)?\\{\\s*$').test(line);
}

function braceEnd(lines: string[], start: number): number {
  let depth = 0;
  let started = false;
  let quote = '';
  let block = false;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      const c = line[j];
      const next = line[j + 1];
      if (block) { if (c === '*' && next === '/') { block = false; j++; } continue; }
      if (quote) { if (c === '\\') j++; else if (c === quote) quote = ''; continue; }
      if (c === '/' && next === '/') break;
      if (c === '/' && next === '*') { block = true; j++; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
      if (c === '{') { depth++; started = true; }
      else if (c === '}') { depth--; if (started && depth === 0) return i; }
      else if (c === ';' && !started && depth === 0) return i;
    }
    if (quote && quote !== '`') quote = '';
    if (!started && i > start && line.trim() === '') return i - 1;
  }
  return started ? lines.length - 1 : start;
}

function indentEnd(lines: string[], start: number): number {
  const indent = (s: string): number => s.length - s.trimStart().length;
  const base = indent(lines[start]);
  let end = start;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') continue;
    if (indent(lines[i]) <= base) break;
    end = i;
  }
  return end;
}

// 1-based inclusive [start, end] line ranges of every declaration of `name`
export function findSymbolRanges(lines: string[], filePath: string, name: string): [number, number][] {
  const python = /\.pyi?$/.test(filePath);
  const ranges: [number, number][] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!declares(lines[i], name)) continue;
    const end = python ? indentEnd(lines, i) : braceEnd(lines, i);
    ranges.push([i + 1, end + 1]);
    i = end;
  }
  return ranges;
}
