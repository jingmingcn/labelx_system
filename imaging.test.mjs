import test from 'node:test'
import assert from 'node:assert/strict'
import {orderSeries,measurement} from './imaging.mjs'

test('sort oblique-plane stacks by projection, reject mixed patients and repeated positions',()=>{
  const frames=[3,1,2].map(x=>({dicom:true,orientation:[0,1,0,0,0,1],xyz:[x,0,0],patientID:'P'}))
  assert.equal(orderSeries(frames),'Image position')
  assert.deepEqual(frames.map(f=>f.position),[1,2,3])
  assert.throws(()=>orderSeries([...frames,frames[0]]),/Repeated/)
  frames[1].patientID='Q'
  assert.throws(()=>orderSeries(frames),/one patient/)
  const files=['s10','s2'].map(name=>({file:{name}}))
  orderSeries(files)
  assert.equal(files[0].file.name,'s2')
})
test('measurements apply row and column spacing, support drafts and pixel fallback',()=>{
  const points=[[6,0],[0,0],[0,4]]
  assert.equal(measurement({kind:'angle',points:points.slice(0,2)}),'')
  assert.equal(measurement({kind:'angle',points}),'90.0°')
  assert.equal(measurement({kind:'polygon',points},[1,.5]),'6.0 mm²')
  assert.equal(measurement({kind:'line',points:[points[0],points[2]]},[1,.5]),'5.0 mm')
  assert.equal(measurement({kind:'line',points}),'6.0 px')
})

import {parseSlice} from './imaging.mjs'
test('decode native signed 12-bit CT stored in 16 bits and apply rescale tags',()=>{
  const pair=n=>Buffer.from([n&255,n>>8])
  function tag(group,id,vr,value){
    const bytes=typeof value==='string'?Buffer.from(value+(value.length%2?' ':'')):value
    return Buffer.concat([pair(group),pair(id),Buffer.from(vr),vr==='OW'?Buffer.concat([pair(0),pair(bytes.length),pair(0)]):pair(bytes.length),bytes])
  }
  const file=Buffer.concat([Buffer.alloc(128),Buffer.from('DICM'),
    tag(2,16,'UI','1.2.840.10008.1.2.1\0'),tag(8,96,'CS','CT'),
    tag(40,2,'US',pair(1)),tag(40,4,'CS','MONOCHROME2'),
    tag(40,16,'US',pair(1)),tag(40,17,'US',pair(2)),tag(40,48,'DS','1\\0.5'),
    tag(40,256,'US',pair(16)),tag(40,257,'US',pair(12)),tag(40,259,'US',pair(1)),
    tag(40,4178,'DS','-100'),tag(40,4179,'DS','2'),
    tag(0x7fe0,16,'OW',Buffer.concat([pair(4095),pair(100)]))])
  const f=parseSlice(new Uint8Array(file),true)
  assert.deepEqual([...f.values],[-102,100])
  assert.deepEqual(f.spacing,[1,.5])
  assert.equal(f.hu,true)
})
