import test from 'node:test'
import assert from 'node:assert/strict'
import {gridFor,planes,stroke,pack,unpack,swap,reslice,rgb,interpolate} from './mpr.mjs'

const frames=Array.from({length:5},(_,z)=>({width:7,height:9,spacing:[1,.5],position:2*z,orientation:[1,0,0,0,1,0]}))
const grid=gridFor(frames,'Image position')
const idx=(x,y,z)=>x+7*(y+9*z)

test('LPS transform preserves spacing, rotated and oblique directions and source voxels',()=>{
  assert.deepEqual(grid.patient([5,6,3]),[1,2,2])
  const rotated=gridFor(frames.map(f=>({...f,orientation:[0,1,0,0,0,-1]})),'Image position')
  assert.deepEqual(rotated.patient([5,6,3]),[-2,1,-2])
  const s=Math.SQRT1_2
  const oblique=gridFor(frames.map(f=>({...f,orientation:[s,s,0,-s,s,0]})),'Image position')
  const point=[2.3,4,1]
  oblique.voxel(oblique.patient(point)).forEach((v,i)=>assert.ok(Math.abs(v-point[i])<1e-6))
  assert.equal(gridFor(frames,'Instance number').oriented,false)
  assert.throws(()=>gridFor(frames.map(f=>({...f,width:8192,height:8192})),'Image position'),/MPR supports/)
})

test('all three planes share a voxel and use discrete label IDs with continuous intensity',()=>{
  const values=Float32Array.from({length:grid.length},(_,i)=>i)
  const mask=new Uint8Array(grid.length)
  mask[idx(5,6,3)]=2
  const cursor=grid.patient([5,6,3])
  for(const plane of planes){
    const width=grid.count[plane.u],height=grid.count[plane.v]
    const image={width,height,data:new Uint8ClampedArray(width*height*4)}
    reslice(grid,values,mask,plane,cursor,image,[256,128],false,1)
    const u=[5,6,3][plane.u],v=plane.sign===1?6:1
    const offset=(u+v*width)*4
    assert.deepEqual([...image.data.slice(offset,offset+3)],rgb[2])
  }
  assert.equal(interpolate(values,grid.dims,1.5,2,2),idx(1,2,2)+.5)
})

test('physical 3D strokes span slices, respect the active eraser and round-trip through sparse storage and undo',()=>{
  const mask=unpack(grid),change=new Map()
  stroke(grid,mask,change,[0,0,0],[0,0,0],2,1,false)
  assert.equal(mask[idx(3,4,1)],1)
  assert.equal(mask[idx(3,4,0)],0)
  assert.equal(mask[idx(0,4,2)],1)
  assert.equal(mask[idx(3,7,2)],0)
  const second=new Map()
  stroke(grid,mask,second,[-1,0,0],[1,0,0],.3,2,false)
  for(let x=1;x<=5;x++)assert.equal(mask[idx(x,4,2)],2)
  swap(mask,second);assert.equal(mask[idx(3,4,2)],1)
  swap(mask,second);assert.equal(mask[idx(3,4,2)],2)
  stroke(grid,mask,new Map(),[0,0,0],[0,0,0],2,1,true)
  const stored=pack(grid,mask,['First','第二'])
  assert.deepEqual(stored.slices,[{z:2,runs:[idx(1,4,0),5,2]}])
  assert.deepEqual(unpack(grid,stored),mask)
})
