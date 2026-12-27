import { createBrowserClient,parseCookieHeader,serializeCookieHeader } from "@supabase/ssr";
export const SUPABASE_PROJECT_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
export const getSupabaseAnonKey = () =>
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
export const isSupabaseConfigured = () =>
  Boolean(SUPABASE_PROJECT_URL && getSupabaseAnonKey());
export const getSupabase = () =>
  createBrowserClient(SUPABASE_PROJECT_URL, getSupabaseAnonKey(),{cookies:{
getAll:()=>typeof document==="undefined"?[]:parseCookieHeader(document.cookie).map(c=>({...c,value:c.value||""})),
setAll:items=>items.forEach(({name,value,options})=>{
if(value&&document.cookie.split("; ").includes("scene_session=1")){delete options.maxAge;delete options.expires}
document.cookie=serializeCookieHeader(name,value,options)
})
}});
