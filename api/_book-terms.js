// 只在检索时扩展字形。索引、引用及上下文始终保留原识别用字。
export const CONFUSIONS = ['髌皖', '桡挠', '腓排', '胫径', '髋髖'];
export const SHARDS = 128;
export const PACK = 192;
export const SCHEMA = 1;

export function shard(term) {
  let n = 0;
  for (const c of term) n = (Math.imul(31, n) + c.codePointAt(0)) >>> 0;
  return ((n ^ (n >>> 8)) >>> 0) % SHARDS;
}

export function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/適應/g, '适应')
    .replace(/(适应|禁忌)[症证征]/g, '$1证').replace(/手术指[征证]/g, '手术适应证')
    .replace(/(garden|sanders|neer|pipkin|type)\s*[-:]?\s*([ivx]+|[1-9])(?=[^a-z]|$)/g, '$1 $2')
    .replace(/(\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '$1');
}

export function terms(text) {
  const result = new Set();
  for (const [word] of normalize(text).matchAll(/\p{Script=Han}+|[a-z]+[0-9]*|[0-9]+(?:\.[0-9]+)?/gu)) {
    if (/^\p{Script=Han}/u.test(word)) {
      const chars = Array.from(word);
      for (let i = 1; i < chars.length; i++) result.add(chars[i - 1] + chars[i]);
    } else if (word.length < 48) result.add(word);
  }
  return result;
}

export function variants(term) {
  let values = [term];
  for (const pair of CONFUSIONS) {
    const [a,b] = pair;
    if (term.includes(a) || term.includes(b)) {
      values = values.flatMap(v => [v, v.includes(a) ? v.replaceAll(a,b) : v.replaceAll(b,a)]);
    }
  }
  return [...new Set(values)];
}
