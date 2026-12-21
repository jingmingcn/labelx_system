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
      CREATE TABLE IF NOT EXISTS segmentations(
        task INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS slices(
        uploader TEXT NOT NULL, batch TEXT NOT NULL, idx INTEGER NOT NULL,
        task INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        mime TEXT NOT NULL, info TEXT NOT NULL, bytes BLOB NOT NULL,
        created INTEGER DEFAULT (unixepoch()), PRIMARY KEY(uploader,batch,idx));
      CREATE TABLE IF NOT EXISTS slice_parts(
        uploader TEXT NOT NULL, batch TEXT NOT NULL, idx INTEGER NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL,
        PRIMARY KEY(uploader,batch,idx,part),
        FOREIGN KEY(uploader,batch,idx) REFERENCES slices(uploader,batch,idx) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS frame_map(
        task INTEGER REFERENCES tasks(id) ON DELETE CASCADE, idx INTEGER NOT NULL,
        file INTEGER NOT NULL, info TEXT NOT NULL, PRIMARY KEY(task,idx));
      CREATE INDEX IF NOT EXISTS series_frames ON slices(task,idx);
      CREATE INDEX IF NOT EXISTS staging_time ON slices(created) WHERE task IS NULL;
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
    initializeExams(db)
    return db
  }catch(e){db.close();throw e}
}
function validate(ok,message='Invalid task data.'){
  if(!ok)throw Object.assign(new Error(message),{status:400})
}
function text(s,max){return typeof s==='string'&&s.trim().length>0&&s.length<=max}
function integer(n,max){return Number.isInteger(n)&&n>=0&&n<=max}
function annotations(marks,count=1){
  validate(Array.isArray(marks)&&marks.length<=20000,'Invalid annotation list.')
  return JSON.stringify(marks.map(m=>{
    validate(m&&text(m.label,48),'Each label needs a name.')
    const {x,y,w,h,label,source,kind,slice,points}=m
    const mark={label,...(text(source,160)?{source}:{})}
    validate(integer(slice??0,count-1),'Slice outside series.')
    if(slice!=null)mark.slice=slice
    if(kind!=null)mark.kind=kind
    if(!kind||kind==='rect'||kind==='ellipse'){
      validate([x,y,w,h].every(v=>integer(v,1000000))&&w&&h,'Invalid ROI.')
      return {...mark,x,y,w,h}
    }
    validate(['line','angle','polygon','freehand','point','brush','erase'].includes(kind),'Unknown tool.')
    const exact={line:2,angle:3,point:1}[kind]
    validate(Array.isArray(points)&&points.length<=50000&&
      (exact?points.length===exact:points.length>=(['brush','erase'].includes(kind)?1:3))&&
      points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>integer(v,1000000))),'Invalid annotation geometry.')
    if(['brush','erase'].includes(kind)){
      validate(integer(m.size,250)&&m.size)
      mark.size=m.size
    }
    return {...mark,points}
  }))
}
// Runs are [row-major start, length, one-based label] in each native slice.
function validateSegments(seg,meta){
  validate(meta.mod!==2&&meta.count>1&&meta.width*meta.height*meta.count<=128*1024*1024)
  validate(seg&&Array.isArray(seg.labels)&&seg.labels.length>0&&seg.labels.length<=8&&seg.labels.every(s=>text(s,48)),'Invalid segment labels.')
  validate(Array.isArray(seg.slices)&&seg.slices.length<=meta.count)
  let last=-1
  const slices=seg.slices.map(slice=>{
    validate(slice&&integer(slice.z,meta.count-1)&&slice.z>last,'Invalid segmentation slice.')
    last=slice.z
    const {z,runs}=slice
    validate(Array.isArray(runs)&&runs.length>0&&runs.length%3===0)
    let end=0
    for(let i=0;i<runs.length;i+=3){
      const start=runs[i],length=runs[i+1],label=runs[i+2]
      validate(Number.isInteger(start)&&start>=end&&Number.isInteger(length)&&length>0&&
        start+length<=meta.width*meta.height&&integer(label,seg.labels.length)&&label>0,'Invalid segmentation run.')
      end=start+length
    }
    return {z,runs}
  })
  return {labels:seg.labels,slices}
}
function caseInfo(b){
  validate(text(b.patient,64)&&text(b.study,100),'Enter a coded patient ID and study.')
  return {patient:b.patient.trim(),study:b.study.trim()}
}
function examDetails(b){
  const {study}=b,examDate=b.examDate??'',diagnosis=b.diagnosis??''
  validate(text(study,100),'Enter an exam reference.')
  validate(typeof diagnosis==='string'&&diagnosis.length<=500,'Diagnosis must be at most 500 characters.')
  validate(typeof examDate==='string'&&(!examDate||(/^\d{4}-\d{2}-\d{2}$/.test(examDate)&&
    Number.isFinite(Date.parse(examDate))&&new Date(examDate).toISOString().slice(0,10)===examDate)),'Invalid exam date.')
  return [study.trim(),examDate,diagnosis.trim()]
}

