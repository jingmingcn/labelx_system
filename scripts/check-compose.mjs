// Test an isolated, disposable Compose project on a random loopback port.
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {request} from 'node:https'
import {setTimeout as pause} from 'node:timers/promises'
import assert from 'node:assert/strict'

const tmp=mkdtempSync(join(tmpdir(),'voxel-compose-'))
const override=join(tmp,'test.yaml')
writeFileSync(override,'services:\n  app:\n    image: !reset null\n    build: .\n  caddy:\n    ports: !override ["127.0.0.1::443"]\n')
const project='voxeltest-'+randomUUID()
const origin='https://voxel.test'
const args=['compose','--env-file','.env.example','-p',project,'-f','compose.yaml','-f',override]
function compose(command,input){
  return execFileSync('docker',[...args,...command.split(' ')],{
    env:{...process.env,VOXEL_HOST:'voxel.test',VOXEL_TLS_MODE:'internal',VOXEL_BIND:'127.0.0.1'},
    encoding:'utf8',input,stdio:['pipe','pipe','inherit']
  })
}
let port,ca
function post(path,body,cookie,file){
  return new Promise((resolve,reject)=>{
    const headers={host:'voxel.test',origin,'content-type':file?'application/octet-stream':'application/json'}
    if(cookie)headers.cookie=cookie
    const req=request({hostname:'127.0.0.1',servername:'voxel.test',port,ca,headers,method:'POST',path:'/api/'+path},res=>{
      const chunks=[]
      res.on('data',chunk=>chunks.push(chunk))
      res.on('end',()=>{
        const raw=Buffer.concat(chunks)
        if(res.statusCode!==200)return reject(Error(path+' failed with HTTP '+res.statusCode))
        if(file||path!=='tasks/image'){
          try{resolve({...JSON.parse(raw),cookie:res.headers['set-cookie']?.[0]})}catch(e){reject(e)}
        }else resolve(raw)
      })
    })
    req.on('error',reject)
    req.setTimeout(10000,()=>req.destroy(Error('Timed out')))
    req.end(file?Buffer.concat([Buffer.from(JSON.stringify(body)+'\n'),file]):JSON.stringify(body))
  })
}
async function up(){
  compose('up -d --wait --wait-timeout 60')
  port=Number(compose('port caddy 443').trim().split(':').pop())
  for(let i=0;i<30;i++){
    try{
      ca??=compose('exec -T caddy cat /data/caddy/pki/authorities/local/root.crt')
      await post('session',{})
      return
    }catch(e){if(i===29)throw e;await pause(500)}
  }
}
try{
  compose('build app')
  const creds={username:'admin',password:randomUUID()}
  compose('run --rm -T app node scripts/init-admin.mjs',creds.password)
  await up()
  const {cookie,user}=await post('login',creds)
  assert.match(cookie,/; Secure/)
  const original=readFileSync('public/scans.png')
  const task={name:'Synthetic',owner:user.id,project:0,due:'2027-01-01',state:0,priority:0,mod:1,mime:'image/png',preview:'data:image/jpeg;base64,/9j/AA=='}
  const {id}=await post('tasks/create',task,cookie,original)
  const marks=[{x:1,y:2,w:30,h:40,label:'Example'}]
  await post('tasks/annotate',{id,marks,state:1,revision:1},cookie)
  compose('down')
  await up()
  const other=await post('login',creds)
  assert.deepEqual((await post('tasks/read',{id},other.cookie)).marks,marks)
  assert.deepEqual(await post('tasks/image',{id},other.cookie),original)
  console.log('HTTPS, login, image and annotation persistence after container recreation passed.')
}finally{
  try{compose('down --volumes --rmi local')}finally{rmSync(tmp,{recursive:true,force:true})}
}
