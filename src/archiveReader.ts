import {unpackArchiveRecord} from './archivePacking';
import {archiveCompressedBytes,shareArchiveEvidence} from './archiveMemory';
// Parse an archive array incrementally. Keep only one record's JSON text at a
// time, rather than a second, fully decompressed copy of the entire archive.
export class ArchiveArrayReader {
  constructor(private shared=false) {}
  private started=false;
  private ended=false;
  private quoted=false;
  private escaped=false;
  private depth=0;
  private fragments:string[]=[];
  private count=0;
  readonly rows:any[]=[];
  private value(last:boolean) {
    const text=this.fragments.join('').trim();
    this.fragments=[];
    if (!text) {
      if (last && this.count===0) return;
      throw new Error('保存レースのJSON配列が不正です');
    }
    this.rows.push(this.shared?unpackArchiveRecord(JSON.parse(text)):shareArchiveEvidence(JSON.parse(text)));
    this.count++;
  }
  feed(chunk:string) {
    // 起動高速化: 1文字ずつの走査をやめ、文字列内はindexOfで閉じ引用符まで跳ばし、
    // 文字列外は構造文字だけを正規表現で拾う。判定・エラー・分割位置は従来と同一。
    if(this.ended) {
      if(!/^\s*$/.test(chunk)) throw new Error('保存レース末尾に不正なデータがあります');
      return;
    }
    let start=0,i=0;
    if(!this.started) {
      const m=/\S/.exec(chunk);
      if(!m)return;
      if(chunk[m.index]!=='[') throw new Error('保存レース形式が不正です');
      this.started=true;start=i=m.index+1;
    }
    while(i<chunk.length) {
      if(this.quoted) {
        let j=i;
        if(this.escaped){j=i+1;this.escaped=false;}
        for(;;) {
          const q=chunk.indexOf('"',j);
          if(q===-1) {
            let bs=0;
            for(let k=chunk.length-1;k>=j&&chunk[k]==='\\';k--)bs++;
            this.escaped=bs%2===1;
            i=chunk.length;
            break;
          }
          let bs=0;
          for(let k=q-1;k>=j&&chunk[k]==='\\';k--)bs++;
          if(bs%2===1){j=q+1;continue;}
          this.quoted=false;i=q+1;break;
        }
        continue;
      }
      const c=chunk[i];
      if(c==='"'){this.quoted=true;i++;continue;}
      if(c==='{'||c==='['){this.depth++;i++;continue;}
      if(c===']'&&this.depth===0) {
        this.fragments.push(chunk.slice(start,i));this.value(true);
        this.ended=true;start=chunk.length;
        if(!/^\s*$/.test(chunk.slice(i+1))) throw new Error('保存レース末尾に不正なデータがあります');
        i=chunk.length;break;
      }
      if(c==='}'||c===']') {
        if(this.depth===0)throw new Error('保存レースの括弧が不正です');
        this.depth--;i++;continue;
      }
      if(c===','&&this.depth===0) {
        this.fragments.push(chunk.slice(start,i));this.value(false);start=i+1;
      }
      i++;
    }
    if(start<chunk.length)this.fragments.push(chunk.slice(start));
  }
  finish() {
    if(!this.started||!this.ended||this.quoted||this.depth)throw new Error('保存レースのJSONが途中で切れています');
    return this.rows;
  }
}

// Yield between chunks so the app screen can paint and stay responsive while
// the archive expands in the background. Time-sliced (not byte-sliced) so a
// fast device is not slowed by needless timers and a slow one never blocks
// for long. This does not change record order or contents.
const yieldToBrowser=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
export async function decodeArchiveStream(text:string):Promise<any[]> {
  const shared=text.trimStart().startsWith('{')&&/"encoding"\s*:\s*"nar-gzip-shared-v2"/.test(text.slice(0,256)+text.slice(-256));
  const parser=new ArchiveArrayReader(shared);
  let lastYield=performance.now();
  const maybeYield=async()=>{
    if(performance.now()-lastYield>=12){await yieldToBrowser();lastYield=performance.now();}
  };
  if(text.trimStart().startsWith('[')) {
    for(let i=0;i<text.length;i+=262144){parser.feed(text.slice(i,i+262144));await maybeYield();}
    return parser.finish();
  }
  if(typeof DecompressionStream==='undefined')throw new Error('保存形式を読み込めません。この端末のブラウザを更新してください');
  const reader=archiveCompressedBytes(text).pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder=new TextDecoder();
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      const decoded=decoder.decode(value,{stream:true});
      for(let i=0;i<decoded.length;i+=262144){parser.feed(decoded.slice(i,i+262144));await maybeYield();}
    }
    parser.feed(decoder.decode());
    return parser.finish();
  } finally {reader.releaseLock();}
}
