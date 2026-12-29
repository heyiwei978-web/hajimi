// 一条 SSE 消息可能跨多个网络包、UTF-8 字符或 data 行。
async function* events(body,signal) {
  const decoded=body.pipeThrough(new TextDecoderStream('utf-8',{fatal:true}),{signal});
  let tail='',data=[],skipLF=false,size=0;
  for await (const chunk of decoded) {
    size+=chunk.length;
    if (size>2*1024*1024) throw new Error();
    const text=skipLF && chunk.startsWith('\n') ? chunk.slice(1) : chunk;
    skipLF=chunk.endsWith('\r');
    const lines=(tail+text).split(/\r\n|[\n\r]/);
    tail=lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /,''));
      if (line==='' && data.length) {
        yield data.join('\n');
        data=[];
      }
    }
  }
}

// 只在顶层 items 中的一个对象完整闭合时尝试解析。遇到引号或转义字符时
// 不计括号层级。临时补齐数组和外层对象后仍然走与最终结果相同的校验。
export async function readBookStream(body,signal,verify,onItem) {
  let text='',depth=0,quoted=false,escaped=false,stopped=false;
  const emitted=[];
  for await (const data of events(body,signal)) {
    if (data.trim()==='[DONE]') {
      if (!stopped) throw new Error();
      const result=verify(JSON.parse(text));
      if (JSON.stringify(result.items)!==JSON.stringify(emitted)) throw new Error();
      return result;
    }
    const message=JSON.parse(data);
    if (message.error || !Array.isArray(message.choices)) throw new Error();
    if (!message.choices.length) continue;
    const choice=message.choices[0];
    if (stopped || (choice.finish_reason!=null && choice.finish_reason!=='stop')) throw new Error();
    stopped=choice.finish_reason==='stop';
    const delta=choice.delta?.content ?? '';
    if (typeof delta!=='string' || text.length+delta.length>65536) throw new Error();
    const start=text.length;
    text+=delta;
    for (let i=start;i<text.length;i++) {
      const c=text[i];
      if (escaped) { escaped=false; continue; }
      if (quoted && c==='\\') { escaped=true; continue; }
      if (c==='"') { quoted=!quoted; continue; }
      if (quoted) continue;
      if (c==='{' || c==='[') depth++;
      if (c==='}' || c===']') depth--;
      if (c==='}' && depth===2) {
        const partial=verify(JSON.parse(text.slice(0,i+1)+']}'));
        for (const item of partial.items.slice(emitted.length)) {
          emitted.push(item);
          await onItem(item);
        }
      }
    }
  }
  // HTTP 流结束不代表生成结束，缺少协议结束帧时拒绝采用半截回答。
  throw new Error();
}
