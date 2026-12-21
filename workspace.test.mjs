import {DatabaseSync} from 'node:sqlite'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {EventEmitter} from 'node:events'
import {labelImage} from './ai.mjs'

const dir=mkdtempSync(join(tmpdir(),'voxel-workspace-'))
test.after(()=>rmSync(dir,{recursive:true,force:true}))
const image=readFileSync('public/scans.png')
const https='https://voxel.example.org'
async function post(cookie,path,input={},file,origin='http://localhost:5173',site=null,storage=dir){
  const req=Readable.from(file?[Buffer.from(JSON.stringify(input)+'\n'),file]:[Buffer.from(JSON.stringify(input))])
  req.method='POST'
  req.headers={host:site?new URL(site).host:'localhost:5173',origin,cookie,'content-type':file?'application/octet-stream':'application/json'}
  req.url='/'+path
  const res=new EventEmitter()
  res.setHeader=(key,val)=>{if(key==='Set-Cookie')res.cookie=val}
  res.writeHead=(status,headers)=>{res.status=status;res.headers=headers}
  res.end=raw=>{res.data=res.headers['Content-Type']==='application/json'?JSON.parse(raw):Buffer.from(raw)}
  await labelImage(req,res,fetch,storage,site)
  return res
}
const reader={name:'Reader',username:'reader',role:'labeler',password:'test-credential'}
const fields={name:'Study A',mod:0,priority:1,state:0,project:0,due:'2027-02-12',mime:'image/png',preview:'data:image/jpeg;base64,/9j/AA=='}
let admin,first,second,owner,administrator
test('authenticated shared workspace on local and HTTPS origins',async()=>{
  assert.equal((await post(null,'workspace')).status,401)
  const pending=await post(null,'session',{},null,https,https)
  assert.equal(pending.data.waiting,true)
  assert.equal(pending.data.setup,false)
  assert.equal((await post(null,'setup',reader,null,https,https)).status,403)
  const setup=await post(null,'setup',{...reader,username:'manager'})
  admin=setup.cookie
  administrator=setup.data.user.id
  owner=(await post(admin,'users/create',reader)).data.users[1].id
  first=(await post(null,'login',reader)).cookie
  assert.equal((await post(null,'login',reader,null,'https://other.example.org',https)).status,403)
  second=(await post(null,'login',reader,null,https,https)).cookie
  assert.match(second,/; Secure/)
  assert.notEqual(first,second)
  assert.equal((await post(admin,'workspace')).data.tasks.length,24)
  assert.equal((await post(first,'workspace')).data.tasks.length,0)
  assert.equal((await post(first,'tasks/read',{id:1048})).status,404)
})
test('shared original bytes, annotations, conflicting edits and access after reassignment',async()=>{
  const project=(await post(admin,'projects',{name:'Shared project'})).data.id
  const task={...fields,owner,project}
  const {id}=(await post(admin,'tasks/create',task,image)).data
  assert.ok(id>1048)
  const list=(await post(first,'workspace')).data
  assert.equal(list.projects[project],'Shared project')
  assert.equal(list.tasks[0].id,id)
  assert.deepEqual((await post(second,'tasks/image',{id})).data,image)
  const marks=[{label:'sample',x:1,y:2,w:45,h:20,source:'vision'}]
  const saved={id,revision:1,state:2,marks}
  assert.equal((await post(first,'tasks/annotate',saved)).status,200)
  assert.equal((await post(second,'tasks/annotate',{...saved,marks:[]})).status,409)
  const result=(await post(second,'tasks/read',{id})).data
  assert.deepEqual(result.marks,marks)
  assert.equal(result.state,2)
  const change={...result,owner:administrator}
  assert.equal((await post(first,'tasks/edit',change)).status,400)
  assert.equal((await post(first,'tasks/delete',result)).status,403)
  assert.equal((await post(admin,'tasks/edit',change)).status,200)
  for(const path of ['image','read','edit','delete','annotate'])
    assert.equal((await post(second,'tasks/'+path,result)).status,404)
  assert.equal((await post(second,'workspace')).data.tasks.length,0)
  const latest=(await post(admin,'tasks/read',{id})).data
  assert.deepEqual(latest.marks,marks)
  assert.equal((await post(admin,'tasks/delete',latest)).status,200)
  assert.equal((await post(admin,'tasks/image',{id})).status,404)
})
test('import preserves labels, handles retries and rolls back invalid tasks',async()=>{
  const legacy={...fields,source:'old:1111',projectName:'Imported',owner,marks:[{label:'old mark',x:1,y:2,w:3,h:4}]}
  assert.equal((await post(first,'tasks/import',legacy,image)).status,403)
  assert.equal((await post(admin,'tasks/import',{...legacy,marks:[{}]},image)).status,400)
  const {id}=(await post(admin,'tasks/import',legacy,image)).data
  assert.ok(id)
  assert.equal((await post(admin,'tasks/import',legacy,image)).data.skipped,true)
  assert.deepEqual((await post(first,'tasks/read',{id})).data.marks,legacy.marks)
  assert.equal((await post(admin,'tasks/import',{...legacy,source:'old:1048',id:1048,sample:0},Buffer.alloc(0))).data.id,1048)
})
test('staged series are private, complete and editable across sessions',async()=>{
  const batch=crypto.randomUUID()
  const task={...fields,batch,patient:'P-01',study:'Baseline',owner,count:2}
  const frame={batch,width:512,height:512,mime:fields.mime,spacing:[1,.5]}
  assert.equal((await post(admin,'tasks/slice',{...frame,idx:0},image)).status,200)
  assert.equal((await post(admin,'tasks/commit',task)).status,400)
  assert.equal((await post(admin,'tasks/slice',{...frame,idx:1},image)).status,200)
  assert.equal((await post(first,'tasks/commit',task)).status,400)
  const {id}= (await post(admin,'tasks/commit',task)).data
  assert.ok(id)
  assert.deepEqual((await post(second,'tasks/image',{id,slice:1})).data,image)
  assert.equal((await post(second,'tasks/image',{id,slice:2})).status,400)
  const mark={slice:1,kind:'angle',label:'角度',points:[[1,0],[0,0],[0,1]]}
  const save={id,revision:1,state:1,marks:[mark],reviewed:[0,1]}
  assert.equal((await post(first,'tasks/annotate',{...save,marks:[{...mark,slice:2}]})).status,400)
  assert.equal((await post(first,'tasks/annotate',save)).status,200)
  const record=(await post(second,'tasks/read',{id})).data
  assert.deepEqual(record.marks,[mark])
  assert.deepEqual(record.reviewed,[0,1])
  assert.equal(record.labeled,1)
  assert.equal(record.patient,'P-01')
  assert.deepEqual(record.frames[1].spacing,[1,.5])
  assert.equal((await post(admin,'tasks/delete',record)).status,200)
})
test('multi-frame storage maps logical slices to source files and independent annotations',async()=>{
  const batch=crypto.randomUUID(),mime='application/dicom'
  const frame=(idx,frameNumber)=>({idx,frameNumber,width:32,height:16,position:idx,spacing:[1,1]})
  const files=[Buffer.from('one'),Buffer.from('two')]
  const upload=(idx,frames)=>post(first,'tasks/slice',{batch,mime,idx,frames},files[idx])
  assert.equal((await upload(0,[frame(0,1),frame(2,1)])).status,400)
  assert.equal((await upload(0,[frame(0,2),frame(2,1)])).status,200)
  assert.equal((await upload(1,[frame(1,1)])).status,200)
  const task={...fields,batch,patient:'P-02',study:'MR',mod:1,owner,count:3}
  const {id}=(await post(first,'tasks/commit',task)).data
  const record=(await post(second,'tasks/read',{id})).data
  assert.equal(record.fileCount,2)
  assert.deepEqual(record.frames.map(f=>[f.file,f.frameNumber]),[[0,2],[1,1],[0,1]])
  for(const slice of [0,1,2])assert.deepEqual((await post(second,'tasks/image',{id,slice})).data,files[slice%2])
  const marks=[{kind:'point',slice:2,points:[[5,2]],label:'A'}]
  assert.equal((await post(first,'tasks/annotate',{id,revision:1,marks,reviewed:[2],state:1})).status,200)
  assert.deepEqual((await post(second,'tasks/read',{id})).data.marks,marks)
  assert.equal((await post(admin,'tasks/edit',{...record,revision:2,owner:administrator})).status,200)
  assert.equal((await post(second,'tasks/image',{id,slice:2})).status,404)
  assert.equal((await post(admin,'tasks/delete',{id,revision:3})).status,200)
})
test('multi-part DICOM upload cannot publish before all parts arrive or change after commit',async()=>{
  const batch=crypto.randomUUID(),mime='application/dicom'
  const frames=[0,1].map(idx=>({idx,width:64,height:64,frameNumber:idx+1}))
  const put=part=>post(admin,'tasks/slice',{batch,idx:0,frames,mime,part,parts:2},Buffer.from('part'+part))
  const commit=()=>post(admin,'tasks/commit',{...fields,batch,patient:'P-03',study:'CT',owner,count:2})
  assert.equal((await put(0)).status,200)
  assert.equal((await commit()).status,400)
  assert.equal((await put(1)).status,200)
  const {id}=(await commit()).data
  assert.ok(id)
  assert.equal((await put(1)).status,400)
  assert.equal((await post(first,'tasks/read',{id})).data.frames[1].parts,2)
  for(const part of [0,1])assert.equal((await post(first,'tasks/image',{id,slice:1,part})).data.toString(),'part'+part)
  assert.equal((await post(first,'tasks/image',{id,slice:1,part:2})).status,400)
  assert.equal((await post(admin,'tasks/delete',{id,revision:1})).status,200)
})
test('3D labels persist across sessions with task revisions, access checks and native geometry validation',async()=>{
  const batch=crypto.randomUUID()
  const frames=[0,1,2].map(idx=>({idx,width:8,height:8,frameNumber:idx+1}))
  await post(admin,'tasks/slice',{batch,idx:0,frames,mime:'application/dicom'},Buffer.from('test'))
  const {id}=(await post(admin,'tasks/commit',{...fields,batch,patient:'P',study:'CT',owner,count:3})).data
  const segmentation={labels:['Region','区域'],slices:[{z:0,runs:[0,5,1,6,2,2]},{z:1,runs:[6,2,2]}]}
  const save={id,revision:1,state:1,marks:[{kind:'point',slice:1,label:'A',points:[[0,0]]}],segmentation}
  for(const slice of [{z:3,runs:[0,1,1]},{z:0,runs:[63,2,1]},{z:0,runs:[0,3,1,1,1,2]},{z:0,runs:[0,3,3]}]){
    assert.equal((await post(first,'tasks/annotate',{...save,segmentation:{...segmentation,slices:[slice]}})).status,400)
  }
  assert.equal((await post(first,'tasks/annotate',save)).status,200)
  assert.equal((await post(second,'tasks/annotate',save)).status,409)
  const result=(await post(second,'tasks/read',{id})).data
  assert.deepEqual(result.segmentation,segmentation)
  assert.equal(result.labeled,2)
  assert.equal((await post(second,'tasks/annotate',{id,revision:2,state:2,marks:[]})).status,200)
  assert.deepEqual((await post(first,'tasks/read',{id})).data.segmentation,segmentation)
  assert.equal((await post(admin,'tasks/edit',{...result,revision:3,owner:administrator})).status,200)
  assert.equal((await post(first,'tasks/annotate',{...save,revision:4})).status,404)
  assert.equal((await post(second,'tasks/read',{id})).status,404)
  assert.equal((await post(admin,'tasks/delete',{id,revision:4})).status,200)
})

