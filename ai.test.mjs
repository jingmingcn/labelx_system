import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {EventEmitter} from 'node:events'
import {labelImage,parseBoxes} from './ai.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {update,load} from './settings.mjs'
const dir=mkdtempSync(join(tmpdir(),'voxel-test-'))
test.after(()=>rmSync(dir,{recursive:true,force:true}))
let admin,labeler,uid
const initial=update(dir,null,{provider:'gemini',base:'https://generativelanguage.googleapis.com/v1beta',model:'gemini-test',key:'test-only'})
const sample=[{label:'region',box_2d:[1,20,500,1000]}]
async function call(provider,origin='http://localhost:5173',url='/label',cookie=labeler,body={revision:initial.revision,prompt:'sample',image:'/9j/AA=='}){
  const req=Readable.from([Buffer.from(JSON.stringify(body))])
  req.method='POST'
  req.url=url
  req.headers={cookie,host:'localhost:5173',origin,'content-type':'application/json'}
  const res=new EventEmitter()
  res.setHeader=(name,value)=>{if(name==='Set-Cookie')res.cookie=value.split(';')[0]}
  res.writeHead=status=>res.status=status
  res.end=body=>res.data=JSON.parse(body)
  await labelImage(req,res,provider,dir)
  return res
}
const post=(path,token,body={})=>call(null,undefined,path,token,body)
const first={name:'Admin One',username:'rootuser',password:'example-password-one'}
const second={name:'Reader',username:'reader',role:'labeler',password:'example-password-two'}
test('first-run setup, login and authenticated user creation',async()=>{
  assert.equal((await post('/session')).data.setup,true)
  assert.equal((await post('/admin')).status,401)
  assert.equal((await post('/label')).status,401)
  const created=await post('/setup',null,first)
  assert.equal(created.data.user.role,'admin')
  admin=created.cookie
  assert.equal((await post('/setup',null,first)).status,403)
  const result=await post('/users/create',admin,second)
  assert.equal(result.status,200)
  uid=result.data.users[1].id
  assert.ok(!JSON.stringify(result.data).includes('hash'))
  assert.equal((await post('/users/create',admin,second)).status,409)
  assert.equal((await post('/login',null,{...second,password:first.password})).status,401)
  labeler=(await post('/login',null,second)).cookie
  assert.ok(labeler)
  assert.equal((await post('/users/create',labeler,first)).status,403)
  assert.equal((await post('/users/edit',labeler,{id:uid,role:'admin',disabled:false})).status,403)
  assert.equal((await post('/users/edit',admin,{id:created.data.user.id,role:'labeler',disabled:false})).status,403)
})
test('uses key header and parses normalized boxes',async()=>{
  let options,url
  const res=await call((u,o)=>{
    options=o;url=u
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(sample)}]}}]})
  })
  assert.equal(res.status,200)
  assert.equal(options.headers['x-goog-api-key'],'test-only')
  assert.ok(!(url+options.body).includes('test-only'))
  assert.deepEqual(res.data.boxes,[{label:'region',box:sample[0].box_2d}])
})
test('reject invalid coordinates and handle empty lists',()=>{
  assert.deepEqual(parseBoxes('[]'),[])
  for(const box_2d of [[1,0,0,1],[0,0,12,1001],[-1,1,2,3],[1,2,3]])
    assert.throws(()=>parseBoxes(JSON.stringify([{label:'bad',box_2d}])))
})
test('protect key on auth failures',async()=>{
  const res=await call(()=>new Response('test-only',{status:403}))
  assert.equal(res.status,403)
  assert.ok(!res.data.error.includes('test-only'))
})
test('reject unrelated origins',async()=>{
  const res=await call(null,'https://example.org')
  assert.equal(res.status,403)
})

const custom={provider:'compatible',base:'https://example.org/v1/',model:'vendor/vision:latest',key:'private-example',revision:initial.revision}
test('labeler cannot view admin settings, change role or override inference',async()=>{
  assert.equal((await post('/admin')).status,403)
  assert.equal((await post('/settings',labeler,{...custom,role:'admin'})).status,403)
  assert.equal((await post('/label',undefined,{...custom,image:'/9j/AA==',prompt:'test'})).status,400)
  assert.deepEqual(load(dir),initial)
  for(const result of [await post('/provider'),await post('/admin',admin)]){
    assert.equal(result.status,200)
    assert.ok(!('key' in result.data))
  }
})
test('custom and OpenAI routing, destination consent, key isolation and rotation',async()=>{
  const saved=await post('/settings',admin,custom)
  assert.equal(saved.status,200)
  assert.equal((await call(null)).status,409)
  async function verify(config,expectedUrl,expectedKey){
    let options,url
    const result=await call((u,o)=>{
      url=u;options=o
      return Response.json({choices:[{message:{content:JSON.stringify(sample)}}]})
    },undefined,'/label',undefined,{revision:config.revision,prompt:'test',image:'/9j/AA=='})
    assert.equal(result.status,200)
    assert.equal(url,expectedUrl)
    assert.equal(options.headers.Authorization,'Bearer '+expectedKey)
    assert.equal(options.redirect,'error')
    assert.equal(JSON.parse(options.body).model,config.model)
    assert.equal(result.data.boxes.length,1)
  }
  await verify(saved.data,'https://example.org/v1/chat/completions',custom.key)
  const openai={revision:saved.data.revision,provider:'openai',model:'gpt-4.1-mini',base:'https://api.openai.com/v1',key:''}
  assert.equal((await post('/settings',admin,openai)).status,400)
  const next=await post('/settings',admin,{...openai,key:'sk-example'})
  assert.equal(next.status,200)
  await verify(next.data,'https://api.openai.com/v1/chat/completions','sk-example')
  const updated=await post('/settings',admin,{...openai,revision:next.data.revision,model:'other'})
  assert.equal(updated.status,200)
  assert.equal(load(dir).key,'sk-example')
})
test('changing role revokes sessions and changes LLM privileges',async()=>{
  const change=(role,disabled=false)=>post('/users/edit',admin,{id:uid,role,disabled})
  assert.equal((await change('admin')).status,200)
  assert.equal((await post('/provider',labeler)).status,401)
  const promoted=(await post('/login',null,second)).cookie
  assert.equal((await post('/admin',promoted)).status,200)
  assert.equal((await change('labeler')).status,200)
  assert.equal((await post('/admin',promoted)).status,401)
  const demoted=(await post('/login',null,second)).cookie
  assert.equal((await post('/admin',demoted)).status,403)
  assert.equal((await change('labeler',true)).status,200)
  assert.equal((await post('/login',null,second)).status,401)
  assert.equal((await post('/provider',demoted)).status,401)
})
test('password rotation and sign out',async()=>{
  const password='example-password-three'
  const result=await post('/password',admin,{current:first.password,password})
  assert.ok(result.cookie)
  assert.equal((await post('/admin',admin)).status,401)
  assert.equal((await post('/login',null,first)).status,401)
  assert.equal((await post('/logout',result.cookie)).status,200)
  assert.equal((await post('/admin',result.cookie)).status,401)
  assert.equal((await post('/login',null,{...first,password})).status,200)
})