function createExam(db,meta,creator,details){
  const {lastInsertRowid}=db.prepare('INSERT INTO exams(project,patient,studyUID,creator,study,examDate,diagnosis) VALUES(?,?,?,?,?,?,?)')
    .run(meta.project,meta.patient,meta.studyUID||null,creator,...examDetails(details))
  return lastInsertRowid
}

// Preserve existing grouping within a project. A study UID takes precedence over a typed reference.
function initializeExams(db){
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='task_exams'").get())return
  db.exec(`CREATE TABLE exams(
    id INTEGER PRIMARY KEY AUTOINCREMENT,project INTEGER NOT NULL REFERENCES projects(id),
    patient TEXT NOT NULL,studyUID TEXT,creator TEXT NOT NULL,study TEXT NOT NULL,
    examDate TEXT NOT NULL,diagnosis TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1);
    CREATE UNIQUE INDEX exam_study ON exams(project,patient,studyUID) WHERE studyUID IS NOT NULL;
    CREATE TABLE task_exams(task INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      exam INTEGER NOT NULL REFERENCES exams(id));
    CREATE INDEX exam_members ON task_exams(exam);
    CREATE TRIGGER remove_empty_exam AFTER DELETE ON task_exams BEGIN
      DELETE FROM exams WHERE id=OLD.exam AND NOT EXISTS(SELECT 1 FROM task_exams WHERE exam=OLD.exam);
    END;`)
  const groups=new Map()
  const link=db.prepare('INSERT INTO task_exams(task,exam) VALUES(?,?)')
  for(const row of db.prepare('SELECT id,creator,metadata FROM tasks ORDER BY id DESC').all()){
    const meta=JSON.parse(row.metadata)
    if(meta.sample!=null&&!meta.patient){
      meta.patient='DEMO-'+String(meta.sample+1).padStart(3,'0')
      meta.study='Synthetic study '+(1+Math.floor((1048-row.id)/9))
    }
    if(!meta.patient||!meta.study)continue
    const key=JSON.stringify([meta.project,meta.patient,meta.studyUID||null,meta.studyUID?null:meta.study])
    if(!groups.has(key))groups.set(key,createExam(db,meta,row.creator,meta))
    link.run(row.id,groups.get(key))
  }
}

const examJoin='SELECT e.* FROM exams e JOIN task_exams x ON e.id=x.exam JOIN tasks t ON x.task=t.id WHERE '
const examSQL=examJoin+'x.task=?'
function examFields(exam,user){
  return exam?{patient:exam.patient,examId:exam.id,examRevision:exam.revision,study:exam.study,examDate:exam.examDate,
    diagnosis:exam.diagnosis,canEditExam:user.role==='admin'||user.id===exam.creator}:{}
}
function linkExam(db,id,meta,b,user){
  let exam
  if(b.parentTask!=null){
    validate(integer(b.parentTask,Number.MAX_SAFE_INTEGER))
    exam=db.prepare(examSQL+' AND (? OR t.owner=?)').get(b.parentTask,Number(user.role==='admin'),user.id)
    validate(exam&&exam.id===b.examId&&exam.project===meta.project&&exam.patient===meta.patient,'Select an available exam for this patient.')
    validate(!meta.studyUID||!exam.studyUID||meta.studyUID===exam.studyUID,'Different DICOM study. Create a new exam for this series.')
  }
  if(meta.studyUID){
    const existing=db.prepare('SELECT id FROM exams WHERE project=? AND patient=? AND studyUID=?').get(meta.project,meta.patient,meta.studyUID)
    if(existing&&existing.id!==exam?.id){
      validate(!exam&&!b.newExam,'This DICOM study already has an exam. Use Add series on that exam.')
      exam=db.prepare(examJoin+'e.id=?'+' AND (? OR t.owner=?)').get(existing.id,Number(user.role==='admin'),user.id)
      validate(exam,'Select an available exam for this patient.')
    }
    if(exam&&!exam.studyUID)db.prepare('UPDATE exams SET studyUID=? WHERE id=?').run(meta.studyUID,exam.id)
  }
  if(b.folderImport&&exam){
    const duplicate=db.prepare(`SELECT 1 FROM task_exams x JOIN tasks t ON t.id=x.task
      WHERE x.exam=? AND json_extract(t.metadata,'$.seriesUID')=? LIMIT 1`).get(exam.id,meta.seriesUID)
    validate(!duplicate,'Series already imported')
  }
  const examId=exam?.id??createExam(db,meta,user.id,{...b,study:meta.study})
  db.prepare('INSERT INTO task_exams(task,exam) VALUES(?,?)').run(id,examId)
}

