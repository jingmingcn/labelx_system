import test from 'node:test'
import assert from 'node:assert/strict'
import dicom from 'dicom-parser'
import {readSeg,writeSeg} from './dicom-seg.mjs'
import {readNifti,writeNifti,gzip,maskBytes} from './nifti.mjs'
import {maskSpace,sourceFrame} from './mask-space.mjs'
import {phantom} from './phantom.mjs'
import {dicomSource,orderSeries} from './imaging.mjs'

const frames=Array.from({length:4},(_,z)=>({width:7,height:5,xyz:[7+1.2*z,-20,31+1.6*z],
  orientation:[.8,0,-.6,0,1,0],spacing:[.9,.6],thickness:1.5,uid:'2.25.193',
  sopClass:'1.2.840.10008.5.1.4.1.1.4.1',frameNumber:4-z,frameCount:4,
  studyUID:'2.25.12',seriesUID:'2.25.13',frameOfReference:'2.25.34'}))
const space=maskSpace(frames)
const mask=new Uint8Array(space.length)
mask[3]=1;mask[39]=2;mask[44]=1;mask[136]=2
const labels=['Region','测试区']
const single=maskSpace(frames.map((f,z)=>({...f,sopClass:'1.2.840.10008.5.1.4.1.1.2',uid:'2.25.4'+z,frameNumber:1,frameCount:1})))
test('SEG packs non-byte-aligned planes, preserves names, positions and source references',()=>{
  for(const grid of [space,single]){
    const bytes=writeSeg(grid,mask,labels)
    const data=dicom.parseDicom(bytes)
    const shared=data.elements.x52009229.items[0].dataSet
    const measures=shared.elements.x00289110.items[0].dataSet
    assert.equal(measures.string('x00280030'),'0.9\\0.6')
    assert.equal(measures.string('x00180050'),'1.5')
    assert.equal(measures.string('x00180088'),'2')
    assert.equal(data.string('x00200052'),frames[0].frameOfReference)
    const pixels=data.elements.x7fe00010.dataOffset
    assert.ok(bytes[pixels] & (1<<3))
    assert.ok(bytes[pixels+5] & (1<<4))
    const refs=data.elements.x52009230.items.map(g=>g.dataSet.elements.x00089124.items[0].dataSet.elements.x00082112.items[0].dataSet)
    assert.deepEqual(refs.map(f=>f.string('x00081160')),grid===space?['4','3','3','1']:Array(4).fill(undefined))
    assert.deepEqual(readSeg(grid,bytes),{labels,mask})
  }
})
test('SEG rejects overlapping segments, wrong study, source, position and truncation',()=>{
  const bytes=writeSeg(space,mask,labels)
  for(const change of [{uid:'1.2.3'},{studyUID:'1.2.3'},{frameOfReference:'1.2.3'}]){
    assert.throws(()=>readSeg(maskSpace(frames.map(f=>({...f,...change}))),bytes))
  }
  assert.throws(()=>readSeg(space,bytes.slice(0,-3)))
  assert.throws(()=>readSeg(maskSpace(frames.map(f=>({...f,xyz:f.xyz.map(n=>n+1)}))),bytes))
  const data=dicom.parseDicom(bytes)
  const bit=2*35+9
  bytes[data.elements.x7fe00010.dataOffset+(bit>>>3)]|=1<<(bit%8)
  assert.throws(()=>readSeg(space,bytes),/non-overlapping/)
})
test('NIfTI scanner RAS, qform-only, UTF-8 names, and gzip round trip',async()=>{
  const bytes=writeNifti(space,mask,labels)
  const v=new DataView(bytes.buffer)
  const expected=[-.48,0,-1.2,-7,0,-.9,0,20,-.36,0,1.6,31]
  expected.forEach((n,j)=>assert.ok(Math.abs(v.getFloat32(280+4*j,true)-n)<1e-5))
  assert.deepEqual(readNifti(space,await maskBytes(new Blob([await gzip(bytes)]),space)),{mask,labels})
  v.setInt16(254,0,true)
  assert.deepEqual(readNifti(space,bytes),{mask,labels})
})
test('NIfTI accepts flipped voxels on the same grid and rejects origin or scale changes',()=>{
  const bytes=writeNifti(space,mask,labels)
  const v=new DataView(bytes.buffer)
  const offset=v.getFloat32(108,true)
  for(let i=offset;i<bytes.length;i+=7)bytes.subarray(i,i+7).reverse()
  for(let j=0;j<3;j++){
    const start=280+16*j,col=v.getFloat32(start,true)
    v.setFloat32(start,-col,true);v.setFloat32(start+12,v.getFloat32(start+12,true)+6*col,true)
  }
  assert.deepEqual(readNifti(space,bytes),{mask,labels})
  v.setFloat32(292,0,true)
  assert.throws(()=>readNifti(space,bytes),/geometry/)
  const other=writeNifti(space,mask,labels)
  new DataView(other.buffer).setFloat32(280,1,true)
  assert.throws(()=>readNifti(space,other),/geometry/)
  assert.throws(()=>readNifti(space,other.slice(0,-1)))
})
test('decoded Enhanced MR frames supply original geometry and references for both formats',async()=>{
  const source=dicomSource(await phantom('jls',4))
  const sorted=source.frames.slice()
  orderSeries(sorted)
  const grid=maskSpace(await Promise.all(sorted.map(async f=>sourceFrame(await source.decode(f.frameNumber-1)))))
  assert.deepEqual(grid.spacing,[1,1,2])
  const m=new Uint8Array(grid.length)
  m[4180]=1;m[9999]=2
  assert.deepEqual(readSeg(grid,writeSeg(grid,m,labels)),{mask:m,labels})
  assert.deepEqual(readNifti(grid,writeNifti(grid,m,labels)),{mask:m,labels})
  assert.throws(()=>maskSpace(frames.map(f=>({...f,orientation:null}))))
  assert.throws(()=>maskSpace(frames.slice().reverse()))
})
