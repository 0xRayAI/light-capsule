const http=require('http'),fs=require('fs'),path=require('path');
const page=fs.readFileSync(path.join(__dirname,'index.html'));
http.createServer((q,s)=>{
  const u=(q.url||'/').split('?')[0];
  if(q.method!=='GET'&&q.method!=='HEAD'){s.writeHead(405);return s.end()}
  if(u==='/health'){s.writeHead(200,{'content-type':'text/plain'});return s.end('ok')}
  if(u==='/'||u==='/index.html'){s.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});return s.end(q.method==='HEAD'?undefined:page)}
  s.writeHead(404);s.end('not found');
}).listen(process.env.PORT||3000,()=>console.log('light-capsule up'));
