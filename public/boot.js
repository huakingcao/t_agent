// Keep recovery controls outside the feature module graph.
(() => {
  const showError=()=>{
    const label=document.querySelector('#connection-label');if(label)label.textContent='工作台加载失败';
    const content=document.querySelector('#content');if(!content)return;
    content.replaceChildren();const card=document.createElement('div');card.className='card';
    const title=document.createElement('h2');title.textContent='工作台未能启动';
    const text=document.createElement('p');text.textContent='请刷新重试。若仍失败，请更新 Android System WebView 或使用 Chrome 打开此工作台。';
    const retry=document.createElement('button');retry.className='primary';retry.textContent='重新加载';retry.onclick=()=>location.reload();card.append(title,text,retry);content.append(card);
    const button=document.querySelector('#connection-button');if(button)button.onclick=()=>location.reload();
  };
  import('./app.js').catch(showError);
})();
