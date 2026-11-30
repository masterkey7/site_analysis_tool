import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export async function traceRoofs(image, signal) {
  const assets = new URL('./.local/roof/', import.meta.url);
  const interpreter = process.env.ATLAS_ROOF_PYTHON || (await readFile(new URL('python.txt', assets),'utf8').catch(()=> 'python')).trim();
  const script = fileURLToPath(new URL('./scripts/trace-roofs.py', import.meta.url));
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child = spawn(interpreter,[script],{windowsHide:true,stdio:['pipe','pipe','pipe'],signal});
    const parts=[];
    let expired=false;
    const timer=setTimeout(()=>{expired=true;child.kill();},120000);
    child.stdout.on('data',chunk=>parts.push(chunk));
    child.stderr.resume();
    child.stdin.on('error',()=>{});
    child.on('error',()=>{clearTimeout(timer);reject(Error('本机描图组件未就绪，请检查 Python 和屋顶识别模型。'));});
    child.on('close',code=>{
      clearTimeout(timer);
      if(code!==0)return reject(Error(expired?'识别超时，请缩小选区后重试。':'本机描图失败，请检查影像和本机模型环境。'));
      try{resolve(JSON.parse(Buffer.concat(parts).toString()));}catch{reject(Error('描图结果读取失败。'));}
    });
    child.stdin.end(image);
  });
}
