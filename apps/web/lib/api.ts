export type ContentType='projects'|'blog'|'skills'|'experiences';
export type Item={id:number;type:ContentType;slug:string;title:string;summary:string;body:string;tags:string[];label:string;date:string;url:string;image:string;imageAlt?:string;published:boolean;sortOrder:number;workflow?:'draft'|'review'|'published'|'unpublished';revision?:number;created_at?:string;updated_at?:string};
export type Profile={name:string;brand:string;headline:string;role:string;intro:string;about:string;location:string;email:string;github:string;linkedin:string;availability:string;image:string};
export type User={id:number;name:string;email:string;role:'admin'|'user'};
export type Portfolio={profile:Profile;items:Item[];home:HomeConfig};
export async function api<T>(path:string,options:RequestInit={}):Promise<T>{const res=await fetch('/api'+path,{...options,headers:{'Content-Type':'application/json',...options.headers},credentials:'same-origin',cache:'no-store'});const data=await res.json().catch(()=>({message:'Service unavailable. Check that the API is running.'}));if(!res.ok)throw new Error(typeof data.message==='string'?data.message:'Request failed.');return data as T;}
export async function serverApi<T>(path:string):Promise<T|null>{try{const res=await fetch((process.env.API_ORIGIN||'http://127.0.0.1:4000')+'/api'+path,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!res.ok)return null;return await res.json() as T;}catch{return null;}}
export const getPortfolio=()=>serverApi<Portfolio>('/public/portfolio');
export const labels:Record<ContentType,string>={projects:'Projects',blog:'Blog posts',skills:'Skills',experiences:'Experiences'};
export type HomeConfig={sections:{id:'hero'|'projects'|'stats'|'blog'|'cta';enabled:boolean}[];projectLimit:number;blogLimit:number;featuredIds:number[];ctaTitle:string;ctaText:string;ctaButton:string};
export type Media={id:string;name:string;mime:string;size:number;alt:string;url:string;created_at:string};
export type WorkflowEvent={id:number;item_id:number;actor_id:number;action:string;created_at:string};
