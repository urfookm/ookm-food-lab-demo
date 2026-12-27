// Source metadata is advisory, never a privacy verdict. Only explicit numeric
// camera fields are returned. The encoded JPEG is checked independently below.
const empty = status => ({status,focal_mm:null,equiv35_mm:null,zoom_ratio:null,orientation:null});
export function readExif(buf) {
  const d=new DataView(buf);
  if(d.byteLength<4||d.getUint16(0)!==0xffd8)return empty('unsupported');
  let out=empty('missing'),p=2;
  try {
    while(p<d.byteLength){
      if(d.getUint8(p++)!==255)throw Error('marker');
      while(p<d.byteLength&&d.getUint8(p)===255)p++;
      const marker=d.getUint8(p++);
      if(marker===0xda||marker===0xd9)break;
      const len=d.getUint16(p),b=p+2,end=p+len;
      if(len<2||end>d.byteLength)throw Error('segment');
      if(marker===0xe1&&end-b>=6&&d.getUint32(b)===0x45786966&&d.getUint16(b+4)===0){
        if(out.status==='parsed')throw Error('ambiguous EXIF');
        const t=b+6,order=d.getUint16(t),le=order===0x4949;
        if(!le&&order!==0x4d4d)throw Error('endian');
        const u16=x=>{if(x<t||x+2>end)throw Error('bounds');return d.getUint16(x,le)};
        const u32=x=>{if(x<t||x+4>end)throw Error('bounds');return d.getUint32(x,le)};
        if(u16(t+2)!==42)throw Error('TIFF');
        const seen=new Set();
        const parse=(off,depth)=>{
          if(off<8||seen.has(off))throw Error('IFD');seen.add(off);
          let q=t+off;const n=u16(q);q+=2;
          if(n>512||q+n*12+4>end)throw Error('IFD size');
          for(let j=0;j<n;j++){
            const e=q+j*12,tag=u16(e),type=u16(e+2),count=u32(e+4);
            if(count!==1)continue;
            if(tag===0x8769&&depth===0&&type===4){parse(u32(e+8),1);continue;}
            const map={0x112:'orientation',0x920a:'focal_mm',0xa405:'equiv35_mm',0xa404:'zoom_ratio'};
            if(!map[tag])continue;
            let v=null;
            if(type===3)v=u16(e+8);
            else if(type===4)v=u32(e+8);
            else if(type===5){const a=t+u32(e+8),num=u32(a),den=u32(a+4);v=den?num/den:null;}
            const max=tag===0x112?8:tag===0xa404?100:2000;
            if(Number.isFinite(v)&&v>0&&v<=max&&(tag!==0x112||Number.isInteger(v)))out[map[tag]]=v;
          }
        };
        parse(u32(t+4),0);out.status='parsed';
      }
      p=end;
    }
    return out;
  }catch{return empty('invalid');}
}

