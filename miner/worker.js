import {engine,search} from './work.js'
self.onmessage=({data:{seed,address,duty,offset:dataOffset}})=>{
 const hash=engine(seed,address)
 let offset=dataOffset
 function step(){
  const t=performance.now(),result=search(hash,offset)
  offset=result.n
  postMessage(result)
  setTimeout(step,(performance.now()-t)*(1/duty-1))
 }
 step()
}