test('distinct exams share a patient, each with independent series and shared exam details',async()=>{
  const patient='P-EXAMS',study='Follow-up',studyUID='1.2.34'
  async function upload(overrides={},session=admin){
    const batch=crypto.randomUUID()
    for(const idx of [0,1]){
      const part=await post(session,'tasks/slice',{batch,idx,width:512,height:512,mime:fields.mime},image)
      assert.equal(part.status,200)
    }
    return post(session,'tasks/commit',{...fields,batch,patient,study,studyUID,count:2,owner,...overrides})
  }
  const read=async id=>(await post(second,'tasks/read',{id})).data
  const a=await read((await upload({newExam:true,examDate:'2026-01-10',diagnosis:'Initial'})).data.id)
  assert.ok(a.examId)
  const parent={parentTask:a.id,examId:a.examId}
  const b=await read((await upload({...parent,name:'Other sequence'})).data.id)
  const c=await read((await upload({newExam:true,studyUID:'1.2.35'})).data.id)
  assert.equal(a.examId,b.examId)
  assert.equal(b.diagnosis,'Initial')
  assert.notEqual(a.examId,c.examId)
  assert.equal(b.frames.length,2)
  assert.equal((await upload({...parent,studyUID:'1.2.36'})).status,400)
  assert.equal((await upload({...parent,patient:'Other'})).status,400)
  assert.equal((await upload({newExam:true})).status,400)
  assert.equal((await upload({newExam:true,studyUID:null,examDate:'2026-02-30'})).status,400)
  const privateId=(await upload({owner:administrator,studyUID:null})).data.id
  assert.equal((await upload({parentTask:privateId,examId:a.examId,studyUID:null},first)).status,400)
  const edit={id:a.id,revision:a.revision,examRevision:a.examRevision,examId:a.examId,study:'Updated',diagnosis:'Reviewed',examDate:'2026-01-11'}
  assert.equal((await post(first,'tasks/exam',edit)).status,403)
  assert.equal((await post(admin,'tasks/exam',edit)).status,200)
  assert.equal((await post(admin,'tasks/exam',edit)).status,409)
  assert.equal((await read(b.id)).diagnosis,'Reviewed')
  assert.equal((await read(b.id)).examDate,edit.examDate)
  assert.equal((await read(c.id)).diagnosis,'')
  assert.equal((await post(admin,'tasks/delete',{id:a.id,revision:a.revision})).status,200)
  assert.equal((await read(b.id)).study,'Updated')
  assert.equal((await post(admin,'tasks/delete',{id:b.id,revision:b.revision})).status,200)
  assert.equal((await upload({newExam:true})).status,200)
})

