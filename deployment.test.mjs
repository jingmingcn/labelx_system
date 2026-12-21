import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

test('container setup saves one hashed admin in the mounted directory and refuses repeats',t=>{
  const dir=mkdtempSync(join(tmpdir(),'voxel-init-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=input=>spawnSync(process.execPath,['scripts/init-admin.mjs'],{
    encoding:'utf8',input,env:{VOXEL_DATA_DIR:dir}
  })
  assert.notEqual(run('short').status,0)
  const password=randomUUID()
  const first=run(password+'\n')
  assert.equal(first.status,0,first.stderr)
  assert.ok(!first.stdout.includes(password))
  const path=join(dir,'accounts.json')
  const original=readFileSync(path,'utf8')
  assert.ok(!original.includes(password))
  assert.equal(statSync(path).mode&0o777,0o600)
  assert.equal(JSON.parse(original)[0].role,'admin')
  assert.notEqual(run(randomUUID()).status,0)
  assert.equal(readFileSync(path,'utf8'),original)
})

test('container mode requires a configured HTTPS origin and preexisting admin',t=>{
  const dir=mkdtempSync(join(tmpdir(),'voxel-guard-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const url of ['','http://voxel.test','https://voxel.test']){
    const result=spawnSync(process.execPath,['server.mjs'],{
      encoding:'utf8',timeout:5000,env:{VOXEL_CONTAINER:'1',VOXEL_ORIGIN:url,VOXEL_DATA_DIR:dir}
    })
    assert.equal(result.status,1)
    assert.match(result.stderr,/requires VOXEL_ORIGIN|exact HTTPS origin|Initialize the workspace/)
  }
})
