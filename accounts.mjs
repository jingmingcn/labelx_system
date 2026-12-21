import {randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {write} from './settings.mjs'

const sessions=new Map()
const attempts=new Map()
const ttl=8*3600
const publicUser=({id,username,name,role,disabled})=>({id,username,name,role,disabled})
const derive=(password,salt)=>scryptSync(password,salt,32,{N:131072,r:8,p:1,maxmem:192*1024*1024})
const validPassword=p=>typeof p==='string'&&p.trim().length>=12&&p.length<=256
const passwordError='Choose a password between 12 and 256 characters.'
function setPassword(user,password){
  user.salt=randomBytes(16).toString('hex')
  user.hash=derive(password,user.salt).toString('hex')
}
export function initializeAdmin(dir,password){
  if(!validPassword(password))throw Error(passwordError)
  const user={id:randomUUID(),username:'admin',name:'Administrator',role:'admin',disabled:false}
  setPassword(user,password)
  mkdirSync(dir,{recursive:true,mode:0o700})
  writeFileSync(join(dir,'accounts.json'),JSON.stringify([user]),{flag:'wx',mode:0o600})
}
function matches(user,password){
  const hash=derive(password,user?.salt||'missing-user')
  return user&&timingSafeEqual(hash,Buffer.from(user.hash,'hex'))
}
export function readUsers(dir){
  try{return JSON.parse(readFileSync(join(dir,'accounts.json'),'utf8'))}
  catch(e){if(e.code!=='ENOENT')throw e;return []}
}
function revoke(id){
  for(const [token,session] of sessions)if(session.id===id)sessions.delete(token)
}

// Return the authenticated principal for downstream provider and labeling routes.
// Account routes finish their own response and return no principal.
export function authenticate(dir,req,res,body,send,fail){
  const users=readUsers(dir)
  const route=req.url
  const now=Date.now()
  for(const [key,s] of sessions)if(s.expires<=now)sessions.delete(key)
  const token=req.headers.cookie?.match(/(?:^|;\s*)voxel_session=([\w-]{43})(?:;|$)/)?.[1]
  const session=sessions.get(token)
  const me=session?.dir===dir?users.find(u=>u.id===session.id&&!u.disabled):null
  const cookie=(value,seconds)=>res.setHeader('Set-Cookie','voxel_session='+value+'; HttpOnly; SameSite=Strict; Path=/api; Max-Age='+seconds+(req.secureVoxel?'; Secure':''))
  const save=()=>write(dir,'accounts.json',JSON.stringify(users))
  const info=user=>({setup:!users.length&&!req.secureVoxel,waiting:!users.length&&!!req.secureVoxel,user:user?publicUser(user):null,users:user?users.map(publicUser):[]})
  function signIn(user){
    sessions.delete(token)
    const key=randomBytes(32).toString('base64url')
    sessions.set(key,{dir,id:user.id,expires:now+ttl*1000})
    cookie(key,ttl)
    send(200,info(user))
  }
  if(route==='/session')return send(200,info(me))
  if(route==='/logout'){
    sessions.delete(token)
    cookie('',0)
    return send(200,{})
  }
  const username=typeof body.username==='string'?body.username.trim().toLowerCase():''
  const password=body.password
  function check(user,secret){
    const bucket=dir+':'+(req.voxelClient||req.socket?.remoteAddress||'local')
    for(const [key,times] of attempts)if(times.at(-1)<=now-60000)attempts.delete(key)
    const recent=(attempts.get(bucket)||[]).filter(t=>t>now-60000)
    if(recent.length>=10){fail(429,'Too many attempts. Try again in a minute.');return false}
    if(!validPassword(secret)||!matches(user,secret)||user.disabled){
      attempts.set(bucket,[...recent,now])
      fail(401,'Incorrect username or password, or account disabled.')
      return false
    }
    return true
  }
  if(route==='/login'){
    const user=users.find(u=>u.username===username)
    if(check(user,password))signIn(user)
    return
  }
  const setup=route==='/setup'
  if(setup&&req.secureVoxel)return fail(403,'Create the first admin on the server using localhost.')
  if(setup&&users.length)return fail(403,'Setup is complete. Sign in instead.')
  if(!setup&&!me)return fail(401,'Sign in to continue.')
  if(route==='/password'){
    if(!check(me,body.current))return
    if(!validPassword(password))return fail(400,passwordError)
    setPassword(me,password)
    save()
    revoke(me.id)
    return signIn(me)
  }
  if(!setup&&!['/users/create','/users/edit'].includes(route))return me
  if(!setup&&me.role!=='admin')return fail(403,'Administrator access required.')
  const role=setup?'admin':body.role
  if(!['admin','labeler'].includes(role))return fail(400,'Select a valid role.')
  if(route==='/users/edit'){
    const user=users.find(u=>u.id===body.id)
    if(!user)return fail(404,'Account not found.')
    if(user.id===me.id)return fail(403,'Another admin must edit your role or access.')
    if(typeof body.disabled!=='boolean')return fail(400,'Select an account status.')
    if(password){
      if(!validPassword(password))return fail(400,passwordError)
      setPassword(user,password)
    }
    user.role=role
    user.disabled=body.disabled
    save()
    revoke(user.id)
  }else{
    if(!/^[a-z0-9][a-z0-9._-]{2,47}$/.test(username))return fail(400,'Use 3–48 letters, numbers, dots, underscores or hyphens. Start with a letter or number.')
    if(users.some(u=>u.username===username))return fail(409,'Username is already taken.')
    if(typeof body.name!=='string'||!body.name.trim()||body.name.length>60)return fail(400,'Enter a display name.')
    if(!validPassword(password))return fail(400,passwordError)
    const user={id:randomUUID(),username,name:body.name.trim(),role,disabled:false}
    setPassword(user,password)
    users.push(user)
    save()
    if(setup)return signIn(user)
  }
  send(200,info(me))
}
