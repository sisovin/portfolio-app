export type ContentType='projects'|'blog'|'skills'|'experiences';
export type Item={id:number;type:ContentType;slug:string;title:string;summary:string;body:string;tags:string[];label:string;date:string;url:string;image:string;imageAlt?:string;published:boolean;sortOrder:number;workflow?:'draft'|'review'|'published'|'unpublished';revision?:number;created_at?:string;updated_at?:string};
export type Profile={name:string;brand:string;headline:string;role:string;intro:string;about:string;location:string;email:string;github:string;linkedin:string;availability:string;image:string};
export type User={id:number;name:string;email:string;role:'admin'|'user'};
export type Portfolio={profile:Profile;items:Item[];home:HomeConfig};
const API_UNREACHABLE_MESSAGE='API is unreachable. Start the backend service and refresh.';
const API_BACKOFF_BASE_MS=1000;
const API_BACKOFF_MAX_MS=30000;
let apiUnreachableUntil=0;
let apiFailureCount=0;
let apiOnline=true;
export type ApiReachability={online:boolean;nextRetryAt:number;attempt:number;message:string};
const listeners=new Set<(state:ApiReachability)=>void>();
function backoffMs(attempt:number){return Math.min(API_BACKOFF_MAX_MS,API_BACKOFF_BASE_MS*Math.pow(2,Math.max(0,attempt-1)));}
function snapshot():ApiReachability{return {online:apiOnline,nextRetryAt:apiUnreachableUntil,attempt:apiFailureCount,message:API_UNREACHABLE_MESSAGE};}
function notify(){const state=snapshot();for(const listener of listeners)listener(state);}
function setApiOnline(){if(apiOnline&&apiFailureCount===0&&apiUnreachableUntil===0)return;apiOnline=true;apiFailureCount=0;apiUnreachableUntil=0;notify();}
function setApiOffline(){apiOnline=false;apiFailureCount+=1;apiUnreachableUntil=Date.now()+backoffMs(apiFailureCount);notify();}
function isNetworkFailure(error:unknown){if(!(error instanceof TypeError))return false;const msg=String(error.message||'').toLowerCase();return msg.includes('failed to fetch')||msg.includes('networkerror')||msg.includes('fetch failed')||msg.includes('econnrefused');}
function unavailableError(){const seconds=Math.max(1,Math.ceil((apiUnreachableUntil-Date.now())/1000));return new Error(`${API_UNREACHABLE_MESSAGE} Next retry in ${seconds}s.`);}
export function getApiReachability(){return snapshot();}
export function subscribeApiReachability(listener:(state:ApiReachability)=>void){listeners.add(listener);listener(snapshot());return ()=>{listeners.delete(listener);};}
export async function checkApiReachability(){if(Date.now()<apiUnreachableUntil&&!apiOnline)return false;try{const res=await fetch('/api/health',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(2000)});if(!res.ok){setApiOffline();return false;}setApiOnline();return true;}catch{setApiOffline();return false;}}
export async function api<T>(path:string,options:RequestInit={}):Promise<T>{if(Date.now()<apiUnreachableUntil&&!apiOnline)throw unavailableError();try{const res=await fetch('/api'+path,{...options,headers:{'Content-Type':'application/json',...options.headers},credentials:'same-origin',cache:'no-store'});const data=await res.json().catch(()=>({message:'Service unavailable. Check that the API is running.'}));if(!res.ok)throw new Error(typeof data.message==='string'?data.message:'Request failed.');setApiOnline();return data as T;}catch(error){if(isNetworkFailure(error)){setApiOffline();throw unavailableError();}throw error instanceof Error?error:new Error('Request failed.');}}
export async function serverApi<T>(path:string):Promise<T|null>{const origins=[process.env.API_ORIGIN||'http://127.0.0.1:4000','http://127.0.0.1:4000','http://127.0.0.1:4100'];for(const origin of Array.from(new Set(origins))){try{const res=await fetch(origin+'/api'+path,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!res.ok)continue;return await res.json() as T;}catch{}}return null;}
export const getPortfolio=()=>serverApi<Portfolio>('/public/portfolio');
export const labels:Record<ContentType,string>={projects:'Projects',blog:'Blog posts',skills:'Skills',experiences:'Experiences'};
export type HomeConfig={sections:{id:'hero'|'projects'|'stats'|'blog'|'cta';enabled:boolean}[];projectLimit:number;blogLimit:number;featuredIds:number[];ctaTitle:string;ctaText:string;ctaButton:string};
export type Media={id:string;name:string;mime:string;size:number;alt:string;url:string;created_at:string};
export type WorkflowEvent={id:number;item_id:number;actor_id:number;action:string;created_at:string};
