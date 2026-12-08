import {operations} from './domain.js';
export const TOOL_NAMES=Object.keys(operations);
export function registerTools(server,userId,store){
 for(const [name,op] of Object.entries(operations)) server.tool(name,op.description,op.schema.shape,async(args)=>{
  try{return {content:[{type:'text',text:JSON.stringify(await op.run(store,userId,op.schema.parse(args)))}]};}
  catch(e){return {isError:true,content:[{type:'text',text:e.name==='ZodError'?'入力内容を確認してください':e.message}]};}
 });
}
