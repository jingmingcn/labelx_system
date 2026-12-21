// Decoders are bundled locally and loaded only for the selected transfer syntax.
const prefix='1.2.840.10008.1.2.'
const types=new Map([['4.50','baseline'],['4.57','lossless'],['4.70','lossless'],
  ['4.80','jls'],['4.81','jls'],['4.90','j2k'],['4.91','j2k'],['5','rle']])
export function codecFor(uid){
  const codec=uid.startsWith(prefix)&&types.get(uid.slice(prefix.length))
  if(!codec)throw Error('Unsupported DICOM compression: '+uid)
  return codec
}
function check(ok){if(!ok)throw Error('Invalid compressed frame or inconsistent image dimensions.')}

function unpackRLE(bytes,count,planes){
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  check(bytes.length>=64&&header.getUint32(0,true)===planes)
  const result=planes===1?new Uint8Array(count):new Uint16Array(count)
  for(let p=0;p<planes;p++){
    let i=header.getUint32(4+p*4,true),out=0
    const end=p+1===planes?bytes.length:header.getUint32(8+p*4,true)
    check(i>=64&&end<=bytes.length)
    while(i<end&&out<count){
      const code=bytes[i++]
      if(code===128)continue
      const repeat=code>128,n=repeat?257-code:code+1
      check(i+(repeat?1:n)<=end&&out+n<=count)
      for(let j=0;j<n;j++)result[out++]|=bytes[i+(repeat?0:j)]<<(8*(planes-p-1))
      i+=repeat?1:n
    }
    check(out===count)
  }
  return result
}

// Check the encoded dimensions before letting a codec allocate its output.
function checkHeader(codec,bytes,width,height,bits){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const u16=i=>view.getUint16(i)
  if(codec==='j2k'){
    check(bytes.length>=43&&view.getUint32(0)===0xff4fff51&&u16(40)===1)
    check(view.getUint32(8)-view.getUint32(16)===width&&view.getUint32(12)-view.getUint32(20)===height&&(bytes[42]&127)<bits)
    return
  }
  check(u16(0)===0xffd8)
  for(let i=2;i+10<bytes.length;){
    if(bytes[i]===255&&bytes[i+1]===255){i++;continue}
    const marker=u16(i),len=u16(i+2)
    check(len>=2&&i+2+len<=bytes.length)
    if(marker===({baseline:0xffc0,lossless:0xffc3,jls:0xfff7})[codec]){
      check(bytes[i+4]<=bits&&u16(i+5)===height&&u16(i+7)===width&&bytes[i+9]===1)
      return
    }
    check(marker!==0xffda)
    i+=len+2
  }
  check(false)
}
let charls,openjpeg
export async function decompress(codec,bytes,width,height,bits){
  const count=width*height
  if(codec==='rle')return unpackRLE(bytes,count,bits/8)
  checkHeader(codec,bytes,width,height,bits)
  if(codec==='baseline'){
    const jpeg=await import('jpeg-js')
    const image=jpeg.default.decode(bytes,{useTArray:true,formatAsRGBA:false,tolerantDecoding:false,maxResolutionInMP:32})
    check(image.width===width&&image.height===height)
    return Uint8Array.from({length:count},(_,i)=>image.data[3*i])
  }
  if(codec==='lossless'){
    const {Decoder}=await import('jpeg-lossless-decoder-js')
    const result=new Decoder().decode(bytes.buffer,bytes.byteOffset,bytes.byteLength,bits/8)
    check(result?.length===count)
    return result
  }
  const lib=codec==='jls'
    ?await (charls??=import('@cornerstonejs/codec-charls/decode').then(m=>m.default()))
    :await (openjpeg??=import('@cornerstonejs/codec-openjpeg/decode').then(m=>m.default()))
  const decoder=codec==='jls'?new lib.JpegLSDecoder():new lib.J2KDecoder()
  try{
    decoder.getEncodedBuffer(bytes.length).set(bytes)
    decoder.decode()
    const info=decoder.getFrameInfo(),buf=decoder.getDecodedBuffer()
    check(info.width===width&&info.height===height&&info.componentCount===1&&info.bitsPerSample<=bits)
    const copy=Uint8Array.from(buf)
    check(copy.length===count*(info.bitsPerSample>8?2:1))
    return info.bitsPerSample>8?new Uint16Array(copy.buffer):copy
  }finally{decoder.delete()}
}
