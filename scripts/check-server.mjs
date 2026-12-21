import {spawn} from 'node:child_process'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const home=mkdtempSync(join(tmpdir(),'voxel-smoke-'))
const port=String(30000+Math.floor(Math.random()*25000))
const origin='http://127.0.0.1:'+port
let server
async function start(){
  server=spawn(process.execPath,['server.mjs'],{env:{HOME:home,PORT:port},stdio:['ignore','pipe','inherit']})
  const ready=await Promise.race([once(server.stdout,'data'),once(server,'exit')])
  assert.ok(String(ready[0]).includes(origin))
}
async function stop(){
  if(server?.exitCode===null&&server.signalCode===null){
    const closed=once(server,'exit')
    server.kill()
    await closed
  }
}
async function post(route,input,cookie,file){
  const headers={origin,'Content-Type':file?'application/octet-stream':'application/json'}
  if(cookie)headers.cookie=cookie
  const json=JSON.stringify(input)
  const response=await fetch(origin+'/api/'+route,{method:'POST',headers,body:file?new Blob([json+'\n',file]):json})
  assert.equal(response.status,200,route)
  if(route==='tasks/image')return Buffer.from(await response.arrayBuffer())
  return {...await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}
}
try{
  await start()
  const html=await (await fetch(origin)).text()
  assert.ok((await fetch(origin+html.match(/src="([^"]+\.js)"/)[1])).ok)
  const creds={username:'tester',name:'Test',password:randomUUID()}
  const {cookie,user}=await post('setup',creds)
  const original=readFileSync('public/scans.png')
  const {id}=await post('tasks/create',{name:'Test',owner:user.id,project:0,due:'2027-01-01',state:0,priority:0,mod:1,mime:'image/png',preview:'data:image/jpeg;base64,/9j/AA=='},cookie,original)
  const marks=[{x:12,y:11,w:6,h:7,label:'Sample'}]
  await post('tasks/annotate',{id,marks,state:1,revision:1},cookie)
  await stop()
  await start()
  const other=await post('login',creds)
  assert.deepEqual((await post('tasks/read',{id},other.cookie)).marks,marks)
  assert.deepEqual(await post('tasks/image',{id},other.cookie),original)
  console.log('Compiled site, image and annotation persistence after restart passed.')
}finally{
  await stop()
  rmSync(home,{recursive:true,force:true})
}
