import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scanFolder} from './folder.mjs'
import {phantom} from './phantom.mjs'
import {openSource} from './imaging.mjs'
import {buildVolume,project} from './volume.mjs'

async function image(tags={},count=3,codec='native'){
  return new File([await phantom(codec,count,32,{patient:'P1',date:'20260304',...tags})],'IM0001')
}

test('folder groups by all three IDs regardless of names, orders planes and builds distinct 3D volumes',async()=>{
  const files=await Promise.all([
    image({offset:2,uid:'1.2.4'},1),image({patient:'P2'},4,'jls'),
    image({study:'1.2.12',modality:'CT'}),image({series:'1.3.5'}),image({uid:'1.2.3'},1)
  ])
  const {series,issues}=await scanFolder(files)
  assert.equal(issues.size,0)
  assert.equal(series.length,4)
  assert.equal(series.filter(g=>g.patient==='P1').length,3)
  assert.equal(series.filter(g=>g.study==='2.25.12').length,3)
  assert.deepEqual(series.find(g=>g.frames.length===2).frames.map(f=>f.uid),['1.2.3','1.2.4'])
  for(const g of series){
    assert.equal(g.examDate,'2026-03-04')
    assert.equal(g.ordering,'Image position')
    const v=await buildVolume(g.frames,g.ordering,async i=>{
      const f=g.frames[i]
      return (await openSource(f.file)).decode(f.frameNumber-1)
    })
    assert.deepEqual(v.dims,[32,32,g.frames.length])
    assert.deepEqual(v.extent,[32,32,g.frames.length*2])
    const pixels=project(v,{size:32,yaw:.55,pitch:-.36,zoom:1.2,cut:0,threshold:.2,opacity:42,mode:'volume',low:v.low,high:v.high})
    assert.ok(pixels.some((v,i)=>i%4===0&&v>0))
  }
})

test('invalid files, duplicate instances and 2D stacks are isolated from other series',async()=>{
  const file=await image()
  const {series,issues}=await scanFolder([file,file,await image({patient:''}),await image({study:''}),
    await image({series:''}),new File(['text'],'README'),new File([],'DICOMDIR'),
    await image({patient:'P2'},1),await image({patient:'P3',modality:'DX'}),
    await image({patient:'P4',uid:'1.1',offset:8},1),await image({patient:'P4',uid:'1.2'},2)])
  assert.equal([...issues.values()].reduce((a,b)=>a+b),5)
  assert.match(series[0].error,/duplicate/)
  assert.equal(series.length,4)
  assert.ok(series.every(g=>!g.volume))
  assert.match(series[3].warning,/uniform spacing/)
})
