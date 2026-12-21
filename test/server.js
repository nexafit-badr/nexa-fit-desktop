const http = require('http');
let stamp = 'v1';
let mode = 'idle';
const events = [];
const page = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>Nexa Fit admin</title></head><body>
<h1>لوحة الإدارة (اختبار)</h1>
<form onsubmit="return false"><input id="name" placeholder="اسم العضو"><input id="phone" placeholder="الموبايل"><button>حفظ</button></form>
<div style="height:1200px"></div>
<script>
const log=n=>fetch('/event?n='+n+'&t='+Date.now()).catch(()=>{});
log('loaded');
new MutationObserver(()=>{if(document.getElementById('nexa-build-note'))log('note-shown')}).observe(document.body,{childList:true,subtree:true});
setInterval(async()=>{try{const m=await (await fetch('/mode')).json();
 if(m.mode==='type'&&!window.__didType){window.__didType=1;const el=document.getElementById('name');el.value='عميل جديد';el.dispatchEvent(new Event('input',{bubbles:true}));log('typed');}
 if(m.mode==='clear'&&!window.__didClear){window.__didClear=1;const el=document.getElementById('name');el.value='';el.dispatchEvent(new Event('input',{bubbles:true}));log('form-cleared');}
}catch(e){}},700);
</script></body></html>`;
http.createServer((req,res)=>{
  const u = new URL(req.url, 'http://127.0.0.1:8765');
  if (u.pathname === '/build.json') { res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({v:stamp})); }
  if (u.pathname === '/admin') { events.push({at:Date.now(), n:'page-load', q:u.search}); res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return res.end(page); }
  if (u.pathname === '/set') { stamp = u.searchParams.get('v'); events.push({at:Date.now(), n:'set-stamp', v:stamp}); return res.end('ok'); }
  if (u.pathname === '/mode/set') { mode = u.searchParams.get('m'); events.push({at:Date.now(), n:'set-mode', v:mode}); return res.end('ok'); }
  if (u.pathname === '/mode') { res.writeHead(200,{'content-type':'application/json'}); return res.end(JSON.stringify({mode})); }
  if (u.pathname === '/event') { events.push({at:Date.now(), n:u.searchParams.get('n')}); return res.end('ok'); }
  if (u.pathname === '/log') { res.writeHead(200,{'content-type':'application/json'}); return res.end(JSON.stringify(events,null,1)); }
  res.writeHead(404); res.end('no');
}).listen(8765,'127.0.0.1',()=>console.log('server up'));