// Walk the complete standalone JPEG, including progressive/multiple scans.
// Strip all APP0–APP15 and COM from canvas output; don't copy their payloads.
// In verify mode reject every metadata segment; optionally accept only a
// fixed 14-byte thumbnail-free JFIF header on server-side legacy inputs.
export function inspectJPEG(input,{strip=false,allowJFIF=false,maxEdge=1536}={}) {
  const b=input instanceof Uint8Array?input:new Uint8Array(input);
  const fail=()=>{throw Error('JPEG 結構或私隱驗證失敗');};
  if(b.length<4||b[0]!==255||b[1]!==216)fail();
  let p=2,scan=false,scans=0,width=0,height=0,frame=false;
  const chunks=[b.subarray(0,2)];
  while(p<b.length){
    if(scan){
      const start=p;
      while(p<b.length){
        if(b[p++]!==255)continue;
        const f=p-1;
        while(p<b.length&&b[p]===255)p++;
        if(p===b.length)fail();
        const m=b[p];
        if(m===0||m>=0xd0&&m<=0xd7){p++;continue;}
        p=f;break;
      }
      chunks.push(b.subarray(start,p));scan=false;
      if(p===b.length)fail();
    }
    const start=p;
    if(b[p++]!==255)fail();
    while(p<b.length&&b[p]===255)p++;
    const m=b[p++];
    if(m===0xd9){
      if(!frame||!scans||p!==b.length)fail();
      chunks.push(Uint8Array.of(255,217));
      if(!strip)return {width,height};
      const len=chunks.reduce((n,x)=>n+x.length,0),out=new Uint8Array(len);
      let off=0;for(const x of chunks){out.set(x,off);off+=x.length;}
      return out;
    }
    if(p+2>b.length)fail();
    const len=b[p]*256+b[p+1],end=p+len,v=p+2;
    if(len<2||end>b.length)fail();
    const metadata=m===0xfe||m>=0xe0&&m<=0xef;
    if(metadata){
      const jfif=m===0xe0&&len===16&&b[v]===74&&b[v+1]===70&&b[v+2]===73&&b[v+3]===70&&b[v+4]===0&&b[v+5]===1&&b[v+6]<=2&&b[v+7]<=2&&b[v+12]===0&&b[v+13]===0;
      if(!strip&&!(allowJFIF&&jfif))fail();
      if(!strip)chunks.push(b.subarray(start,end));
    }else{
      if([0xc0,0xc1,0xc2].includes(m)){
        if(frame||len<11||b[v]!==8)fail();
        height=b[v+1]*256+b[v+2];width=b[v+3]*256+b[v+4];
        const components=b[v+5];
        if(!width||!height||Math.max(width,height)>maxEdge||![1,3].includes(components)||len!==8+3*components)fail();
        frame=true;
      }else if(m===0xda){
        const components=b[v];
        if(!frame||![1,2,3].includes(components)||len!==6+2*components)fail();
        scans++;scan=true;
      }else if(![0xc4,0xdb,0xdd].includes(m))fail();
      chunks.push(b.subarray(start,end));
    }
    p=end;
  }
  fail();
}

async function decodePhoto(file){
  // Both decoding paths apply the browser's embedded orientation just once.
  // No manual rotation after from-image, which would double-rotate iPhone JPEGs.
  if(typeof createImageBitmap==='function'){
    try{
      const img=await createImageBitmap(file,{imageOrientation:'from-image'});
      return {img,w:img.width,h:img.height,done:()=>img.close()};
    }catch{/* Safari may support the format through HTMLImageElement instead. */}
  }
  const url=URL.createObjectURL(file),img=new Image();
  try{
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
    return {img,w:img.naturalWidth,h:img.naturalHeight,done:()=>URL.revokeObjectURL(url)};
  }catch{URL.revokeObjectURL(url);throw Error('此瀏覽器無法解碼相片（例如 HEIC）；請先以相容性最高／JPEG 格式儲存再試');}
}
export async function sanitizePhoto(file){
  if(!file.size||file.size>20*1024*1024)throw Error('照片為空或超過 20 MB，請縮小後重試');
  const exif=readExif(await file.arrayBuffer()),{img,w,h,done}=await decodePhoto(file);
  try{
    if(!w||!h||w*h>50e6)throw Error('像素太多或相片無效');
    const factor=Math.min(1,1536/Math.max(w,h)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('無法建立畫布');
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const encoded=await new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(Error('JPEG 重編碼失敗')),'image/jpeg',.82));
    // Browser encoders are allowed to add EXIF (e.g. resolution), ICC, XMP or
    // JFIF. Remove ALL application/comment segments, then verify from SOI to EOI.
    const bytes=inspectJPEG(await encoded.arrayBuffer(),{strip:true});
    const dims=inspectJPEG(bytes);
    if(dims.width!==canvas.width||dims.height!==canvas.height)throw Error('JPEG 尺寸驗證失敗');
    const metadata={decoded_width:w,decoded_height:h,upload_width:dims.width,upload_height:dims.height,resize_factor:factor};
    for(const k of ['focal_mm','equiv35_mm','zoom_ratio','orientation'])if(typeof exif[k]==='number')metadata[k]=exif[k];
    return {blob:new Blob([bytes],{type:'image/jpeg'}),metadata};
  }finally{done();}
}