function fileInfo(b,bytes){
  validate(bytes?.length>0&&bytes.length<=80*1024*1024,'Choose a slice up to 80 MiB.')
  validate(['image/png','image/jpeg','application/dicom'].includes(b.mime))
  if(!b.frames){
    validate(b.parts==null&&(b.frameNumber==null||b.frameNumber===1))
    return JSON.stringify(frame(b))
  }
  validate(Array.isArray(b.frames)&&b.frames.length>0&&b.frames.length<=10000)
  const numbers=new Set()
  const frames=b.frames.map(f=>{
    validate(f&&integer(f.idx,9999)&&integer(f.frameNumber-1,b.frames.length-1)&&Number.isInteger(f.frameNumber))
    numbers.add(f.frameNumber)
    return {...frame(f),idx:f.idx}
  })
  validate(numbers.size===frames.length,'Duplicate frame number.')
  if(b.parts!=null)validate(b.mime==='application/dicom'&&frames.length>1&&integer(b.parts,32)&&b.parts>=2&&bytes.length<=16*1024*1024)
  return JSON.stringify({frames,parts:b.parts})
}
function frame(b){
  const {width,height,uid,position,instance,spacing,frameNumber,step,temporal,frameOfReference,orientation,xyz}=b
  for(const [v,n] of [[orientation,6],[xyz,3]])if(v!=null)validate(Array.isArray(v)&&v.length===n&&v.every(Number.isFinite))
  validate(integer(width,65535)&&integer(height,65535)&&width*height>0&&width*height<=32000000)
  if(spacing!=null)validate(Array.isArray(spacing)&&spacing.length===2&&spacing.every(n=>Number.isFinite(n)&&n>0))
  return {width,height,spacing,orientation,xyz,step:Number.isFinite(step)?step:null,
    frameNumber:integer(frameNumber,10000)&&frameNumber||1,frameOfReference:text(frameOfReference,80)?frameOfReference:null,
    temporal:integer(temporal,4294967295)||text(temporal,64)?temporal:null,uid:text(uid,80)?uid:null,
    position:Number.isFinite(position)?position:null,instance:Number.isFinite(instance)?instance:null}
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
    const exam=db.prepare(examSQL)
    const tasks=db.prepare('SELECT '+columns+' FROM tasks '+(admin?'':'WHERE owner=?')+' ORDER BY id DESC')
      .all(...(admin?[]:[user.id])).map(({metadata,...row})=>({...JSON.parse(metadata),...row,...examFields(exam.get(row.id),user)}))
    return {tasks,projects}
  }
  if(route==='/projects')return {id:project(db,b.name)}
  if(['/tasks/slice','/tasks/commit','/tasks/cancel'].includes(route)){
    const {batch,idx,owner,count}=b
    validate(typeof batch==='string'&&/^[a-z0-9-]{32,64}$/i.test(batch))
    if(route==='/tasks/cancel'){
      db.prepare('DELETE FROM slices WHERE uploader=? AND batch=? AND task IS NULL').run(user.id,batch)
      return {ok:true}
    }
    if(route==='/tasks/slice'){
      validate(integer(idx,9999))
      if(b.part!=null){
        validate(integer(b.part,31)&&integer(b.parts,32)&&b.part<b.parts&&bytes?.length>0&&bytes.length<=16*1024*1024)
        if(b.part>0){
          const parent=db.prepare('SELECT info FROM slices WHERE uploader=? AND batch=? AND idx=? AND task IS NULL').get(user.id,batch,idx)
          validate(parent&&JSON.parse(parent.info).parts===b.parts,'Invalid multi-frame upload.')
          const added=db.prepare('INSERT OR IGNORE INTO slice_parts VALUES(?,?,?,?,?)').run(user.id,batch,idx,b.part,bytes)
          validate(added.changes,'Duplicate file part.')
          return {ok:true}
        }
      }
      if(idx===0)db.exec('DELETE FROM slices WHERE task IS NULL AND created < unixepoch()-86400')
      const info=fileInfo(b,bytes)
      const inserted=db.prepare('INSERT OR IGNORE INTO slices(uploader,batch,idx,mime,info,bytes) VALUES(?,?,?,?,?,?)')
        .run(user.id,batch,idx,b.mime,info,bytes)
      validate(inserted.changes,'Duplicate slice in this upload.')
      return {ok:true}
    }
    validate(integer(count,10000)&&count>0)
    validate(users.some(u=>u.id===owner&&!u.disabled)&&(admin||owner===user.id),'Choose an active assignee.')
    const files=db.prepare('SELECT idx,info FROM slices WHERE uploader=? AND batch=? AND task IS NULL ORDER BY idx').iterate(user.id,batch)
    const frames=new Map()
    let fileCount=0
    for(const {idx,info} of files){
      validate(idx===fileCount++,'Incomplete series.')
      const item=JSON.parse(info)
      if(item.parts){
        const {n}=db.prepare('SELECT COUNT(*) AS n FROM slice_parts WHERE uploader=? AND batch=? AND idx=?').get(user.id,batch,idx)
        validate(n===item.parts-1,'Incomplete DICOM file.')
      }
      for(const entry of item.frames||[{...item,idx}]){
        const {idx:logical,...data}=entry
        validate(integer(logical,count-1)&&!frames.has(logical),'Incomplete series.')
        frames.set(logical,{...data,file:idx,parts:item.parts})
      }
    }
    validate(frames.size===count,'Incomplete series.')
    const {width,height}=frames.get(0)
    for(const f of frames.values())validate(f.width===width&&f.height===height,'Inconsistent image dimensions.')
    validate(typeof b.preview==='string'&&b.preview.length<100000&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(b.preview))
    const meta={...metadata(b,db),...caseInfo(b),count,fileCount,width,height,preview:b.preview,
      studyUID:text(b.studyUID,80)?b.studyUID:null,seriesUID:text(b.seriesUID,80)?b.seriesUID:null,
      ordering:text(b.ordering,48)?b.ordering:'File order'}
    if(b.folderImport){
      validate(meta.studyUID&&meta.seriesUID,'Missing or invalid patient ID, study UID or series UID')
      meta.hasVolume=b.hasVolume===true&&meta.count>1&&meta.mod!==2
    }
    const {lastInsertRowid:id}=db.prepare("INSERT INTO tasks(owner,metadata,marks,creator) VALUES(?,?,'[]',?)").run(owner,JSON.stringify(meta),user.id)
    linkExam(db,id,meta,b,user)
    if(fileCount<count){
      const add=db.prepare('INSERT INTO frame_map(task,idx,file,info) VALUES(?,?,?,?)')
      for(const [idx,f] of frames)add.run(id,idx,f.file,JSON.stringify(f))
    }
    db.prepare('UPDATE slices SET task=? WHERE uploader=? AND batch=? AND task IS NULL').run(id,user.id,batch)
    return {id}
  }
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
        db.prepare('DELETE FROM task_exams WHERE task=?').run(b.id)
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
  const mapped=meta.fileCount<meta.count
  if(route==='/tasks/read'){
    const {marks}=db.prepare('SELECT marks FROM tasks WHERE id=?').get(b.id)
    const frames=meta.count?db.prepare(mapped?'SELECT info FROM frame_map WHERE task=? ORDER BY idx':'SELECT info FROM slices WHERE task=? ORDER BY idx').all(b.id).map(f=>JSON.parse(f.info)):null
    const segmentation=JSON.parse(db.prepare('SELECT data FROM segmentations WHERE task=?').get(b.id)?.data||'null')
    return {...meta,...examFields(db.prepare(examSQL).get(b.id),user),id:b.id,owner:row.owner,revision:row.revision,marks:JSON.parse(marks),frames,segmentation}
  }
  if(route==='/tasks/image'){
    validate(integer(b.slice??0,(meta.count||1)-1),'Slice outside series.')
    const index=mapped?db.prepare('SELECT file FROM frame_map WHERE task=? AND idx=?').get(b.id,b.slice??0)?.file:b.slice??0
    if(b.part){
      validate(mapped&&integer(b.part,31))
      const part=db.prepare('SELECT p.bytes AS image,s.mime FROM slices s JOIN slice_parts p USING(uploader,batch,idx) WHERE s.task=? AND s.idx=? AND p.part=?').get(b.id,index,b.part)
      validate(part,'Invalid file part.')
      return part
    }
    const file=meta.count?db.prepare('SELECT bytes AS image,mime FROM slices WHERE task=? AND idx=?').get(b.id,index):db.prepare('SELECT image,mime FROM tasks WHERE id=?').get(b.id)
    if(!file?.image)return {error:'No uploaded image.',status:404}
    return file
  }
  if(row.revision!==b.revision)return {status:409,error:'This task changed elsewhere. Export any unsaved labels, then close and reopen the task.'}
  if(route==='/tasks/exam'){
    const exam=db.prepare(examSQL).get(b.id)
    validate(exam&&exam.id===b.examId,'Select an available exam for this patient.')
    if(!admin&&exam.creator!==user.id)return {status:403,error:'Only the creator or an admin can edit this exam.'}
    if(exam.revision!==b.examRevision)return {status:409,error:'Exam changed elsewhere. Reload before editing.'}
    db.prepare('UPDATE exams SET study=?,examDate=?,diagnosis=?,revision=revision+1 WHERE id=?').run(...examDetails(b),exam.id)
    return {ok:true}
  }
  if(route==='/tasks/delete'){
    if(!admin&&row.creator!==user.id)return {status:403,error:'Only the creator or an admin can delete this task.'}
    db.prepare('DELETE FROM tasks WHERE id=?').run(b.id)
  }else if(route==='/tasks/edit'){
    validate(b.owner===row.owner||(admin&&users.some(u=>u.id===b.owner&&!u.disabled)),'Only admins can reassign tasks to active users.')
    const exam=db.prepare(examSQL).get(b.id)
    if(exam)Object.assign(meta,{patient:exam.patient,study:exam.study})
    if(b.patient||b.study)Object.assign(meta,caseInfo(b))
    if(meta.count)validate(b.mod===meta.mod,'Series modality cannot change.')
    Object.assign(meta,metadata(b,db))
    if(exam&&exam.patient===meta.patient&&exam.project===meta.project){
      meta.study=exam.study
    }else if(meta.patient){
      if(exam)db.prepare('DELETE FROM task_exams WHERE task=?').run(b.id)
      linkExam(db,b.id,meta,{study:meta.study,newExam:true},user)
    }
    db.prepare('UPDATE tasks SET owner=?,metadata=?,revision=revision+1 WHERE id=?').run(b.owner,JSON.stringify(meta),b.id)
  }else if(route==='/tasks/annotate'){
    validate(integer(b.state,3))
    const saved=annotations(b.marks,meta.count||1)
    if(b.reviewed!=null){
      validate(Array.isArray(b.reviewed)&&b.reviewed.every(i=>integer(i,(meta.count||1)-1)))
      meta.reviewed=[...new Set(b.reviewed)]
    }
    let segmentation
    if(b.segmentation!==undefined){
      segmentation=validateSegments(b.segmentation,meta)
      db.prepare('INSERT OR REPLACE INTO segmentations(task,data) VALUES(?,?)').run(b.id,JSON.stringify(segmentation))
    }else segmentation=JSON.parse(db.prepare('SELECT data FROM segmentations WHERE task=?').get(b.id)?.data||'null')
    const labeled=new Set(b.marks.map(m=>m.slice??0))
    for(const {z} of segmentation?.slices||[])labeled.add(z)
    meta.labeled=labeled.size
    meta.state=b.state
    db.prepare('UPDATE tasks SET metadata=?,marks=?,revision=revision+1 WHERE id=?').run(JSON.stringify(meta),saved,b.id)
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
