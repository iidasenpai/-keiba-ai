import {listRescueEntries,readRescueEntry} from './rescueStorage';

// 起動ゲートは廃止し、開いたらそのままアプリを起動する。
// 保存データの救出は通常起動の邪魔をしないよう、URLに ?rescue=1 を付けた場合と
// アプリ本体の読み込みに失敗した場合にだけ表示する（起動で落ちる場合の保険）。
function showRescueScreen(message:string){
  const root=document.getElementById('root')!;
  root.replaceChildren();
  const main=document.createElement('main');
  main.style.cssText='max-width:36rem;margin:12vh auto;padding:24px;font-family:system-ui,sans-serif;color:#17212b;line-height:1.8';
  const title=document.createElement('h1');
  title.style.fontSize='24px';title.textContent='地方競馬AI';
  const heading=document.createElement('h2');
  heading.style.cssText='font-size:18px;margin-top:32px';heading.textContent='保存データの救出';
  const note=document.createElement('p');
  note.textContent='全レースを展開せず、保存されているデータをそのまま書き出せます。元のデータは変更しません。';
  const rescue=document.createElement('button');
  rescue.style.cssText='padding:12px 16px;font-size:16px';rescue.textContent='保存データの救出';
  const files=document.createElement('div');
  const status=document.createElement('p');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  status.textContent=message;
  const back=document.createElement('p');
  const backLink=document.createElement('a');
  backLink.href=location.pathname;backLink.textContent='アプリに戻る';
  back.append(backLink);
  main.append(title,heading,note,rescue,files,status,back);
  root.append(main);
  rescue.onclick=async()=>{
    rescue.disabled=true;files.replaceChildren();
    status.textContent='保存項目を確認しています。全レースの展開・集計は行いません。';
    try {
      const entries=await listRescueEntries();
      const guide=document.createElement('p');
      guide.textContent='以下を1つずつ保存してください。救出ファイルは通常の一括読込用ではありません。保存したファイルをChatGPTに渡して復旧に使います。';
      files.append(guide);
      for(const entry of entries){
        const button=document.createElement('button');
        button.style.cssText='display:block;max-width:100%;overflow-wrap:anywhere;margin:12px 0;padding:12px;font-size:14px';
        button.textContent=`${entry.key}（${entry.source}）を保存`;
        button.onclick=async()=>{
          button.disabled=true;status.textContent=`${entry.key}を読み出しています。`;
          try {
            const blob=await readRescueEntry(entry);
            const url=URL.createObjectURL(blob), a=document.createElement('a');
            a.href=url;a.download=`nar-rescue-${entry.source}-${entry.key}.json`;
            document.body.append(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),60000);
            status.textContent='ダウンロードを開始しました。iPhoneの保存先でファイルを確認し、残りも1つずつ保存してください。';
          }catch(error){status.textContent=error instanceof Error?error.message:'書き出しに失敗しました。';}
          finally{button.disabled=false;}
        };
        files.append(button);
      }
      status.textContent=entries.length?`${entries.length}件の保存項目があります。元データへの書き込みは行っていません。`:'このブラウザには保存データがありません。通常タブで開いてください。';
    }catch(error){status.textContent=error instanceof Error?error.message:'保存領域の確認に失敗しました。';}
    finally{rescue.disabled=false;}
  };
}

if(new URLSearchParams(location.search).has('rescue')){
  showRescueScreen('');
}else{
  import('./main').catch(error=>{
    showRescueScreen(`起動できませんでした。保存データの救出を試してください。${error instanceof Error?error.message:''}`);
  });
}