test('first launch migrates legacy study groups without changing stored marks or revisions',async()=>{
  const legacy=mkdtempSync(join(dir,'legacy-'))
  const request=(cookie,path,input)=>post(cookie,path,input,null,'http://localhost:5173',null,legacy)
  const setup=await request(null,'setup',{...reader,username:'legacyadmin'})
  const creator=setup.data.user.id
  const db=new DatabaseSync(join(legacy,'workspace.sqlite'))
  const marks=[{kind:'angle',label:'A',points:[[1,0],[0,0],[0,1]]}]
  try{
    db.exec(`CREATE TABLE projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      INSERT INTO projects VALUES(0,'First'),(1,'Second');
      CREATE TABLE tasks(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,
        metadata TEXT NOT NULL,marks TEXT NOT NULL,mime TEXT,image BLOB,creator TEXT NOT NULL);`)
    const insert=db.prepare('INSERT INTO tasks(owner,creator,revision,metadata,marks) VALUES(?,?,7,?,?)')
    for(const overrides of [{},{},{project:1},{patient:'Other'},{studyUID:'1.1'},{studyUID:'1.1',study:'Other name'},{studyUID:'1.2'}]){
      insert.run(creator,creator,JSON.stringify({...fields,patient:'Legacy',study:'First',...overrides}),JSON.stringify(marks))
    }
  }finally{db.close()}
  const list=async()=>(await request(setup.cookie,'workspace',{})).data.tasks.map(t=>t.examId)
  const ids=await list()
  assert.equal(new Set(ids).size,5)
  assert.equal(ids[1],ids[2])
  assert.equal(ids[5],ids[6])
  assert.deepEqual(await list(),ids)
  const saved=(await request(setup.cookie,'tasks/read',{id:1})).data
  assert.deepEqual(saved.marks,marks)
  assert.equal(saved.revision,7)
})

