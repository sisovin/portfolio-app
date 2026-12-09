import sharp from 'sharp';
import { HttpException } from '@nestjs/common';
export const IMAGE_MAX=10*1024*1024;
const MAX_PIXELS=16_000_000;
let active=0;
// Bound concurrent native decoding and input/output sizes. Strip metadata by re-encoding.
export async function normalizeImage(input:Buffer){
 if(input.length<12||input.length>IMAGE_MAX)throw new HttpException('Invalid image size.',400);
 if(active>=2)throw new HttpException('Image processing is busy. Retry shortly.',429);
 active++;
 try{
  const decoder=sharp(input,{failOn:'warning',limitInputPixels:MAX_PIXELS,animated:false,sequentialRead:true});
  const info=await decoder.metadata();
  const format=info.format;
  if(!format||!['png','jpeg','webp'].includes(format)||!info.width||!info.height||info.width>8192||info.height>8192||info.width*info.height>MAX_PIXELS||(info.pages??1)>1)throw Error('Unsupported image');
  // Enforce original container bounds to reject appended bytes and malformed RIFF/PNG containers.
  if(format==='jpeg'&&(input[0]!==255||input[1]!==216||input.at(-2)!==255||input.at(-1)!==217))throw Error('Invalid JPEG boundary');
  if(format==='png'&&!input.subarray(-12).equals(Buffer.from([0,0,0,0,73,69,78,68,174,66,96,130])))throw Error('Invalid PNG boundary');
  if(format==='webp'&&(input.subarray(0,4).toString()!=='RIFF'||input.readUInt32LE(4)!==input.length-8))throw Error('Invalid WebP boundary');
  const rotated=decoder.rotate();
  const data=await (format==='png'?rotated.png():format==='jpeg'?rotated.jpeg({quality:90}):rotated.webp({quality:90})).toBuffer();
  if(data.length>IMAGE_MAX)throw Error('Normalized image too large');
  return {data,mime:'image/'+format};
 }catch{throw new HttpException('Invalid, unsupported, animated or oversized image. Use a valid PNG, JPEG or WebP (maximum 16 megapixels, 10 MiB).',400)}finally{active--}
}
