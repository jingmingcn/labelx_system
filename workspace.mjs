import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {chmodSync} from 'node:fs'
import {samples} from './samples.mjs'
import {readUsers} from './accounts.mjs'

const defaults=['Thoracic imaging','Neuroimaging','Abdominal imaging','Musculoskeletal']
function openDatabase(dir,first){
  const file=join(dir,'workspace.sqlite')
  const db=new DatabaseSync(file)
  try{
    chmodSync(file,0o600)
    db.exec(`PRAGMA busy_timeout=4000;
      PRAGMA foreign_keys=ON;
      PRAGMA secure_delete=ON;
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS tasks(
        id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
        metadata TEXT NOT NULL, marks TEXT NOT NULL, mime TEXT, image BLOB, creator TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS assigned ON tasks(owner);
      CREATE TABLE IF NOT EXISTS imported(source TEXT PRIMARY KEY);
    `)
    if(!db.prepare('SELECT 1 FROM projects LIMIT 1').get()){
      defaults.forEach((name,i)=>db.prepare('INSERT INTO projects VALUES(?,?)').run(i,name))
      for(const {id,person,marks,...meta} of samples()){
        db.prepare("INSERT INTO tasks(id,owner,metadata,marks,creator) VALUES(?,?,?,'[]',?)")
          .run(id,first,JSON.stringify(meta),first)
      }
    }
    return db
  }catch(e){db.close();throw e}
}
function validate(ok,message='Invalid task data.'){
  if(!ok)throw Object.assign(new Error(message),{status:400})
}
function text(s,max){return typeof s==='string'&&s.trim().length>0&&s.length<=max}
function integer(n,max){return Number.isInteger(n)&&n>=0&&n<=max}
function annotations(marks){
  validate(Array.isArray(marks)&&marks.length<=5000,'Invalid annotation list.')
  return JSON.stringify(marks.map(({x,y,w,h,label,source}={})=>{
    validate([x,y,w,h].every(v=>integer(v,1000000))&&w&&h&&text(label,48),'Invalid rectangle.')
    return {x,y,w,h,label,...(text(source,160)?{source}:{})}
  }))
}
function metadata(body,db){
  const {name,project,mod,state,priority,due}=body
  validate(text(name,75)&&integer(project,1e8)&&db.prepare('SELECT id FROM projects WHERE id=?').get(project))
  validate(integer(mod,2)&&integer(priority,2)&&integer(state,3))
  validate(typeof due==='string'&&/^\d{4}-\d\d-\d\d$/.test(due)&&Number.isFinite(Date.parse(due)))
  return {name:name.trim(),project,mod,state,priority,due}
}
function project(db,name){
  validate(text(name,75),'Enter a project name.')
  const existing=db.prepare('SELECT id FROM projects WHERE name=?').get(name.trim())
  if(existing)return existing.id
  return db.prepare('INSERT INTO projects(name) VALUES(?)').run(name.trim()).lastInsertRowid
}
function store(db,users,user,route,b,bytes){
  const admin=user.role==='admin'
  const columns='id,owner,revision,metadata,creator'
  if(route==='/workspace'){
    const projects=db.prepare('SELECT name FROM projects ORDER BY id').all().map(p=>p.name)
    const tasks=db.prepare('SELECT '+columns+' FROM tasks '+(admin?'':'WHERE owner=?')+' ORDER BY id DESC')
      .all(...(admin?[]:[user.id])).map(({metadata,...row})=>({...JSON.parse(metadata),...row}))
    return {tasks,projects}
  }
  if(route==='/projects')return {id:project(db,b.name)}
  const importing=route==='/tasks/import'
  if(importing||route==='/tasks/create'){
    if(importing){
      if(!admin)return {error:'Only admins can import legacy data.',status:403}
      validate(text(b.source,120))
      if(db.prepare('SELECT 1 FROM imported WHERE source=?').get(b.source))return {skipped:true}
      b.project=project(db,b.projectName)
      db.prepare('INSERT INTO imported VALUES(?)').run(b.source)
    }
    const meta=metadata(b,db)
    const owner=b.owner
    validate(users.some(u=>u.id===owner&&!u.disabled)&&(admin||owner===user.id),'Choose an active assignee.')
    const marks=annotations(importing?b.marks:[])
    if(importing&&integer(b.sample,8)){
      meta.sample=b.sample
      validate(integer(b.id,1048)&&b.id>=1025)
      const old=db.prepare('SELECT revision FROM tasks WHERE id=?').get(b.id)
      if(old?.revision===1){
        db.prepare('UPDATE tasks SET owner=?,metadata=?,marks=?,revision=2 WHERE id=?').run(owner,JSON.stringify(meta),marks,b.id)
        return {id:b.id}
      }
    }else{
      validate(bytes?.length>0&&bytes.length<=80*1024*1024,'Choose an image up to 80 MiB.')
      validate(['image/png','image/jpeg','application/dicom'].includes(b.mime),'Unsupported file type.')
      validate(typeof b.preview==='string'&&b.preview.length<100000&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(b.preview),'Invalid preview.')
      meta.preview=b.preview
    }
    const result=db.prepare('INSERT INTO tasks(owner,metadata,marks,mime,image,creator) VALUES(?,?,?,?,?,?)')
      .run(owner,JSON.stringify(meta),marks,meta.sample==null?b.mime:null,meta.sample==null?bytes:null,user.id)
    return {id:result.lastInsertRowid}
  }
  validate(integer(b.id,Number.MAX_SAFE_INTEGER))
  const row=db.prepare('SELECT '+columns+' FROM tasks WHERE id=?').get(b.id)
  if(!row||(!admin&&row.owner!==user.id))return {error:'Task not found or no longer assigned to you.',status:404}
  const meta=JSON.parse(row.metadata)
  if(route==='/tasks/read'){
    const {marks}=db.prepare('SELECT marks FROM tasks WHERE id=?').get(b.id)
    return {...meta,id:b.id,owner:row.owner,revision:row.revision,marks:JSON.parse(marks)}
  }
  if(route==='/tasks/image'){
    const file=db.prepare('SELECT image,mime FROM tasks WHERE id=?').get(b.id)
    if(!file.image)return {error:'No uploaded image.',status:404}
    return file
  }
  if(row.revision!==b.revision)return {status:409,error:'This task changed elsewhere. Export any unsaved labels, then close and reopen the task.'}
  if(route==='/tasks/delete'){
    if(!admin&&row.creator!==user.id)return {status:403,error:'Only the creator or an admin can delete this task.'}
    db.prepare('DELETE FROM tasks WHERE id=?').run(b.id)
  }else if(route==='/tasks/edit'){
    validate(b.owner===row.owner||(admin&&users.some(u=>u.id===b.owner&&!u.disabled)),'Only admins can reassign tasks to active users.')
    Object.assign(meta,metadata(b,db))
    db.prepare('UPDATE tasks SET owner=?,metadata=?,revision=revision+1 WHERE id=?').run(b.owner,JSON.stringify(meta),b.id)
  }else if(route==='/tasks/annotate'){
    validate(integer(b.state,3))
    meta.state=b.state
    db.prepare('UPDATE tasks SET metadata=?,marks=?,revision=revision+1 WHERE id=?').run(JSON.stringify(meta),annotations(b.marks),b.id)
  }else return {status:404,error:'Unknown route.'}
  return {ok:true}
}
export function workspace(dir,user,route,body,bytes,res,send,fail){
  const users=readUsers(dir)
  const db=openDatabase(dir,users[0].id)
  let result
  try{
    result=store(db,users,user,route,body,bytes)
    db.exec(result.error?'ROLLBACK':'COMMIT')
  }catch(e){
    db.exec('ROLLBACK')
    if(e.status)return fail(e.status,e.message)
    throw e
  }finally{db.close()}
  if(result.error)return fail(result.status,result.error)
  if(result.image){
    res.writeHead(200,{'Content-Type':result.mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
    return res.end(result.image)
  }
  send(200,result)
}