test('folder imports reuse accessible studies and reject duplicate series without replacing labels',async()=>{
  async function commit(patient,studyUID,seriesUID){
    const batch=crypto.randomUUID()
    await post(admin,'tasks/slice',{batch,idx:0,width:32,height:32,mime:fields.mime},image)
    return post(admin,'tasks/commit',{...fields,batch,patient,study:studyUID,studyUID,seriesUID,owner,count:1,folderImport:true})
  }
  const read=async res=>(await post(first,'tasks/read',{id:res.data.id})).data
  const a=await read(await commit('F1','1.1','1.2'))
  const b=await read(await commit('F1','1.1','1.3'))
  assert.ok(a.examId)
  assert.equal(a.examId,b.examId)
  const marks=[{kind:'point',points:[[1,1]],label:'Test',slice:0}]
  assert.equal((await post(first,'tasks/annotate',{id:a.id,revision:a.revision,marks,state:1})).status,200)
  assert.equal((await commit('F1','1.1','1.2')).status,400)
  assert.deepEqual((await post(first,'tasks/read',{id:a.id})).data.marks,marks)
  assert.notEqual((await read(await commit('F2','1.1','1.2'))).examId,a.examId)
  assert.notEqual((await read(await commit('F1','1.4','1.2'))).examId,a.examId)
})
