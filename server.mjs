import {lanConfig} from './lan.mjs'
// Serve the compiled application. For remote access use a trusted TLS endpoint.
import {createServer} from 'node:http'
import {createServer as tlsServer} from 'node:https'
import {readFileSync,existsSync} from 'node:fs'
import {labelImage} from './ai.mjs'
import {configDir} from './settings.mjs'
import {readUsers} from './accounts.mjs'

const {VOXEL_ORIGIN,VOXEL_CERT,VOXEL_KEY,PORT}=process.env
const container=process.env.VOXEL_CONTAINER==='1'
if(container&&(!VOXEL_ORIGIN||VOXEL_CERT||VOXEL_KEY||process.argv.includes('--lan'))){
  throw Error('Container mode requires VOXEL_ORIGIN behind an HTTPS reverse proxy.')
}
const lan=process.argv.includes('--lan')?lanConfig():null
if(lan&&(VOXEL_CERT||VOXEL_KEY||VOXEL_ORIGIN||PORT))throw Error('Use LAN mode without server environment overrides.')
const url=VOXEL_ORIGIN?new URL(VOXEL_ORIGIN):null
if(url&&(url.protocol!=='https:'||url.origin!==VOXEL_ORIGIN))throw Error('Set VOXEL_ORIGIN to an exact HTTPS origin without a trailing slash.')
if(url&&!readUsers(configDir).length)throw Error(container?'Initialize the workspace with docker compose run --rm app node scripts/init-admin.mjs':'Create your first admin on localhost before enabling remote access.')
const tls=!!(VOXEL_CERT||VOXEL_KEY)
if(tls&&(!url||!VOXEL_CERT||!VOXEL_KEY))throw Error('Set VOXEL_ORIGIN, VOXEL_CERT and VOXEL_KEY together.')
const root=new URL('./dist/',import.meta.url)
if(!existsSync(new URL('index.html',root)))throw Error('Run npm run build first.')
const types={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',ico:'image/x-icon',woff2:'font/woff2'}
async function handler(req,res){
  if(req.url==='/healthz'&&req.method==='GET'){
    res.writeHead(200,{'Cache-Control':'no-store'})
    return res.end('ok')
  }
  if(container)req.voxelClient=req.headers['x-real-ip']
  let origin=url?.origin
  if(lan&&req.socket.encrypted){
    if(!lan.allowed.check(req.socket.remoteAddress)||!lan.hosts.includes(req.headers.host)){
      res.writeHead(403);return res.end()
    }
    origin='https://'+req.headers.host
  }
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
  try{
    if(req.url.startsWith('/api/')){
      req.url=req.url.slice(4)
      return await labelImage(req,res,fetch,configDir,origin)
    }
    const path=req.url.split('?')[0]
    const name=path==='/'?'index.html':path.slice(1)
    if(!['GET','HEAD'].includes(req.method)||! /^(index\.html|scans\.png|favicon\.(svg|ico)|assets\/[\w.-]+\.(js|css|woff2))$/.test(name)){
      res.writeHead(404);return res.end()
    }
    const file=new URL(name,root)
    if(!existsSync(file)){res.writeHead(404);return res.end()}
    res.setHeader('Content-Type',types[name.split('.').pop()])
    res.end(readFileSync(file))
  }catch{
    if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'})
    res.end(JSON.stringify({error:'Server storage unavailable. Check server permissions and free space.'}))
  }
}
if(lan){
  const shared=tlsServer({cert:lan.cert,key:lan.key,minVersion:'TLSv1.2'},handler)
  shared.on('connection',socket=>{if(!lan.allowed.check(socket.remoteAddress))socket.destroy()})
  shared.listen(lan.port,lan.ip,()=>console.log('LAN',lan.hosts.map(host=>'https://'+host).join(' ')))
  for(const host of ['127.0.0.1','::1'])createServer(handler).listen(5173,host)
  console.log('Local setup and administration at http://localhost:5173')
}else{
const server=tls?tlsServer({cert:readFileSync(VOXEL_CERT),key:readFileSync(VOXEL_KEY)},handler):createServer(handler)
const port=Number(PORT||(tls?url.port||443:4173))
server.listen(port,(container||tls)?'0.0.0.0':'127.0.0.1',()=>console.log('Voxel ready at '+(url?.origin||'http://127.0.0.1:'+port)))

}
