const http=require('http'),fs=require('fs'),path=require('path');
const page=fs.readFileSync(path.join(__dirname,'index.html'));
const files={'/og.png':['image/png'],'/robots.txt':['text/plain; charset=utf-8'],'/sitemap.xml':['application/xml'],'/llms.txt':['text/plain; charset=utf-8']};
for(const k in files)files[k].push(fs.readFileSync(path.join(__dirname,k.slice(1))));
http.createServer((q,s)=>{
  const u=(q.url||'/').split('?')[0];
  if(q.method!=='GET'&&q.method!=='HEAD'){s.writeHead(405);return s.end()}
  if(u==='/health'){s.writeHead(200,{'content-type':'text/plain'});return s.end('ok')}
  if(u==='/'||u==='/index.html'){s.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});return s.end(q.method==='HEAD'?undefined:page)}
  if(files[u]){s.writeHead(200,{'content-type':files[u][0],'cache-control':'public, max-age=3600'});return s.end(q.method==='HEAD'?undefined:files[u][1])}
  s.writeHead(404);s.end('not found');
}).listen(process.env.PORT||3000,()=>console.log('light-capsule up'));
