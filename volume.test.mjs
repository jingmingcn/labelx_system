import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {phantom} from './phantom.mjs'
import {dicomSource,orderSeries} from './imaging.mjs'
import {decompress} from './codecs.mjs'
import {geometry,project,samplePlane} from './volume.mjs'

for(const codec of ['native','jls','j2k']){
  test(codec+' multi-frame MR preserves frame identity, shared spacing and position',async()=>{
    const source=dicomSource(await phantom(codec))
    const frames=source.frames.map(f=>({...f,file:source}))
    assert.equal(orderSeries(frames),'Image position')
    assert.deepEqual(frames.map(f=>f.frameNumber),[4,3,2,1])
    assert.deepEqual(geometry(frames).extent,[64,64,8])
    assert.equal((await source.decode(3)).values[0],3)
    assert.equal((await source.decode(2)).values[32*64+32],702)
    assert.throws(()=>source.decode(4),/outside/)
  })
}
test('JPEG lossless decoder reads its bundled reference dataset',async()=>{
  const bytes=readFileSync('node_modules/jpeg-lossless-decoder-js/tests/data/jpeg_lossless_sel1.dcm')
  const image=await dicomSource(new Uint8Array(bytes)).decode()
  assert.equal(image.values.length,65536)
  assert.ok(image.hi>image.lo)
})
test('RLE reconstructs high and low byte planes, rejects truncated runs',async()=>{
  const b=new Uint8Array(69)
  b.set([2,0,0,0,64,0,0,0,66])
  b.set([255,1,1,2,3],64)
  assert.deepEqual([...await decompress('rle',b,2,1,16)],[258,259])
  await assert.rejects(decompress('rle',b.slice(0,-1),2,1,16))
})
test('volume rejects temporal and nonuniform stacks and renders a rotated projection',()=>{
  const frames=[0,1,2].map(position=>({width:5,height:5,spacing:[1,1],position}))
  const {dims,extent}=geometry(frames)
  const data=new Float32Array(75)
  samplePlane(data,dims,0,{width:5,height:5,values:Float32Array.from({length:25},(_,i)=>i===11?1:0)})
  const params={yaw:0,pitch:0,cut:0,opacity:40,mode:'mip',threshold:.1,zoom:1,low:0,high:1,size:32}
  const render=opts=>project({data,dims,extent},{...params,...opts})
  assert.ok(render({}).some((v,i)=>i%4===0&&v>0))
  assert.notDeepEqual(render({}),render({yaw:1}))
  assert.ok(render({mode:'volume'}).some((v,i)=>i%4===0&&v>0))
  frames[2].position=5
  assert.throws(()=>geometry(frames),/spatial/)
  frames[2].position=2;frames[0].temporal=2
  assert.throws(()=>geometry(frames),/spatial/)
})
test('baseline monochrome JPEG uses the grayscale component and validates dimensions',async()=>{
  // 8 x 8 gray swatch encoded with ImageMagick.
  const bytes=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AJ//Z','base64')
  const gray=await decompress('baseline',bytes,8,8,8)
  assert.equal(gray.length,64)
  assert.ok(gray.every(x=>x>=125&&x<=129))
  await assert.rejects(decompress('baseline',bytes,16,8,8))
})
