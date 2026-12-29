import {expect,test,vi} from "vitest";
import {POST} from "./route";
let owner="owner";
vi.mock("@/lib/server",()=>({server:async()=>({auth:{getUser:async()=>({data:{user:{id:owner}}})}})}));
vi.mock("@/lib/siteOrigin",()=>({siteOrigin:()=>"https://scene.test"}));
function send(op:string,data:object){
 const body=JSON.stringify(data);
 return POST(new Request("https://scene.test/api/notebook?op="+op,{method:"POST",headers:{origin:"https://scene.test","content-length":String(body.length)},body}));
}
test("one-use transfers, reply authentication and user isolation",async()=>{
 const payload={task:"sam3",image_url:"data:image/jpeg;base64,YQ==",prompt:"car"};
 const {code}=await (await send("create",payload)).json();
 expect(code).toBeTruthy();
 const job=await (await send("claim",{code})).json();
 expect(job.payload).toEqual(payload);
 expect((await send("claim",{code})).status).toBe(403);
 expect((await send("finish",{code,result:"bad"})).status).toBe(403);
 const answer={code,reply:job.reply,result:"2 matches"};
 expect((await send("finish",answer)).ok).toBe(true);
 expect((await send("finish",answer)).status).toBe(403);
 expect((await (await send("status",{code})).json()).result).toBe(answer.result);
 owner="another";
 expect((await send("status",{code})).status).toBe(404);
});
